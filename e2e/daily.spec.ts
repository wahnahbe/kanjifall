import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { Daily } from '../src/shared/daily';
import { clearCeremony, engineSnapshot, nextAirborneReading, pauseWithEscape, typeAndSubmit } from './helpers';

/**
 * NOT YET RUN: written with the feature, in a worktree where `npm run e2e`
 * was off limits. Read it as a draft until it has passed once.
 *
 * The daily challenge draws from words met BEFORE today, and the e2e database
 * is wiped at the start of every `npm run e2e`, so nothing in it is that old.
 * The spec makes its own history through the same routes the outbox replays
 * into: a run started yesterday whose batch carries yesterday's
 * introductions. No attempts, so the streak and "new words today" that
 * game.spec's title test reads are untouched.
 *
 * The words are N2's: focus-loss.spec is the only other spec on N2, it needs
 * only a falling word, and N5, N4 and N3 each have a spec that needs the pool
 * untouched or its best unshared.
 */
const SEED_RUN_ID = '0b9c2a56-6f0e-4b61-9a43-5d1f7f1c2e01';
const SEED_BATCH_ID = '0b9c2a56-6f0e-4b61-9a43-5d1f7f1c2e02';
const SEEDED_WORDS = 20;

async function meetWordsYesterday(request: APIRequestContext): Promise<void> {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  yesterday.setHours(12, 0, 0, 0);
  const at = yesterday.getTime();
  const n2 = (await (await request.get('/data/jlpt-n2.json')).json()) as { cards: { id: string; kanji: string | null }[] };
  const ids = n2.cards.filter((card) => card.kanji !== null).slice(0, SEEDED_WORDS).map((card) => card.id);
  expect(ids).toHaveLength(SEEDED_WORDS);
  // Both writes are idempotent (the run by its id, the batch by its batch id),
  // so a retried test does not seed twice.
  const run = await request.post('/api/runs', {
    data: { id: SEED_RUN_ID, startedAt: at, mode: 'reading', pool: 'n2', appVersion: 'e2e', listVersion: 'e2e' },
  });
  expect(run.ok()).toBe(true);
  const batch = await request.post(`/api/runs/${SEED_RUN_ID}/events`, {
    data: {
      batchId: SEED_BATCH_ID, attempts: [], wrongSubmits: [],
      introductions: ids.map((cardId) => ({ cardId, introducedAt: at })),
    },
  });
  expect(batch.ok()).toBe(true);
}

const daily = async (request: APIRequestContext): Promise<Daily> =>
  (await (await request.get('/api/daily')).json()) as Daily;

/** Kills every word of wave 1 as it appears and returns the readings in the
 *  order they fell: the part of "the same run" a test can see. */
async function playWaveOne(page: Page): Promise<string[]> {
  await clearCeremony(page); // a daily has no ceremony; this waits for 'playing'
  const readings: string[] = [];
  for (;;) {
    const reading = await nextAirborneReading(page, 1);
    if (reading === null) return readings;
    readings.push(reading);
    await typeAndSubmit(page, reading);
  }
}

async function endRunFromPause(page: Page): Promise<void> {
  await pauseWithEscape(page);
  await page.getByTestId('end-run-button').click();
  await expect(page.getByTestId('results')).toBeVisible();
}

test("daily challenge: today's run is the same run on every try, with its own best and tries", async ({ page }) => {
  // Two tries, each a wave of six words about 3s apart, on a shared machine.
  test.setTimeout(150_000);
  await meetWordsYesterday(page.request);

  const before = await daily(page.request);
  expect(before.available).toBe(true);
  expect(before.cards).toHaveLength(before.wordCount);
  expect(before.tries).toBe(0);
  const normalBest = async (): Promise<unknown> =>
    (await page.request.get(`/api/runs/best?mode=${before.mode}&pool=n2`)).json();
  const normalBestBefore = await normalBest();

  // The title says today's is waiting, and the entry starts it.
  await page.goto('/');
  await expect(page.getByTestId('title-daily')).toHaveText(/^Daily challenge · \w+ · today's is waiting$/);
  await page.getByTestId('daily-button').click();
  await expect(page.getByTestId('wave')).toHaveText('wave 1 / 5');
  const first = await playWaveOne(page);
  expect(first).toHaveLength(6);
  expect((await engineSnapshot(page)).mode).toBe(before.mode);

  await endRunFromPause(page);
  await expect(page.getByTestId('daily-heading')).toHaveText('Daily challenge over');
  await expect(page.getByTestId('daily-result')).toHaveText('First try today');
  await expect(page.getByTestId('revenge-button')).toHaveCount(0);
  await expect.poll(async () => (await daily(page.request)).tries, { timeout: 15_000 }).toBe(1);

  // Try again: the same six words in the same order.
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(async () => (await engineSnapshot(page)).status).not.toBe('gameOver');
  const second = await playWaveOne(page);
  expect(second).toEqual(first);

  await endRunFromPause(page);
  await expect(page.getByTestId('daily-result')).toHaveText(/^Try 2 today · /);
  await expect.poll(async () => (await daily(page.request)).tries, { timeout: 15_000 }).toBe(2);

  // The set did not move while it was played, and the title has the day's state.
  const after = await daily(page.request);
  expect(after.cards).toEqual(before.cards);
  expect(after.best).not.toBeNull();
  await page.getByRole('button', { name: 'Title' }).click();
  await expect(page.getByTestId('title-daily'))
    .toHaveText(new RegExp(`^Daily challenge · \\w+ · best ${after.best} in 2 tries$`));

  // The words' own level has no new best for it.
  expect(await normalBest()).toEqual(normalBestBefore);
});
