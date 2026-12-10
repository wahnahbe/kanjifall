import {
  DAILY, dailyMode, dailyPoolKey, dailySeed, pickDailyCardIds, type Daily,
} from '../src/shared/daily';
import { localDateKey, startOfLocalDay } from './dates';
import type { DbHandle } from './db/connect';

/**
 * Today's daily challenge: the day's words, and how today's tries have gone.
 *
 * "Today" is the LOCAL calendar day, as everywhere on the server
 * (server/dates.ts): the challenge turns over at local midnight, with the
 * daily word goal and the streak.
 *
 * The words are drawn from the ones the player had already been introduced
 * to BEFORE today's local midnight. That is what keeps the set the same all
 * day: words met in today's runs are not eligible until tomorrow, so learning
 * more mid-day cannot change it. `owned` (does the word fall lit) is pinned
 * the same way, to kills before midnight. Two kinds of word are left out:
 *
 *  - words with no kanji form. Reading mode cannot ask them, and a set every
 *    mode can play means the rotation (shared/daily.ts) never changes which
 *    words are fair.
 *  - custom-list words. The client can only load them through their list,
 *    and a list can be edited or re-imported during the day.
 *
 * A try is a FINISHED run recorded under the day's pool key, in the day's
 * mode, at the normal pace (the client fixes a daily's pace, so one day has
 * one best). A run left before its end has no score and is not a try.
 */
export function computeDaily(handle: DbHandle, nowMs: number): Daily {
  const date = localDateKey(nowMs);
  const midnight = startOfLocalDay(nowMs);
  const pool = dailyPoolKey(date);
  const mode = dailyMode(date);

  const eligible = (handle.sqlite
    .prepare(
      `SELECT i.card_id AS id FROM introductions i
       JOIN cards c ON c.id = i.card_id
       WHERE i.introduced_at < ? AND c.source = 'jlpt' AND c.kanji IS NOT NULL`,
    )
    .all(midnight) as { id: string }[]).map((row) => row.id);
  const picked = pickDailyCardIds(date, eligible) ?? [];

  // One pass over the attempts for the whole set, not one per word.
  const killedBefore = new Set((handle.sqlite
    .prepare(
      `SELECT DISTINCT card_id AS id FROM attempts
       WHERE outcome = 'kill' AND created_at < ? AND card_id IN (${picked.map(() => '?').join(',')})`,
    )
    .all(midnight, ...picked) as { id: string }[]).map((row) => row.id));
  const cards = picked.map((id) => ({ id, owned: killedBefore.has(id) }));

  const tally = handle.sqlite
    .prepare(
      `SELECT COUNT(*) AS tries, MAX(score) AS best, MAX(waves_cleared) AS waves FROM runs
       WHERE pool = ? AND mode = ? AND pace_wave_offset = 0 AND score IS NOT NULL`,
    )
    .get(pool, mode) as { tries: number; best: number | null; waves: number | null };

  return {
    date,
    pool,
    mode,
    seed: dailySeed(date),
    available: picked.length > 0,
    wordCount: DAILY.wordCount,
    eligible: eligible.length,
    cards,
    tries: tally.tries,
    best: tally.best,
    completed: (tally.waves ?? 0) >= DAILY.waves,
  };
}
