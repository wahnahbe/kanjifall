import type { Card, GameEvent } from './engine/types';

/** A card cleared this run, and the longest it took: from the word's spawn
 *  to its kill (the `wordKilled` event's `msToKill`). */
export interface SlowestClear {
  card: Card;
  ms: number;
}

/** A clear under this is not a slow one, and the results screen does not
 *  list it. `msToKill` counts from the spawn, so it includes the wait behind
 *  the words ahead. Wave 1 spawns a word every 3.2s and takes about 14s to
 *  drop one (engine/constants.ts): past 4s a word has outlasted the arrival
 *  of the next, and by wave 10 (about 7s to the floor) it is at the hint
 *  line, where the speed bonus has run out (engine/scoring.ts). At the top
 *  fall speed a word lands in 3.6s, so nothing there can be slow by this
 *  measure: at that pace a slow word is a missed one. */
export const SLOW_CLEAR_FLOOR_MS = 4000;

/** How many the results screen lists. */
export const SLOW_CLEARS_SHOWN = 3;

/**
 * This run's clears, one entry per card with its slowest time, in the order
 * the cards were first cleared. It lives in App for one run: wave 1 starting
 * empties it, and App also empties it as the run begins. A card cleared
 * several times keeps its slowest clear, since one quick answer after a slow
 * one does not make a word known.
 */
export function updateSlowestClears(
  clears: readonly SlowestClear[],
  event: GameEvent,
): readonly SlowestClear[] {
  if (event.type === 'waveStarting' && event.wave === 1) {
    return clears.length === 0 ? clears : [];
  }
  if (event.type !== 'wordKilled') return clears;
  const { card } = event.word;
  const known = clears.find((c) => c.card.id === card.id);
  if (known === undefined) return [...clears, { card, ms: event.msToKill }];
  if (event.msToKill <= known.ms) return clears;
  return clears.map((c) => (c === known ? { card, ms: event.msToKill } : c));
}

/**
 * What the results screen lists: the slowest clears at or over the floor,
 * slowest first, at most SLOW_CLEARS_SHOWN. Cards in `excludeIds` are left
 * out (the words still owed, which the missed table already shows). Clears
 * that took the same time keep the order they were first cleared in.
 */
export function pickSlowestClears(
  clears: readonly SlowestClear[],
  excludeIds: ReadonlySet<string> = new Set(),
): SlowestClear[] {
  return clears
    .filter((c) => c.ms >= SLOW_CLEAR_FLOOR_MS && !excludeIds.has(c.card.id))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, SLOW_CLEARS_SHOWN);
}

/** Seconds with one decimal, as the results screen shows a clear: "6.2s". */
export function formatClearTime(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}
