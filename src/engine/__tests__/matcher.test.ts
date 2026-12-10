import { describe, expect, it } from 'vitest';
import type { AirborneWord, Card } from '../types';
import {
  findExactMatches, findKanjiKill, findKanjiPrefixMatches, findPrefixMatches, kanjiAnswer, matchesReading,
  normalizeReading, selectTarget,
} from '../matcher';

const card = (id: string, readings: string[], kanji: string | null = '字'): Card => ({
  id, kanji, kana: readings, gloss: 'x', pos: 'noun', jlpt: 5, source: 'jlpt',
});

const airborne = (id: number, c: Card, y: number): AirborneWord => ({
  instanceId: id, card: c, lane: 0, x: 0.5, y, speed: 0.1,
  spawnedAt: 0, firstKeyAt: null, backspaceCount: 0, hintShown: false, wasTargeted: false,
  light: 'plain', comeback: false,
});

describe('normalizeReading', () => {
  it('equates hiragana and katakana forms', () => {
    expect(normalizeReading('ネコ')).toBe(normalizeReading('ねこ'));
  });
  it('equates long-vowel-mark forms regardless of source script', () => {
    expect(normalizeReading('コーヒー')).toBe(normalizeReading('こーひー'));
  });
});

describe('findExactMatches', () => {
  const neko = airborne(1, card('a', ['ねこ']), 0.3);
  const koohii = airborne(2, card('b', ['コーヒー']), 0.5);

  it('matches any accepted reading', () => {
    const multi = airborne(3, card('c', ['いく', 'ゆく']), 0.2);
    expect(findExactMatches('ゆく', [multi])).toHaveLength(1);
    expect(findExactMatches('いく', [multi])).toHaveLength(1);
  });

  it('matches katakana words typed as hiragana with hyphen long vowels', () => {
    expect(findExactMatches('こーひー', [neko, koohii]).map((w) => w.instanceId)).toEqual([2]);
  });

  it('returns empty on no match', () => {
    expect(findExactMatches('いぬ', [neko])).toHaveLength(0);
  });

  it('empty and whitespace-only buffers match nothing', () => {
    expect(findExactMatches('', [neko])).toHaveLength(0);
    expect(findExactMatches('   ', [neko])).toHaveLength(0);
  });
});

describe('findPrefixMatches', () => {
  const benkyou = airborne(1, card('a', ['べんきょう']), 0.3);
  const bengoshi = airborne(2, card('b', ['べんごし']), 0.4);

  it('locks all words sharing the typed kana prefix', () => {
    expect(findPrefixMatches('べん', [benkyou, bengoshi])).toHaveLength(2);
  });

  it('ignores an unconverted romaji tail', () => {
    expect(findPrefixMatches('べんk', [benkyou, bengoshi])).toHaveLength(2);
  });

  it('empty converted prefix locks nothing', () => {
    expect(findPrefixMatches('k', [benkyou])).toHaveLength(0);
    expect(findPrefixMatches('', [benkyou])).toHaveLength(0);
  });

  it('non-empty prefix with no matching card locks nothing', () => {
    expect(findPrefixMatches('いぬ', [benkyou, bengoshi])).toHaveLength(0);
  });
});

describe('lenient acceptance (input-bug fix: naive-IME typings must kill)', () => {
  const onna = airborne(1, card('onna', ['おんな'], '女'), 0.4);
  const kinen = airborne(2, card('kinen', ['きんえん'], '禁煙'), 0.3);
  const kinnen = airborne(3, card('kinnen', ['きんねん'], '近年'), 0.5);
  const koohii = airborne(4, card('koohii', ['コーヒー'], null), 0.4);
  const katazukeru = airborne(5, card('katazukeru', ['かたづける'], '片付ける'), 0.4);

  it('accepts naive geminate-n typing (onna arrives as おんあ, kills おんな)', () => {
    expect(findExactMatches('おんあ', [onna]).map((w) => w.instanceId)).toEqual([1]);
  });

  it('an exact reading outranks another word\'s geminate-n alternate', () => {
    // Typed きんえん with BOTH 禁煙(きんえん) and 近年(きんねん) airborne → only 禁煙 matches.
    expect(findExactMatches('きんえん', [kinnen, kinen]).map((w) => w.instanceId)).toEqual([2]);
  });

  it('the geminate-n alternate applies when no exact match exists', () => {
    // Only 近年 airborne: typed きんえん (explicit-nn convention for きんねん) kills it.
    expect(findExactMatches('きんえん', [kinnen]).map((w) => w.instanceId)).toEqual([3]);
  });

  it('accepts all three long-vowel typings for コーヒー', () => {
    for (const typed of ['こおひい', 'こうひい', 'こーひー']) {
      expect(findExactMatches(typed, [koohii]), typed).toHaveLength(1);
    }
  });

  it('treats づ/ず (and ぢ/じ) as phonetically equivalent', () => {
    expect(findExactMatches('かたずける', [katazukeru])).toHaveLength(1);
  });

  it('handles geminate n before ゃゅょ compounds (shinnyuu → しんゆう kills 侵入)', () => {
    const shinnyuu = airborne(6, card('shinnyuu', ['しんにゅう'], '侵入'), 0.4);
    expect(findExactMatches('しんゆう', [shinnyuu]).map((w) => w.instanceId)).toEqual([6]);
  });

  it('the real word 親友(しんゆう) outranks 侵入\'s naive variant when both are airborne', () => {
    const shinnyuu = airborne(6, card('shinnyuu', ['しんにゅう'], '侵入'), 0.9);
    const shinyuu = airborne(7, card('shinyuu', ['しんゆう'], '親友'), 0.1);
    expect(findExactMatches('しんゆう', [shinnyuu, shinyuu]).map((w) => w.instanceId)).toEqual([7]);
  });

  it('the same-level steal pair 単位/単に resolves to the exact word', () => {
    const tanni = airborne(8, card('tanni', ['たんに'], '単に'), 0.9);
    const tani = airborne(9, card('tani', ['たんい'], '単位'), 0.1);
    expect(findExactMatches('たんい', [tanni, tani]).map((w) => w.instanceId)).toEqual([9]);
  });

  it('victims of steal pairs stay reachable via their exact readings', () => {
    const tanni = airborne(8, card('tanni', ['たんに'], '単に'), 0.9);
    const kinnen = airborne(10, card('kinnen', ['きんねん'], '近年'), 0.9);
    expect(findExactMatches('たんに', [tanni]).map((w) => w.instanceId)).toEqual([8]);
    expect(findExactMatches('きんねん', [kinnen]).map((w) => w.instanceId)).toEqual([10]);
  });

  it('locks on through alternate forms too', () => {
    expect(findPrefixMatches('こおひ', [koohii])).toHaveLength(1);
  });
});

describe('selectTarget', () => {
  it('picks the word closest to the floor (max y)', () => {
    const c = card('a', ['こうえん']);
    const high = airborne(1, c, 0.2);
    const low = airborne(2, c, 0.8);
    expect(selectTarget([high, low])?.instanceId).toBe(2);
  });
  it('returns null for empty input', () => {
    expect(selectTarget([])).toBeNull();
  });

  it('breaks equal-y ties by array order (first match wins)', () => {
    const c = card('a', ['こうえん']);
    const first = airborne(1, c, 0.5);
    const second = airborne(2, c, 0.5);
    expect(selectTarget([first, second])?.instanceId).toBe(1);
  });
});

describe('matchesReading (ceremony input)', () => {
  const neko = card('neko', ['ねこ'], '猫');
  const koohii = card('koohii', ['コーヒー'], null);

  it('accepts the canonical reading', () => {
    expect(matchesReading('ねこ', neko)).toBe(true);
  });

  it('accepts the same naive typings gameplay accepts', () => {
    expect(matchesReading('こおひい', koohii)).toBe(true);
    expect(matchesReading('こーひー', koohii)).toBe(true);
  });

  it('rejects a wrong or empty reading', () => {
    expect(matchesReading('いぬ', neko)).toBe(false);
    expect(matchesReading('', neko)).toBe(false);
  });
});

describe('recall synonyms (altKana)', () => {
  const ao = { ...airborne(1, card('ao', ['あお']), 0.6), altKana: ['あおい'] };
  const aoi = { ...airborne(2, card('aoi', ['あおい']), 0.2), altKana: ['あお'] };

  it('accepts a same-gloss reading when nothing airborne owns it', () => {
    expect(findExactMatches('あおい', [ao]).map((w) => w.instanceId)).toEqual([1]);
  });

  it("never lets a synonym outrank the word's own reading", () => {
    expect(findExactMatches('あお', [ao, aoi]).map((w) => w.instanceId)).toEqual([1]);
    expect(findExactMatches('あおい', [ao, aoi]).map((w) => w.instanceId)).toEqual([2]);
  });

  it('locks on while a synonym is being typed', () => {
    const neko = airborne(3, card('neko', ['ねこ']), 0.1);
    expect(findPrefixMatches('あおい', [ao, neko]).map((w) => w.instanceId)).toEqual([1]);
  });

  it('is ignored for words without synonyms', () => {
    expect(findExactMatches('あおい', [airborne(4, card('ao', ['あお']), 0.5)])).toEqual([]);
  });
});

describe('kanji mode: findKanjiKill and findKanjiPrefixMatches', () => {
  const gakkou = card('gakkou', ['がっこう'], '学校');
  const gakusei = card('gakusei', ['がくせい'], '学生');
  const koukou = card('koukou', ['こうこう'], '高校');
  /** A falling kanji: drawn from `source`, cleared by `answers` (source first). */
  const kanji = (id: number, char: string, y: number, source: Card, ...others: Card[]): AirborneWord => ({
    ...airborne(id, source, y), kanji: { char, meaning: null }, answers: [source, ...others].map(kanjiAnswer),
  });

  it('clears a kanji with the reading of any of its answers and names the card typed', () => {
    const gaku = kanji(1, '学', 0.3, gakkou, gakusei);
    expect(findKanjiKill('がっこう', [gaku])).toEqual({ word: gaku, answer: gakkou });
    expect(findKanjiKill('がくせい', [gaku])).toEqual({ word: gaku, answer: gakusei });
  });

  it('does not clear a kanji with a word that lacks it, or with nothing', () => {
    const gaku = kanji(1, '学', 0.3, gakkou, gakusei);
    expect(findKanjiKill('こうこう', [gaku])).toBeNull();
    expect(findKanjiKill('', [gaku])).toBeNull();
    expect(findKanjiKill('がっこ', [gaku])).toBeNull(); // a prefix is not an answer
  });

  it('two airborne kanji of the one typed word: only the lowest is cleared', () => {
    const gaku = kanji(1, '学', 0.3, gakkou, gakusei);
    const kou = kanji(2, '校', 0.7, gakkou, koukou);
    expect(findKanjiKill('がっこう', [gaku, kou])?.word).toBe(kou);
    expect(findKanjiKill('がっこう', [kou, gaku])?.word).toBe(kou); // whatever the spawn order
    // A word only one of them is in clears that one, lower or not.
    expect(findKanjiKill('がくせい', [gaku, kou])?.word).toBe(gaku);
  });

  it('the same kanji twice in the air: the lowest, and a tie goes to the first spawned', () => {
    const high = kanji(1, '学', 0.2, gakkou);
    const low = kanji(2, '学', 0.6, gakusei, gakkou);
    expect(findKanjiKill('がっこう', [high, low])?.word).toBe(low);
    const tied = kanji(3, '学', 0.6, gakkou);
    expect(findKanjiKill('がっこう', [low, tied])?.word).toBe(low);
  });

  it('an exact reading beats a naive-typing variant anywhere on the field', () => {
    // きんえん is 禁煙 exactly and 近年 (きんねん) only by the geminate-n variant.
    const kinen = card('kinen', ['きんえん'], '禁煙');
    const kinnen = card('kinnen', ['きんねん'], '近年');
    const en = kanji(1, '煙', 0.2, kinen);
    const nen = kanji(2, '年', 0.8, kinnen);
    expect(findKanjiKill('きんえん', [en, nen])).toEqual({ word: en, answer: kinen });
    // With no exact owner in the air the variant is accepted.
    expect(findKanjiKill('きんえん', [nen])).toEqual({ word: nen, answer: kinnen });
  });

  it('of two answers with one reading, the earlier in the kanji’s list is the answer', () => {
    const au = card('au', ['あう'], '会う');
    const deau = card('au2', ['あう'], '出会う');
    expect(findKanjiKill('あう', [kanji(1, '会', 0.3, deau, au)])?.answer).toBe(deau);
    expect(findKanjiKill('あう', [kanji(1, '会', 0.3, au, deau)])?.answer).toBe(au);
  });

  it('accepts the same script and long-vowel leniency as the other modes', () => {
    const koohii = card('koohii', ['コーヒー'], '珈琲');
    const word = kanji(1, '珈', 0.3, koohii);
    expect(findKanjiKill('こーひー', [word])?.answer).toBe(koohii);
    expect(findKanjiKill('こおひい', [word])?.answer).toBe(koohii);
  });

  it('prefix-locks every kanji with an answer the typed start could become', () => {
    const gaku = kanji(1, '学', 0.3, gakkou, gakusei);
    const kou = kanji(2, '校', 0.7, gakkou, koukou);
    expect(findKanjiPrefixMatches('が', [gaku, kou]).map((w) => w.instanceId)).toEqual([1, 2]);
    expect(findKanjiPrefixMatches('がく', [gaku, kou]).map((w) => w.instanceId)).toEqual([1]);
    expect(findKanjiPrefixMatches('こう', [gaku, kou]).map((w) => w.instanceId)).toEqual([2]);
    expect(findKanjiPrefixMatches('がっk', [gaku, kou]).map((w) => w.instanceId)).toEqual([1, 2]); // trailing romaji ignored
    expect(findKanjiPrefixMatches('', [gaku, kou])).toEqual([]);
    expect(findKanjiPrefixMatches('ね', [gaku, kou])).toEqual([]);
  });

  it('a word of another mode, with no answers, is never matched', () => {
    const plain = airborne(1, gakkou, 0.5);
    expect(findKanjiKill('がっこう', [plain])).toBeNull();
    expect(findKanjiPrefixMatches('が', [plain])).toEqual([]);
  });
});
