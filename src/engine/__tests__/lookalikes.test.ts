import { describe, expect, it } from 'vitest';
import { ALL_KANA_CARDS, KANA_CARDS } from '../../shared/kana';
import { KANA_LOOKALIKE_GROUPS, LOOKALIKE_ODDS, lookalikePartners } from '../../shared/kanaLookalikes';
import { DEFAULT_CONFIG } from '../constants';
import { mulberry32 } from '../rng';
import { Spawner } from '../Spawner';
import type { Card, EnginePlan } from '../types';

/** Kana PRD R9, kana phase 3 design §4. */

const kata = (glyph: string): Card => KANA_CARDS.katakana.find((c) => c.kana[0] === glyph)!;
// シ and ツ, among ten other katakana with no look-alike between them.
const SHI = kata('シ');
const TSU = kata('ツ');
const FILLERS = ['ア', 'イ', 'エ', 'オ', 'カ', 'キ', 'コ', 'サ', 'ス', 'セ'].map(kata);
const config = { ...DEFAULT_CONFIG, baseWaveSize: 5, waveSizeGrowth: 0, maxWaveSize: 5 };
const seen = (cards: Card[]): EnginePlan => ({
  newCardIds: [], seenCards: cards.map((c) => ({ id: c.id, weight: 1 })), runBudget: 0, perWaveNewCap: 0,
});

/** Over many seeded waves that draw シ, how often ツ falls beside it. */
function togetherRate(pool: Card[], plan: EnginePlan, withLookalikes: boolean): number {
  let withShi = 0;
  let both = 0;
  for (let seed = 1; seed <= 3_000; seed++) {
    const spawner = new Spawner(pool, mulberry32(seed), config, plan, withLookalikes ? lookalikePartners(pool) : undefined);
    const ids = spawner.planWave(1).cards.map((c) => c.id);
    if (!ids.includes(SHI.id)) continue;
    withShi += 1;
    if (ids.includes(TSU.id)) both += 1;
  }
  return both / withShi;
}

describe('the look-alike groups', () => {
  it('are all kana cards, and each group has two or more', () => {
    const glyphs = new Set(ALL_KANA_CARDS.map((c) => c.kana[0]));
    for (const group of KANA_LOOKALIKE_GROUPS) {
      expect(group.length).toBeGreaterThanOrEqual(2);
      for (const glyph of group) expect(glyphs.has(glyph)).toBe(true);
    }
  });

  it('give each kana its look-alikes, across groups', () => {
    const partners = lookalikePartners(KANA_CARDS.hiragana);
    const id = (g: string) => KANA_CARDS.hiragana.find((c) => c.kana[0] === g)!.id;
    expect([...(partners.get(id('さ')) ?? [])].sort()).toEqual([id('ち'), id('き')].sort());
    expect(partners.get(id('あ'))).toBeUndefined();
  });

  it('pair across the scripts only in a pool that holds both (kana phase 5 design §3.3)', () => {
    const both = [...KANA_CARDS.hiragana, ...KANA_CARDS.katakana];
    const partners = lookalikePartners(both);
    const id = (g: string) => both.find((c) => c.kana[0] === g)!.id;
    expect(partners.get(id('か'))).toEqual([id('カ')]);
    expect([...(partners.get(id('き')) ?? [])].sort()).toEqual([id('さ'), id('キ')].sort()); // き is in two groups
    expect(lookalikePartners(KANA_CARDS.hiragana).get(id('か'))).toBeUndefined();
  });
});

describe('a wave with look-alikes', () => {
  const pool = [SHI, TSU, ...FILLERS];

  it('raises the odds that a met look-alike falls beside a drawn kana', () => {
    const without = togetherRate(pool, seen(pool), false);
    const withThem = togetherRate(pool, seen(pool), true);
    // Without: about 4 of the other 11 places. With: half the rest are pulled in.
    expect(without).toBeGreaterThan(0.25);
    expect(without).toBeLessThan(0.45);
    expect(withThem).toBeGreaterThan(without + (1 - without) * LOOKALIKE_ODDS * 0.8);
  });

  it('never pulls in a look-alike that is not met', () => {
    const plan = seen([SHI, ...FILLERS]); // ツ is locked: in no list
    for (let seed = 1; seed <= 500; seed++) {
      const spawner = new Spawner(pool, mulberry32(seed), config, plan, lookalikePartners(pool));
      expect(spawner.planWave(1).cards.map((c) => c.id)).not.toContain(TSU.id);
    }
  });

  it('keeps the wave size, and never replaces a comeback', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const spawner = new Spawner(pool, mulberry32(seed), config, seen(pool), lookalikePartners(pool));
      const wave = spawner.planWave(1, [FILLERS[0]]);
      expect(wave.cards).toHaveLength(5);
      expect(wave.cards[0].id).toBe(FILLERS[0].id);
    }
  });

  it('draws exactly as before with no look-alikes to pull', () => {
    const plain = [...FILLERS];
    for (let seed = 1; seed <= 200; seed++) {
      const a = new Spawner(plain, mulberry32(seed), config, seen(plain)).planWave(1).cards.map((c) => c.id);
      const b = new Spawner(plain, mulberry32(seed), config, seen(plain), lookalikePartners(plain)).planWave(1).cards.map((c) => c.id);
      expect(b).toEqual(a);
    }
  });
});
