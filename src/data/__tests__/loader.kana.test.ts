import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearDataCache, isKanaPool, loadPool, poolFitsMode, POOL_LABELS } from '../loader';
import { KANA_CARDS, KANA_LIST_VERSION } from '../../shared/kana';

/** Kana phase 1 design §2.3, §2.4; phase 2 design §3.4. */
describe('the kana pools', () => {
  afterEach(() => {
    clearDataCache();
    vi.restoreAllMocks();
  });

  /** Serves the committed level files, as the dev server would. */
  const serveLevels = () =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const body = readFileSync(`public${String(url)}`, 'utf8');
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

  it("hold the script's kana from the table, then its kana words (phase 2 design §3.4)", async () => {
    serveLevels();
    const { cards, listVersion } = await loadPool('hiragana');
    expect(cards.slice(0, KANA_CARDS.hiragana.length)).toEqual(KANA_CARDS.hiragana);
    expect(listVersion).toBe(KANA_LIST_VERSION);
    const words = cards.slice(KANA_CARDS.hiragana.length);
    expect(KANA_CARDS.hiragana).toHaveLength(104);
    expect(words).toHaveLength(222);
    for (const w of words) {
      expect(w.source).toBe('jlpt');
      expect(w.kanji).toBeNull();
      expect(w.kana[0]).toMatch(/^[ぁ-ゖー]+$/);
    }
    const katakana = await loadPool('katakana');
    expect(katakana.cards.length - KANA_CARDS.katakana.length).toBe(334);
    expect(KANA_CARDS.katakana).toHaveLength(116);
    expect(katakana.cards.slice(KANA_CARDS.katakana.length).every((w) => /^[ァ-ヺー]+$/.test(w.kana[0]))).toBe(true);
  });

  it('copy the table, which stays as it is', async () => {
    serveLevels();
    const { cards } = await loadPool('hiragana');
    expect(cards).not.toBe(KANA_CARDS.hiragana);
    expect(KANA_CARDS.hiragana).toHaveLength(104);
  });

  it('are named', () => {
    expect(POOL_LABELS.hiragana).toBe('Hiragana');
    expect(POOL_LABELS.katakana).toBe('Katakana');
    expect(isKanaPool('hiragana')).toBe(true);
    expect(isKanaPool('n5')).toBe(false);
  });

  it('go with kana mode only, and kana mode with them only', () => {
    expect(poolFitsMode('hiragana', 'kana')).toBe(true);
    expect(poolFitsMode('katakana', 'kana')).toBe(true);
    expect(poolFitsMode('n5', 'kana')).toBe(false);
    expect(poolFitsMode('list:3', 'kana')).toBe(false);
    expect(poolFitsMode('revenge', 'kana')).toBe(false);
    for (const mode of ['reading', 'recall', 'listening', 'kanji'] as const) {
      expect(poolFitsMode('hiragana', mode)).toBe(false);
      expect(poolFitsMode('n5', mode)).toBe(true);
    }
  });
});
