import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import type { DbHandle } from '../db/connect';
import { attempts, runs } from '../db/schema';
import { makeTestDb } from '../testDb';
import { computeToday } from '../today';

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

// Local noon, so "n days ago at noon" is always inside that local day.
const NOW = new Date(2026, 7, 10, 12, 0, 0).getTime();
const at = (daysAgo: number, hour = 12): number => new Date(2026, 7, 10 - daysAgo, hour, 0, 0).getTime();

function setup(): DbHandle {
  const t = makeTestDb();
  cleanup = t.cleanup;
  t.handle.db.insert(runs).values({
    id: 'run', startedAt: at(30), mode: 'reading', pool: 'n5', appVersion: '1', listVersion: 'v1',
  }).run();
  t.handle.sqlite.prepare('UPDATE profile SET daily_word_goal = 6 WHERE id = 1').run();
  return t.handle;
}

function playOn(handle: DbHandle, createdAt: number): void {
  handle.db.insert(attempts).values({
    runId: 'run', cardId: 'c', mode: 'reading', outcome: 'kill', msToFirstKey: 1, msToKill: 2,
    backspaceCount: 0, hintShown: false, wasTargeted: true, airborneCount: 1, speedLevel: 1, createdAt,
  }).run();
}

function introduce(handle: DbHandle, cardId: string, introducedAt: number): void {
  handle.sqlite
    .prepare('INSERT INTO introductions (card_id, run_id, introduced_at) VALUES (?, ?, ?)')
    .run(cardId, 'run', introducedAt);
}

describe('computeToday', () => {
  it('an empty database: the goal, and nothing else', () => {
    expect(computeToday(setup(), NOW)).toEqual({
      newWords: 0, dailyWordGoal: 6, streakDays: 0, playedToday: false, runs: 1, readingRuns: 1,
    });
  });

  it('counts only the words introduced since local midnight', () => {
    const handle = setup();
    introduce(handle, 'a', at(0, 1));
    introduce(handle, 'b', at(0, 11));
    introduce(handle, 'c', at(1, 23)); // yesterday
    introduce(handle, 'd', at(0, 13)); // after "now"
    expect(computeToday(handle, NOW).newWords).toBe(2);
  });

  it('a streak ending today counts today', () => {
    const handle = setup();
    for (const d of [0, 1, 2]) playOn(handle, at(d));
    playOn(handle, at(4)); // beyond the gap at day 3
    expect(computeToday(handle, NOW)).toMatchObject({ streakDays: 3, playedToday: true });
  });

  it('a streak ending yesterday is alive, and says today is not played', () => {
    const handle = setup();
    for (const d of [1, 2]) playOn(handle, at(d));
    expect(computeToday(handle, NOW)).toMatchObject({ streakDays: 2, playedToday: false });
  });

  it('a day missed breaks it', () => {
    const handle = setup();
    for (const d of [2, 3, 4]) playOn(handle, at(d));
    expect(computeToday(handle, NOW)).toMatchObject({ streakDays: 0, playedToday: false });
  });

  it('several attempts in a day are one day, and play later than "now" is not yet played', () => {
    const handle = setup();
    playOn(handle, at(0, 9));
    playOn(handle, at(0, 10));
    playOn(handle, at(-1)); // tomorrow
    expect(computeToday(handle, NOW)).toMatchObject({ streakDays: 1, playedToday: true });
    expect(computeToday(handle, at(0, 8))).toMatchObject({ streakDays: 0, playedToday: false });
  });

  it('counts every run and the Reading ones, for the first-run question (kana phase 1 design §7.1)', () => {
    const handle = setup();
    const run = (id: string, mode: string, startedAt = at(1)) =>
      handle.db.insert(runs).values({ id, startedAt, mode, pool: 'n5', appVersion: '1', listVersion: 'v1' }).run();
    run('kana-run', 'kana');
    run('recall-run', 'recall');
    run('reading-run', 'reading');
    run('later', 'reading', at(-1)); // started after "now"
    expect(computeToday(handle, NOW)).toMatchObject({ runs: 4, readingRuns: 2 });
  });
});

describe('GET /api/stats/today', () => {
  it('answers in the shape the client parses', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const res = await buildApp(t.handle).request('/api/stats/today');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      newWords: 0, dailyWordGoal: 20, streakDays: 0, playedToday: false, runs: 0, readingRuns: 0,
    });
  });
});
