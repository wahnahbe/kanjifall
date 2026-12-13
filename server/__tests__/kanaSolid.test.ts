import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { computeKanaSolid } from '../kanaSolid';
import { computeOverview, computeWordStats } from '../stats';
import { makeTestDb } from '../testDb';

/** Kana phase 1 design §6.3 (the solid kana) and §8 (kana are not words). */

const NOW = new Date(2026, 11, 12, 12, 0, 0).getTime();
const HOUR = 3_600_000;

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

function setup() {
  const t = makeTestDb();
  cleanup = t.cleanup;
  t.handle.sqlite
    .prepare(
      `INSERT INTO runs (id, started_at, mode, pool, app_version, list_version)
       VALUES ('run-1', ?, 'kana', 'hiragana', 'test', 'kana-v1')`,
    )
    .run(NOW - 30 * 24 * HOUR);
  let clock = NOW - 10 * HOUR;
  const attempt = (cardId: string, mode: string, outcome: 'kill' | 'miss', msOnWord: number | null = 900) => {
    clock += 60_000;
    t.handle.sqlite
      .prepare(
        `INSERT INTO attempts (run_id, card_id, mode, outcome, ms_to_first_key, ms_to_kill, ms_on_word,
           backspace_count, hint_shown, was_targeted, airborne_count, speed_level, created_at, lapse)
         VALUES ('run-1', ?, ?, ?, 100, ?, ?, 0, 0, 1, 1, 1, ?, ?)`,
      )
      .run(cardId, mode, outcome, outcome === 'kill' ? 1_000 : null, outcome === 'kill' ? msOnWord : null, clock,
        outcome === 'miss' ? 1 : 0);
  };
  return { t, attempt };
}

describe('the solid kana', () => {
  it('lists the glyph of each solid kana, and only those', () => {
    const { t, attempt } = setup();
    for (let i = 0; i < 3; i++) attempt('kana-h-ka', 'kana', 'kill');
    for (let i = 0; i < 3; i++) attempt('kana-h-kya', 'kana', 'kill');
    for (let i = 0; i < 3; i++) attempt('kana-h-ki', 'kana', 'kill', 1_600); // accurate, slow
    attempt('kana-h-ku', 'kana', 'kill'); // too few
    expect(computeKanaSolid(t.handle, NOW)).toEqual({ solid: ['か', 'きゃ'] });
  });

  it('is served at /api/kana/solid', async () => {
    const { t, attempt } = setup();
    for (let i = 0; i < 3; i++) attempt('kana-h-a', 'kana', 'kill');
    const res = await buildApp(t.handle).request('/api/kana/solid');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ solid: ['あ'] });
  });
});

describe('kana are not words', () => {
  it('leave words learned, the word list, leeches and lapses as they were, and still count as play', () => {
    const { t, attempt } = setup();
    const word = (t.handle.sqlite.prepare(`SELECT id FROM cards WHERE jlpt = 5 ORDER BY id LIMIT 1`).get() as { id: string }).id;
    for (let i = 0; i < 3; i++) attempt(word, 'reading', 'kill');
    const before = computeOverview(t.handle, NOW);
    const wordsBefore = computeWordStats(t.handle, NOW);

    for (let i = 0; i < 3; i++) attempt('kana-h-a', 'kana', 'kill');
    for (let i = 0; i < 9; i++) attempt('kana-h-nu', 'kana', 'miss'); // a leech and lapses, were it a word
    const after = computeOverview(t.handle, NOW);

    expect(after.learned).toEqual(before.learned);
    expect(after.levels).toEqual(before.levels);
    expect(after.leeches).toEqual(before.leeches);
    expect(after.lapses).toEqual(before.lapses);
    expect(computeWordStats(t.handle, NOW)).toEqual(wordsBefore);
    expect(after.streakDates).toEqual(before.streakDates);
    // The trend counts cards played a day: the word, then the word and two kana.
    const played = (o: typeof after) => o.trend.reduce((n, day) => n + day.words, 0);
    expect(played(before)).toBe(1);
    expect(played(after)).toBe(3);
  });
});
