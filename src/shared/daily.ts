import { z } from 'zod';
import type { GameMode } from '../engine/types';
import { gameModeSchema } from './api';

/**
 * The daily challenge: one fixed run per local calendar day. Everything that
 * makes the run what it is comes from the date alone (the seed, the mode,
 * which of the eligible words are drawn and in what order), so every try of
 * a day is the same run and can be compared with the others.
 *
 * Shared by the server, which draws the day's words (server/daily.ts), and
 * the client, which plays them (src/daily.ts).
 */
export const DAILY = {
  /** Words in a day's set. Also the fewest eligible words a player needs
   *  before there is a challenge at all: the draw is a fixed size, so every
   *  day is the same length. */
  wordCount: 15,
  /** Waves before the run ends cleared. A daily has a finish line, like a
   *  revenge round: "completed" has to mean something. */
  waves: 5,
} as const;

/**
 * The modes a daily is played in, one per day in turn. A day has ONE mode so
 * that it has one best. Every word of a set has a kanji form (server/daily.ts),
 * so a set is playable in any mode: adding a mode to the rotation is adding
 * it here.
 */
export const DAILY_MODES: readonly GameMode[] = ['reading', 'recall'];

const DAILY_POOL_RE = /^daily:(\d{4})-(\d{2})-(\d{2})$/;

/** The value of `runs.pool` for a try of the day `date` (YYYY-MM-DD). Its own
 *  key, so a daily never counts toward the best of a normal pool. */
export function dailyPoolKey(date: string): string {
  return `daily:${date}`;
}

export function isDailyPool(pool: string): boolean {
  return DAILY_POOL_RE.test(pool);
}

/** The date a daily pool key names, or null for any other pool. */
export function dailyDateOf(pool: string): string | null {
  return DAILY_POOL_RE.test(pool) ? pool.slice('daily:'.length) : null;
}

/** FNV-1a over the text's UTF-16 units, then murmur3's finalizer so that ids
 *  differing in one trailing digit do not rank next to each other. Integer
 *  arithmetic only: the same number in Node and in every browser. */
function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** The engine seed for the day: with the day's cards and plan it fixes every
 *  wave and every lane. */
export function dailySeed(date: string): number {
  return hash32(`seed|${date}`);
}

/** The day's mode: the rotation, by the calendar day's number. Worked out
 *  from the date's own digits, not from a timestamp, so no time zone or
 *  daylight-saving change can move it. */
export function dailyMode(date: string): GameMode {
  const [year, month, day] = date.split('-').map(Number);
  const dayNumber = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
  return DAILY_MODES[((dayNumber % DAILY_MODES.length) + DAILY_MODES.length) % DAILY_MODES.length];
}

/**
 * The day's words out of the eligible ones, in the day's order, or null when
 * there are too few for a challenge.
 *
 * Each card is ranked by a hash of the date and its own id, and the lowest
 * `DAILY.wordCount` are the set. A card's rank does not depend on which other
 * cards are eligible, so the draw does not care about the order the ids
 * arrive in, and if the eligible set ever does grow during the day (a queued
 * introduction from yesterday reaching the server late) at most the one
 * newcomer enters the set and the rest stay as they were. A shuffle of the
 * whole list would deal a different hand.
 */
export function pickDailyCardIds(date: string, eligibleIds: readonly string[]): string[] | null {
  const unique = [...new Set(eligibleIds)];
  if (unique.length < DAILY.wordCount) return null;
  return unique
    .map((id) => ({ id, rank: hash32(`${date}|${id}`) }))
    .sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : 1))
    .slice(0, DAILY.wordCount)
    .map((entry) => entry.id);
}

/** GET /api/daily: today's challenge and how today's tries have gone. */
export const dailySchema = z.object({
  /** The server's local calendar date, YYYY-MM-DD. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** What a try is recorded under (`runs.pool`). */
  pool: z.string().min(1),
  mode: gameModeSchema,
  seed: z.number().int().nonnegative(),
  /** False when the player has met too few words; `cards` is then empty. */
  available: z.boolean(),
  /** Words a set needs, and how many the player has that qualify. */
  wordCount: z.number().int().positive(),
  eligible: z.number().int().nonnegative(),
  /** The day's words in the day's order. `owned` is as of local midnight: a
   *  word killed in today's first try does not fall lit in the second. */
  cards: z.array(z.object({ id: z.string().min(1), owned: z.boolean() })),
  /** Finished tries today, and the best score among them. */
  tries: z.number().int().nonnegative(),
  best: z.number().int().nonnegative().nullable(),
  /** One of today's tries cleared every wave. */
  completed: z.boolean(),
});
export type Daily = z.infer<typeof dailySchema>;
