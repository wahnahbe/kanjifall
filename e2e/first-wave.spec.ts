import { expect, test } from '@playwright/test';
import { clearCeremony, engineSnapshot, nextAirborneReading, typeAndSubmit } from './helpers';

interface PlanResponse {
  newCardIds: string[];
  seenCards: { id: string }[];
  runBudget: number;
}

/**
 * The shape of a first wave (src/engine/Spawner.ts): with nothing reviewable
 * yet it introduces 3 new words, not the usual 2 (`emptyPoolExtraIntros`), and
 * no word falls more than twice (`maxRepeatsPerWave`).
 *
 * Reading on N3: no other spec plays N3, so nothing of it is ever seen.
 *
 * The 3 depends on the day's budget of new words, which every spec shares
 * (goal 20; server/plan.ts, computeBudget), and the suite as a whole can
 * spend most of it. This test is safe from that by position, not by luck: it
 * is the first test of the alphabetically first spec file, so it reads its
 * plan in the first seconds of the run, before any other spec can have
 * finished a wave (which is when introductions are stored). Keep it first.
 * The plan is asserted before the run so that, if this is ever moved or the
 * budget rules change, it fails saying so and not with a puzzling "1 of 2".
 */
test('a first wave introduces 3 new words, and none of them falls more than twice', async ({ page }) => {
  test.setTimeout(90_000); // a 5-word wave is 16s of game time, and more on a busy machine
  const plan = (await (await page.request.get('/api/plan?pool=n3&mode=reading')).json()) as PlanResponse;
  expect(plan.seenCards, 'N3 must be untouched: another spec has started playing it').toHaveLength(0);
  expect(plan.newCardIds.length).toBeGreaterThanOrEqual(3);
  expect(plan.runBudget, 'the shared daily budget was spent before this spec ran; it must run first')
    .toBeGreaterThanOrEqual(3);

  await page.goto('/?seed=42&mode=reading&pool=n3');
  const hint = page.getByTestId('ceremony').locator('.hint');
  await expect(hint).toContainText('1 of 3');
  expect((await engineSnapshot(page)).wave).toBe(1);

  const introduced = await clearCeremony(page);
  expect(introduced).toHaveLength(3);
  // Falls are counted by reading below, so the three must be told apart.
  expect(new Set(introduced).size).toBe(3);

  // Kill each word as it appears: one word in the air at a time, so each fall
  // is seen exactly once.
  const falls: string[] = [];
  for (;;) {
    const reading = await nextAirborneReading(page, 1);
    if (reading === null) break;
    falls.push(reading);
    await typeAndSubmit(page, reading);
    expect((await engineSnapshot(page)).kills).toBe(falls.length);
  }

  const snap = await engineSnapshot(page);
  expect(snap.wrongSubmits).toBe(0);
  expect(snap.lives).toBe(3);
  // The wave is its 3 new words and nothing else, each at least once...
  expect([...new Set(falls)].sort()).toEqual([...introduced].sort());
  // ...and none more than twice. 5 falls: the base wave size, which 3 words
  // can fill under the limit (2 words could not: that wave would be 4).
  for (const reading of introduced) {
    expect(falls.filter((r) => r === reading).length).toBeLessThanOrEqual(2);
  }
  expect(falls).toHaveLength(5);
});
