import { afterEach, describe, expect, it } from 'vitest';
import { computeRunPlan, isKnownPool, KANA_MIX_POOL } from '../plan';
import { makeTestDb } from '../testDb';
import { KANA_CARDS } from '../../src/shared/kana';

/** Kana phase 5 design §2.4 and §3.4: reviews of kana already met. */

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
  t.handle.sqlite.prepare('UPDATE profile SET daily_word_goal = 50 WHERE id = 1').run();
  let clock = NOW - 10 * HOUR;
  let n = 0;
  const run = (mode: string, pool: string): string => {
    n += 1;
    t.handle.sqlite
      .prepare(`INSERT INTO runs (id, started_at, mode, pool, app_version, list_version) VALUES (?, ?, ?, ?, 'test', 'kana-v1')`)
      .run(`run-${n}`, clock, mode, pool);
    return `run-${n}`;
  };
  const attempt = (runId: string, mode: string, cardId: string, outcome: 'kill' | 'miss') => {
    clock += 60_000;
    t.handle.sqlite
      .prepare(
        `INSERT INTO attempts (run_id, card_id, mode, outcome, ms_to_first_key, ms_to_kill, ms_on_word,
           backspace_count, hint_shown, was_targeted, airborne_count, speed_level, created_at)
         VALUES (?, ?, ?, ?, 100, ?, ?, 0, 0, 1, 1, 1, ?)`,
      )
      .run(runId, cardId, mode, outcome, outcome === 'kill' ? 900 : null, outcome === 'kill' ? 900 : null, clock);
  };
  const introduce = (cardId: string) =>
    t.handle.sqlite
      .prepare(`INSERT OR IGNORE INTO introductions (card_id, run_id, introduced_at) VALUES (?, 'run-1', ?)`)
      .run(cardId, NOW - 20 * HOUR);
  return { t, run, attempt, introduce };
}

describe('listening on a kana pool', () => {
  it('reviews the met kana of its script and teaches none', () => {
    const { t, run, introduce, attempt } = setup();
    run('kana', 'hiragana');
    introduce('kana-h-a');
    introduce('kana-h-i');
    introduce('kana-k-a'); // the other script's: not this pool's
    attempt(run('placement:hiragana', 'placement:hiragana'), 'kana', 'kana-h-ka', 'kill'); // placed: met
    const plan = computeRunPlan(t.handle, 'hiragana', NOW, 'listening');
    expect(plan.newCardIds).toEqual([]);
    expect(plan.runBudget).toBe(0);
    expect(plan.seenCards.map((c) => c.id).sort()).toEqual(['kana-h-a', 'kana-h-i', 'kana-h-ka']);
  });

  it('weights a kana by its listening attempts, not its kana-mode ones', () => {
    const { t, run, introduce, attempt } = setup();
    introduce('kana-h-a');
    introduce('kana-h-i');
    // あ is missed in kana mode and cleared by ear; い the other way round.
    const kana = run('kana', 'hiragana');
    for (let i = 0; i < 5; i++) attempt(kana, 'kana', 'kana-h-a', 'miss');
    for (let i = 0; i < 5; i++) attempt(kana, 'kana', 'kana-h-i', 'kill');
    const ear = run('listening', 'hiragana');
    for (let i = 0; i < 5; i++) attempt(ear, 'listening', 'kana-h-a', 'kill');
    for (let i = 0; i < 5; i++) attempt(ear, 'listening', 'kana-h-i', 'miss');
    const weights = Object.fromEntries(computeRunPlan(t.handle, 'hiragana', NOW, 'listening').seenCards.map((c) => [c.id, c.weight]));
    expect(weights['kana-h-i']).toBeGreaterThan(weights['kana-h-a']);
  });

  it('is empty for a player who has met no kana of the script', () => {
    const { t } = setup();
    expect(computeRunPlan(t.handle, 'katakana', NOW, 'listening').seenCards).toEqual([]);
  });

  it('leaves kana mode’s own plan as it was', () => {
    const { t } = setup();
    expect(computeRunPlan(t.handle, 'hiragana', NOW, 'kana').newCardIds.length).toBeGreaterThan(0);
  });
});

describe('the Both scripts pool', () => {
  it('is a known pool', () => {
    expect(isKnownPool(KANA_MIX_POOL)).toBe(true);
  });

  it('reviews the met base kana of both scripts, and no later row', () => {
    const { t, run, introduce } = setup();
    run('kana', 'hiragana');
    for (const id of ['kana-h-a', 'kana-k-a', 'kana-k-n', 'kana-h-ga', 'kana-k-kya']) introduce(id);
    const plan = computeRunPlan(t.handle, KANA_MIX_POOL, NOW, 'kana');
    expect(plan.newCardIds).toEqual([]);
    expect(plan.seenCards.map((c) => c.id).sort()).toEqual(['kana-h-a', 'kana-k-a', 'kana-k-n']);
  });

  it('holds 92 kana once both base sets are met', () => {
    const { t, run, introduce } = setup();
    run('kana', 'hiragana');
    for (const card of [...KANA_CARDS.hiragana, ...KANA_CARDS.katakana]) if ((card.tier ?? 99) <= 10) introduce(card.id);
    expect(computeRunPlan(t.handle, KANA_MIX_POOL, NOW, 'kana').seenCards).toHaveLength(92);
  });
});

describe('what listening on kana counts toward (§2.5)', () => {
  it('leaves a solid kana solid however it goes by ear', async () => {
    const { t, run, introduce, attempt } = setup();
    const { buildApp } = await import('../app');
    introduce('kana-h-a');
    const kana = run('kana', 'hiragana');
    for (let i = 0; i < 3; i++) attempt(kana, 'kana', 'kana-h-a', 'kill');
    const solid = async () => ((await (await buildApp(t.handle).request('/api/kana/solid')).json()) as { solid: string[] }).solid;
    expect(await solid()).toContain('あ');
    const ear = run('listening', 'hiragana');
    for (let i = 0; i < 5; i++) attempt(ear, 'listening', 'kana-h-a', 'miss');
    expect(await solid()).toContain('あ');
  });

  it('leaves a placed kana placed however it goes by ear', async () => {
    const { t, run, attempt } = setup();
    const { buildApp } = await import('../app');
    attempt(run('placement:hiragana', 'placement:hiragana'), 'kana', 'kana-h-ka', 'kill');
    attempt(run('listening', 'hiragana'), 'listening', 'kana-h-ka', 'miss');
    const body = (await (await buildApp(t.handle).request('/api/kana/solid')).json()) as { solid: string[] };
    expect(body.solid).toContain('か');
  });
});
