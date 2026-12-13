import { describe, expect, it } from 'vitest';
import { fieldText } from '../../render/fieldText';
import { KANA_CARDS } from '../../shared/kana';
import { GameEngine } from '../GameEngine';
import type { Card, GameEvent } from '../types';

/** Kana phase 1 design §2.1: kana mode is Reading's game with the kana
 *  falling and matched by ear. */

const kana = (id: string): Card => KANA_CARDS.hiragana.find((c) => c.id === id)!;
const config = {
  baseWaveSize: 4, waveSizeGrowth: 0, maxWaveSize: 4, maxAirborne: 6,
  baseFallSpeed: 0.02, baseSpawnIntervalMs: 50, minSpawnIntervalMs: 50, interWaveDelayMs: 100,
};

function play(cards: Card[]) {
  const engine = new GameEngine({ cards, mode: 'kana', seed: 3, config });
  const events: GameEvent[] = [];
  engine.subscribe((e) => events.push(e));
  engine.start();
  let now = 0;
  // Until every card of the wave is in the air.
  while (engine.getWords().length < Math.min(cards.length, config.baseWaveSize) && now < 10_000) {
    now += 16;
    engine.tick(now);
  }
  const type = (text: string) => {
    for (const ch of text) engine.handleKey(ch);
    engine.handleKey('Enter');
  };
  const killed = () => events.flatMap((e) => (e.type === 'wordKilled' ? [e.word.card.id] : []));
  return { engine, type, killed };
}

describe('kana mode', () => {
  it('draws the kana itself', () => {
    expect(fieldText(kana('kana-h-ka'), 'kana')).toBe('か');
  });

  it('clears a falling か on ka', () => {
    const { type, killed } = play([kana('kana-h-ka'), kana('kana-h-ki')]);
    type('ka');
    expect(killed()).toEqual(['kana-h-ka']);
  });

  it('clears を on o by ear, and on wo', () => {
    let game = play([kana('kana-h-wo'), kana('kana-h-ka')]);
    game.type('o');
    expect(game.killed()).toEqual(['kana-h-wo']);
    game = play([kana('kana-h-wo'), kana('kana-h-ka')]);
    game.type('wo');
    expect(game.killed()).toEqual(['kana-h-wo']);
  });

  it('clears ぢ on ji and on di', () => {
    let game = play([kana('kana-h-di'), kana('kana-h-ka')]);
    game.type('ji');
    expect(game.killed()).toEqual(['kana-h-di']);
    game = play([kana('kana-h-di'), kana('kana-h-ka')]);
    game.type('di');
    expect(game.killed()).toEqual(['kana-h-di']);
  });

  it('lets the exact spelling win: o clears お, not を, when both fall', () => {
    const { type, killed } = play([kana('kana-h-o'), kana('kana-h-wo')]);
    type('o');
    expect(killed()).toEqual(['kana-h-o']);
    type('o');
    expect(killed()).toEqual(['kana-h-o', 'kana-h-wo']);
  });

  it('puts the time on the kana on its clear', () => {
    const { engine, type } = play([kana('kana-h-ka')]);
    const events: GameEvent[] = [];
    engine.subscribe((e) => events.push(e));
    type('ka');
    const kill = events.find((e) => e.type === 'wordKilled');
    expect(kill?.type === 'wordKilled' && kill.msOnWord).toBeGreaterThanOrEqual(0);
  });
});

describe('a run with no hearts (kana phase 3 design §2.5)', () => {
  it('loses nothing when a kana lands, and goes on to the end of its one wave', () => {
    const cards = ['kana-h-a', 'kana-h-i', 'kana-h-u', 'kana-h-e', 'kana-h-o'].map(kana);
    const engine = new GameEngine({
      cards, mode: 'kana', seed: 5,
      config: { ...config, lives: 0, maxWaves: 1, baseWaveSize: 5, maxWaveSize: 5, maxRepeatsPerWave: 1, baseFallSpeed: 0.5 },
      plan: { newCardIds: [], seenCards: cards.map((c) => ({ id: c.id, weight: 1, owned: false })), runBudget: 0, perWaveNewCap: 0 },
    });
    const events: GameEvent[] = [];
    engine.subscribe((e) => events.push(e));
    engine.start();
    expect(engine.getSnapshot().noLives).toBe(true);
    let now = 0;
    while (engine.getSnapshot().status !== 'gameOver' && now < 60_000) {
      now += 16;
      engine.tick(now);
    }
    const missed = events.filter((e) => e.type === 'wordMissed');
    expect(missed).toHaveLength(5); // every kana fell once, and landed
    expect(engine.getSnapshot().lives).toBe(0);
    expect(engine.getSnapshot().cleared).toBe(true); // ended by its wave cap, not by dying
  });

  it('is not set for an ordinary run', () => {
    const engine = new GameEngine({ cards: [kana('kana-h-a')], mode: 'kana', seed: 1, config });
    expect(engine.getSnapshot().noLives).toBeUndefined();
    engine.start();
    engine.tick(16);
    expect(engine.getSnapshot().waveLeft).toBeUndefined();
  });

  it('counts down the wave left, cleared and landed alike, to none', () => {
    const cards = ['kana-h-a', 'kana-h-i', 'kana-h-u'].map(kana);
    const engine = new GameEngine({
      cards, mode: 'kana', seed: 5,
      config: { ...config, lives: 0, maxWaves: 1, baseWaveSize: 3, maxWaveSize: 3, maxRepeatsPerWave: 1, baseFallSpeed: 0.5 },
      plan: { newCardIds: [], seenCards: cards.map((c) => ({ id: c.id, weight: 1, owned: false })), runBudget: 0, perWaveNewCap: 0 },
    });
    engine.start();
    let now = 0;
    while (engine.getWords().length === 0 && now < 10_000) {
      now += 16;
      engine.tick(now);
    }
    expect(engine.getSnapshot().waveLeft).toEqual({ left: 3, size: 3 });
    // Clear the first kana to fall: one fewer left, though none has landed.
    const first = engine.getWords()[0].card.id.replace('kana-h-', '');
    for (const ch of first) engine.handleKey(ch);
    engine.handleKey('Enter');
    expect(engine.getSnapshot().waveLeft).toEqual({ left: 2, size: 3 });
    // The rest land: the count reaches none.
    let lowest = 2;
    while (engine.getSnapshot().status !== 'gameOver' && now < 60_000) {
      now += 16;
      engine.tick(now);
      lowest = Math.min(lowest, engine.getSnapshot().waveLeft!.left);
    }
    expect(lowest).toBe(0);
  });
});
