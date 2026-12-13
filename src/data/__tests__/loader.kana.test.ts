import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearDataCache, isKanaPool, loadPool, poolFitsMode, POOL_LABELS } from '../loader';
import { KANA_CARDS, KANA_LIST_VERSION } from '../../shared/kana';

/** Kana phase 1 design §2.3, §2.4. */
describe('the kana pools', () => {
  afterEach(() => {
    clearDataCache();
    vi.restoreAllMocks();
  });

  it('load from the table in code, without a fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { cards, listVersion } = await loadPool('hiragana');
    expect(cards).toEqual(KANA_CARDS.hiragana);
    expect(cards).not.toBe(KANA_CARDS.hiragana); // a copy: the table stays as it is
    expect(listVersion).toBe(KANA_LIST_VERSION);
    expect(fetchSpy).not.toHaveBeenCalled();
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
