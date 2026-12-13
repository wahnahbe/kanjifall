import type { CardAttemptGroup } from './cardScoring';
import { isKanaSolid } from './cardScoring';
import type { DbHandle } from './db/connect';
import { PLAN } from './planConfig';

/** A placement run records under this pool prefix and its script, as a daily
 *  records under its own key (kana phase 3 design §2.4). */
export const PLACEMENT_POOL_PREFIX = 'placement:';

export interface Placement {
  /** Each placed kana card's latest placement clear (createdAt). */
  placedAt: ReadonlyMap<string, number>;
  /** Every placement run, placed anything or not. */
  runIds: ReadonlySet<string>;
}

/**
 * The placed kana (kana phase 3 design §2.2, §2.4), derived from attempts and
 * never stored apart: a kana card with a clear in a placement run under
 * PLAN.kanaSolidMs of time on the kana. A retake can only add: a kana slow in
 * a retake keeps its earlier placement. The latest placing clear is kept, so
 * placing a kana again after a slip places it from then.
 */
export function loadPlacement(handle: DbHandle, nowMs: number): Placement {
  const runIds = new Set(
    (handle.sqlite.prepare(`SELECT id FROM runs WHERE pool LIKE ?`).all(`${PLACEMENT_POOL_PREFIX}%`) as { id: string }[])
      .map((r) => r.id),
  );
  const placedAt = new Map<string, number>();
  const rows = handle.sqlite
    .prepare(
      `SELECT a.card_id AS cardId, MAX(a.created_at) AS at FROM attempts a
         JOIN runs r ON r.id = a.run_id
        WHERE r.pool LIKE ? AND a.card_id LIKE 'kana-%' AND a.outcome = 'kill'
          AND a.ms_on_word IS NOT NULL AND a.ms_on_word < ? AND a.created_at <= ?
        GROUP BY a.card_id`,
    )
    .all(`${PLACEMENT_POOL_PREFIX}%`, PLAN.kanaSolidMs, nowMs) as { cardId: string; at: number }[];
  for (const row of rows) placedAt.set(row.cardId, row.at);
  return { placedAt, runIds };
}

/** The attempts with a placement wave's landings left out: a kana that lands
 *  there was not taught yet, so its landing is not a miss against learning it
 *  (kana phase 3 design §2.4). Its clears stay: they are real fast clears. */
export function withoutPlacementMisses<A extends { runId: string; outcome: string }>(
  rows: readonly A[],
  placement: Placement,
): A[] {
  return rows.filter((a) => a.outcome !== 'miss' || !placement.runIds.has(a.runId));
}

/**
 * A kana's solid, with placement (kana phase 3 design §2.3): R17's rule, or
 * placed and not shown otherwise since, meaning every attempt on it after its
 * placement, outside placement runs, is a clear under the speed bar. After
 * the first that is not, R17 alone decides. Placement runs are left out of
 * that check so a retake never demotes (PRD R7).
 */
export function isSolidWithPlacement(cardId: string, group: CardAttemptGroup | undefined, placement: Placement): boolean {
  if (group !== undefined && isKanaSolid(group)) return true;
  const at = placement.placedAt.get(cardId);
  if (at === undefined) return false;
  // Kana-mode attempts only, as isKanaSolid (kana phase 5 design §2.5).
  const since = (group?.kana ?? []).filter((a) => a.createdAt > at && !placement.runIds.has(a.runId));
  return since.every((a) => a.outcome === 'kill' && a.msOnWord !== null && a.msOnWord < PLAN.kanaSolidMs);
}
