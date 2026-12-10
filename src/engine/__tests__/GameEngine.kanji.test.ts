import { describe, expect, it } from 'vitest';
import { GameEngine, type EngineOptions } from '../GameEngine';
import { countPlayableKanji, kanjiOf } from '../kanji';
import { pointsFor } from '../scoring';
import type { Card, EnginePlan, GameEvent } from '../types';

const card = (id: string, kanji: string | null, kana: string, extra: Partial<Card> = {}): Card => ({
  id, kanji, kana: [kana], gloss: id, pos: 'noun', jlpt: 5, source: 'jlpt', ...extra,
});

const gakkou = card('gakkou', '学校', 'がっこう', {
  kanjiParts: [{ char: '学', meaning: 'study' }, { char: '校', meaning: 'school' }],
});
const gakusei = card('gakusei', '学生', 'がくせい', {
  kanjiParts: [{ char: '学', meaning: 'study' }, { char: '生', meaning: 'life' }],
});
const sensei = card('sensei', '先生', 'せんせい');
const neko = card('neko', '猫', 'ねこ', { kanjiParts: [{ char: '猫', meaning: 'cat' }] });
const sore = card('sore', null, 'それ');
const tokidoki = card('tokidoki', '時々', 'ときどき', { kanjiParts: [{ char: '時', meaning: 'time' }] });

const config = {
  baseWaveSize: 2, waveSizeGrowth: 0, maxWaveSize: 2, maxAirborne: 6,
  baseFallSpeed: 0.1, baseSpawnIntervalMs: 1000, minSpawnIntervalMs: 100,
  interWaveDelayMs: 500,
};

const seen = (...cards: Card[]): EnginePlan => ({
  newCardIds: [], seenCards: cards.map((c) => ({ id: c.id, weight: 1 })), runBudget: 0, perWaveNewCap: 0,
});

function makeEngine(opts: Partial<EngineOptions> & Pick<EngineOptions, 'cards'>) {
  const engine = new GameEngine({ mode: 'kanji', seed: 1, config, ...opts });
  const events: GameEvent[] = [];
  engine.subscribe((e) => events.push(e));
  engine.start();
  return { engine, events };
}

function advance(engine: GameEngine, ms: number, from = 0): number {
  let now = from;
  const end = from + ms;
  while (now < end) {
    now = Math.min(now + 16, end);
    engine.tick(now);
  }
  return end;
}

const typeWord = (engine: GameEngine, romaji: string) => {
  for (const ch of romaji) engine.handleKey(ch);
  engine.handleKey('Enter');
};

const spawned = (events: GameEvent[]) =>
  events.flatMap((e) => (e.type === 'wordSpawned' ? [e.word] : []));

describe('kanjiOf', () => {
  it('lists each different kanji of the written form with its meaning', () => {
    expect(kanjiOf(gakkou)).toEqual([{ char: '学', meaning: 'study' }, { char: '校', meaning: 'school' }]);
  });
  it('reads the kanji off the written form when a card has no kanjiParts, without a meaning', () => {
    expect(kanjiOf(sensei)).toEqual([{ char: '先', meaning: null }, { char: '生', meaning: null }]);
  });
  it('skips kana and the iteration mark, and counts a repeated kanji once', () => {
    expect(kanjiOf(tokidoki).map((p) => p.char)).toEqual(['時']);
    expect(kanjiOf(card('hitobito', '人人', 'ひとびと')).map((p) => p.char)).toEqual(['人']);
    expect(kanjiOf(card('taberu', '食べる', 'たべる')).map((p) => p.char)).toEqual(['食']);
  });
  it('has nothing for a kana-only card', () => {
    expect(kanjiOf(sore)).toEqual([]);
  });
});

describe('countPlayableKanji', () => {
  const pool = [gakkou, gakusei, sensei, neko, sore];
  it('counts the different kanji of the seen cards only', () => {
    expect(countPlayableKanji(pool, new Set(['gakkou', 'gakusei', 'sore']))).toBe(3); // 学 校 生
    expect(countPlayableKanji(pool, new Set())).toBe(0);
  });
  it('counts every card when what has been seen is not known', () => {
    expect(countPlayableKanji(pool, null)).toBe(5); // 学 校 生 先 猫
  });
});

describe('what falls in kanji mode', () => {
  it('drops one kanji of a seen card, with its meaning, and keeps that card as the word’s card', () => {
    const { engine, events } = makeEngine({ cards: [gakkou, neko, sore], plan: seen(gakkou) });
    advance(engine, 2500);
    const words = spawned(events);
    expect(words.length).toBeGreaterThan(0);
    for (const w of words) {
      expect(w.card.id).toBe('gakkou');
      expect(['学', '校']).toContain(w.kanji!.char);
      expect(w.kanji!.meaning).toBe(w.kanji!.char === '学' ? 'study' : 'school');
    }
  });

  it('never drops a kanji from a card the player has not been introduced to', () => {
    // neko is in the pool and the plan parks it as new: reading mode would
    // introduce it, kanji mode must not touch it.
    const plan: EnginePlan = { newCardIds: ['neko'], seenCards: [{ id: 'gakkou', weight: 1 }], runBudget: 6, perWaveNewCap: 2 };
    const { engine, events } = makeEngine({ cards: [gakkou, neko], plan, config: { ...config, pauseOnWaveStart: true } });
    engine.resume();
    advance(engine, 2500);
    const starting = events.find((e) => e.type === 'waveStarting');
    expect(starting).toMatchObject({ newCards: [] }); // no ceremony
    expect(spawned(events).every((w) => w.card.id === 'gakkou')).toBe(true);
  });

  it('never draws a kana-only card, seen or not', () => {
    const { engine, events } = makeEngine({ cards: [sore, neko], plan: seen(sore, neko) });
    advance(engine, 2500);
    expect(spawned(events).length).toBeGreaterThan(0);
    expect(spawned(events).every((w) => w.card.id === 'neko')).toBe(true);
  });

  it('without a plan draws from every card that has a kanji', () => {
    const { engine, events } = makeEngine({ cards: [sore, neko, gakkou], config: { ...config, baseWaveSize: 6, maxWaveSize: 6, maxRepeatsPerWave: 0 } });
    advance(engine, 7000);
    const ids = new Set(spawned(events).map((w) => w.card.id));
    expect(ids).toEqual(new Set(['neko', 'gakkou']));
  });

  it('passes over a kanji already in the air while the card has another', () => {
    // One card, two kanji, two spawns in the air together: they must differ.
    for (let seed = 1; seed <= 20; seed++) {
      const { engine, events } = makeEngine({ cards: [gakkou], plan: seen(gakkou), seed, config: { ...config, maxRepeatsPerWave: 0 } });
      advance(engine, 1500);
      const [first, second] = spawned(events);
      expect(new Set([first.kanji!.char, second.kanji!.char])).toEqual(new Set(['学', '校']));
    }
  });

  it('is deterministic for a seed, and plans the same cards as reading mode does', () => {
    const cards = [gakkou, gakusei, sensei, neko];
    const run = (mode: 'kanji' | 'reading') => {
      const { engine, events } = makeEngine({ cards, plan: seen(...cards), mode, seed: 7 });
      advance(engine, 2500);
      return spawned(events);
    };
    const a = run('kanji');
    const b = run('kanji');
    expect(a.map((w) => [w.card.id, w.kanji!.char, w.lane])).toEqual(b.map((w) => [w.card.id, w.kanji!.char, w.lane]));
    // The kanji picks use their own stream: the Spawner's draws are untouched.
    expect(a.map((w) => [w.card.id, w.lane])).toEqual(run('reading').map((w) => [w.card.id, w.lane]));
  });

  it('a revenge round drops only the kanji it is owed', () => {
    const { engine, events } = makeEngine({
      cards: [gakkou], plan: seen(gakkou), kanjiOnly: ['校'], answerCards: [gakkou, gakusei],
      config: { ...config, maxRepeatsPerWave: 0 },
    });
    advance(engine, 2500);
    expect(spawned(events).length).toBe(2);
    expect(spawned(events).every((w) => w.kanji!.char === '校')).toBe(true);
  });
});

describe('what clears a kanji', () => {
  it('the reading of the card it was drawn from', () => {
    const { engine, events } = makeEngine({ cards: [gakkou, neko], plan: seen(gakkou), kanjiOnly: ['学'] });
    advance(engine, 100);
    typeWord(engine, 'gakkou');
    expect(events.find((e) => e.type === 'wordKilled')).toMatchObject({ word: { card: { id: 'gakkou' } }, answer: { id: 'gakkou' } });
  });

  it('the reading of ANOTHER seen card containing it, which the event names as the answer', () => {
    // Only gakkou can spawn and only 学 can fall; 学生 is a met word of the pool.
    const { engine, events } = makeEngine({ cards: [gakkou], answerCards: [gakkou, gakusei], plan: seen(gakkou, gakusei), kanjiOnly: ['学'] });
    advance(engine, 100);
    typeWord(engine, 'gakusei');
    const kill = events.find((e) => e.type === 'wordKilled');
    expect(kill).toMatchObject({ word: { card: { id: 'gakkou' }, kanji: { char: '学' } }, answer: { id: 'gakusei' } });
    expect(engine.getSnapshot().kills).toBe(1);
  });

  it('a pool word the player has not met yet: a right answer is right', () => {
    const { engine, events } = makeEngine({ cards: [gakkou, gakusei], plan: seen(gakkou), kanjiOnly: ['学'] });
    advance(engine, 100);
    typeWord(engine, 'gakusei'); // in the pool, never introduced
    expect(events.find((e) => e.type === 'wordKilled')).toMatchObject({ answer: { id: 'gakusei' } });
    expect(engine.getSnapshot().wrongSubmits).toBe(0);
  });

  it('not a word that lacks the kanji, and not a word outside the pool', () => {
    const { engine, events } = makeEngine({ cards: [gakkou, neko], plan: seen(gakkou, neko), kanjiOnly: ['学'] });
    advance(engine, 100);
    typeWord(engine, 'neko'); // a real pool word, without 学
    typeWord(engine, 'gakusei'); // contains 学, but is not in this pool
    expect(events.some((e) => e.type === 'wordKilled')).toBe(false);
    expect(engine.getSnapshot().wrongSubmits).toBe(2);
  });

  it('scores the word that was typed', () => {
    const long = card('gakkouseikatsu', '学校生活', 'がっこうせいかつ');
    const { engine, events } = makeEngine({ cards: [gakkou], answerCards: [gakkou, long], plan: seen(gakkou), kanjiOnly: ['学'] });
    advance(engine, 100);
    const y = engine.getWords()[0].y;
    typeWord(engine, 'gakkouseikatsu');
    const kill = events.find((e) => e.type === 'wordKilled');
    if (kill?.type !== 'wordKilled') throw new Error('no kill');
    expect(y).toBeLessThan(0.6);
    expect(kill.points - kill.speedBonus).toBe(pointsFor(long, 1, 0));
  });

  it('one typed word clears ONE kanji: with two it could clear in the air, the lowest', () => {
    // gakkou alone, both of its kanji in the air (see the "passes over" test).
    const { engine, events } = makeEngine({ cards: [gakkou], plan: seen(gakkou), config: { ...config, maxRepeatsPerWave: 0 } });
    advance(engine, 1500);
    const [lower, upper] = engine.getWords();
    expect(lower.y).toBeGreaterThan(upper.y);
    expect(lower.kanji!.char).not.toBe(upper.kanji!.char);
    typeWord(engine, 'gakkou');
    const kills = events.filter((e) => e.type === 'wordKilled');
    expect(kills).toHaveLength(1);
    expect(kills[0]).toMatchObject({ word: { instanceId: lower.instanceId } });
    expect(engine.getWords().map((w) => w.instanceId)).toEqual([upper.instanceId]);
    // The other takes an answer of its own, and the same word is one.
    typeWord(engine, 'gakkou');
    expect(engine.getWords()).toHaveLength(0);
    expect(engine.getSnapshot().kills).toBe(2);
  });

  it('locks every airborne kanji the typed prefix could be heading for', () => {
    const { engine } = makeEngine({ cards: [gakkou], answerCards: [gakkou, gakusei], plan: seen(gakkou), config: { ...config, maxRepeatsPerWave: 0 } });
    advance(engine, 1500);
    const gakuWord = engine.getWords().find((w) => w.kanji!.char === '学')!;
    for (const ch of 'gak') engine.handleKey(ch);
    expect(engine.getSnapshot().lockedIds).toHaveLength(2); // がk: 学校 fits both kanji
    for (const ch of 'use') engine.handleKey(ch); // がくせ: only 学生, so only 学
    expect(engine.getSnapshot().lockedIds).toEqual([gakuWord.instanceId]);
  });
});

describe('a kanji that lands', () => {
  it('is a miss of the card it was drawn from, and costs a life', () => {
    const { engine, events } = makeEngine({ cards: [gakkou, gakusei], plan: seen(gakkou), kanjiOnly: ['校'] });
    advance(engine, 10_100);
    const miss = events.find((e) => e.type === 'wordMissed');
    expect(miss).toMatchObject({ word: { card: { id: 'gakkou' }, kanji: { char: '校' } }, lapse: false, light: 'plain' });
    expect(engine.getSnapshot().lives).toBe(2);
    expect(engine.getSnapshot().missed.map((c) => c.id)).toContain('gakkou');
  });

  it('has no light: an owned card’s kanji falls plain, its drop is no lapse and its clear owns nothing', () => {
    const plan: EnginePlan = { newCardIds: [], seenCards: [{ id: 'gakkou', weight: 1, owned: true }], runBudget: 0, perWaveNewCap: 0 };
    const { engine, events } = makeEngine({ cards: [gakkou], plan, config: { ...config, lives: 1 } });
    advance(engine, 100);
    expect(engine.getWords()[0].light).toBe('plain');
    typeWord(engine, 'gakkou');
    expect(events.find((e) => e.type === 'wordKilled')).toMatchObject({ relit: false });
    advance(engine, 11_000, 100);
    expect(events.find((e) => e.type === 'wordMissed')).toMatchObject({ lapse: false, light: 'plain' });
    expect(events.find((e) => e.type === 'gameOver')).toMatchObject({ ownedIds: [] });
    expect(spawned(events).every((w) => !w.comeback)).toBe(true);
  });
});
