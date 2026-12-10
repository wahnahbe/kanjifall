import { expect, test, type Page } from '@playwright/test';
import { clearCeremony, clearRestOfWave, nextAirborneReading, typeAndSubmit } from './helpers';

interface StatsOverviewResponse {
  trend: { date: string; words: number; accuracy: number }[];
}

/** Shape of GET /api/plan?pool=... that matters to these specs (server/plan.ts). */
interface PlanResponse {
  newCardIds: string[];
  seenCards: { id: string; weight: number }[];
}

/** Through wave 1's ceremony (if it has one), then kills the first word to
 *  fall and returns its reading. */
async function dismissIntroAndKillFirstWord(page: Page): Promise<string> {
  // Wave intro comes first (spec §3.6): the acquisition ceremony pauses the
  // wave until every new card has been typed through.
  await clearCeremony(page);

  const reading = await nextAirborneReading(page, 1);
  if (reading === null) throw new Error('wave 1 ended before a word could be typed');
  await typeAndSubmit(page, reading);
  await expect(page.getByTestId('score')).not.toHaveText('0');
  return reading;
}

test('reading mode: intro → dismiss → type reading → kill scores', async ({ page }) => {
  // Clearing the rest of wave 1 (up to 4 more words at ~3.2s apart) plus the
  // DB-flush poll below comfortably exceeds Playwright's 30s default.
  test.setTimeout(60_000);
  await page.goto('/?seed=42&mode=reading&pool=n5');

  // Captured before any card is introduced, so the persistence proof below
  // has a known-empty baseline to move away from.
  const before = (await (await page.request.get('/api/plan?pool=n5')).json()) as PlanResponse;
  expect(before.seenCards).toHaveLength(0); // globalSetup wiped the e2e DB

  const reading = await dismissIntroAndKillFirstWord(page);

  // The word just won stays in the buffer flanks until the next correct answer.
  await expect(page.getByTestId('flank-reading')).toHaveText(reading);
  await expect(page.getByTestId('flank-gloss')).not.toHaveText('');
  // The kill's points are shown under the score. It was typed as soon as the
  // word appeared, so part of them is the speed bonus.
  await expect(page.getByTestId('score-gain')).toHaveText(/^\+\d+ speed \+\d+$/);

  // spec §8: "assert ... the attempt row exists in the DB." A single kill
  // only buffers the attempt in memory; clearing the rest of wave 1 fires
  // waveCleared, which is when the recorder flushes to SQLite (via
  // server/routes/runs.ts's POST /:id/events). The flush itself is an
  // async, fire-and-forget network call from the game's perspective, so the
  // DB row can lag a beat behind the client-visible wave transition — hence
  // polling rather than a single immediate check.
  await clearRestOfWave(page);
  await expect
    .poll(
      async () => {
        const overview = await page.request.get('/api/stats/overview');
        if (!overview.ok()) return -1;
        const body = (await overview.json()) as StatsOverviewResponse;
        const today = body.trend[body.trend.length - 1];
        return today.words;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(1); // the kill(s) landed in SQLite — rides the vite proxy → API → e2e DB

  // There is no introductions endpoint, but /api/plan observes the same
  // table (server/plan.ts): a card that has been introduced (typed through
  // or escaped past in the ceremony) must move out of newCardIds and into
  // seenCards. Same flush this poll rides as the overview one above —
  // both wait on RunRecorder's waveCleared-triggered batch landing in SQLite.
  await expect
    .poll(
      async () => {
        const res = await page.request.get('/api/plan?pool=n5');
        if (!res.ok()) return 0;
        const plan = (await res.json()) as PlanResponse;
        return plan.seenCards.length;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);
});

test('recall mode: gloss prompt still killed by typing the reading', async ({ page }) => {
  await page.goto('/?seed=42&mode=recall&pool=n5');
  await dismissIntroAndKillFirstWord(page);
});

test('pause: Esc holds the run, Esc resumes it, End run goes to the results', async ({ page }) => {
  await page.goto('/?seed=42&mode=reading&pool=n5');
  await clearCeremony(page);
  expect(await nextAirborneReading(page, 1)).not.toBeNull(); // a word is falling

  await page.keyboard.press('Escape'); // nothing typed: pause
  await expect(page.getByTestId('pause')).toBeVisible();
  await expect(page.getByTestId('resume-button')).toBeFocused();
  // The words are out of sight and the clock is stopped.
  await expect(page.locator('.pixi-host canvas')).toBeHidden();
  const heldAt = await page.evaluate(() => window.__kotoba!.snapshot().timeMs);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.__kotoba!.snapshot().timeMs)).toBe(heldAt);

  await page.keyboard.press('Escape'); // resume
  await expect(page.getByTestId('pause')).toBeHidden();
  await expect(page.locator('.pixi-host canvas')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__kotoba!.snapshot().timeMs)).toBeGreaterThan(heldAt);

  // Something typed: Esc clears it and does not pause.
  await page.keyboard.type('ka');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__kotoba!.snapshot().status)).toBe('playing');

  // Enter on the focused Resume button resumes without reaching the run.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pause')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('pause')).toBeHidden();
  const afterEnter = await page.evaluate(() => window.__kotoba!.snapshot());
  expect(afterEnter.status).toBe('playing');
  expect(afterEnter.wrongSubmits).toBe(0);

  await page.keyboard.press('Escape');
  await page.getByTestId('end-run-button').click();
  await expect(page.getByTestId('results')).toBeVisible();
  expect(await page.evaluate(() => window.__kotoba!.snapshot().lives)).toBe(3);
});

test('best score: none on a first run, then the score to beat, from memory and from the server', async ({ page }) => {
  test.setTimeout(60_000);
  // Recall on N4: no other spec plays it, so its best starts empty.
  const url = '/?seed=42&mode=recall&pool=n4';
  const endRun = async (): Promise<void> => {
    await page.keyboard.press('Escape');
    await page.getByTestId('end-run-button').click();
    await expect(page.getByTestId('results')).toBeVisible();
  };

  await page.goto(url);
  await dismissIntroAndKillFirstWord(page);
  await endRun();
  const first = Number(await page.getByTestId('final-score').textContent());
  expect(first).toBeGreaterThan(0);
  await expect(page.getByTestId('best-score')).toHaveCount(0); // nothing to beat yet

  // Play again asks the server nothing: the page remembers the run just ended.
  await page.getByRole('button', { name: 'Play again' }).click();
  await page.waitForFunction(() => window.__kotoba?.snapshot().status === 'playing');
  await endRun();
  await expect(page.getByTestId('best-score')).toHaveText(`Best ${first}`);

  // A fresh page knows only what the server stored.
  await expect
    .poll(async () => (await (await page.request.get('/api/runs/best?mode=recall&pool=n4')).json()).best, { timeout: 15_000 })
    .toBe(first);
  await page.goto(url);
  await clearCeremony(page); // more new words, or none: either way, on to 'playing'
  await endRun();
  await expect(page.getByTestId('best-score')).toHaveText(`Best ${first}`);
});

test('title: today shows the new words met against the goal, and the streak', async ({ page }) => {
  // A whole wave is played out, as in the reading spec above: 16s of game
  // time, and more than Playwright's default 30s allows on a busy machine.
  test.setTimeout(60_000);
  // The other specs have played by now or have not; either way the line must
  // agree with what the server says at this moment.
  await page.goto('/?seed=42&mode=reading&pool=n5');
  await dismissIntroAndKillFirstWord(page);
  await clearRestOfWave(page); // waveCleared flushes the attempts and introductions
  await expect
    .poll(async () => (await (await page.request.get('/api/stats/today')).json()).playedToday, { timeout: 15_000 })
    .toBe(true);
  const today = await (await page.request.get('/api/stats/today')).json() as
    { newWords: number; dailyWordGoal: number; streakDays: number };
  expect(today.newWords).toBeGreaterThan(0);
  expect(today.streakDays).toBe(1); // the e2e database starts empty

  await page.goto('/');
  const words = today.newWords >= today.dailyWordGoal
    ? `Today's ${today.dailyWordGoal} new words are done`
    : `${today.newWords} of ${today.dailyWordGoal} new words today`;
  await expect(page.getByTestId('title-today')).toHaveText(`${words} · 1-day streak`);
});
