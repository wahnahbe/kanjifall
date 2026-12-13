import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../engine/constants';
import { GameEngine } from '../engine/GameEngine';
import type { GameEvent } from '../engine/types';
import {
  placementCards, placementConfig, placementLine, placementPlan, placementPool, placementScriptOf, placesKana,
} from '../placement';
import type { TierProgress } from '../shared/api';

/** Kana phase 3 design §2. */

const tier = (index: number | null): TierProgress[] => [
  { level: 'hiragana', index, totalTiers: 21, size: 5, solid: 0, amnestied: 0, unreachable: 0 },
];

describe('the placement pool key', () => {
  it('names the script and reads back', () => {
    expect(placementPool('hiragana')).toBe('placement:hiragana');
    expect(placementScriptOf('placement:katakana')).toBe('katakana');
    expect(placementScriptOf('hiragana')).toBeNull();
    expect(placementScriptOf('placement:n5')).toBeNull();
  });
});

describe('a placement run', () => {
  it('falls every kana of the script exactly once, in one wave, with no hearts', () => {
    const cards = placementCards('hiragana');
    expect(cards).toHaveLength(104);
    const engine = new GameEngine({
      cards, mode: 'kana', seed: 9, config: placementConfig(cards.length), plan: placementPlan(cards),
    });
    const fell: string[] = [];
    let missed = 0;
    engine.subscribe((e: GameEvent) => {
      if (e.type === 'wordSpawned') fell.push(e.word.card.id);
      if (e.type === 'wordMissed') missed += 1;
    });
    engine.start();
    expect(engine.getSnapshot().noLives).toBe(true);
    let now = 0;
    while (engine.getSnapshot().status !== 'gameOver' && now < 600_000) {
      now += 50;
      engine.tick(now);
    }
    expect(engine.getSnapshot().status).toBe('gameOver');
    expect(engine.getSnapshot().cleared).toBe(true);
    expect([...fell].sort()).toEqual(cards.map((c) => c.id).sort());
    expect(missed).toBe(104);
  });

  it('is short enough for a fluent reader: about 100 s of spawning', () => {
    const c = placementConfig(104);
    expect((104 * c.baseSpawnIntervalMs!) / 1000).toBeLessThan(110);
    expect(1 / c.baseFallSpeed!).toBeCloseTo(14.3, 1); // seconds to fall
  });

  it("falls at a normal run's wave-1 speed, and never speeds up", () => {
    const c = placementConfig(104);
    expect(c.baseFallSpeed).toBe(DEFAULT_CONFIG.baseFallSpeed);
    expect(c.maxFallSpeed).toBe(DEFAULT_CONFIG.baseFallSpeed);
    expect(c.fallSpeedGrowth).toBe(0);
  });

  it('teaches nothing: every kana seen at weight 1, nothing new', () => {
    const plan = placementPlan(placementCards('katakana'));
    expect(plan.newCardIds).toEqual([]);
    expect(plan.runBudget).toBe(0);
    expect(plan.seenCards).toHaveLength(116);
    expect(new Set(plan.seenCards.map((s) => s.weight))).toEqual(new Set([1]));
  });
});

describe('what counts as placed', () => {
  const kill = (msOnWord: number) => ({ type: 'wordKilled', msOnWord }) as unknown as GameEvent;
  it('is a clear under 1.5 s, rounded as the recorder rounds it', () => {
    expect(placesKana(kill(900))).toBe(true);
    expect(placesKana(kill(1_499.4))).toBe(true);
    expect(placesKana(kill(1_499.6))).toBe(false); // recorded as 1500
    expect(placesKana({ type: 'wordMissed' } as unknown as GameEvent)).toBe(false);
  });
});

describe('the results line', () => {
  it('says how many were placed and where the rows stand', () => {
    expect(placementLine('hiragana', 38, 104, tier(8))).toBe('Placed 38 of 104 hiragana — rows 1 to 7 are solid.');
    expect(placementLine('hiragana', 5, 104, tier(2))).toBe('Placed 5 of 104 hiragana — row 1 is solid.');
    expect(placementLine('hiragana', 104, 104, tier(null))).toBe('Placed 104 of 104 hiragana — every row is solid.');
    expect(placementLine('hiragana', 0, 104, tier(1))).toBe('Nothing placed this time — the rows start from あ.');
    expect(placementLine('katakana', 0, 116, [{ ...tier(1)[0], level: 'katakana' }])).toBe('Nothing placed this time — the rows start from ア.');
  });

  it('leaves the rows out with no answer from the server', () => {
    expect(placementLine('hiragana', 12, 104, null)).toBe('Placed 12 of 104 hiragana.');
  });
});
