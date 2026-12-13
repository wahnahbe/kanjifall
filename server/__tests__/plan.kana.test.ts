import { afterEach, describe, expect, it } from 'vitest';
import { groupByCard, isKanaSolid } from '../cardScoring';
import { attempts } from '../db/schema';
import { isKnownPool, computeRunPlan } from '../plan';
import { PLAN } from '../planConfig';
import { makeTestDb } from '../testDb';

/** Kana phase 1 design §3 and §4: a kana pool's plan, and a kana's solid. */

const NOW = new Date(2026, 11, 12, 12, 0, 0).getTime();
const HOUR = 3_600_000;
const ROW_A = ['kana-h-a', 'kana-h-i', 'kana-h-u', 'kana-h-e', 'kana-h-o'];
const ROW_KA = ['kana-h-ka', 'kana-h-ki', 'kana-h-ku', 'kana-h-ke', 'kana-h-ko'];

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
  const attempt = (cardId: string, outcome: 'kill' | 'miss', msOnWord: number | null) => {
    clock += 60_000;
    t.handle.sqlite
      .prepare(
        `INSERT INTO attempts (run_id, card_id, mode, outcome, ms_to_first_key, ms_to_kill, ms_on_word,
           backspace_count, hint_shown, was_targeted, airborne_count, speed_level, created_at)
         VALUES ('run-1', ?, 'kana', ?, 100, ?, ?, 0, 0, 1, 1, 1, ?)`,
      )
      .run(cardId, outcome, outcome === 'kill' ? 2_000 : null, outcome === 'kill' ? msOnWord : null, clock);
  };
  const introduce = (cardId: string) =>
    t.handle.sqlite
      .prepare(`INSERT OR IGNORE INTO introductions (card_id, run_id, introduced_at) VALUES (?, 'run-1', ?)`)
      .run(cardId, NOW - 20 * HOUR);
  const clears = (cardId: string, ...msOnWord: (number | null)[]) => {
    for (const ms of msOnWord) attempt(cardId, 'kill', ms);
  };
  const solidOf = (cardId: string): boolean => {
    const rows = t.handle.db.select().from(attempts).all().filter((a) => a.cardId === cardId);
    const group = groupByCard(rows).get(cardId);
    return group !== undefined && isKanaSolid(group);
  };
  const setGoal = (goal: number) =>
    t.handle.sqlite.prepare('UPDATE profile SET daily_word_goal = ? WHERE id = 1').run(goal);
  return { t, attempt, introduce, clears, solidOf, setGoal };
}

describe('isKanaSolid (R17)', () => {
  it('is solid when accurate and each of the last three clears is fast', () => {
    const { clears, solidOf } = setup();
    clears('kana-h-a', 900, 1_100, 1_499);
    expect(solidOf('kana-h-a')).toBe(true);
  });

  it('is not solid with three clears at 1.6 s and none missed (the PRD example)', () => {
    const { clears, solidOf } = setup();
    clears('kana-h-a', 1_600, 1_600, 1_600);
    expect(solidOf('kana-h-a')).toBe(false);
  });

  it('is not solid on two fast clears, however fast', () => {
    const { clears, solidOf } = setup();
    clears('kana-h-a', 400, 400);
    expect(solidOf('kana-h-a')).toBe(false);
  });

  it('reads only the last three clears: an old slow clear does not count against it', () => {
    const { clears, solidOf } = setup();
    clears('kana-h-a', 4_000, 900, 900, 900);
    expect(solidOf('kana-h-a')).toBe(true);
  });

  it('is lost to a later slow clear', () => {
    const { clears, solidOf } = setup();
    clears('kana-h-a', 900, 900, 900);
    expect(solidOf('kana-h-a')).toBe(true);
    clears('kana-h-a', 2_500);
    expect(solidOf('kana-h-a')).toBe(false);
  });

  it('is lost to misses through the accuracy rule, fast clears or not', () => {
    const { clears, attempt, solidOf } = setup();
    clears('kana-h-a', 900, 900, 900);
    attempt('kana-h-a', 'miss', null);
    attempt('kana-h-a', 'miss', null);
    expect(solidOf('kana-h-a')).toBe(false);
  });

  it('counts a clear with no time on it as slow', () => {
    const { clears, solidOf } = setup();
    clears('kana-h-a', 900, null, 900);
    expect(solidOf('kana-h-a')).toBe(false);
  });

  it('keeps its numbers in the plan config', () => {
    expect(PLAN.kanaSolidMs).toBe(1_500);
    expect(PLAN.kanaSolidClears).toBe(3);
  });
});

describe('the hiragana plan', () => {
  it('knows the kana pools', () => {
    expect(isKnownPool('hiragana')).toBe(true);
    expect(isKnownPool('katakana')).toBe(true);
    expect(isKnownPool('kana')).toBe(false);
  });

  it('starts a new database on the あ row, in the table order', () => {
    const { t } = setup();
    const plan = computeRunPlan(t.handle, 'hiragana', NOW, 'kana');
    expect(plan.newCardIds).toEqual(ROW_A);
    expect(plan.seenCards).toEqual([]);
    expect(plan.tiers).toEqual([
      { level: 'hiragana', index: 1, totalTiers: 21, size: 5, solid: 0, amnestied: 0, unreachable: 0 },
    ]);
  });

  it('opens the か row when four of the five are solid', () => {
    const { t, clears, introduce } = setup();
    for (const id of ROW_A) introduce(id);
    for (const id of ROW_A.slice(0, 4)) clears(id, 900, 900, 900);
    const plan = computeRunPlan(t.handle, 'hiragana', NOW, 'kana');
    expect(plan.tiers[0]).toMatchObject({ level: 'hiragana', index: 2, size: 5, solid: 0 });
    expect(plan.newCardIds).toEqual(ROW_KA);
    expect(plan.seenCards.map((s) => s.id).sort()).toEqual([...ROW_A].sort());
  });

  it('keeps the あ row when four are accurate but slow', () => {
    const { t, clears, introduce } = setup();
    for (const id of ROW_A) introduce(id);
    for (const id of ROW_A.slice(0, 4)) clears(id, 1_600, 1_600, 1_600);
    const plan = computeRunPlan(t.handle, 'hiragana', NOW, 'kana');
    expect(plan.tiers[0]).toMatchObject({ index: 1, solid: 0 });
    expect(plan.newCardIds).toEqual([]);
  });

  it('lets an amnestied kana out of the row without counting it solid', () => {
    const { t, clears, attempt, introduce } = setup();
    for (const id of ROW_A) introduce(id);
    for (const id of ROW_A.slice(0, 3)) clears(id, 900, 900, 900);
    for (let i = 0; i < PLAN.amnestyMinEncounters; i++) attempt('kana-h-o', 'miss', null);
    // Three of the four left are solid: 3/4 is under 0.8, so the row holds.
    let plan = computeRunPlan(t.handle, 'hiragana', NOW, 'kana');
    expect(plan.tiers[0]).toMatchObject({ index: 1, solid: 3, amnestied: 1 });
    clears('kana-h-e', 900, 900, 900);
    plan = computeRunPlan(t.handle, 'hiragana', NOW, 'kana');
    expect(plan.tiers[0]).toMatchObject({ index: 2 });
  });

  it('spends the shared daily budget', () => {
    const { t, introduce, setGoal } = setup();
    setGoal(8);
    t.handle.sqlite
      .prepare(`INSERT INTO introductions (card_id, run_id, introduced_at) VALUES ('kana-h-a', 'run-1', ?)`)
      .run(NOW - HOUR);
    introduce('kana-h-i');
    // One introduced today (あ; い was yesterday): 8 - 1 = 7, capped per run.
    expect(computeRunPlan(t.handle, 'hiragana', NOW, 'kana').runBudget).toBe(Math.min(7, PLAN.perRunNewCap));
    // The same budget a word pool sees.
    expect(computeRunPlan(t.handle, 'n5', NOW, 'reading').runBudget).toBe(Math.min(7, PLAN.perRunNewCap));
  });

  it('leaves the JLPT pools without a kana', () => {
    const { t } = setup();
    const plan = computeRunPlan(t.handle, 'mixed', NOW, 'recall');
    expect(plan.newCardIds.some((id) => id.startsWith('kana-'))).toBe(false);
  });
});
