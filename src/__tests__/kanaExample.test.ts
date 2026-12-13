import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { levelFileSchema, toCards } from '../data/schema';
import type { Card } from '../engine/types';
import { chooseKanaExample } from '../kanaExample';
import { KANA_CARDS, kanaUnits } from '../shared/kana';

/** Kana phase 1 design §5.1 (the example) and §6.2 (the units). */

const level = (n: number) => toCards(levelFileSchema.parse(JSON.parse(readFileSync(`public/data/jlpt-n${n}.json`, 'utf8'))));
const N5 = level(5);
const ALL = [5, 4, 3, 2].flatMap(level);
const WITHOUT_HIRAGANA = 'にゃ ひゅ みゅ びゃ びゅ ぴゃ ぴゅ';
const word = (id: string, kana: string, gloss = id): Card =>
  ({ id, kanji: null, kana: [kana], gloss, pos: 'n', jlpt: 5, source: 'jlpt' });

describe('kanaUnits', () => {
  it('keeps a kana and its small ゃゅょ together', () => {
    expect(kanaUnits('きょう')).toEqual(['きょ', 'う']);
    expect(kanaUnits('しゃしん')).toEqual(['しゃ', 'し', 'ん']);
  });

  it('skips っ, ッ and ー, which are not kana of their own', () => {
    expect(kanaUnits('がっこう')).toEqual(['が', 'こ', 'う']);
    expect(kanaUnits('コーヒー')).toEqual(['コ', 'ヒ']);
  });

  it('joins the extended katakana the table has', () => {
    expect(kanaUnits('パーティー')).toEqual(['パ', 'ティ']);
  });

  it('skips what the table does not hold', () => {
    expect(kanaUnits('猫ねこ。')).toEqual(['ね', 'こ']);
  });
});

describe('chooseKanaExample', () => {
  it('prefers a word whose every kana is met, then the shortest, then the id', () => {
    const words = [word('w1', 'かいしゃ'), word('w2', 'あか'), word('w3', 'かお'), word('w0', 'いか')];
    // Nothing met but か: あか, いか and かお each have one kana unmet; shortest
    // tie, so the id decides.
    expect(chooseKanaExample('か', words, new Set(['か']))?.kana).toBe('いか');
    // With お met, かお has none unmet and wins.
    expect(chooseKanaExample('か', words, new Set(['か', 'お']))?.kana).toBe('かお');
  });

  it('matches whole units: き is not exampled by a きゃ word', () => {
    const words = [word('w1', 'きゃく'), word('w2', 'きく')];
    expect(chooseKanaExample('き', words, new Set())?.kana).toBe('きく');
    expect(chooseKanaExample('きゃ', words, new Set())?.kana).toBe('きゃく');
  });

  it('shows the word in kana with its romaji and gloss, and skips readings that are not all hiragana', () => {
    const words = [word('w1', 'カメラ', 'camera'), { ...word('w2', 'かさ', 'umbrella'), kanji: '傘' }];
    expect(chooseKanaExample('か', words, new Set())).toEqual({ kana: 'かさ', romaji: 'kasa', gloss: 'umbrella' });
  });

  it('gives を its written phrase', () => {
    expect(chooseKanaExample('を', N5, new Set())).toEqual({ kana: 'ほんを よむ', romaji: 'hon o yomu', gloss: 'read a book' });
  });

  it('finds an N5 example for every base hiragana', () => {
    const base = KANA_CARDS.hiragana.filter((c) => (c.tier ?? 0) <= 10);
    expect(base).toHaveLength(46);
    const without = base.filter((c) => chooseKanaExample(c.kana[0], N5, new Set()) === null).map((c) => c.kana[0]);
    expect(without).toEqual([]);
  });

  it('lists the hiragana with no example in any level', () => {
    const without = KANA_CARDS.hiragana.filter((c) => chooseKanaExample(c.kana[0], ALL, new Set()) === null).map((c) => c.kana[0]);
    // Recorded so a data change that loses one is seen. They show no example.
    expect(without.join(' ')).toBe(WITHOUT_HIRAGANA);
  });

  it('takes N5 first, and the other levels only when N5 has none (phase 2 design §2)', () => {
    const words: Card[] = [
      { ...word('w4', 'いか'), jlpt: 4 }, { ...word('w5', 'かいしゃ'), jlpt: 5 }, { ...word('w3', 'か'), jlpt: 3 },
    ];
    expect(chooseKanaExample('か', words, new Set())?.kana).toBe('かいしゃ');
    // Both have nothing unmet with い met: the easier level wins over the shorter word.
    expect(chooseKanaExample('か', words.filter((w) => w.jlpt !== 5), new Set(['い']))?.kana).toBe('いか');
  });

  it("gives a katakana a word written in katakana, and ヌ its written one", () => {
    const camera = chooseKanaExample('カ', ALL, new Set(['カ', 'メ', 'ラ']));
    expect(camera?.kana).toMatch(/^[ァ-ヺー]+$/);
    expect(camera?.kana).toContain('カ');
    expect(chooseKanaExample('ヌ', ALL, new Set())).toEqual({ kana: 'カヌー', romaji: 'kanuu', gloss: 'canoe' });
    expect(chooseKanaExample('ヲ', ALL, new Set())).toBeNull();
    expect(chooseKanaExample('か', [word('w', 'カメラ')], new Set())).toBeNull(); // not hiragana
  });

  it('finds an example for every base katakana but ヲ', () => {
    const base = KANA_CARDS.katakana.filter((c) => (c.tier ?? 0) <= 10);
    const without = base.filter((c) => chooseKanaExample(c.kana[0], ALL, new Set()) === null).map((c) => c.kana[0]);
    expect(without).toEqual(['ヲ']);
  });
});
