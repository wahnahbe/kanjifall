import type { Today } from '../src/shared/api';
import type { DbHandle } from './db/connect';

/** A streak longer than this is not looked for: it bounds the walk back. */
const STREAK_MAX_DAYS = 3650;

/** Local midnight `daysAgo` days before the day that contains `nowMs`. Walks
 *  the calendar, not 24-hour blocks, so a daylight-saving change is one day. */
function dayStart(nowMs: number, daysAgo: number): number {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.getTime();
}

/**
 * What the title screen says about today: new words met against the daily
 * goal, and the run of consecutive days played. Also how many runs the
 * database holds, for the first-run question and romaji help's default
 * (kana phase 1 design §6.1, §7.1). Days are LOCAL, as everywhere
 * (server/dates.ts), and "new words today" is the same count the planner
 * spends the daily budget against (plan.computeBudget).
 *
 * A day counts as played when it has at least one attempt. The streak ends
 * today if today was played; if not, it ends yesterday and is still alive
 * (`playedToday` false says it is today's play that keeps it).
 */
export function computeToday(handle: DbHandle, nowMs: number): Today {
  const goalRow = handle.sqlite
    .prepare('SELECT daily_word_goal AS goal FROM profile WHERE id = 1')
    .get() as { goal: number } | undefined;
  const introduced = handle.sqlite
    .prepare('SELECT COUNT(*) AS n FROM introductions WHERE introduced_at >= ? AND introduced_at <= ?')
    .get(dayStart(nowMs, 0), nowMs) as { n: number };

  const anyAttempt = handle.sqlite
    .prepare('SELECT 1 FROM attempts WHERE created_at >= ? AND created_at < ? AND created_at <= ? LIMIT 1');
  const played = (daysAgo: number): boolean =>
    anyAttempt.get(dayStart(nowMs, daysAgo), dayStart(nowMs, daysAgo - 1), nowMs) !== undefined;

  const playedToday = played(0);
  let streakDays = 0;
  for (let daysAgo = playedToday ? 0 : 1; daysAgo < STREAK_MAX_DAYS && played(daysAgo); daysAgo++) {
    streakDays += 1;
  }
  const runs = handle.sqlite
    .prepare(`SELECT COUNT(*) AS runs, COALESCE(SUM(mode = 'reading'), 0) AS readingRuns FROM runs WHERE started_at <= ?`)
    .get(nowMs) as { runs: number; readingRuns: number };
  return {
    newWords: introduced.n, dailyWordGoal: goalRow?.goal ?? 0, streakDays, playedToday,
    runs: runs.runs, readingRuns: runs.readingRuns,
  };
}
