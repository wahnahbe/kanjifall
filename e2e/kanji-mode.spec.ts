import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { engineSnapshot, pauseWithEscape, typeAndSubmit } from './helpers';

/**
 * NOT YET RUN: written alongside kanji mode by an agent that could not start
 * the e2e servers. The first real `npm run e2e` is its first run.
 *
 * Kanji mode end to end, on a list of its own so no other spec's pool is
 * touched (they share one database). The four words are made up, so they
 * import as custom cards: kanji mode then works from the written forms alone
 * (custom cards carry no kanjiParts, so the kanji fall without a caption).
 * Between them they have seven different kanji, one more than a run needs
 * (KANJI_MODE_MIN_KANJI), and 鯨 is in two of them.
 */
const LIST_NAME = 'e2e-kanji';
const WORDS = [
  { kanji: '鯨鰐', kana: 'げいがく', gloss: 'e2e whale croc' },
  { kanji: '鯨鯱', kana: 'げいこ', gloss: 'e2e whale orca' },
  { kanji: '鰻鯰', kana: 'まんねん', gloss: 'e2e eel catfish' },
  { kanji: '鱒鮭', kana: 'そんけい', gloss: 'e2e trout salmon' },
] as const;

test('kanji mode: closed until its words are met, then a kanji is cleared by a word that uses it', async ({ page }) => {
  test.setTimeout(90_000);
  const saved = await page.request.post('/api/lists', {
    data: { name: LIST_NAME, text: WORDS.map((w) => `${w.kanji},${w.kana},${w.gloss}`).join('\n') },
  });
  expect(saved.ok()).toBe(true);
  const listId = ((await saved.json()) as { id: number }).id;
  const pool = `list:${listId}`;
  const cards = ((await (await page.request.get(`/api/lists/${listId}/cards`)).json()) as {
    customCards: { id: string; kanji: string; kana: string[] }[];
  }).customCards;
  expect(cards).toHaveLength(WORDS.length);

  // Nothing of the list has been met: the chooser says so and holds Begin.
  await page.goto('/');
  await page.getByTestId('start-button').click();
  await page.getByTestId(`pool-list-${listId}`).click();
  await page.getByTestId('mode-kanji').click();
  await expect(page.getByTestId('kanji-availability')).toContainText('play Reading first');
  await expect(page.getByTestId('begin-button')).toBeDisabled();

  // Meet the words the way a Reading run records it: a run, and a batch of
  // introductions. (Playing four ceremonies here would only test Reading.)
  const runId = randomUUID();
  const now = Date.now();
  expect((await page.request.post('/api/runs', {
    data: { id: runId, startedAt: now, mode: 'reading', pool, appVersion: 'e2e', listVersion: 'e2e' },
  })).ok()).toBe(true);
  expect((await page.request.post(`/api/runs/${runId}/events`, {
    data: {
      batchId: randomUUID(), attempts: [], wrongSubmits: [],
      introductions: cards.map((c) => ({ cardId: c.id, introducedAt: now })),
    },
  })).ok()).toBe(true);

  // The plan for kanji mode: all four met, nothing to introduce.
  const plan = (await (await page.request.get(`/api/plan?pool=${pool}&mode=kanji`)).json()) as {
    newCardIds: string[]; seenCards: { id: string }[]; runBudget: number;
  };
  expect(plan.newCardIds).toEqual([]);
  expect(plan.runBudget).toBe(0);
  expect(plan.seenCards).toHaveLength(WORDS.length);

  // Now it is open, and says what it draws from.
  await page.getByTestId('mode-reading').click();
  await page.getByTestId('mode-kanji').click();
  await expect(page.getByTestId('kanji-availability')).toHaveText('7 kanji from the words you have met in this pool.');
  await page.getByTestId('begin-button').click();

  // No ceremony: the run goes straight to play, and a kanji falls.
  await page.waitForFunction(() => {
    const snap = window.__kotoba?.snapshot();
    return snap?.status === 'playing' && !!snap.firstAirborneKanji;
  });
  await expect(page.getByTestId('ceremony')).toHaveCount(0);
  const first = await engineSnapshot(page);
  expect(first.mode).toBe('kanji');
  const kanji = first.firstAirborneKanji!;
  // Any word with that kanji clears it. Take the LAST such word, so that for
  // 鯨 the word typed is not necessarily the word it was drawn from.
  const answer = [...WORDS].reverse().find((w) => w.kanji.includes(kanji))!;
  await typeAndSubmit(page, answer.kana);

  const after = await engineSnapshot(page);
  expect(after.kills).toBe(1);
  expect(after.wrongSubmits).toBe(0);
  // The word that was typed is shown whole beside the buffer.
  await expect(page.getByTestId('flank-reading')).toHaveText(`${answer.kanji} ${answer.kana}`);
  await expect(page.getByTestId('flank-gloss')).toHaveText(answer.gloss);

  // A real word without the falling kanji is a wrong answer.
  await page.waitForFunction((kills) => {
    const snap = window.__kotoba?.snapshot();
    return !!snap && snap.kills === kills && !!snap.firstAirborneKanji;
  }, after.kills);
  const next = (await engineSnapshot(page)).firstAirborneKanji!;
  const stranger = WORDS.find((w) => !w.kanji.includes(next))!;
  await typeAndSubmit(page, stranger.kana);
  // Unless another kanji in the air took it, which is a kill and also fine.
  const judged = await engineSnapshot(page);
  expect(judged.kills + judged.wrongSubmits).toBe(2);

  // End the run: it is recorded as a kanji run, with a best of its own, and
  // the kill is an attempt of mode kanji that leaves Reading's count alone.
  await pauseWithEscape(page);
  await page.getByTestId('end-run-button').click();
  await expect(page.getByTestId('results')).toBeVisible();
  await expect
    .poll(async () => ((await (await page.request.get(`/api/runs/best?mode=kanji&pool=${pool}`)).json()) as { best: number | null }).best,
      { timeout: 15_000 })
    .toBeGreaterThan(0);
  const readingBest = (await (await page.request.get(`/api/runs/best?mode=reading&pool=${pool}`)).json()) as { best: number | null };
  expect(readingBest.best).toBeNull();
});
