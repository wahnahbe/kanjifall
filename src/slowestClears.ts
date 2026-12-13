import { timeOnWord } from './engine/timeOnWord';
import type { Card, GameEvent } from './engine/types';

/** A card cleared this run, and the longest the player spent on it: `ms` is
 *  the time on the word, not the time it was in the air (see
 *  updateSlowestClears). */
export interface SlowestClear {
  card: Card;
  ms: number;
  /** Kanji mode only: the kanji that was cleared. The entry is then that
   *  kanji's, and `card` is the word typed for it on its slowest clear. */
  kanji?: string;
}

/** What the reducer carries through a run: the clears so far, and the
 *  engine-clock time the player was last done with a word (a kill, or a word
 *  landing). The next clear is timed from there. */
export interface SlowClearLog {
  clears: readonly SlowestClear[];
  freeAtMs: number;
}

export const EMPTY_SLOW_CLEAR_LOG: SlowClearLog = { clears: [], freeAtMs: 0 };

/** A clear under this is not a slow one, and the results screen does not
 *  list it. The time is the time on the word alone: no wait behind the words
 *  ahead is in it, so all of it is finding the word, recalling it and typing
 *  it. Typing a known word takes 1 to 2 seconds. 4s is twice the longest of
 *  that, so at least two seconds went on something other than typing; a
 *  single typo and a retype (another second or two) does not reach it on its
 *  own, and a word read off the field and typed straight away never does.
 *  At the top fall speed a word lands in 3.6s (engine/constants.ts), so
 *  nothing there can be slow by this measure: at that pace a slow word is a
 *  missed one. */
export const SLOW_CLEAR_FLOOR_MS = 4000;

/** How many the results screen lists. */
export const SLOW_CLEARS_SHOWN = 3;

/**
 * This run's clears, one entry per card with its slowest time, in the order
 * the cards were first cleared. It lives in App for one run: wave 1 starting
 * empties it, and App also empties it as the run begins. A card cleared
 * several times keeps its slowest clear, since one quick answer after a slow
 * one does not make a word known.
 *
 * The time of a clear is the time the player spent on that word: from the
 * later of the word's spawn and the moment the player was last done with
 * another word, to the kill. Several words are in the air at once, and the
 * time since the spawn (the event's `msToKill`) would blame a word known at
 * once for the wait behind the two cleared before it. The rule is
 * engine/timeOnWord.ts, which the engine's own clock shares: the engine puts
 * the same number on the event as `msOnWord`, and a test holds the two
 * together.
 *
 * "Done with another word" is a kill or a word landing:
 * - A kill, plainly: the player's hands were on that word until then.
 * - A landing, because the seconds before it went on the word that got away
 *   (it is the lowest, the one being read), and the miss already puts that
 *   word in the missed table. Without this, the word cleared next would
 *   carry the lost word's seconds. The cost is that a word the player was
 *   stuck on while a different one landed is timed short; listing too few
 *   is a better mistake than blaming a word that was known.
 * - A wrong answer is NOT: it removes nothing from the field, and it is most
 *   often an attempt at the very word cleared next. Five seconds, a wrong
 *   reading, then the right one is exactly the half-known word this list is
 *   for, and restarting the clock there would hide it.
 *
 * In kanji mode the thing cleared is a kanji, so there is one entry per
 * kanji, and it keeps the word typed on its slowest clear.
 *
 * `nowMs` is the engine clock at the event (App passes the snapshot's
 * `timeMs`). That clock only runs while the run is playing, so a pause or a
 * wave's introduction adds nothing to any word. A kill does not read it: its
 * time is `spawnedAt + msToKill` (GameEngine.killWord).
 */
export function updateSlowestClears(
  log: SlowClearLog,
  event: GameEvent,
  nowMs: number,
): SlowClearLog {
  if (event.type === 'waveStarting' && event.wave === 1) {
    return log.clears.length === 0 && log.freeAtMs === 0 ? log : EMPTY_SLOW_CLEAR_LOG;
  }
  if (event.type === 'wordMissed') {
    return nowMs === log.freeAtMs ? log : { clears: log.clears, freeAtMs: nowMs };
  }
  if (event.type !== 'wordKilled') return log;
  const { spawnedAt } = event.word;
  const card = event.answer ?? event.word.card;
  const kanji = event.word.kanji?.char;
  const entry: SlowestClear = kanji === undefined ? { card, ms: 0 } : { card, ms: 0, kanji };
  const killedAt = spawnedAt + event.msToKill;
  const ms = timeOnWord(spawnedAt, killedAt, log.freeAtMs);
  const known = log.clears.find((c) => slowClearKey(c) === slowClearKey(entry));
  let clears = log.clears;
  if (known === undefined) clears = [...clears, { ...entry, ms }];
  else if (ms > known.ms) clears = clears.map((c) => (c === known ? { ...entry, ms } : c));
  return { clears, freeAtMs: killedAt };
}

/** What an entry is one of: a card, or in kanji mode a kanji. A kanji is
 *  never a card id, so the two kinds of key cannot meet. */
export function slowClearKey(clear: { card: Card; kanji?: string }): string {
  return clear.kanji ?? clear.card.id;
}

/**
 * What the results screen lists: the slowest clears at or over the floor,
 * slowest first, at most SLOW_CLEARS_SHOWN. Entries whose key (slowClearKey)
 * is in `excludeIds` are left
 * out (the words still owed, which the missed table already shows). Clears
 * that took the same time keep the order they were first cleared in.
 */
export function pickSlowestClears(
  clears: readonly SlowestClear[],
  excludeIds: ReadonlySet<string> = new Set(),
): SlowestClear[] {
  return clears
    .filter((c) => c.ms >= SLOW_CLEAR_FLOOR_MS && !excludeIds.has(slowClearKey(c)))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, SLOW_CLEARS_SHOWN);
}

/** Seconds with one decimal, as the results screen shows the time on a
 *  word: "6.2s". */
export function formatClearTime(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}
