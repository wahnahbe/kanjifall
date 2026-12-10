import { expect, test } from '@playwright/test';
import { clearCeremony, clearRestOfWave, nextAirborneReading, typeAndSubmit } from './helpers';

/** Shape of GET /api/plan?pool=list:<id> that this spec cares about (server/plan.ts). */
interface ListPlanResponse {
  newCardIds: string[];
  seenCards: { id: string }[];
}

/*
 * Two things about this list shape how the test plays it (helpers.ts):
 *
 * Its only reading-reachable member is 犬 (a bundled N5 card; the other
 * member, ぺけぺけ, is a kana-only custom card that server/plan.ts's
 * computeListRunPlan excludes entirely under mode=reading — spec §5.4), so
 * the ceremony shows at most one card. It can also show none: every spec
 * shares one database per `npm run e2e`, and a game.spec.ts test running at
 * the same time could already have introduced that same built-in card.
 * clearCeremony takes either.
 *
 * Once 犬 is introduced, Spawner fills the *entire* wave with repeats of it
 * (drawSeen's refill-on-exhaustion, src/engine/Spawner.ts), so one kill
 * leaves several more of the same word queued, and nothing reaches the
 * database until every one is gone. And since the list never has a second
 * card to introduce, every later wave starts with no ceremony at all, which
 * is the case clearRestOfWave watches the wave number for.
 */

/** Import a two-line list through the real UI — one bare word that resolves
 *  against the bundled data, one full-line custom that cannot — then play it
 *  in reading mode: the resolved word gets its ceremony and an attempt lands
 *  (custom-list-import spec §8). The kana-only custom is deliberately
 *  unreachable in reading mode — hard-asserted against the mode-scoped plan
 *  right after save, not just relied on implicitly via the ceremony. */
test('import a list and play it: ceremony, kill, persistence', async ({ page }) => {
  // Clearing the rest of wave 1 (this list's single playable card, repeated
  // to fill the wave — see clearRestOfWave) plus the DB-flush poll below
  // comfortably exceeds Playwright's 30s default, same as game.spec.ts.
  test.setTimeout(60_000);
  await page.goto('/');
  await page.getByTestId('start-button').click();
  await page.getByTestId('import-button').click();

  await page.getByTestId('import-name').fill('e2e-list');
  await page.getByTestId('import-text').fill('犬\nぺけぺけ,ぺけぺけ,e2e test word');
  await page.getByTestId('preview-button').click();
  await expect(page.getByTestId('save-button')).toHaveText(/Save 2 words/);
  await page.getByTestId('save-button').click();

  // Back on setup with the new list preselected; reading mode is the default.
  await expect(page.getByTestId('setup')).toBeVisible();

  // The reading-mode plan must never offer the kana-only custom — it's
  // mode-unreachable (computeListRunPlan, server/plan.ts, excludes it
  // outright while unmet, and moves it to seenCards rather than newCardIds
  // once met) — so `every` below turns red if that exclusion ever regresses,
  // regardless of how many ids are present. (Without it, clearCeremony would
  // simply type through however many cards appear and the closing poll only
  // checks seenCards.length > 0, so a regression here would stay silently
  // green.) The length check is a non-triviality floor, not a structural
  // guarantee — list pools carry no tier gate at all (computeListRunPlan
  // always returns tiers: []), so nothing here turns on tier assignments; it
  // only assumes 犬 hasn't already been met by another spec sharing the e2e
  // DB, true here because global-setup.ts wipes that DB once at the very
  // start of the run. listId is fetched once, here, and reused below for the
  // persistence poll rather than fetched twice.
  // By name, not position: synonyms.spec.ts saves a list of its own in the
  // same database, possibly while this test runs, and newest sorts first.
  const lists = (await (await page.request.get('/api/lists')).json()) as { id: number; name: string }[];
  const listId = lists.find((list) => list.name === 'e2e-list')!.id;
  const readingPlan = (await (
    await page.request.get(`/api/plan?pool=list:${listId}&mode=reading`)
  ).json()) as ListPlanResponse;
  expect(readingPlan.newCardIds.every((id) => !id.startsWith('custom-'))).toBe(true);
  expect(readingPlan.newCardIds.length).toBeGreaterThanOrEqual(1); // 犬 unmet on a fresh DB

  await page.getByTestId('begin-button').click();

  // Wave intro (spec §3.6) shows the resolved word's ceremony; the kana-only
  // custom never reaches it (excluded from reading mode's plan entirely —
  // hard-asserted above).
  await clearCeremony(page);

  // Kill the airborne word: proves the client-side attempt lands immediately
  // (score updates without waiting on any network round trip).
  const reading = await nextAirborneReading(page, 1);
  expect(reading).not.toBeNull();
  await typeAndSubmit(page, reading!);
  await expect(page.getByTestId('score')).not.toHaveText('0');

  // Clear the rest of wave 1 so 'waveCleared' fires and RunRecorder actually
  // flushes the buffered attempt/introduction batch to SQLite.
  await clearRestOfWave(page);

  // The list's plan sees the member as met once the batch lands.
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`/api/plan?pool=list:${listId}`);
        if (!res.ok()) return 0;
        const plan = (await res.json()) as ListPlanResponse;
        return plan.seenCards.length;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);
});
