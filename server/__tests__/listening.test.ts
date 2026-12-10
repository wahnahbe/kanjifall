import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import { owedSchema, runPlanSchema, statsOverviewSchema } from '../../src/shared/api';
import { buildApp } from '../app';
import type { DbHandle } from '../db/connect';
import { attempts, cards, runs } from '../db/schema';
import { computeOwed } from '../owed';
import { computeRunPlan } from '../plan';
import { computeOverview, computeWordStats } from '../stats';
import { makeTestDb } from '../testDb';

/** Listening is a mode like the other two wherever the server keeps things
 *  per mode. These are the places that had to learn its name. */

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

const NOW = Date.parse('2026-12-09T12:00:00Z');
const ago = (minutes: number): number => NOW - minutes * 60_000;

function setup(): DbHandle {
  const t = makeTestDb();
  cleanup = t.cleanup;
  t.handle.db.insert(runs).values({
    id: 'run', startedAt: ago(600), mode: 'listening', pool: 'n5', appVersion: '1', listVersion: 'v1',
  }).run();
  return t.handle;
}

function attempt(
  handle: DbHandle, cardId: string, mode: 'reading' | 'recall' | 'listening', outcome: 'kill' | 'miss', createdAt: number,
): void {
  handle.db.insert(attempts).values({
    runId: 'run', cardId, mode, outcome, lapse: false,
    msToFirstKey: null, msToKill: outcome === 'kill' ? 1000 : null, backspaceCount: 0, hintShown: false,
    wasTargeted: true, airborneCount: 1, speedLevel: 1, createdAt,
  }).run();
}

/** Two real N5 cards with a kanji, the lowest ids. */
function twoCards(handle: DbHandle): [string, string] {
  const rows = handle.db.select().from(cards)
    .where(and(eq(cards.source, 'jlpt'), eq(cards.jlpt, 5), isNotNull(cards.kanji)))
    .orderBy(asc(cards.id)).limit(2).all();
  return [rows[0].id, rows[1].id];
}

const json = (body: unknown, method = 'POST') => ({
  method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
});

describe('the routes take the mode', () => {
  it('a listening run is created, takes listening attempts, and has a best of its own', async () => {
    const handle = setup();
    const app = buildApp(handle);
    const id = randomUUID();
    const created = await app.request('/api/runs', json({
      id, startedAt: Date.now(), mode: 'listening', pool: 'n5', appVersion: '1.0.0', listVersion: 'v1',
    }));
    expect(created.status).toBeLessThan(300);
    const [cardId] = twoCards(handle);
    const batch = await app.request(`/api/runs/${id}/events`, json({
      batchId: randomUUID(),
      attempts: [{
        cardId, mode: 'listening', outcome: 'kill', msToFirstKey: 100, msToKill: 900, backspaceCount: 0,
        hintShown: false, wasTargeted: true, airborneCount: 1, speedLevel: 1, createdAt: Date.now(),
      }],
      wrongSubmits: [],
    }));
    expect(batch.status).toBeLessThan(300);
    expect(handle.db.select().from(attempts).where(eq(attempts.runId, id)).all().map((a) => a.mode)).toEqual(['listening']);

    const finalized = await app.request(`/api/runs/${id}`, json({
      endedAt: Date.now(), score: 777, wavesCleared: 2, durationMs: 60_000, pausedMs: 0, maxCombo: 3, accuracy: 1,
    }, 'PATCH'));
    expect(finalized.status).toBeLessThan(300);
    const best = async (mode: string) => (await app.request(`/api/runs/best?mode=${mode}&pool=n5`)).json();
    // The best is kept per mode: a listening score is not the one to beat in reading.
    expect(await best('listening')).toEqual({ best: 777 });
    expect(await best('reading')).toEqual({ best: null });
  });

  it('GET /api/plan and GET /api/stats/owed answer for listening', async () => {
    const handle = setup();
    const app = buildApp(handle);
    const plan = await app.request('/api/plan?pool=n5&mode=listening');
    expect(plan.status).toBe(200);
    runPlanSchema.parse(await plan.json());
    const owed = await app.request('/api/stats/owed?mode=listening');
    expect(owed.status).toBe(200);
    expect(owedSchema.parse(await owed.json())).toEqual([]);
  });
});

describe('what is kept per mode', () => {
  it('a word dropped by ear is owed in listening and in no other mode', () => {
    const handle = setup();
    attempt(handle, 'heard', 'listening', 'miss', ago(5));
    attempt(handle, 'read', 'reading', 'miss', ago(4));
    attempt(handle, 'heard', 'reading', 'kill', ago(3)); // reading it does not settle the ear's debt
    expect(computeOwed(handle, 'listening', NOW).map((o) => o.cardId)).toEqual(['heard']);
    expect(computeOwed(handle, 'reading', NOW).map((o) => o.cardId)).toEqual(['read']);
    expect(computeOwed(handle, 'recall', NOW)).toEqual([]);
  });

  it('nothing is unreachable in listening: a kana-only word can be introduced, as in recall', () => {
    const handle = setup();
    const kanaOnly = (plan: { newCardIds: string[] }) => {
      const ids = new Set(plan.newCardIds);
      return handle.db.select().from(cards).all().filter((c) => ids.has(c.id) && c.kanji === null).length;
    };
    const listening = computeRunPlan(handle, 'n5', NOW, 'listening');
    expect(listening.newCardIds).toEqual(computeRunPlan(handle, 'n5', NOW, 'recall').newCardIds);
    expect(kanaOnly(computeRunPlan(handle, 'n5', NOW, 'reading'))).toBe(0);
    expect(listening.tiers.every((t) => t.unreachable === 0)).toBe(true);
  });
});

describe('the stats', () => {
  it('count a word learned by ear on its own, and not toward the level', () => {
    const handle = setup();
    const [byEar, read] = twoCards(handle);
    for (const minutes of [30, 20, 10]) attempt(handle, byEar, 'listening', 'kill', ago(minutes));
    for (const minutes of [29, 19, 9]) attempt(handle, read, 'reading', 'kill', ago(minutes));

    const overview = statsOverviewSchema.parse(computeOverview(handle, NOW));
    expect(overview.learned).toEqual({ reading: 1, recall: 0, listening: 1 });
    // The level row counts both as met and only the one that was read as
    // learned: typing what was just said is not knowing the word.
    const n5 = overview.levels.find((l) => l.level === 5)!;
    expect(n5.encountered).toBe(2);
    expect(n5.learned).toBe(1);
  });

  it('show listening on its own in a word\'s row, and in the word\'s totals', () => {
    const handle = setup();
    const [cardId] = twoCards(handle);
    attempt(handle, cardId, 'listening', 'kill', ago(30));
    attempt(handle, cardId, 'listening', 'miss', ago(20));
    attempt(handle, cardId, 'reading', 'kill', ago(10));
    const [row] = computeWordStats(handle, NOW);
    expect(row.listening).toEqual({ encounters: 2, accuracy: 0.5 });
    expect(row.reading).toEqual({ encounters: 1, accuracy: 1 });
    expect(row.recall.encounters).toBe(0);
    expect(row.encounters).toBe(3);
  });

  it('a listening kill is practice on the card: the planner owns it', () => {
    const handle = setup();
    const [cardId] = twoCards(handle);
    handle.sqlite.prepare('INSERT INTO introductions (card_id, run_id, introduced_at) VALUES (?, ?, ?)').run(cardId, 'run', ago(60));
    attempt(handle, cardId, 'listening', 'kill', ago(30));
    const seen = computeRunPlan(handle, 'n5', NOW, 'reading').seenCards.find((s) => s.id === cardId);
    expect(seen?.owned).toBe(true);
  });
});
