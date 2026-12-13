import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp } from '../app';
import { groupByCard, isKnowledgeEvidence } from '../cardScoring';
import { attempts, runs, wrongSubmits } from '../db/schema';
import { computeOwed } from '../owed';
import { computePatterns } from '../patterns';
import { computeRunPlan } from '../plan';
import { PLAN } from '../planConfig';
import { computeOverview, computeWordStats } from '../stats';
import { makeTestDb } from '../testDb';
import { computeToday } from '../today';
import { runPlanSchema, type AttemptEvent } from '../../src/shared/api';

/**
 * Kanji mode on the server: the mode is accepted wherever a run names its
 * mode, and each place that reads attempts either counts kanji-mode attempts
 * or leaves them out, on purpose. One test per decision.
 */

const NOW = new Date(2026, 7, 1, 12, 0, 0).getTime(); // local noon
const MIN = 60_000;

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

type Mode = 'reading' | 'recall' | 'kanji';

function setup() {
  const t = makeTestDb();
  cleanup = t.cleanup;
  const { handle } = t;
  const tier1 = (handle.sqlite
    .prepare(`SELECT id FROM cards WHERE source = 'jlpt' AND jlpt = 5 AND tier = 1 ORDER BY id`)
    .all() as { id: string }[]).map((r) => r.id);
  const run = (id: string, mode: Mode): void => {
    handle.db.insert(runs).values({
      id, startedAt: NOW - 60 * MIN, mode, pool: 'n5', appVersion: 'test', listVersion: 'test',
    }).run();
  };
  run('run-reading', 'reading');
  run('run-kanji', 'kanji');
  let tick = 0;
  /** One attempt, a minute after the last one made here unless `at` is given. */
  const attempt = (cardId: string, mode: Mode, outcome: 'kill' | 'miss' = 'kill', at?: number): void => {
    tick += 1;
    handle.db.insert(attempts).values({
      runId: mode === 'kanji' ? 'run-kanji' : 'run-reading', cardId, mode, outcome,
      msToFirstKey: 100, msToKill: outcome === 'kill' ? 400 : null, backspaceCount: 0, hintShown: false,
      wasTargeted: true, airborneCount: 1, speedLevel: 1, createdAt: at ?? NOW - 50 * MIN + tick * 1000,
    }).run();
  };
  const introduce = (cardId: string): void => {
    handle.sqlite
      .prepare(`INSERT OR IGNORE INTO introductions (card_id, run_id, introduced_at) VALUES (?, 'run-reading', ?)`)
      .run(cardId, NOW - 55 * MIN);
  };
  return { handle, tier1, attempt, introduce };
}

const json = (body: unknown, method = 'POST') => ({
  method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
});

describe('the server accepts kanji as a mode', () => {
  const attemptBody = (overrides: Partial<AttemptEvent>): AttemptEvent => ({
    cardId: 'x', mode: 'kanji', outcome: 'kill', msToFirstKey: 120, msToKill: 900, backspaceCount: 0,
    hintShown: false, wasTargeted: true, comeback: false, lapse: false, airborneCount: 1, speedLevel: 1,
    createdAt: Date.now(), ...overrides,
  });

  it('a kanji run is created, its attempts are stored with their mode, and it has its own best', async () => {
    const { handle, tier1 } = setup();
    const app = buildApp(handle);
    const id = randomUUID();
    const created = await app.request('/api/runs', json({
      id, startedAt: Date.now(), mode: 'kanji', pool: 'n5', appVersion: '1.0.0', listVersion: 'v1',
    }));
    expect(created.status).toBe(201);
    expect(handle.db.select().from(runs).where(eq(runs.id, id)).get()?.mode).toBe('kanji');

    const events = await app.request(`/api/runs/${id}/events`, json({
      batchId: randomUUID(),
      attempts: [attemptBody({ cardId: tier1[0] }), attemptBody({ cardId: tier1[1], outcome: 'miss', msToKill: null })],
      wrongSubmits: [],
    }));
    expect(events.status).toBe(201);
    const stored = handle.db.select().from(attempts).where(eq(attempts.runId, id)).all();
    expect(stored.map((a) => [a.cardId, a.mode, a.outcome])).toEqual([
      [tier1[0], 'kanji', 'kill'], [tier1[1], 'kanji', 'miss'],
    ]);

    await app.request(`/api/runs/${id}`, json({
      endedAt: Date.now(), score: 1234, wavesCleared: 2, durationMs: 1000, pausedMs: 0, maxCombo: 3, accuracy: 0.5,
    }, 'PATCH'));
    const best = async (mode: string) =>
      (await (await app.request(`/api/runs/best?pool=n5&mode=${mode}`)).json()) as { best: number | null };
    expect((await best('kanji')).best).toBe(1234);
    expect((await best('reading')).best).toBeNull(); // per mode
  });

  it('still refuses a mode that is not one', async () => {
    const { handle } = setup();
    const app = buildApp(handle);
    const res = await app.request('/api/runs', json({
      id: randomUUID(), startedAt: Date.now(), mode: 'kanjis', pool: 'n5', appVersion: '1.0.0', listVersion: 'v1',
    }));
    expect(res.status).toBe(400);
    expect((await app.request('/api/plan?pool=n5&mode=kanjis')).status).toBe(400);
  });

  it('GET /api/plan?mode=kanji: the seen cards, and nothing to introduce whatever the budget', async () => {
    const { handle, tier1, introduce } = setup();
    introduce(tier1[0]);
    introduce(tier1[1]);
    const app = buildApp(handle);
    const reading = runPlanSchema.parse(await (await app.request('/api/plan?pool=n5&mode=reading')).json());
    expect(reading.newCardIds.length).toBeGreaterThan(0);
    expect(reading.runBudget).toBeGreaterThan(0);

    const res = await app.request('/api/plan?pool=n5&mode=kanji');
    expect(res.status).toBe(200);
    const plan = runPlanSchema.parse(await res.json());
    expect(plan.newCardIds).toEqual([]);
    expect(plan.runBudget).toBe(0);
    expect(plan.seenCards.map((s) => s.id).sort()).toEqual([tier1[0], tier1[1]].sort());
    // The tiers are the pooled view's: no card is out of this mode's reach.
    const pooled = runPlanSchema.parse(await (await app.request('/api/plan?pool=n5')).json());
    expect(plan.tiers).toEqual(pooled.tiers);
    expect(plan.seenCards).toEqual(pooled.seenCards);
  });

  it('a list pool’s kanji plan introduces nothing either', () => {
    const { handle, tier1, introduce } = setup();
    handle.sqlite.prepare(`INSERT INTO lists (id, name, created_at, updated_at) VALUES (1, 'l', ?, ?)`).run(NOW, NOW);
    tier1.slice(0, 3).forEach((id, i) => {
      handle.sqlite.prepare(`INSERT INTO list_cards (list_id, card_id, position) VALUES (1, ?, ?)`).run(id, i);
    });
    introduce(tier1[0]);
    expect(computeRunPlan(handle, 'list:1', NOW, 'recall').newCardIds).toHaveLength(2);
    const plan = computeRunPlan(handle, 'list:1', NOW, 'kanji');
    expect(plan).toMatchObject({ newCardIds: [], runBudget: 0, seenCards: [{ id: tier1[0] }] });
  });

  it('GET /api/stats/owed refuses kanji: what is owed there is a kanji, which attempts do not name', async () => {
    const { handle } = setup();
    const res = await buildApp(handle).request('/api/stats/owed?mode=kanji');
    expect(res.status).toBe(400);
  });
});

describe('kanji-mode attempts are not evidence of knowing a card', () => {
  it('isKnowledgeEvidence: reading and recall are, kanji is not', () => {
    expect(isKnowledgeEvidence({ mode: 'reading', cardId: 'n5-001' })).toBe(true);
    expect(isKnowledgeEvidence({ mode: 'recall', cardId: 'n5-001' })).toBe(true);
    expect(isKnowledgeEvidence({ mode: 'kanji', cardId: 'n5-001' })).toBe(false);
  });

  it("isKnowledgeEvidence: kana mode is for a kana's own card, not a word's (kana phase 2 design §3.3)", () => {
    expect(isKnowledgeEvidence({ mode: 'kana', cardId: 'kana-h-a' })).toBe(true);
    expect(isKnowledgeEvidence({ mode: 'kana', cardId: 'kana-k-ka' })).toBe(true);
    expect(isKnowledgeEvidence({ mode: 'kana', cardId: 'n5-001' })).toBe(false);
  });

  it('groupByCard leaves them out of every bucket, and a kanji-only card has no group', () => {
    const { handle, tier1, attempt } = setup();
    attempt(tier1[0], 'reading');
    attempt(tier1[0], 'kanji');
    attempt(tier1[1], 'kanji');
    const grouped = groupByCard(handle.db.select().from(attempts).all());
    expect(grouped.get(tier1[0])).toMatchObject({ all: [{ mode: 'reading' }], reading: [{ mode: 'reading' }], recall: [] });
    expect(grouped.get(tier1[0])!.all).toHaveLength(1);
    expect(grouped.has(tier1[1])).toBe(false);
  });

  it('they never mark a card learned, for Reading, Recall or the level it belongs to', () => {
    const { handle, tier1, attempt } = setup();
    // Five clean kanji-mode kills: in reading mode this passes the learned gate.
    for (let i = 0; i < 5; i++) attempt(tier1[0], 'kanji');
    for (let i = 0; i < 5; i++) attempt(tier1[1], 'reading');
    const overview = computeOverview(handle, NOW);
    expect(overview.learned).toEqual({ reading: 1, recall: 0, listening: 0 });
    const n5 = overview.levels.find((l) => l.level === 5)!;
    // The level estimate is built on these two: a kanji-only card is neither
    // encountered (coverage) nor learned (mastery).
    expect(n5.encountered).toBe(1);
    expect(n5.learned).toBe(1);
    // Nor do they feed the pace ledger of words learned.
    expect(overview.pace.learnRatePerDay).toBeCloseTo(1 / 14);
  });

  it('they do not move the JLPT level estimate', () => {
    const { handle, attempt } = setup();
    const n5 = (handle.sqlite.prepare(`SELECT id FROM cards WHERE source = 'jlpt' AND jlpt = 5`).all() as { id: string }[])
      .map((r) => r.id);
    // Enough clean kills on enough of N5 to pass coverage and mastery, were
    // they reading-mode kills.
    const insert = handle.sqlite.prepare(
      `INSERT INTO attempts (run_id, card_id, mode, outcome, ms_to_first_key, ms_to_kill,
         backspace_count, hint_shown, was_targeted, airborne_count, speed_level, created_at)
       VALUES (?, ?, ?, 'kill', 100, 400, 0, 0, 1, 1, 1, ?)`,
    );
    const fill = handle.sqlite.transaction((mode: Mode) => {
      for (const id of n5.slice(0, Math.ceil(n5.length * 0.7))) {
        for (let i = 0; i < 3; i++) insert.run(mode === 'kanji' ? 'run-kanji' : 'run-reading', id, mode, NOW - 40 * MIN + i);
      }
    });
    fill('kanji');
    expect(computeOverview(handle, NOW).estimatedLevel).toBeNull();
    fill('reading'); // the same play in Reading does pass: the fixture is a real one
    expect(computeOverview(handle, NOW).estimatedLevel).toBe(5);
    attempt(n5[0], 'kanji', 'miss');
    expect(computeOverview(handle, NOW).estimatedLevel).toBe(5);
  });

  it('they do not appear in the word table or make a leech', () => {
    const { handle, tier1, attempt } = setup();
    for (let i = 0; i < 6; i++) attempt(tier1[0], 'kanji', 'miss'); // six landings: a leech, were they reading misses
    attempt(tier1[1], 'reading');
    attempt(tier1[1], 'kanji', 'miss');
    expect(computeOverview(handle, NOW).leeches).toEqual([]);
    const words = computeWordStats(handle, NOW);
    expect(words.map((w) => w.cardId)).toEqual([tier1[1]]);
    expect(words[0]).toMatchObject({ encounters: 1, reading: { encounters: 1, accuracy: 1 }, recall: { encounters: 0 } });
  });

  it('the tier gate: kanji kills make no card solid, and kanji attempts amnesty none', () => {
    const { handle, tier1, attempt } = setup();
    const before = computeRunPlan(handle, 'n5', NOW).tiers[0];
    for (let i = 0; i < 5; i++) attempt(tier1[0], 'kanji');
    for (let i = 0; i < PLAN.amnestyMinEncounters; i++) attempt(tier1[1], 'kanji', 'miss');
    const after = computeRunPlan(handle, 'n5', NOW).tiers[0];
    expect(after).toEqual(before);
    expect(after).toMatchObject({ index: 1, solid: 0, amnestied: 0 });
    // The same attempts in reading mode do both: the fixture is a real one.
    for (let i = 0; i < 5; i++) attempt(tier1[2], 'reading');
    for (let i = 0; i < PLAN.amnestyMinEncounters; i++) attempt(tier1[3], 'reading', 'miss');
    expect(computeRunPlan(handle, 'n5', NOW).tiers[0]).toMatchObject({ solid: 1, amnestied: 1 });
  });

  it('a seen card’s review weight and its owned light are unmoved by kanji play', () => {
    const { handle, tier1, attempt, introduce } = setup();
    introduce(tier1[0]);
    introduce(tier1[1]);
    attempt(tier1[1], 'reading', 'miss');
    const seen = () => new Map(computeRunPlan(handle, 'n5', NOW, 'reading').seenCards.map((s) => [s.id, s]));
    const before = seen();
    attempt(tier1[0], 'kanji'); // a kill: would own the card and drop its weight
    attempt(tier1[1], 'kanji'); // a kill after a reading miss: would own it and lift its strength
    const after = seen();
    expect(after.get(tier1[0])).toEqual(before.get(tier1[0]));
    expect(after.get(tier1[0])).toMatchObject({ owned: false });
    expect(after.get(tier1[1])).toEqual(before.get(tier1[1]));
    expect(after.get(tier1[1])).toMatchObject({ owned: false });
    attempt(tier1[0], 'reading');
    expect(seen().get(tier1[0])).toMatchObject({ owned: true });
  });

  it('a kanji kill is not a word "cleared since" it was forgotten', () => {
    const { handle, tier1, attempt } = setup();
    handle.db.insert(attempts).values({
      runId: 'run-reading', cardId: tier1[0], mode: 'reading', outcome: 'miss', msToFirstKey: null, msToKill: null,
      backspaceCount: 0, hintShown: false, wasTargeted: false, airborneCount: 1, speedLevel: 1, lapse: true,
      createdAt: NOW - 45 * MIN,
    }).run();
    attempt(tier1[0], 'kanji', 'kill', NOW - 40 * MIN);
    const lapses = () => computeOverview(handle, NOW).lapses;
    expect(lapses()).toMatchObject({ forgot: 1, forgotten: [{ cardId: tier1[0], clearedSince: 0 }] });
    attempt(tier1[0], 'reading', 'kill', NOW - 35 * MIN);
    expect(lapses().forgotten[0].clearedSince).toBe(1);
  });

  it('retention leaves them out, as attempts and as the last time a word was seen', () => {
    const { handle, tier1, attempt } = setup();
    const total = () => computePatterns(handle, NOW).retention.reduce((n, b) => n + b.attempts, 0);
    const firstBucket = () => computePatterns(handle, NOW).retention[0].attempts;
    attempt(tier1[0], 'reading', 'kill', NOW - 5 * 3_600_000);
    attempt(tier1[0], 'kanji', 'kill', NOW - 2 * MIN); // not counted itself…
    expect(total()).toBe(0);
    attempt(tier1[0], 'reading', 'kill', NOW - MIN); // …and not the "last seen" of this one
    expect(total()).toBe(1);
    expect(firstBucket()).toBe(0); // the gap is five hours, not one minute
  });
});

describe('kanji-mode attempts still count as play', () => {
  it('the trend, the streak and "played today" count a day of kanji mode', () => {
    const { handle, tier1, attempt } = setup();
    attempt(tier1[0], 'kanji', 'kill', NOW - 10 * MIN);
    attempt(tier1[1], 'kanji', 'miss', NOW - 9 * MIN);
    const overview = computeOverview(handle, NOW);
    const today = overview.trend[overview.trend.length - 1];
    expect(today).toMatchObject({ words: 2, accuracy: 0.5 });
    expect(overview.streakDates).toHaveLength(1);
    expect(computeToday(handle, NOW)).toMatchObject({ playedToday: true, streakDays: 1 });
  });

  it('the patterns by minute and by hour count them, and kanji weakness stays reading-only', () => {
    const { handle, attempt } = setup();
    const hito = (handle.sqlite.prepare(`SELECT id FROM cards WHERE kanji = '人'`).get() as { id: string }).id;
    for (let i = 0; i < 6; i++) attempt(hito, 'kanji', 'miss', NOW - 20 * MIN + i * 1000);
    const patterns = computePatterns(handle, NOW);
    expect(patterns.attempts).toBe(6);
    expect(patterns.minutes.reduce((n, b) => n + b.attempts, 0)).toBe(6);
    expect(patterns.hours.reduce((n, b) => n + b.attempts, 0)).toBe(6);
    expect(patterns.kanji).toEqual({ ranked: 0, rows: [] });
  });

  it('a kanji run’s wrong answers are left out of the wrong-answer kinds', () => {
    const { handle, tier1 } = setup();
    const wrong = (runId: string): void => {
      handle.db.insert(wrongSubmits).values({
        runId, submittedKana: 'ねこ', airborneCardIds: [tier1[0]], matchedOtherCardId: null, createdAt: NOW - 5 * MIN,
      }).run();
    };
    wrong('run-kanji');
    wrong('run-kanji');
    expect(computePatterns(handle, NOW).wrong.total).toBe(0);
    wrong('run-reading');
    expect(computePatterns(handle, NOW).wrong).toMatchObject({ total: 1, other: 1 });
  });
});

describe('what is owed', () => {
  it('a kanji-mode landing is not a word owed in Reading or Recall', () => {
    const { handle, tier1, attempt } = setup();
    attempt(tier1[0], 'kanji', 'miss', NOW - 10 * MIN);
    expect(computeOwed(handle, 'reading', NOW)).toEqual([]);
    expect(computeOwed(handle, 'recall', NOW)).toEqual([]);
  });

  it('and a kanji-mode kill does not settle a word owed in Reading', () => {
    const { handle, tier1, attempt } = setup();
    attempt(tier1[0], 'reading', 'miss', NOW - 10 * MIN);
    attempt(tier1[0], 'kanji', 'kill', NOW - 9 * MIN);
    expect(computeOwed(handle, 'reading', NOW).map((o) => o.cardId)).toEqual([tier1[0]]);
  });
});
