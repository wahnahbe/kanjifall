import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { DATABASE_ID_HEADER } from '../../src/shared/api';
import { DAILY, dailyMode, dailySchema, dailySeed } from '../../src/shared/daily';
import { buildApp } from '../app';
import { computeDaily } from '../daily';
import type { DbHandle } from '../db/connect';
import { attempts, runs } from '../db/schema';
import { RUNS } from '../runsConfig';
import { makeTestDb } from '../testDb';

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

// Local times, built from calendar fields, so the tests mean the same thing
// in any time zone the suite runs in.
const at = (day: number, hour: number, minute = 0, second = 0, ms = 0): number =>
  new Date(2026, 11, day, hour, minute, second, ms).getTime();
const NOON = at(9, 12);
const DATE = '2026-12-09';
const POOL = `daily:${DATE}`;
const MODE = dailyMode(DATE);

function setup(): DbHandle {
  const t = makeTestDb();
  cleanup = t.cleanup;
  t.handle.db.insert(runs).values({
    id: 'history', startedAt: at(1, 12), mode: 'reading', pool: 'n5', appVersion: '1', listVersion: 'v1',
  }).run();
  return t.handle;
}

/** Real seeded card ids: the draw joins the cards table. */
function cardIds(handle: DbHandle, where: string, limit: number): string[] {
  return (handle.sqlite
    .prepare(`SELECT id FROM cards WHERE source = 'jlpt' AND ${where} ORDER BY id LIMIT ?`)
    .all(limit) as { id: string }[]).map((row) => row.id);
}
const kanjiIds = (handle: DbHandle, limit: number): string[] => cardIds(handle, 'kanji IS NOT NULL', limit);

function introduce(handle: DbHandle, ids: readonly string[], introducedAt: number): void {
  const insert = handle.sqlite
    .prepare('INSERT INTO introductions (card_id, run_id, introduced_at) VALUES (?, ?, ?)');
  for (const id of ids) insert.run(id, 'history', introducedAt);
}

function kill(handle: DbHandle, cardId: string, createdAt: number): void {
  handle.db.insert(attempts).values({
    runId: 'history', cardId, mode: 'reading', outcome: 'kill', msToFirstKey: 1, msToKill: 2,
    backspaceCount: 0, hintShown: false, wasTargeted: true, airborneCount: 1, speedLevel: 1, createdAt,
  }).run();
}

function finishedRun(handle: DbHandle, over: Partial<typeof runs.$inferInsert>): void {
  handle.db.insert(runs).values({
    id: randomUUID(), startedAt: NOON, mode: MODE, pool: POOL, appVersion: '1', listVersion: 'v1',
    score: 100, wavesCleared: 2, ...over,
  }).run();
}

describe('computeDaily: the day and its word set', () => {
  it('names the local date, its pool key, its mode and its seed', () => {
    const daily = computeDaily(setup(), NOON);
    expect(daily).toMatchObject({
      date: DATE, pool: POOL, mode: MODE, seed: dailySeed(DATE), wordCount: DAILY.wordCount,
    });
  });

  it('draws a fixed-size set from the words met before today, the same at any hour of the day', () => {
    const handle = setup();
    introduce(handle, kanjiIds(handle, 40), at(8, 20));
    const morning = computeDaily(handle, at(9, 0, 0, 1));
    expect(morning.available).toBe(true);
    expect(morning.eligible).toBe(40);
    expect(morning.cards).toHaveLength(DAILY.wordCount);
    expect(new Set(morning.cards.map((c) => c.id)).size).toBe(DAILY.wordCount);
    expect(computeDaily(handle, NOON).cards).toEqual(morning.cards);
    expect(computeDaily(handle, at(9, 23, 59, 59, 999)).cards).toEqual(morning.cards);
  });

  it('is pinned: words met and words killed during the day do not change today\'s set', () => {
    const handle = setup();
    const ids = kanjiIds(handle, 80);
    introduce(handle, ids.slice(0, 40), at(8, 20));
    const before = computeDaily(handle, at(9, 9));
    // A morning of play: forty more words met, and every word of the set killed.
    introduce(handle, ids.slice(40), at(9, 10));
    for (const { id } of before.cards) kill(handle, id, at(9, 10));
    const after = computeDaily(handle, at(9, 18));
    expect(after.cards).toEqual(before.cards);
    expect(after.eligible).toBe(40);
    // Tomorrow they count: the pool is larger and the kills are history.
    const tomorrow = computeDaily(handle, at(10, 9));
    expect(tomorrow.eligible).toBe(80);
    for (const card of tomorrow.cards) {
      expect(card.owned).toBe(before.cards.some((c) => c.id === card.id));
    }
  });

  it('turns over at local midnight: 23:59:59.999 is one day and 00:00 the next', () => {
    const handle = setup();
    introduce(handle, kanjiIds(handle, 60), at(7, 12));
    const lastMoment = computeDaily(handle, at(9, 23, 59, 59, 999));
    const firstMoment = computeDaily(handle, at(10, 0));
    expect(lastMoment.date).toBe('2026-12-09');
    expect(firstMoment.date).toBe('2026-12-10');
    expect(firstMoment.pool).toBe('daily:2026-12-10');
    expect(firstMoment.seed).not.toBe(lastMoment.seed);
    expect(firstMoment.cards).not.toEqual(lastMoment.cards);
  });

  it('a word met in the last millisecond of yesterday is eligible; one met at midnight is not', () => {
    const handle = setup();
    const ids = kanjiIds(handle, DAILY.wordCount);
    introduce(handle, ids.slice(0, -1), at(8, 12));
    introduce(handle, ids.slice(-1), at(9, 0));
    expect(computeDaily(handle, NOON)).toMatchObject({ available: false, eligible: DAILY.wordCount - 1 });
    handle.sqlite.prepare('UPDATE introductions SET introduced_at = ? WHERE card_id = ?')
      .run(at(8, 23, 59, 59, 999), ids[ids.length - 1]);
    expect(computeDaily(handle, NOON)).toMatchObject({ available: true, eligible: DAILY.wordCount });
  });

  it('marks a word owned when it was killed before today, in either mode', () => {
    const handle = setup();
    introduce(handle, kanjiIds(handle, DAILY.wordCount), at(8, 12));
    const [first, second] = computeDaily(handle, NOON).cards;
    kill(handle, first.id, at(8, 13));
    kill(handle, second.id, at(9, 11)); // today: not yet
    const cards = computeDaily(handle, NOON).cards;
    expect(cards.find((c) => c.id === first.id)?.owned).toBe(true);
    expect(cards.filter((c) => c.owned)).toHaveLength(1);
  });
});

describe('computeDaily: availability', () => {
  it('is unavailable with no cards on an empty database, and says how many are needed', () => {
    expect(computeDaily(setup(), NOON)).toMatchObject({
      available: false, eligible: 0, wordCount: DAILY.wordCount, cards: [], tries: 0, best: null, completed: false,
    });
  });

  it('needs the full set: one short is unavailable, exactly enough is the whole eligible list', () => {
    const handle = setup();
    const ids = kanjiIds(handle, DAILY.wordCount);
    introduce(handle, ids.slice(0, -1), at(8, 12));
    expect(computeDaily(handle, NOON)).toMatchObject({ available: false, cards: [], eligible: DAILY.wordCount - 1 });
    introduce(handle, ids.slice(-1), at(8, 12));
    const daily = computeDaily(handle, NOON);
    expect(daily.available).toBe(true);
    expect(daily.cards.map((c) => c.id).sort()).toEqual([...ids].sort());
  });

  it('does not count kana-only words or custom-list words', () => {
    const handle = setup();
    const kanaOnly = cardIds(handle, 'kanji IS NULL', 30);
    expect(kanaOnly.length).toBeGreaterThan(0);
    handle.sqlite
      .prepare(
        `INSERT INTO cards (id, kanji, kana, gloss, pos, jlpt, tier, source, list_version)
         VALUES ('custom-1', '字', '["じ"]', 'letter', 'n', NULL, NULL, 'custom', 'custom')`,
      )
      .run();
    introduce(handle, [...kanaOnly, 'custom-1', 'no-such-card'], at(8, 12));
    introduce(handle, kanjiIds(handle, DAILY.wordCount - 1), at(8, 12));
    expect(computeDaily(handle, NOON)).toMatchObject({ available: false, eligible: DAILY.wordCount - 1 });
  });
});

describe("computeDaily: today's tries", () => {
  it('counts finished tries of today\'s pool and takes the best of them', () => {
    const handle = setup();
    expect(computeDaily(handle, NOON)).toMatchObject({ tries: 0, best: null, completed: false });
    finishedRun(handle, { score: 400 });
    finishedRun(handle, { score: 900 });
    finishedRun(handle, { score: 650 });
    expect(computeDaily(handle, NOON)).toMatchObject({ tries: 3, best: 900, completed: false });
  });

  it('a run left before its end is not a try', () => {
    const handle = setup();
    finishedRun(handle, { score: null, wavesCleared: null });
    expect(computeDaily(handle, NOON)).toMatchObject({ tries: 0, best: null });
  });

  it('is completed once a try has cleared every wave, and stays so after a worse one', () => {
    const handle = setup();
    finishedRun(handle, { score: 300, wavesCleared: DAILY.waves - 1 });
    expect(computeDaily(handle, NOON).completed).toBe(false);
    finishedRun(handle, { score: 2000, wavesCleared: DAILY.waves });
    finishedRun(handle, { score: 100, wavesCleared: 0 });
    expect(computeDaily(handle, NOON)).toMatchObject({ tries: 3, best: 2000, completed: true });
  });

  it("leaves out another day's tries, normal runs, and runs in another mode or at another pace", () => {
    const handle = setup();
    finishedRun(handle, { score: 500 });
    finishedRun(handle, { pool: 'daily:2026-12-08', score: 9000, wavesCleared: DAILY.waves });
    finishedRun(handle, { pool: 'n5', score: 8000 });
    finishedRun(handle, { pool: 'revenge', score: 7000 });
    finishedRun(handle, { mode: MODE === 'reading' ? 'recall' : 'reading', score: 6000 });
    finishedRun(handle, { paceWaveOffset: 4, score: 5000 });
    expect(computeDaily(handle, NOON)).toMatchObject({ tries: 1, best: 500, completed: false });
    // Yesterday's are yesterday's, and tomorrow starts clean.
    expect(computeDaily(handle, at(10, 9))).toMatchObject({ tries: 0, best: null, completed: false });
  });
});

describe('GET /api/daily', () => {
  it('answers with the schema\'s shape and names the database', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const response = await buildApp(t.handle).request('/api/daily');
    expect(response.status).toBe(200);
    expect(response.headers.get(DATABASE_ID_HEADER)).toBe(t.handle.databaseId);
    const daily = dailySchema.parse(await response.json());
    expect(daily).toMatchObject({ available: false, cards: [], tries: 0, best: null });
    expect(daily.pool).toBe(`daily:${daily.date}`);
    expect(daily.mode).toBe(dailyMode(daily.date));
  });

  it('takes no parameters: a date or a mode in the query changes nothing', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const plain = await (await app.request('/api/daily')).json();
    const asked = await (await app.request('/api/daily?date=1999-01-01&mode=recall&pool=n5')).json();
    expect(asked).toEqual(plain);
  });

  it('is GET only', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const response = await buildApp(t.handle).request('/api/daily', { method: 'POST', body: '{}' });
    expect(response.status).toBe(404);
  });
});

describe('a daily try through the run routes', () => {
  const json = (body: unknown, method = 'POST') =>
    ({ method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

  it('is recorded under the day\'s pool, is counted by /api/daily, and leaves every normal best alone', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const app = buildApp(t.handle);
    const today = dailySchema.parse(await (await app.request('/api/daily')).json());
    const startedAt = Math.max(Date.now(), RUNS.bestScoreSinceMs);
    const finalize = { endedAt: startedAt + 1, wavesCleared: DAILY.waves, durationMs: 1, pausedMs: 0, maxCombo: 1, accuracy: 1 };

    const normalId = randomUUID();
    await app.request('/api/runs', json({ id: normalId, startedAt, mode: today.mode, pool: 'n5', appVersion: '1', listVersion: 'v1' }));
    await app.request(`/api/runs/${normalId}`, json({ ...finalize, score: 700 }, 'PATCH'));

    const dailyId = randomUUID();
    const created = await app.request('/api/runs', json({ id: dailyId, startedAt, mode: today.mode, pool: today.pool, appVersion: '1', listVersion: 'v1' }));
    expect(created.status).toBe(201);
    await app.request(`/api/runs/${dailyId}`, json({ ...finalize, score: 99_999 }, 'PATCH'));

    const best = async (pool: string) =>
      (await app.request(`/api/runs/best?mode=${today.mode}&pool=${encodeURIComponent(pool)}`)).json();
    expect(await best('n5')).toEqual({ best: 700 });
    expect(await best('mixed')).toEqual({ best: null });
    expect(await best('revenge')).toEqual({ best: null });

    const after = dailySchema.parse(await (await app.request('/api/daily')).json());
    expect(after).toMatchObject({ tries: 1, best: 99_999, completed: true });
  });
});
