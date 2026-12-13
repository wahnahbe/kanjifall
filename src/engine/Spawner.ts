import { LANES } from './constants';
import { LOOKALIKE_ODDS } from '../shared/kanaLookalikes';
import type { Card, EngineConfig, EnginePlan } from './types';

export interface WavePlan {
  /**
   * `[...comebacks, ...newCards, ...review]`, at most the wave size long, and
   * shorter when the pool is too small to fill it without a card falling more
   * than `maxRepeatsPerWave` times. Only
   * a caller handing over more comebacks than the wave size could stretch it
   * (they are never dropped); the engine's lives keep that below the base size.
   */
  cards: Card[];
  /** Subset of `cards` being introduced this wave; they follow the comebacks. */
  newCards: Card[];
  /** Lapsed cards owed their one comeback (lapse spec §5.4); they lead `cards`. */
  comebacks: Card[];
  fallSpeed: number;
  spawnIntervalMs: number;
}

interface WeightedCard {
  card: Card;
  weight: number;
}

/**
 * Mirrors the server's maximum review weight — reviewWeightFloor +
 * reviewWeaknessWeight + reviewStalenessWeight in server/planConfig.ts,
 * which is the source of truth (same deliberate duplication as
 * PER_WAVE_NEW_CAP in src/data/planClient.ts). A card introduced mid-run
 * has no server-computed weight yet; §3.4 gives just-arrived cards the
 * maximum so the introduce → reuse gap stays short.
 */
const JUST_INTRODUCED_WEIGHT = 1.1;

export class Spawner {
  private readonly rng: () => number;
  private readonly config: EngineConfig;
  private newPool: Card[];
  private seenPool: WeightedCard[];
  private budgetRemaining: number;
  private readonly perWaveNewCap: number;
  /** Kana mode's look-alikes by card id (kana phase 3 design §4), or none. */
  private readonly lookalikes: ReadonlyMap<string, readonly string[]>;

  constructor(
    pool: Card[],
    rng: () => number,
    config: EngineConfig,
    plan: EnginePlan,
    lookalikes: ReadonlyMap<string, readonly string[]> = new Map(),
  ) {
    this.rng = rng;
    this.lookalikes = lookalikes;
    this.config = config;
    const newIds = new Set(plan.newCardIds);
    this.newPool = pool.filter((c) => newIds.has(c.id));
    // Seen comes from the plan's explicit list, never by negation: with the
    // tier gate, "not new" no longer implies "met", and cards in neither
    // list are locked out of every draw below (§5.3).
    const weightById = new Map(plan.seenCards.map((s) => [s.id, s.weight]));
    this.seenPool = pool.flatMap((c) => {
      const weight = weightById.get(c.id);
      return weight === undefined ? [] : [{ card: c, weight }];
    });
    this.budgetRemaining = Math.max(0, plan.runBudget);
    this.perWaveNewCap = Math.max(0, plan.perWaveNewCap);
  }

  /**
   * `comebacks` are lapsed cards the engine owes a comeback (lapse spec §5.4).
   * They lead the wave and displace review draws, so the wave size is
   * unchanged. When comebacks plus introductions would exceed the size, the
   * introductions give way - the budget is only spent on cards actually
   * introduced, so the deferred ones simply arrive in a later wave - and a
   * comeback is never dropped. A comeback card is also kept out of this
   * wave's review draw, so it falls exactly once.
   */
  planWave(wave: number, comebacks: readonly Card[] = []): WavePlan {
    const c = this.config;
    const size = Math.round(Math.min(c.baseWaveSize + c.waveSizeGrowth * (wave - 1), c.maxWaveSize));

    // With nothing reviewable at all (a first run's wave 1), the wave is only
    // the words it introduces, repeated. One more of them makes it less of
    // the same two; the run's budget is unchanged, so it is one fewer later.
    const waveNewCap = this.perWaveNewCap > 0 && this.seenPool.length === 0
      ? this.perWaveNewCap + c.emptyPoolExtraIntros
      : this.perWaveNewCap;
    const introduceCount = Math.min(
      this.budgetRemaining,
      waveNewCap,
      this.newPool.length,
      Math.max(0, size - comebacks.length),
    );
    const newCards = this.shuffled(this.newPool).slice(0, introduceCount);
    const introducedIds = new Set(newCards.map((card) => card.id));
    this.newPool = this.newPool.filter((card) => !introducedIds.has(card.id));
    this.budgetRemaining -= newCards.length;

    // Introduced cards join the seen pool immediately - before this wave's
    // own remainder is drawn, not just for later waves. Otherwise, on a
    // fresh run's wave 1, the seen pool is still empty at the moment the
    // remainder is chosen and drawSeen would fall back to still-un-introduced
    // cards, spending the wave on ceremony-less falls instead of rehearsing
    // the words just taught (spec §3.1/§3.2). They carry the just-introduced
    // maximum weight (§3.4).
    this.seenPool = [
      ...this.seenPool,
      ...newCards.map((card) => ({ card, weight: JUST_INTRODUCED_WEIGHT })),
    ];

    const review = this.drawSeen(
      size - comebacks.length - newCards.length,
      new Set(comebacks.map((card) => card.id)),
      introducedIds,
    );
    if (this.lookalikes.size > 0) this.pullLookalikes(review, [...comebacks, ...newCards]);
    const cards = [...comebacks, ...newCards, ...review];

    // Pace alone runs ahead by the starting-pace offset; size and
    // introductions above went by the real wave number.
    const paceWave = wave + c.paceWaveOffset;
    return {
      cards,
      newCards,
      comebacks: [...comebacks],
      fallSpeed: Math.min(c.baseFallSpeed * (1 + c.fallSpeedGrowth * (paceWave - 1)), c.maxFallSpeed),
      spawnIntervalMs: Math.max(
        Math.round(c.baseSpawnIntervalMs * c.spawnIntervalDecay ** (paceWave - 1)),
        c.minSpawnIntervalMs,
      ),
    };
  }

  /**
   * Fills the rest of a wave from the weighted seen pool: sampling without
   * replacement while the pool covers the remainder, refilling (repeats)
   * when it does not — M4-A's behavior, preserved (§5.3).
   *
   * Falls back to still-un-introduced cards only in the genuine starved
   * case: seenPool is empty and this wave introduced nothing either. The
   * fallback draws from newPool ONLY — which the plan restricts to the
   * active tier — at uniform weight (none of them has ever been attempted).
   * Locked cards are in neither pool and can never reach this draw (§7).
   * The fallback does not remove those cards from newPool or mark them
   * introduced, so a later run with real budget can still give them a
   * proper acquisition moment — the planner keys seen status on
   * introductions alone, so the attempts recorded here don't burn them in
   * (seen-requires-introduction fix, 2026-08-09).
   *
   * `exclude` holds the ids of this wave's comebacks (lapse spec §5.4). They
   * are filtered out of the source before drawing, so a comeback never falls
   * twice in one wave; a source emptied that way yields `[]`, as an empty
   * source always has. With nothing to exclude the source - and so every
   * seeded draw - is exactly what it was before comebacks existed.
   *
   * No card falls more than `maxRepeatsPerWave` times in the wave, counting
   * its fall as one of this wave's introductions (`alreadyOnce`). A pool too
   * small to fill the wave under that limit yields a shorter wave: two words
   * five times over is drill, not play. The limit only ever acts on a refill,
   * so a pool that covers the remainder draws exactly as it did without it.
   */
  private drawSeen(count: number, exclude: ReadonlySet<string>, alreadyOnce: ReadonlySet<string>): Card[] {
    if (count <= 0) return [];
    const base: readonly WeightedCard[] =
      this.seenPool.length > 0
        ? this.seenPool
        : this.newPool.map((card) => ({ card, weight: 1 }));
    const source = base.filter((entry) => !exclude.has(entry.card.id));
    if (source.length === 0) return [];
    const limit = this.config.maxRepeatsPerWave > 0 ? this.config.maxRepeatsPerWave : Infinity;
    const falls = new Map<string, number>();
    for (const id of alreadyOnce) falls.set(id, 1);
    const drawn: Card[] = [];
    let candidates: readonly WeightedCard[] = source;
    while (drawn.length < count) {
      if (candidates.length === 0) {
        // Repeats once exhausted, but only of cards still under the limit.
        candidates = source.filter((entry) => (falls.get(entry.card.id) ?? 0) < limit);
        if (candidates.length === 0) break;
      }
      const picked = this.pickWeighted(candidates);
      const { card } = candidates[picked];
      falls.set(card.id, (falls.get(card.id) ?? 0) + 1);
      drawn.push(card);
      candidates = candidates.filter((_, i) => i !== picked);
    }
    return drawn;
  }

  /**
   * Look-alike kana in one wave (kana PRD R9, phase 3 design §4.2): for each
   * kana of the review draw with a met look-alike missing from the wave, at
   * LOOKALIKE_ODDS, that look-alike takes the place of another review draw.
   * Only review draws are replaced, so comebacks and introductions stay; nor
   * is a card replaced that already has a look-alike in the wave, nor the
   * kana that pulled one in. The wave's size is unchanged, and the rng is
   * touched only when a look-alike could be pulled, so a run with none draws
   * as it did. In place, on `review`.
   */
  private pullLookalikes(review: Card[], fixed: readonly Card[]): void {
    const met = new Map(this.seenPool.map((entry) => [entry.card.id, entry.card]));
    const inWave = (): Set<string> => new Set([...fixed, ...review].map((card) => card.id));
    const paired = new Set<number>();
    for (let i = 0; i < review.length; i++) {
      const partners = this.lookalikes.get(review[i].id);
      if (partners === undefined) continue;
      const present = inWave();
      const missing = partners.filter((id) => met.has(id) && !present.has(id));
      if (missing.length === 0) continue;
      if (this.rng() >= LOOKALIKE_ODDS) continue;
      const replaceable = review
        .map((card, j) => ({ card, j }))
        .filter(({ card, j }) =>
          j !== i && !paired.has(j)
          && !(this.lookalikes.get(card.id) ?? []).some((id) => present.has(id)));
      if (replaceable.length === 0) continue;
      const partner = met.get(missing[Math.floor(this.rng() * missing.length)])!;
      const { j } = replaceable[Math.floor(this.rng() * replaceable.length)];
      review[j] = partner;
      paired.add(i);
      paired.add(j);
    }
  }

  /** Cumulative-weight walk over the injected seeded RNG (§5.3). */
  private pickWeighted(candidates: readonly WeightedCard[]): number {
    let total = 0;
    for (const c of candidates) total += c.weight;
    let roll = this.rng() * total;
    for (let i = 0; i < candidates.length; i++) {
      roll -= candidates[i].weight;
      if (roll < 0) return i;
    }
    return candidates.length - 1; // float-edge fallback
  }

  /** Prefer a free lane; fall back to any lane when all are occupied. */
  pickLane(occupiedLanes: readonly number[]): number {
    const free = LANES.map((_, i) => i).filter((i) => !occupiedLanes.includes(i));
    const candidates = free.length > 0 ? free : LANES.map((_, i) => i);
    return candidates[Math.floor(this.rng() * candidates.length)];
  }

  private shuffled(cards: readonly Card[]): Card[] {
    const copy = [...cards];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
}
