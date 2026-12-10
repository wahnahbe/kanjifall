import { describe, expect, it } from 'vitest';
import { GameEngine } from '../GameEngine';
import { STEP_MS } from '../constants';
import { findExactMatches, findPrefixMatches, heardForm, selectTarget } from '../matcher';
import type { AirborneWord, Card, GameEvent } from '../types';

/** Listening mode: the word is heard, and the answer is its kana. */

const card = (id: string, readings: string[], kanji: string | null = '字'): Card => ({
  id, kanji, kana: readings, gloss: id, pos: 'noun', jlpt: 5, source: 'jlpt',
});
const airborne = (id: number, c: Card, y: number): AirborneWord => ({
  instanceId: id, card: c, lane: 0, x: 0.5, y, speed: 0.1,
  spawnedAt: 0, firstKeyAt: null, backspaceCount: 0, hintShown: false, wasTargeted: false,
  light: 'plain', comeback: false,
});

describe('heardForm', () => {
  it('folds the spellings of one sound together', () => {
    expect(heardForm('とうり')).toBe(heardForm('とおり'));
    expect(heardForm('えいが')).toBe(heardForm('ええが'));
    expect(heardForm('きょう')).toBe(heardForm('きょお'));
    expect(heardForm('を')).toBe(heardForm('お'));
  });

  it('leaves what is heard differently alone', () => {
    expect(heardForm('おばさん')).not.toBe(heardForm('おばあさん'));
    expect(heardForm('くうき')).toBe('くうき'); // う after an う-row kana is its own length, not an お
    expect(heardForm('かい')).toBe('かい');
    expect(heardForm('ねこ')).toBe('ねこ');
  });

  it('a folded prefix is a prefix of the folded word', () => {
    for (const word of ['とうきょう', 'せんせい', 'おおきい', 'こうこう']) {
      for (let n = 1; n <= word.length; n += 1) {
        expect(heardForm(word).startsWith(heardForm(word.slice(0, n))), `${word} ${n}`).toBe(true);
      }
    }
  });
});

describe('matching by ear', () => {
  const toori = airborne(1, card('street', ['とおり']), 0.3);
  const eiga = airborne(2, card('film', ['えいが']), 0.5);

  it('takes a spelling that sounds the same, in listening mode only', () => {
    expect(findExactMatches('とうり', [toori, eiga], true).map((w) => w.instanceId)).toEqual([1]);
    expect(findExactMatches('ええが', [toori, eiga], true).map((w) => w.instanceId)).toEqual([2]);
    expect(findExactMatches('とうり', [toori, eiga])).toEqual([]);
    expect(findExactMatches('とうり', [toori, eiga], false)).toEqual([]);
  });

  it('a word spelled as typed is never passed over for one that only sounds like it', () => {
    // 塔 (とう) and 十 (とお) are said alike. Each spelling kills its own
    // word, even with the other lower on the field.
    const tou = airborne(1, card('tower', ['とう']), 0.9);
    const too = airborne(2, card('ten', ['とお']), 0.2);
    expect(findExactMatches('とお', [tou, too], true).map((w) => w.instanceId)).toEqual([2]);
    expect(findExactMatches('とう', [tou, too], true).map((w) => w.instanceId)).toEqual([1]);
    // With only the other one in the air, the sound is enough.
    expect(findExactMatches('とお', [tou], true).map((w) => w.instanceId)).toEqual([1]);
  });

  it('homophones are one answer: the lowest of them dies', () => {
    const bridge = airborne(1, card('bridge', ['はし'], '橋'), 0.2);
    const chopsticks = airborne(2, card('chopsticks', ['はし'], '箸'), 0.7);
    expect(selectTarget(findExactMatches('はし', [bridge, chopsticks], true))?.instanceId).toBe(2);
  });

  it('keeps a word locked while what is typed still sounds like it', () => {
    expect(findPrefixMatches('とう', [toori], true).map((w) => w.instanceId)).toEqual([1]);
    expect(findPrefixMatches('とう', [toori])).toEqual([]);
    expect(findPrefixMatches('とか', [toori], true)).toEqual([]);
  });
});

describe('GameEngine in listening mode', () => {
  const cards: Card[] = [
    card('street', ['とおり'], '通り'),
    card('that', ['それ'], null),
  ];
  const config = {
    baseWaveSize: 2, waveSizeGrowth: 0, maxWaveSize: 2, maxAirborne: 6,
    baseFallSpeed: 0.1, baseSpawnIntervalMs: 1000, minSpawnIntervalMs: 100, interWaveDelayMs: 500,
    maxRepeatsPerWave: 1,
  };
  function run() {
    const engine = new GameEngine({ cards, mode: 'listening', seed: 1, config });
    const events: GameEvent[] = [];
    engine.subscribe((e) => events.push(e));
    engine.start();
    return { engine, events };
  }
  function advance(engine: GameEngine, ms: number): void {
    for (let now = 0; now <= ms; now += STEP_MS) engine.tick(now);
  }
  const type = (engine: GameEngine, romaji: string): void => {
    for (const key of romaji) engine.handleKey(key);
    engine.handleKey('Enter');
  };

  it('plays every card it is given, kana-only ones too, and says so in its snapshot', () => {
    const { engine, events } = run();
    advance(engine, 1500);
    expect(engine.getSnapshot().mode).toBe('listening');
    const spawned = events.filter((e) => e.type === 'wordSpawned').map((e) => e.word.card.id).sort();
    expect(spawned).toEqual(['street', 'that']);
  });

  it('clears a word typed as it sounds, and counts a word nobody said as wrong', () => {
    const { engine, events } = run();
    advance(engine, 1500);
    type(engine, 'touri');
    expect(events.filter((e) => e.type === 'wordKilled').map((e) => e.word.card.id)).toEqual(['street']);
    type(engine, 'neko');
    expect(engine.getSnapshot().wrongSubmits).toBe(1);
  });

  it('never marks a hint: nothing is drawn under a marker', () => {
    const { engine } = run();
    advance(engine, 8000); // past hintAtY
    expect(engine.getWords().length).toBeGreaterThan(0);
    expect(engine.getWords().some((w) => w.hintShown)).toBe(false);
  });
});
