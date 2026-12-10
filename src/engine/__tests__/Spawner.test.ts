import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, LANES, REVENGE_CONFIG, START_PACE_WAVE_OFFSET } from '../constants';
import { mulberry32 } from '../rng';
import { Spawner } from '../Spawner';
import type { Card, EnginePlan, SeenCardRef } from '../types';

const pool: Card[] = Array.from({ length: 20 }, (_, i) => ({
  id: `c${i}`, kanji: `字${i}`, kana: [`かな${i}`], gloss: 'g', pos: 'noun',
  jlpt: 5, source: 'jlpt',
}));

const planOf = (
  newIds: string[],
  runBudget: number,
  perWaveNewCap = 2,
  // Default preserves M4-A semantics for existing tests: everything not new
  // is seen at uniform weight. New tests pass explicit subsets to create
  // locked cards.
  seen: SeenCardRef[] = pool
    .filter((c) => !newIds.includes(c.id))
    .map((c) => ({ id: c.id, weight: 1 })),
): EnginePlan => ({
  newCardIds: newIds,
  seenCards: seen,
  runBudget,
  perWaveNewCap,
});

const make = (seed = 42) => new Spawner(pool, mulberry32(seed), DEFAULT_CONFIG, planOf([], 0));

const makeWithPlan = (plan: EnginePlan, seed = 42) =>
  new Spawner(pool, mulberry32(seed), DEFAULT_CONFIG, plan);

describe('mulberry32', () => {
  it('is deterministic per seed and in [0,1)', () => {
    const a = mulberry32(7);
    const b = mulberry32(7);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(mulberry32(8)()).not.toBe(mulberry32(7)());
  });
});

describe('Spawner.planWave', () => {
  it('grows wave size and caps it', () => {
    const s = make();
    expect(s.planWave(1).cards).toHaveLength(DEFAULT_CONFIG.baseWaveSize);
    expect(s.planWave(2).cards).toHaveLength(DEFAULT_CONFIG.baseWaveSize + 1);
    expect(s.planWave(50).cards).toHaveLength(DEFAULT_CONFIG.maxWaveSize);
  });

  it('never repeats a card within a wave', () => {
    const cards = make().planWave(5).cards;
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
  });

  it('ramps speed and spawn rate monotonically with caps', () => {
    const s = make();
    const w1 = s.planWave(1);
    const w5 = s.planWave(5);
    expect(w5.fallSpeed).toBeGreaterThan(w1.fallSpeed);
    expect(w5.spawnIntervalMs).toBeLessThan(w1.spawnIntervalMs);
    expect(s.planWave(200).fallSpeed).toBe(DEFAULT_CONFIG.maxFallSpeed);
    expect(s.planWave(200).spawnIntervalMs).toBe(DEFAULT_CONFIG.minSpawnIntervalMs);
  });

  it('is unaffected by mutation of the caller\'s pool array', () => {
    const callerPool = [...pool];
    const s = new Spawner(callerPool, mulberry32(42), DEFAULT_CONFIG, planOf([], 0));
    callerPool.length = 0;
    expect(s.planWave(1).cards).toHaveLength(DEFAULT_CONFIG.baseWaveSize);
  });

  it('same seed → same wave composition', () => {
    expect(make(9).planWave(1).cards.map((c) => c.id))
      .toEqual(make(9).planWave(1).cards.map((c) => c.id));
  });
});

describe('Spawner.pickLane', () => {
  it('avoids occupied lanes when any lane is free', () => {
    const s = make();
    for (let i = 0; i < 30; i++) {
      expect(s.pickLane([0, 1, 2, 3])).toBe(4);
    }
  });

  it('returns a valid lane even when all are occupied', () => {
    const lane = make().pickLane([0, 1, 2, 3, 4]);
    expect(lane).toBeGreaterThanOrEqual(0);
    expect(lane).toBeLessThan(LANES.length);
  });
});

describe('Spawner run-plan composition', () => {
  const allNew = pool.map((c) => c.id);
  // Half the pool still to meet, the other half reviewable.
  const halfNew = allNew.slice(0, 10);

  it('introduces at most the per-wave cap, ordered first in the wave', () => {
    const s = makeWithPlan(planOf(halfNew, 6, 2));
    const wave = s.planWave(1);
    expect(wave.newCards).toHaveLength(2);
    // New cards lead the wave so they spawn before anything else.
    expect(wave.cards.slice(0, 2).map((c) => c.id)).toEqual(wave.newCards.map((c) => c.id));
  });

  it('wave 1 of a fresh run fills its remainder only from cards introduced this same wave, never from cards still un-introduced', () => {
    // Budget (6) exceeds what a single wave needs, so this is not the
    // budget-exhausted case: there is plenty of budget left, yet the wave's
    // remainder must still be repeats of the cards just introduced, not
    // other never-met cards (spec §3.1/§3.2). With nothing reviewable the
    // wave introduces one more than the cap (emptyPoolExtraIntros).
    const s = makeWithPlan(planOf(allNew, 6, 2));
    const wave = s.planWave(1);
    expect(wave.newCards).toHaveLength(3);
    const introducedIds = new Set(wave.newCards.map((c) => c.id));
    for (const card of wave.cards) {
      expect(introducedIds.has(card.id)).toBe(true);
    }
  });

  it('spends the run budget across waves and then stops introducing', () => {
    const s = makeWithPlan(planOf(halfNew, 3, 2));
    expect(s.planWave(1).newCards).toHaveLength(2); // 2 of 3
    expect(s.planWave(2).newCards).toHaveLength(1); // budget exhausted
    expect(s.planWave(3).newCards).toHaveLength(0);
  });

  it('recycles introduced cards into later waves — the promise of return', () => {
    const s = makeWithPlan(planOf(allNew, 2, 2));
    const first = s.planWave(1);
    const introduced = first.newCards.map((c) => c.id);
    expect(introduced).toHaveLength(2);
    const second = s.planWave(2);
    expect(second.newCards).toHaveLength(0);
    // Wave 2 can only draw from what has been met, so it must reuse them.
    for (const id of second.cards.map((c) => c.id)) expect(introduced).toContain(id);
  });

  it('repeats seen cards within a wave when the seen pool is too small', () => {
    const s = makeWithPlan(planOf(allNew, 1, 1));
    s.planWave(1); // introduces exactly 1 card; seen pool is now that 1 card
    const wave = s.planWave(2);
    expect(wave.cards.length).toBeGreaterThan(1);
    expect(new Set(wave.cards.map((c) => c.id)).size).toBe(1); // the same card, repeated
  });

  it('starved pool: zero budget and nothing seen still yields a playable wave, introducing nothing', () => {
    const s = makeWithPlan(planOf(allNew, 0, 2));
    const wave = s.planWave(1);
    expect(wave.newCards).toHaveLength(0);
    expect(wave.cards.length).toBeGreaterThan(0);
  });

  it('starved-pool fallback cards are not spent: a later run with real budget for them can still give them a proper introduction', () => {
    // Within one Spawner, budgetRemaining is fixed at construction and only
    // ever decreases, so a starved (runBudget: 0) instance can never regain
    // budget in a later wave of the *same* run - "a later day" (the
    // drawSeen doc comment's phrasing) means a later run: a fresh plan,
    // computed the next time this player plays, still listing these cards
    // as new. This test stands in for that: the fallback path must not have
    // done anything - consumed them from newPool, marked them seen, or
    // anything else - that would make them ineligible for a real
    // introduction once a plan with budget actually names them.
    const starved = makeWithPlan(planOf(allNew, 0, 2));
    const fallbackIds = starved.planWave(1).cards.map((c) => c.id);
    expect(fallbackIds.length).toBeGreaterThan(0);

    const later = makeWithPlan(planOf(fallbackIds, fallbackIds.length, fallbackIds.length));
    const introducedIds = new Set(later.planWave(1).newCards.map((c) => c.id));
    for (const id of fallbackIds) expect(introducedIds.has(id)).toBe(true);
  });

  it('with no plan-eligible new cards, behaves like a pure review run', () => {
    const s = makeWithPlan(planOf([], 6, 2));
    const wave = s.planWave(1);
    expect(wave.newCards).toHaveLength(0);
    expect(wave.cards.length).toBeGreaterThan(0);
  });

  it('same seed and plan produce identical waves', () => {
    const a = makeWithPlan(planOf(allNew, 4, 2), 7);
    const b = makeWithPlan(planOf(allNew, 4, 2), 7);
    expect(a.planWave(1).cards.map((c) => c.id)).toEqual(b.planWave(1).cards.map((c) => c.id));
    expect(a.planWave(2).cards.map((c) => c.id)).toEqual(b.planWave(2).cards.map((c) => c.id));
  });
});

describe('Spawner tier-gate composition (M4-D)', () => {
  it('cards in neither newCardIds nor seenCards are locked and never spawn', () => {
    const s = makeWithPlan(
      planOf(['c0', 'c1'], 6, 2, [{ id: 'c2', weight: 1 }, { id: 'c3', weight: 1 }]),
    );
    const allowed = new Set(['c0', 'c1', 'c2', 'c3']);
    for (let w = 1; w <= 20; w++) {
      for (const card of s.planWave(w).cards) {
        expect(allowed.has(card.id), card.id).toBe(true);
      }
    }
  });

  it('the starved fallback draws only from the active tier, never from locked cards', () => {
    // Zero budget, nothing seen, and 18 locked cards: the fallback may only
    // surface the plan's new (active-tier) cards (spec §7).
    const s = makeWithPlan(planOf(['c0', 'c1'], 0, 2, []));
    const wave = s.planWave(1);
    expect(wave.newCards).toHaveLength(0);
    expect(wave.cards.length).toBeGreaterThan(0);
    for (const card of wave.cards) expect(['c0', 'c1']).toContain(card.id);
  });

  it('the weighted draw favors a heavy card over any light card across many seeded waves', () => {
    const seen = pool.map((c, i) => ({ id: c.id, weight: i === 0 ? 1.1 : 0.1 }));
    const s = makeWithPlan(planOf([], 0, 2, seen), 7);
    let heavyWaves = 0;
    const lightWaves = new Map<string, number>();
    const ROUNDS = 200;
    for (let i = 0; i < ROUNDS; i++) {
      const ids = new Set(s.planWave(1).cards.map((c) => c.id)); // wave 1: 5 draws from 20
      if (ids.has('c0')) heavyWaves += 1;
      for (const id of ids) {
        if (id !== 'c0') lightWaves.set(id, (lightWaves.get(id) ?? 0) + 1);
      }
    }
    // 11x weight → inclusion should dominate every uniform-light competitor.
    for (const [id, count] of lightWaves) {
      expect(heavyWaves, `c0 vs ${id}`).toBeGreaterThan(2 * count);
    }
    expect(heavyWaves).toBeGreaterThan(ROUNDS / 2);
  });

  it('weighted determinism: same seed and same weighted plan produce identical waves', () => {
    const seen = pool.map((c, i) => ({ id: c.id, weight: 0.1 + (i % 5) * 0.25 }));
    const a = makeWithPlan(planOf(['c0'], 1, 1, seen), 11);
    const b = makeWithPlan(planOf(['c0'], 1, 1, seen), 11);
    for (let w = 1; w <= 3; w++) {
      expect(a.planWave(w).cards.map((c) => c.id)).toEqual(b.planWave(w).cards.map((c) => c.id));
    }
  });
});

describe('comebacks (lapse spec §5.4)', () => {
  it('lead the wave and displace review draws, size unchanged', () => {
    const s = makeWithPlan(planOf([], 0));
    const wave = s.planWave(1, [pool[3], pool[7]]);
    expect(wave.cards.slice(0, 2)).toEqual([pool[3], pool[7]]);
    expect(wave.comebacks).toEqual([pool[3], pool[7]]);
    expect(wave.cards).toHaveLength(DEFAULT_CONFIG.baseWaveSize);
  });
  it('never draws a comeback card a second time in the same wave', () => {
    const s = makeWithPlan(planOf([], 0, 2, [{ id: 'c3', weight: 1 }, { id: 'c4', weight: 1 }]));
    const wave = s.planWave(1, [pool[3]]);
    expect(wave.cards.filter((c) => c.id === 'c3')).toHaveLength(1);
  });
  it('defers introductions, never drops comebacks, when both exceed the size', () => {
    // wave size 5 (baseWaveSize), 4 comebacks, perWaveNewCap 2, budget 2
    const s = makeWithPlan(planOf(['c0', 'c1'], 2, 2));
    const wave = s.planWave(1, [pool[10], pool[11], pool[12], pool[13]]);
    expect(wave.comebacks).toHaveLength(4);
    expect(wave.newCards).toHaveLength(1);
    expect(wave.cards).toHaveLength(5);
    expect(s.planWave(2).newCards).toHaveLength(1); // the deferred one arrives next wave
  });
  it('a seen pool of one card that is also the comeback yields just the comeback', () => {
    const s = makeWithPlan(planOf([], 0, 2, [{ id: 'c3', weight: 1 }]));
    const wave = s.planWave(1, [pool[3]]);
    expect(wave.cards).toEqual([pool[3]]);
  });
  it('planWave(wave) with no comebacks is unchanged', () => {
    expect(makeWithPlan(planOf([], 0)).planWave(1).comebacks).toEqual([]);
  });
});

describe('REVENGE_CONFIG wave sizes', () => {
  const revenge = { ...DEFAULT_CONFIG, ...REVENGE_CONFIG };
  const seenAll = planOf([], 0); // the existing helper: every pool card seen at weight 1, no budget

  it('ramps 10, 11, 12, 14, 15 across the five capped waves', () => {
    const s = new Spawner(pool, mulberry32(1), revenge, seenAll);
    expect([1, 2, 3, 4, 5].map((w) => s.planWave(w).cards.length)).toEqual([10, 11, 12, 14, 15]);
  });

  it('a one-word revenge pool still fills wave 1 with 10 drops of that word (Review Focus 1)', () => {
    const only = pool[0];
    const s = new Spawner([only], mulberry32(1), revenge, { newCardIds: [], seenCards: [{ id: only.id, weight: 1 }], runBudget: 0, perWaveNewCap: 0 });
    const wave = s.planWave(1);
    expect(wave.cards).toHaveLength(10);
    expect(wave.cards.every((c) => c.id === only.id)).toBe(true);
  });
});

describe('a first wave that is not the same two words', () => {
  const allNew = pool.map((c) => c.id);
  const fallsOf = (cards: Card[]) => {
    const falls = new Map<string, number>();
    for (const card of cards) falls.set(card.id, (falls.get(card.id) ?? 0) + 1);
    return [...falls.values()];
  };

  it('with nothing reviewable, wave 1 introduces one more than the cap and no word falls three times', () => {
    const s = makeWithPlan(planOf(allNew, 6, 2));
    const first = s.planWave(1);
    expect(first.newCards).toHaveLength(3);
    expect(first.cards).toHaveLength(5); // the full wave: 3 words, 2 of them twice
    expect(Math.max(...fallsOf(first.cards))).toBe(2);
    // The pool is no longer empty, so later waves keep to the cap, and the
    // run's budget is what it was: 3 + 2 + 1.
    expect(s.planWave(2).newCards).toHaveLength(2);
    expect(s.planWave(3).newCards).toHaveLength(1);
    expect(s.planWave(4).newCards).toHaveLength(0);
  });

  it('the extra introduction never exceeds the budget, and a zero cap stays zero', () => {
    expect(makeWithPlan(planOf(allNew, 2, 2)).planWave(1).newCards).toHaveLength(2);
    expect(makeWithPlan(planOf(allNew, 6, 0)).planWave(1).newCards).toHaveLength(0);
  });

  it('a pool too small to fill the wave gives a shorter wave, not a third fall', () => {
    const two = pool.slice(0, 2).map((c) => ({ id: c.id, weight: 1 }));
    const s = makeWithPlan(planOf([], 0, 0, two));
    const wave = s.planWave(1); // size 5 over two words
    expect(wave.cards).toHaveLength(4);
    expect(fallsOf(wave.cards)).toEqual([2, 2]);
  });

  it('a pool that covers the wave draws exactly as it did without the limit', () => {
    const limited = make(7).planWave(3).cards.map((c) => c.id);
    const unlimited = new Spawner(pool, mulberry32(7), { ...DEFAULT_CONFIG, maxRepeatsPerWave: 0 }, planOf([], 0))
      .planWave(3).cards.map((c) => c.id);
    expect(limited).toEqual(unlimited);
  });

  it('a revenge round has no limit: one word fills its whole wave', () => {
    const revenge = { ...DEFAULT_CONFIG, ...REVENGE_CONFIG };
    const s = new Spawner(pool.slice(0, 1), mulberry32(1), revenge, planOf([], 0, 0, [{ id: 'c0', weight: 1 }]));
    expect(s.planWave(1).cards).toHaveLength(10);
  });
});


describe('paceWaveOffset: a faster starting pace', () => {
  const paced = (paceWaveOffset: number, seed = 42) =>
    new Spawner(pool, mulberry32(seed), { ...DEFAULT_CONFIG, paceWaveOffset }, planOf([], 0));

  it('wave N at offset K falls and spawns at wave N+K\'s pace', () => {
    for (const offset of [4, 8]) {
      for (const wave of [1, 2, 6]) {
        const shifted = paced(offset).planWave(wave);
        const plain = make().planWave(wave + offset);
        expect(shifted.fallSpeed).toBe(plain.fallSpeed);
        expect(shifted.spawnIntervalMs).toBe(plain.spawnIntervalMs);
      }
    }
  });

  it('leaves the wave size, and the cards drawn for a seed, exactly as they were', () => {
    const plain = make(7);
    const shifted = paced(8, 7);
    for (const wave of [1, 2, 3, 12]) {
      const a = plain.planWave(wave);
      const b = shifted.planWave(wave);
      expect(b.cards.map((c) => c.id)).toEqual(a.cards.map((c) => c.id));
      expect(b.fallSpeed).toBeGreaterThanOrEqual(a.fallSpeed);
    }
    expect(paced(8).planWave(1).cards).toHaveLength(DEFAULT_CONFIG.baseWaveSize);
  });

  it('leaves introductions on the real wave number', () => {
    const plan = planOf(['c0', 'c1', 'c2', 'c3'], 4);
    const plain = makeWithPlan(plan, 3);
    const shifted = new Spawner(pool, mulberry32(3), { ...DEFAULT_CONFIG, paceWaveOffset: 4 }, plan);
    for (const wave of [1, 2, 3]) {
      expect(shifted.planWave(wave).newCards.map((c) => c.id))
        .toEqual(plain.planWave(wave).newCards.map((c) => c.id));
    }
  });

  it('the caps still hold', () => {
    const late = paced(8).planWave(200);
    expect(late.fallSpeed).toBe(DEFAULT_CONFIG.maxFallSpeed);
    expect(late.spawnIntervalMs).toBe(DEFAULT_CONFIG.minSpawnIntervalMs);
    const huge = paced(1000).planWave(1);
    expect(huge.fallSpeed).toBe(DEFAULT_CONFIG.maxFallSpeed);
    expect(huge.spawnIntervalMs).toBe(DEFAULT_CONFIG.minSpawnIntervalMs);
  });

  it('offset 0 is the old behaviour: the old formulas, value for value, and the same draws', () => {
    expect(DEFAULT_CONFIG.paceWaveOffset).toBe(0);
    const c = DEFAULT_CONFIG;
    const s = make(11);
    const zero = paced(0, 11);
    for (let wave = 1; wave <= 30; wave++) {
      const plan = s.planWave(wave);
      expect(plan.fallSpeed).toBe(Math.min(c.baseFallSpeed * (1 + c.fallSpeedGrowth * (wave - 1)), c.maxFallSpeed));
      expect(plan.spawnIntervalMs).toBe(
        Math.max(Math.round(c.baseSpawnIntervalMs * c.spawnIntervalDecay ** (wave - 1)), c.minSpawnIntervalMs),
      );
      expect(zero.planWave(wave)).toEqual(plan);
    }
    // Pinned, so a change to the wave-1 pace is a decision and not an accident.
    expect(make().planWave(1)).toMatchObject({ fallSpeed: 0.07, spawnIntervalMs: 3200 });
  });

  it('the three starting paces: wave 1 takes about 14.3 s, 9.7 s and 7.3 s top to floor', () => {
    expect(START_PACE_WAVE_OFFSET).toEqual({ normal: 0, fast: 4, faster: 8 });
    const wave1 = (offset: number) => paced(offset).planWave(1);
    expect(1 / wave1(START_PACE_WAVE_OFFSET.normal).fallSpeed).toBeCloseTo(14.29, 2);
    expect(1 / wave1(START_PACE_WAVE_OFFSET.fast).fallSpeed).toBeCloseTo(9.65, 2);
    expect(1 / wave1(START_PACE_WAVE_OFFSET.faster).fallSpeed).toBeCloseTo(7.29, 2);
    expect(wave1(START_PACE_WAVE_OFFSET.fast).spawnIntervalMs).toBe(2498);
    expect(wave1(START_PACE_WAVE_OFFSET.faster).spawnIntervalMs).toBe(1951);
    // Even the fastest start leaves room to speed up before the caps.
    expect(wave1(START_PACE_WAVE_OFFSET.faster).fallSpeed).toBeLessThan(DEFAULT_CONFIG.maxFallSpeed);
    expect(wave1(START_PACE_WAVE_OFFSET.faster).spawnIntervalMs).toBeGreaterThan(DEFAULT_CONFIG.minSpawnIntervalMs);
  });
});
