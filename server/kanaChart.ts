import { asc, like } from 'drizzle-orm';
import type { KanaChart, KanaChartCell } from '../src/shared/api';
import { KANA_CARDS, kanaSound, type KanaScript } from '../src/shared/kana';
import { groupByCard } from './cardScoring';
import type { DbHandle } from './db/connect';
import { attempts } from './db/schema';
import { isSolidWithPlacement, loadPlacement, withoutPlacementMisses } from './placement';
import { PLAN } from './planConfig';
import { STATS } from './statsConfig';

/**
 * The kana chart (kana PRD R11, kana phase 4 design §2.2): every kana of each
 * script in table order, with its state and the median time on it over its
 * last STATS.kanaMedianClears clears in kana mode. Solid is the row gate's
 * own rule, placement included (isSolidWithPlacement), so the chart, the
 * gate and romaji help never disagree. Met is introduced or placed.
 */
export function computeKanaChart(handle: DbHandle, nowMs: number): KanaChart {
  const placement = loadPlacement(handle, nowMs);
  const rows = handle.db
    .select()
    .from(attempts)
    .where(like(attempts.cardId, 'kana-%'))
    .orderBy(asc(attempts.createdAt), asc(attempts.id))
    .all()
    .filter((a) => a.createdAt <= nowMs);
  const grouped = groupByCard(withoutPlacementMisses(rows, placement));
  const met = new Set(
    (handle.sqlite.prepare(`SELECT card_id AS id FROM introductions WHERE card_id LIKE 'kana-%'`).all() as { id: string }[])
      .map((r) => r.id),
  );
  for (const id of placement.placedAt.keys()) met.add(id);

  const chart = (script: KanaScript): KanaChartCell[] =>
    KANA_CARDS[script].map((card) => {
      const group = grouped.get(card.id);
      const times = (group?.kana ?? [])
        .filter((a) => a.outcome === 'kill' && a.msOnWord !== null)
        .slice(-STATS.kanaMedianClears)
        .map((a) => a.msOnWord!);
      const state: KanaChartCell['state'] = isSolidWithPlacement(card.id, group, placement)
        ? 'solid'
        : met.has(card.id) ? 'learning' : 'new';
      return {
        id: card.id,
        glyph: card.kana[0],
        sound: kanaSound(card) ?? card.gloss,
        state,
        medianMs: median(times),
        clears: times.length,
      };
    });

  return {
    hiragana: chart('hiragana'),
    katakana: chart('katakana'),
    speedBarMs: PLAN.kanaSolidMs,
    medianClears: STATS.kanaMedianClears,
  };
}

/** The middle value, or the mean of the two middle ones, rounded; null for none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
}
