import { ALL_KANA_CARDS } from '../src/shared/kana';
import type { KanaSolid } from '../src/shared/api';
import { groupByCard } from './cardScoring';
import type { DbHandle } from './db/connect';
import { attempts } from './db/schema';
import { asc, like } from 'drizzle-orm';
import { isSolidWithPlacement, loadPlacement, withoutPlacementMisses } from './placement';

const GLYPH_BY_ID = new Map(ALL_KANA_CARDS.map((card) => [card.id, card.kana[0]]));

/**
 * Every solid kana, as its glyph (か, キャ), both scripts: what romaji help
 * on Auto reads to decide whether a reading still needs its romaji (kana
 * phase 1 design §6.3). Solid is the row gate's own rule, placement included
 * (isSolidWithPlacement, phase 3 design §2.3), so a kana stops getting
 * romaji exactly when it counts toward its row.
 */
export function computeKanaSolid(handle: DbHandle, nowMs: number): KanaSolid {
  const rows = handle.db
    .select()
    .from(attempts)
    .where(like(attempts.cardId, 'kana-%'))
    .orderBy(asc(attempts.createdAt))
    .all()
    .filter((a) => a.createdAt <= nowMs);
  const placement = loadPlacement(handle, nowMs);
  const solid: string[] = [];
  for (const [cardId, group] of groupByCard(withoutPlacementMisses(rows, placement))) {
    const glyph = GLYPH_BY_ID.get(cardId);
    if (glyph !== undefined && isSolidWithPlacement(cardId, group, placement)) solid.push(glyph);
  }
  return { solid: solid.sort() };
}
