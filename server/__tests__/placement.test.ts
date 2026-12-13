import { afterEach, describe, expect, it } from 'vitest';
import { KANA_CARDS, KANA_SPEED_BAR_MS } from '../../src/shared/kana';
import { groupByCard } from '../cardScoring';
import { attempts } from '../db/schema';
import { computeKanaSolid } from '../kanaSolid';
import { computeOwed } from '../owed';
import { isSolidWithPlacement, loadPlacement } from '../placement';
import { computeRunPlan } from '../plan';
import { PLAN } from '../planConfig';
import { makeTestDb } from '../testDb';

/** Kana phase 3 design §2: placement, derived from placement runs. */

const NOW = new Date(2026, 11, 12, 12, 0, 0).getTime();
const HOUR = 3_600_000;
const ROW_A = ['kana-h-a', 'kana-h-i', 'kana-h-u', 'kana-h-e', 'kana-h-o'];

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

function setup() {
  const t = makeTestDb();
  cleanup = t.cleanup;
  t.handle.sqlite.prepare('UPDATE profile SET daily_word_goal = 10 WHERE id = 1').run();
  let clock = NOW - 10 * HOUR;
  let runs = 0;
  const run = (pool: string): string => {
    runs += 1;
    const id = `run-${runs}`;
    t.handle.sqlite
      .prepare(`INSERT INTO runs (id, started_at, mode, pool, app_version, list_version) VALUES (?, ?, 'kana', ?, 'test', 'kana-v1')`)
      .run(id, clock, pool);
    return id;
  };
  const attempt = (runId: string, cardId: string, outcome: 'kill' | 'miss', msOnWord: number | null = null) => {
    clock += 60_000;
    t.handle.sqlite
      .prepare(
        `INSERT INTO attempts (run_id, card_id, mode, outcome, ms_to_first_key, ms_to_kill, ms_on_word,
           backspace_count, hint_shown, was_targeted, airborne_count, speed_level, created_at)
         VALUES (?, ?, 'kana', ?, 100, ?, ?, 0, 0, 1, 1, 1, ?)`,
      )
      .run(runId, cardId, outcome, outcome === 'kill' ? 1_000 : null, outcome === 'kill' ? msOnWord : null, clock);
  };
  const placed = () => [...loadPlacement(t.handle, NOW).placedAt.keys()].sort();
  const solid = (cardId: string) => {
    const rows = t.handle.db.select().from(attempts).all();
    return isSolidWithPlacement(cardId, groupByCard(rows).get(cardId), loadPlacement(t.handle, NOW));
  };
  return { t, run, attempt, placed, solid };
}

describe('which kana are placed (§2.2)', () => {
  it('is a placement-run clear under 1.5 s, and nothing else', () => {
    const { run, attempt, placed } = setup();
    const p = run('placement:hiragana');
    attempt(p, 'kana-h-a', 'kill', 900);
    attempt(p, 'kana-h-i', 'kill', 1_600); // slow
    attempt(p, 'kana-h-u', 'miss'); // landed
    attempt(p, 'kana-h-e', 'kill', null); // no time: slow
    const ordinary = run('hiragana');
    attempt(ordinary, 'kana-h-o', 'kill', 400); // fast, but not placement
    expect(placed()).toEqual(['kana-h-a']);
  });

  it('only adds on a retake: a kana slow the second time keeps its placement', () => {
    const { run, attempt, placed, solid } = setup();
    const first = run('placement:hiragana');
    attempt(first, 'kana-h-a', 'kill', 900);
    const retake = run('placement:hiragana');
    attempt(retake, 'kana-h-a', 'kill', 2_500);
    attempt(retake, 'kana-h-i', 'kill', 800);
    expect(placed()).toEqual(['kana-h-a', 'kana-h-i']);
    expect(solid('kana-h-a')).toBe(true); // a retake never demotes
  });
});

describe('a kana that lands in placement (§2.4)', () => {
  it('is not owed, and is not a miss against learning it', () => {
    const { t, run, attempt } = setup();
    attempt(run('placement:hiragana'), 'kana-h-a', 'miss');
    expect(computeOwed(t.handle, 'kana', NOW)).toEqual([]);
    const play = run('hiragana');
    attempt(play, 'kana-h-a', 'kill', 900);
    attempt(play, 'kana-h-a', 'kill', 900);
    attempt(play, 'kana-h-a', 'kill', 900);
    expect(computeKanaSolid(t.handle, NOW).solid).toEqual(['あ']); // three of three, the landing left out
    attempt(play, 'kana-h-i', 'miss');
    expect(computeOwed(t.handle, 'kana', NOW).map((o) => o.cardId)).toEqual(['kana-h-i']); // a real drop still is
  });
});

describe('what placed means (§2.3)', () => {
  it('is solid while every later attempt is a fast clear, then R17 decides', () => {
    const { run, attempt, solid } = setup();
    attempt(run('placement:hiragana'), 'kana-h-a', 'kill', 900);
    expect(solid('kana-h-a')).toBe(true);
    const play = run('hiragana');
    attempt(play, 'kana-h-a', 'kill', 1_000);
    expect(solid('kana-h-a')).toBe(true);
    attempt(play, 'kana-h-a', 'kill', 2_000); // slow: shown otherwise
    expect(solid('kana-h-a')).toBe(false);
  });

  it('is lost to a miss in play', () => {
    const { run, attempt, solid } = setup();
    attempt(run('placement:hiragana'), 'kana-h-a', 'kill', 900);
    attempt(run('hiragana'), 'kana-h-a', 'miss');
    expect(solid('kana-h-a')).toBe(false);
  });

  it('is met: seen, never new, spending no budget, and a placed row opens the next', () => {
    const { t, run, attempt } = setup();
    const p = run('placement:hiragana');
    for (const id of ROW_A) attempt(p, id, 'kill', 900);
    const plan = computeRunPlan(t.handle, 'hiragana', NOW);
    expect(plan.seenCards.map((c) => c.id)).toEqual(expect.arrayContaining(ROW_A));
    for (const id of ROW_A) expect(plan.newCardIds).not.toContain(id);
    expect(plan.tiers[0].index).toBe(2); // the か row
    expect(plan.newCardIds.slice(0, 5)).toEqual(['kana-h-ka', 'kana-h-ki', 'kana-h-ku', 'kana-h-ke', 'kana-h-ko']);
    expect(plan.runBudget).toBe(Math.min(10, PLAN.perRunNewCap)); // the day's goal untouched
  });

  it("lets a fluent reader's next run start at kana words", () => {
    const { t, run, attempt } = setup();
    const p = run('placement:hiragana');
    for (const card of KANA_CARDS.hiragana) attempt(p, card.id, 'kill', 900);
    const plan = computeRunPlan(t.handle, 'hiragana', NOW);
    expect(plan.tiers[0].index).toBeNull();
    expect(plan.newCardIds.length).toBeGreaterThan(0);
    expect(plan.newCardIds.every((id) => !id.startsWith('kana-'))).toBe(true);
  });

  it('reaches romaji help: the solid route lists placed kana', () => {
    const { t, run, attempt } = setup();
    attempt(run('placement:katakana'), 'kana-k-ka', 'kill', 700);
    expect(computeKanaSolid(t.handle, NOW).solid).toEqual(['カ']);
  });
});

it("uses the client's speed bar, so the results' count is the server's", () => {
  expect(PLAN.kanaSolidMs).toBe(KANA_SPEED_BAR_MS);
});
