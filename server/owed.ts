import type { GameMode, OwedWord } from '../src/shared/api';
import type { DbHandle } from './db/connect';
import { STATS } from './statsConfig';

const DAY_MS = 86_400_000;

/**
 * The words still owed in one mode: every card whose most recent attempt in
 * that mode is a miss, newest drop first. It is what the page's revenge pool
 * (src/revengePool.ts) would hold had the page never been reloaded, so the
 * client can put it back when a run begins.
 *
 * `drops` counts the misses since the card's last kill in the mode, and
 * `forgot` says one of them was a lapse: the same two things the page counts
 * as the misses happen. A kill settles the debt whatever came before it. A
 * miss and a kill of one card in the same millisecond are read as settled.
 *
 * Bounded twice. A word last dropped more than `owedWindowDays` ago is left
 * out: it is the planner's to bring back, not a debt from a recent sitting.
 * And only the `owedLimit` newest are returned, so a revenge round stays a
 * short game.
 */
export function computeOwed(handle: DbHandle, mode: GameMode, nowMs: number): OwedWord[] {
  const rows = handle.sqlite
    .prepare(
      `SELECT a.card_id AS cardId, COUNT(*) AS drops, MAX(a.lapse) AS forgot, MAX(a.created_at) AS lastDroppedAt
       FROM attempts a
       LEFT JOIN (
         SELECT card_id, MAX(created_at) AS at FROM attempts
         WHERE mode = ? AND outcome = 'kill' AND created_at <= ?
         GROUP BY card_id
       ) k ON k.card_id = a.card_id
       WHERE a.mode = ? AND a.outcome = 'miss' AND a.created_at <= ?
         AND (k.at IS NULL OR a.created_at > k.at)
         -- A kana that lands in a placement wave is not owed: it was never
         -- taught, and placement is a test (kana phase 3 design §2.4).
         AND a.run_id NOT IN (SELECT id FROM runs WHERE pool LIKE 'placement:%')
       GROUP BY a.card_id
       HAVING MAX(a.created_at) >= ?
       ORDER BY lastDroppedAt DESC, MAX(a.id) DESC
       LIMIT ?`,
    )
    .all(mode, nowMs, mode, nowMs, nowMs - STATS.owedWindowDays * DAY_MS, STATS.owedLimit) as {
      cardId: string; drops: number; forgot: number; lastDroppedAt: number;
    }[];
  return rows.map((r) => ({ ...r, forgot: r.forgot === 1 }));
}
