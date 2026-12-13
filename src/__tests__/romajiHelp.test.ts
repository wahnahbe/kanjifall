import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getKanaSolid, refreshKanaSolid, scriptsRead, resetKanaSolid, romajiDefault, romajiFor, ROMAJI_OFF_FROM_READING_RUNS,
} from '../romajiHelp';
import type { Today } from '../shared/api';

/** Kana PRD R6, kana phase 1 design §6. */
describe('romajiFor', () => {
  const solid = new Set(['が', 'こ', 'う']);

  it('Always shows the whole reading, Off never', () => {
    expect(romajiFor('がっこう', 'always', solid)).toBe('gakkou');
    expect(romajiFor('がっこう', 'off', new Set())).toBeNull();
  });

  it('Auto shows nothing once every kana of the reading is solid, っ aside', () => {
    expect(romajiFor('がっこう', 'auto', solid)).toBeNull();
  });

  it('Auto shows the whole reading while any kana of it is not solid', () => {
    expect(romajiFor('きょう', 'auto', new Set(['う']))).toBe('kyou');
    expect(romajiFor('きょう', 'auto', new Set(['き', 'う']))).toBe('kyou'); // き is not きょ
  });

  it('Auto keeps romaji on katakana, which phase 1 does not teach', () => {
    expect(romajiFor('コーヒー', 'auto', solid)).toBe('koohii');
  });

  it('Auto with the solid kana unknown (server down) shows it, as Always', () => {
    expect(romajiFor('がっこう', 'auto', null)).toBe('gakkou');
  });

  it('unset reads as Always', () => {
    expect(romajiFor('がっこう', undefined, solid)).toBe('gakkou');
  });
});

describe('romajiDefault', () => {
  const today = (readingRuns?: number): Today =>
    ({ newWords: 0, dailyWordGoal: 20, streakDays: 0, playedToday: false, runs: readingRuns, readingRuns });

  it('is Off from 50 Reading runs, so the owner sees no change, and Auto below', () => {
    expect(ROMAJI_OFF_FROM_READING_RUNS).toBe(50);
    expect(romajiDefault(today(50))).toBe('off');
    expect(romajiDefault(today(49))).toBe('auto');
    expect(romajiDefault(today(0))).toBe('auto');
  });

  it('decides nothing without an answer that counts runs', () => {
    expect(romajiDefault(null)).toBeNull();
    expect(romajiDefault(today(undefined))).toBeNull();
  });
});

describe('the solid kana', () => {
  afterEach(() => {
    resetKanaSolid();
    vi.restoreAllMocks();
  });

  it('are fetched and kept', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ solid: ['あ', 'か'] })));
    await refreshKanaSolid();
    expect(getKanaSolid()).toEqual(new Set(['あ', 'か']));
  });

  it('stay unknown with the server down', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('down'));
    await refreshKanaSolid();
    expect(getKanaSolid()).toBeNull();
  });
});

describe('a hiragana reader who does not read katakana (kana phase 2 design §6)', () => {
  const hiraganaOnly = scriptsRead({ kanaAnswer: 'yes', katakanaAnswer: 'no' });

  it('counts every hiragana as read on Auto, and shows romaji under a loanword until its katakana are solid', () => {
    expect(romajiFor('ねこ', 'auto', new Set(), hiraganaOnly)).toBeNull();
    expect(romajiFor('カメラ', 'auto', new Set(), hiraganaOnly)).toBe('kamera');
    expect(romajiFor('カメラ', 'auto', new Set(['カ', 'メ', 'ラ']), hiraganaOnly)).toBeNull();
  });

  it('still reads hiragana with the server down, and shows romaji for katakana then', () => {
    expect(romajiFor('ねこ', 'auto', null, hiraganaOnly)).toBeNull();
    expect(romajiFor('カメラ', 'auto', null, hiraganaOnly)).toBe('kamera');
  });

  it('reads no script for any other answer', () => {
    expect(scriptsRead({ kanaAnswer: 'yes', katakanaAnswer: 'yes' }).size).toBe(0);
    expect(scriptsRead({ kanaAnswer: 'yes' }).size).toBe(0); // answered before phase 2: help is Off anyway
    expect(scriptsRead({ kanaAnswer: 'no' }).size).toBe(0);
    expect(romajiFor('ねこ', 'auto', new Set(), scriptsRead({ kanaAnswer: 'little' }))).toBe('neko');
  });

  it('does not change Always or Off', () => {
    expect(romajiFor('ねこ', 'always', null, hiraganaOnly)).toBe('neko');
    expect(romajiFor('カメラ', 'off', null, hiraganaOnly)).toBeNull();
  });
});
