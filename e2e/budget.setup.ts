import { expect, test as setup } from '@playwright/test';
import type { Profile } from '../src/shared/api';

/**
 * The day's goal of new words for the e2e database, set before any spec
 * plays (the 'setup' project in playwright.config.ts; global-setup.ts cannot
 * do it, because it runs before the server that owns the database is up).
 *
 * Why: every spec shares one database per `npm run e2e`, and the budget of
 * new words is one number for the whole day, whatever the pool
 * (server/plan.ts, computeBudget):
 *
 *   a run may introduce  min(goal - introduced today, 6)   (PLAN.perRunNewCap)
 *
 * A fresh database has goal 20 (ensureProfileRow, server/db/connect.ts). An
 * introduction is stored when its run clears a wave or ends, and one run of
 * the suite stores 15 of them (counted in data/e2e.db, 2026-12-09): 3 for a
 * first wave on an untouched pool and 2 once the pool has been played, for
 * each run that is played out or ended (first-wave on N3; game.spec's
 * reading, pause, best-score and title tests, on N5 and N4), 1 for
 * import.spec's list, and 0 for the runs abandoned mid-wave (focus-loss,
 * synonyms, the recall kill). That left 5 of 20: two more specs that finish
 * a first wave, and a later one would find the budget spent, start with no
 * ceremony, and fail somewhere that says nothing about budgets.
 *
 * 500 is the most the app allows (profileSchema, src/shared/api.ts): room for
 * 33 times what the suite spends today. A single run's own limit is still
 * the per-run 6, so no spec sees a different game: first-wave still gets its
 * 3, and the title spec reads the goal from the server.
 */
const E2E_DAILY_WORD_GOAL = 500;

setup('the e2e database has a daily goal no suite can spend', async ({ request }) => {
  const current = (await (await request.get('/api/profile')).json()) as Profile;
  const response = await request.put('/api/profile', {
    data: { ...current, dailyWordGoal: E2E_DAILY_WORD_GOAL },
  });
  expect(response.ok()).toBe(true);
  expect(((await response.json()) as Profile).dailyWordGoal).toBe(E2E_DAILY_WORD_GOAL);

  // What the specs depend on: a fresh run may introduce its full six.
  const plan = (await (await request.get('/api/plan?pool=n5&mode=reading')).json()) as { runBudget: number };
  expect(plan.runBudget).toBe(6);
});
