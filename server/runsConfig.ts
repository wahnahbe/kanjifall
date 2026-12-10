/** Run-history knobs. Kept out of statsConfig.ts and planConfig.ts: a
 *  personal best is neither a statistic nor a planning decision. */
export const RUNS = {
  /** A personal best counts only runs STARTED at or after this (epoch ms,
   *  compared against runs.started_at). It is when the speed bonus landed on
   *  main: commit 6151cba, 2026-12-09T17:28:49-08:00, Unix 1796866129 s. A
   *  kill has been worth up to +50% since (scoreKill, src/engine/scoring.ts),
   *  so an older score is not the same game and made "New best" too easy.
   *  Move this forward whenever scoring changes again; the old runs stay in
   *  the table and still feed every statistic. */
  bestScoreSinceMs: 1_796_866_129_000,
} as const;
