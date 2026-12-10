import { afterEach, describe, expect, it } from 'vitest';
import { owedSchema } from '../../src/shared/api';
import { buildApp } from '../app';
import type { DbHandle } from '../db/connect';
import { attempts, runs } from '../db/schema';
import { computeOwed } from '../owed';
import { STATS } from '../statsConfig';
import { makeTestDb } from '../testDb';

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

const DAY = 86_400_000;
const NOW = new Date(2026, 7, 10, 12, 0, 0).getTime();
/** `minutes` before now. */
const ago = (minutes: number): number => NOW - minutes * 60_000;

function setup(): DbHandle {
  const t = makeTestDb();
  cleanup = t.cleanup;
  t.handle.db.insert(runs).values({
    id: 'run', startedAt: NOW - 30 * DAY, mode: 'reading', pool: 'n5', appVersion: '1', listVersion: 'v1',
  }).run();
  return t.handle;
}

function attempt(
  handle: DbHandle,
  cardId: string,
  outcome: 'kill' | 'miss',
  createdAt: number,
  over: { mode?: 'reading' | 'recall'; lapse?: boolean } = {},
): void {
  handle.db.insert(attempts).values({
    runId: 'run', cardId, mode: over.mode ?? 'reading', outcome, lapse: over.lapse ?? false,
    msToFirstKey: null, msToKill: null, backspaceCount: 0, hintShown: false, wasTargeted: true,
    airborneCount: 1, speedLevel: 1, createdAt,
  }).run();
}

describe('computeOwed', () => {
  it('an empty database owes nothing', () => {
    expect(computeOwed(setup(), 'reading', NOW)).toEqual([]);
  });

  it('a card whose last attempt is a miss is owed, newest drop first', () => {
    const handle = setup();
    attempt(handle, 'old', 'miss', ago(30));
    attempt(handle, 'new', 'miss', ago(5));
    attempt(handle, 'mid', 'miss', ago(10));
    expect(computeOwed(handle, 'reading', NOW)).toEqual([
      { cardId: 'new', drops: 1, forgot: false, lastDroppedAt: ago(5) },
      { cardId: 'mid', drops: 1, forgot: false, lastDroppedAt: ago(10) },
      { cardId: 'old', drops: 1, forgot: false, lastDroppedAt: ago(30) },
    ]);
  });

  it('a kill clears the debt; a miss after it owes again, counted from there', () => {
    const handle = setup();
    attempt(handle, 'settled', 'miss', ago(30));
    attempt(handle, 'settled', 'miss', ago(25));
    attempt(handle, 'settled', 'kill', ago(20));
    attempt(handle, 'again', 'miss', ago(30));
    attempt(handle, 'again', 'kill', ago(20));
    attempt(handle, 'again', 'miss', ago(10));
    expect(computeOwed(handle, 'reading', NOW)).toEqual([
      { cardId: 'again', drops: 1, forgot: false, lastDroppedAt: ago(10) },
    ]);
  });

  it('drops counts every miss since the last kill, and only those', () => {
    const handle = setup();
    attempt(handle, 'a', 'miss', ago(60));
    attempt(handle, 'a', 'kill', ago(50));
    attempt(handle, 'a', 'miss', ago(40));
    attempt(handle, 'a', 'miss', ago(30));
    attempt(handle, 'a', 'miss', ago(20));
    attempt(handle, 'never-killed', 'miss', ago(45));
    attempt(handle, 'never-killed', 'miss', ago(35));
    expect(computeOwed(handle, 'reading', NOW)).toEqual([
      { cardId: 'a', drops: 3, forgot: false, lastDroppedAt: ago(20) },
      { cardId: 'never-killed', drops: 2, forgot: false, lastDroppedAt: ago(35) },
    ]);
  });

  it('forgot is any lapse among the misses still owed, not one from before the last kill', () => {
    const handle = setup();
    // The lapse, then the comeback dropped again (not itself a lapse).
    attempt(handle, 'lapsed', 'miss', ago(30), { lapse: true });
    attempt(handle, 'lapsed', 'miss', ago(20));
    // A lapse that was settled, then a plain miss.
    attempt(handle, 'relearned', 'miss', ago(30), { lapse: true });
    attempt(handle, 'relearned', 'kill', ago(25));
    attempt(handle, 'relearned', 'miss', ago(10));
    attempt(handle, 'lesson', 'miss', ago(5));
    expect(computeOwed(handle, 'reading', NOW)).toEqual([
      { cardId: 'lesson', drops: 1, forgot: false, lastDroppedAt: ago(5) },
      { cardId: 'relearned', drops: 1, forgot: false, lastDroppedAt: ago(10) },
      { cardId: 'lapsed', drops: 2, forgot: true, lastDroppedAt: ago(20) },
    ]);
  });

  it('the modes are separate: a kill in one does not settle a miss in the other', () => {
    const handle = setup();
    attempt(handle, 'a', 'miss', ago(30), { mode: 'reading' });
    attempt(handle, 'a', 'kill', ago(20), { mode: 'recall' });
    attempt(handle, 'b', 'miss', ago(10), { mode: 'recall', lapse: true });
    attempt(handle, 'b', 'miss', ago(5), { mode: 'recall' });
    expect(computeOwed(handle, 'reading', NOW)).toEqual([
      { cardId: 'a', drops: 1, forgot: false, lastDroppedAt: ago(30) },
    ]);
    expect(computeOwed(handle, 'recall', NOW)).toEqual([
      { cardId: 'b', drops: 2, forgot: true, lastDroppedAt: ago(5) },
    ]);
  });

  it('a word last dropped before the window is left out, however many drops it has', () => {
    const handle = setup();
    const edge = NOW - STATS.owedWindowDays * DAY;
    attempt(handle, 'stale', 'miss', edge - 2);
    attempt(handle, 'stale', 'miss', edge - 1);
    attempt(handle, 'on-the-edge', 'miss', edge);
    // An old drop still counts for a word dropped again inside the window.
    attempt(handle, 'both', 'miss', edge - 1);
    attempt(handle, 'both', 'miss', ago(1));
    expect(computeOwed(handle, 'reading', NOW)).toEqual([
      { cardId: 'both', drops: 2, forgot: false, lastDroppedAt: ago(1) },
      { cardId: 'on-the-edge', drops: 1, forgot: false, lastDroppedAt: edge },
    ]);
  });

  it('only the newest drops are returned, up to the limit', () => {
    const handle = setup();
    const total = STATS.owedLimit + 5;
    for (let i = 0; i < total; i++) attempt(handle, `c${i}`, 'miss', ago(total - i));
    const owed = computeOwed(handle, 'reading', NOW);
    expect(owed).toHaveLength(STATS.owedLimit);
    expect(owed[0]?.cardId).toBe(`c${total - 1}`);
    expect(owed.at(-1)?.cardId).toBe('c5');
  });

  it('attempts later than "now" are not yet anything', () => {
    const handle = setup();
    attempt(handle, 'a', 'miss', ago(10));
    attempt(handle, 'a', 'kill', NOW + 1);
    attempt(handle, 'b', 'miss', NOW + 1);
    expect(computeOwed(handle, 'reading', NOW).map((o) => o.cardId)).toEqual(['a']);
  });
});

describe('GET /api/stats/owed', () => {
  it('answers for the mode asked, in the shape the client parses', async () => {
    const handle = setup();
    attempt(handle, 'r', 'miss', Date.now() - 60_000, { lapse: true });
    attempt(handle, 'k', 'miss', Date.now() - 60_000, { mode: 'recall' });
    const app = buildApp(handle);

    const reading = await app.request('/api/stats/owed?mode=reading');
    expect(reading.status).toBe(200);
    const body = owedSchema.parse(await reading.json());
    expect(body.map(({ cardId, drops, forgot }) => ({ cardId, drops, forgot })))
      .toEqual([{ cardId: 'r', drops: 1, forgot: true }]);

    const recall = owedSchema.parse(await (await app.request('/api/stats/owed?mode=recall')).json());
    expect(recall.map((o) => o.cardId)).toEqual(['k']);
  });

  it('refuses a missing or unknown mode', async () => {
    const app = buildApp(setup());
    expect((await app.request('/api/stats/owed')).status).toBe(400);
    expect((await app.request('/api/stats/owed?mode=both')).status).toBe(400);
  });
});
