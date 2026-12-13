import { describe, expect, it, vi } from 'vitest';
import { attachSpeech } from '../audio/attachSpeech';
import type { Speech } from '../audio/speech';
import { KANJI_MODE_MIN_KANJI } from '../engine/kanji';
import { kanjiAnswer } from '../engine/matcher';
import type { AirborneWord, Card, GameEvent } from '../engine/types';
import { KANJI_NO_SERVER_NOTICE, kanjiAvailability } from '../kanjiMode';
import { owedInMode, updateRevengePool, type RevengePoolEntry } from '../revengePool';
import { EMPTY_SLOW_CLEAR_LOG, pickSlowestClears, updateSlowestClears } from '../slowestClears';

const card = (id: string, kanji: string | null): Card => ({
  id, kanji, kana: [`${id}かな`], gloss: id, pos: 'n', jlpt: 5, source: 'jlpt',
});

const gakkou = card('gakkou', '学校');
const gakusei = card('gakusei', '学生');
const koukou = card('koukou', '高校');

/** A falling kanji drawn from `source`. */
const falling = (char: string, source: Card, spawnedAt = 0): AirborneWord => ({
  instanceId: 1, card: source, lane: 0, x: 0.5, y: 1, speed: 0.1, spawnedAt, firstKeyAt: null,
  backspaceCount: 0, hintShown: false, wasTargeted: false, light: 'plain', comeback: false,
  kanji: { char, meaning: null }, answers: [kanjiAnswer(source)],
});
const landed = (char: string, source: Card): GameEvent =>
  ({ type: 'wordMissed', word: falling(char, source), lapse: false, light: 'plain' });
const cleared = (char: string, source: Card, answer: Card, spawnedAt = 0, killedAt = 500): GameEvent => ({
  type: 'wordKilled', word: falling(char, source, spawnedAt), msToKill: killedAt - spawnedAt, msOnWord: killedAt - spawnedAt,
  points: 100, speedBonus: 0, combo: 1, relit: false, answer,
});

describe('kanjiAvailability: the run chooser’s rule', () => {
  /** `n` cards of one kanji each, all different. */
  const cards = (n: number): Card[] =>
    Array.from({ length: n }, (_, i) => card(`c${i}`, String.fromCodePoint(0x4e00 + i)));
  const plan = (...ids: string[]) => ({ seenCards: ids.map((id) => ({ id, weight: 1 })) });

  it('is unavailable, and says to play Reading, while the met words have too few kanji', () => {
    const pool = cards(20);
    const a = kanjiAvailability(pool, plan('c0', 'c1', 'c2'));
    expect(a.available).toBe(false);
    expect(a.count).toBe(3);
    expect(a.line).toContain('you have 3 so far');
    expect(a.line).toContain('play Reading first');
    expect(kanjiAvailability(pool, plan()).available).toBe(false); // a first visit: nothing met
  });

  it('opens at exactly the threshold, counting different kanji and not words', () => {
    const pool = cards(20);
    const ids = pool.slice(0, KANJI_MODE_MIN_KANJI).map((c) => c.id);
    expect(kanjiAvailability(pool, plan(...ids.slice(1))).available).toBe(false);
    const open = kanjiAvailability(pool, plan(...ids));
    expect(open).toMatchObject({ available: true, count: KANJI_MODE_MIN_KANJI });
    expect(open.line).toBe(`${KANJI_MODE_MIN_KANJI} kanji from the words you have met in this pool.`);
    // Six met words that share kanji are not six kanji.
    const sharing = [gakkou, gakusei, koukou, card('a', '学'), card('b', '校'), card('c', '生')];
    expect(kanjiAvailability([...sharing, ...pool], plan(...sharing.map((c) => c.id)))).toMatchObject({ available: false, count: 4 });
  });

  it('counts only met words that are in this pool', () => {
    const pool = cards(3);
    expect(kanjiAvailability(pool, plan('c0', 'c1', 'c2', 'x1', 'x2', 'x3', 'x4')).available).toBe(false);
  });

  it('without a plan plays the whole pool, and says the met words are not known', () => {
    const a = kanjiAvailability(cards(20), null);
    expect(a).toMatchObject({ available: true, count: 20, line: KANJI_NO_SERVER_NOTICE });
  });

  it('is unavailable for a pool with too few kanji altogether, plan or none', () => {
    const kanaOnly = [card('k1', null), card('k2', null), card('one', '猫')];
    for (const p of [null, plan('k1', 'k2', 'one')]) {
      const a = kanjiAvailability(kanaOnly, p);
      expect(a.available).toBe(false);
      expect(a.count).toBe(1);
      expect(a.line).toContain('the words of this pool have 1');
      expect(a.line).not.toContain('Reading'); // playing Reading would not help
    }
  });

  it('counts the kanji of an imported card that carries no kanjiParts', () => {
    const custom: Card[] = cards(KANJI_MODE_MIN_KANJI).map((c) => ({ ...c, jlpt: null, source: 'custom' }));
    expect(custom.every((c) => c.kanjiParts === undefined)).toBe(true);
    expect(kanjiAvailability(custom, plan(...custom.map((c) => c.id))).available).toBe(true);
  });
});

describe('the revenge pool in kanji mode: the debt is a kanji', () => {
  const entries = (pool: readonly RevengePoolEntry[]) => pool.map((e) => [e.kanji, e.card.id, e.drops]);

  it('a landing owes the kanji, and keeps the word it was dropped from to show', () => {
    const pool = updateRevengePool([], landed('学', gakkou), 'kanji');
    expect(pool).toEqual([{ card: gakkou, mode: 'kanji', drops: 1, forgot: false, kanji: '学' }]);
  });

  it('two kanji dropped from one word are two debts', () => {
    const pool = [landed('学', gakkou), landed('校', gakkou)]
      .reduce<readonly RevengePoolEntry[]>((p, e) => updateRevengePool(p, e, 'kanji'), []);
    expect(entries(pool)).toEqual([['校', 'gakkou', 1], ['学', 'gakkou', 1]]);
  });

  it('the same kanji dropped from another word is the same debt, now showing the newer word', () => {
    const pool = [landed('学', gakkou), landed('校', koukou), landed('学', gakusei)]
      .reduce<readonly RevengePoolEntry[]>((p, e) => updateRevengePool(p, e, 'kanji'), []);
    expect(entries(pool)).toEqual([['学', 'gakusei', 2], ['校', 'koukou', 1]]);
  });

  it('clearing the kanji settles it, whichever word it fell from and whichever word was typed', () => {
    const owed = updateRevengePool(updateRevengePool([], landed('学', gakkou), 'kanji'), landed('校', gakkou), 'kanji');
    // 学 falls again out of 学生 and is cleared by typing 学校.
    const after = updateRevengePool(owed, cleared('学', gakusei, gakkou), 'kanji');
    expect(entries(after)).toEqual([['校', 'gakkou', 1]]);
  });

  it('clearing another kanji with the owed kanji’s own word settles nothing', () => {
    const owed = updateRevengePool([], landed('学', gakkou), 'kanji');
    // 校 falls from 学校 and 学校 is typed: the card matches, the kanji does not.
    expect(updateRevengePool(owed, cleared('校', gakkou, gakkou), 'kanji')).toBe(owed);
  });

  it('is its own mode: a kanji debt and a word debt on one card do not touch', () => {
    const wordMiss: GameEvent = { type: 'wordMissed', word: { ...falling('学', gakkou), kanji: undefined, answers: undefined }, lapse: false, light: 'plain' };
    const both = updateRevengePool(updateRevengePool([], landed('学', gakkou), 'kanji'), wordMiss, 'reading');
    expect(owedInMode(both, 'kanji')).toHaveLength(1);
    expect(owedInMode(both, 'reading')).toEqual([{ card: gakkou, mode: 'reading', drops: 1, forgot: false }]);
    const kill: GameEvent = { type: 'wordKilled', word: wordMiss.type === 'wordMissed' ? wordMiss.word : falling('学', gakkou), msToKill: 1, msOnWord: 1, points: 1, speedBonus: 0, combo: 1, relit: false };
    expect(owedInMode(updateRevengePool(both, kill, 'reading'), 'kanji')).toHaveLength(1);
    expect(owedInMode(updateRevengePool(both, cleared('学', gakkou, gakusei), 'kanji'), 'reading')).toHaveLength(1);
  });
});

describe('slowest clears in kanji mode: one entry per kanji, showing the word typed', () => {
  it('lists the kanji with the word that cleared it, not the word it was drawn from', () => {
    const log = updateSlowestClears(EMPTY_SLOW_CLEAR_LOG, cleared('学', gakkou, gakusei, 0, 6000), 6000);
    expect(pickSlowestClears(log.clears)).toEqual([{ card: gakusei, ms: 6000, kanji: '学' }]);
  });

  it('keeps a kanji’s slowest clear across different words', () => {
    let log = updateSlowestClears(EMPTY_SLOW_CLEAR_LOG, cleared('学', gakkou, gakkou, 0, 5000), 5000);
    log = updateSlowestClears(log, cleared('学', gakusei, gakusei, 5000, 12_000), 12_000);
    log = updateSlowestClears(log, cleared('学', gakkou, gakkou, 12_000, 13_000), 13_000);
    expect(pickSlowestClears(log.clears)).toEqual([{ card: gakusei, ms: 7000, kanji: '学' }]);
  });

  it('two kanji cleared with the same word are two entries', () => {
    let log = updateSlowestClears(EMPTY_SLOW_CLEAR_LOG, cleared('学', gakkou, gakkou, 0, 5000), 5000);
    log = updateSlowestClears(log, cleared('校', gakkou, gakkou, 5000, 10_000), 10_000);
    expect(pickSlowestClears(log.clears).map((c) => c.kanji)).toEqual(['学', '校']);
  });

  it('leaves out a kanji still owed, by the kanji and not by the card', () => {
    let log = updateSlowestClears(EMPTY_SLOW_CLEAR_LOG, cleared('学', gakkou, gakkou, 0, 5000), 5000);
    log = updateSlowestClears(log, cleared('校', gakkou, gakkou, 5000, 10_000), 10_000);
    expect(pickSlowestClears(log.clears, new Set(['校'])).map((c) => c.kanji)).toEqual(['学']);
    expect(pickSlowestClears(log.clears, new Set(['gakkou'])).map((c) => c.kanji)).toEqual(['学', '校']);
  });
});

describe('the voice in kanji mode: the word shown at that moment', () => {
  const fakePlayer = () => ({ speak: vi.fn(), warm: vi.fn() }) satisfies Pick<Speech, 'speak' | 'warm'>;

  it('says the word that was typed when a kanji is cleared', () => {
    const player = fakePlayer();
    attachSpeech(player)(cleared('学', gakkou, gakusei));
    expect(player.speak.mock.calls.map(([c]) => c.id)).toEqual(['gakusei']);
  });

  it('says the word the kanji was drawn from when it lands', () => {
    const player = fakePlayer();
    attachSpeech(player)(landed('学', gakkou));
    expect(player.speak.mock.calls.map(([c]) => c.id)).toEqual(['gakkou']);
  });

  it('fetches a falling kanji’s first few answers as it appears, and says nothing', () => {
    const player = fakePlayer();
    const many = Array.from({ length: 9 }, (_, i) => card(`w${i}`, `学${i}`));
    const word = { ...falling('学', many[0]), answers: many.map(kanjiAnswer) };
    attachSpeech(player)({ type: 'wordSpawned', word });
    expect(player.warm.mock.calls.map(([c]) => c.id)).toEqual(['w0', 'w1', 'w2', 'w3']);
    expect(player.speak).not.toHaveBeenCalled();
  });

  it('a word of another mode appearing fetches nothing', () => {
    const player = fakePlayer();
    attachSpeech(player)({ type: 'wordSpawned', word: { ...falling('学', gakkou), kanji: undefined, answers: undefined } });
    expect(player.warm).not.toHaveBeenCalled();
  });
});
