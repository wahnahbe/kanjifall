import { describe, expect, it } from 'vitest';
import { cardSchema } from '../schema';
import { InputBuffer } from '../../engine/InputBuffer';
import { normalizeReading } from '../../engine/matcher';
import { ALL_KANA_CARDS, KANA_CARDS, kanaClipName, kanaSound, kanaSounds } from '../../shared/kana';

/** What the input buffer makes of a spelling, committed as Enter would. */
function typed(romaji: string): string {
  const buffer = new InputBuffer();
  for (const ch of romaji) buffer.pushKey(ch);
  return buffer.commitKana();
}

const suffix = (id: string) => id.replace(/^kana-[hk]-/, '');

describe('the kana table (phase 0 design §2)', () => {
  it('holds 104 hiragana and 116 katakana, every one a valid card', () => {
    expect(KANA_CARDS.hiragana).toHaveLength(104);
    expect(KANA_CARDS.katakana).toHaveLength(116);
    for (const card of ALL_KANA_CARDS) {
      expect(cardSchema.safeParse(card).success, card.id).toBe(true);
      expect(card).toMatchObject({ kanji: null, jlpt: null, pos: 'kana', source: 'kana' });
      expect(card.kana).toHaveLength(1);
    }
  });

  it('gives every card a unique id of the documented shape', () => {
    const ids = ALL_KANA_CARDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^kana-[hk]-[a-z]+$/);
    expect(KANA_CARDS.hiragana.every((c) => c.id.startsWith('kana-h-'))).toBe(true);
    expect(KANA_CARDS.katakana.every((c) => c.id.startsWith('kana-k-'))).toBe(true);
  });

  it('numbers tiers 1–21 for hiragana and 1–24 for katakana, with no gaps', () => {
    const tiers = (script: 'hiragana' | 'katakana') => [...new Set(KANA_CARDS[script].map((c) => c.tier))];
    expect(tiers('hiragana')).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
    expect(tiers('katakana')).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
  });

  it('puts the same kana in the same tiers in both scripts, 1 to 21', () => {
    const shared = KANA_CARDS.katakana.filter((c) => c.tier! <= 21);
    expect(shared.map((c) => [suffix(c.id), c.tier])).toEqual(KANA_CARDS.hiragana.map((c) => [suffix(c.id), c.tier]));
    for (const [i, card] of shared.entries()) {
      expect(normalizeReading(card.kana[0])).toBe(KANA_CARDS.hiragana[i].kana[0]);
    }
  });

  it('types each kana by its id suffix', () => {
    for (const card of ALL_KANA_CARDS) {
      expect(normalizeReading(typed(suffix(card.id))), card.id).toBe(normalizeReading(card.kana[0]));
    }
  });

  it('has 113 distinct sounds, shared across scripts and by same-sound kana', () => {
    expect(kanaSounds()).toHaveLength(113);
    expect(kanaSound({ id: 'kana-h-ka' })).toBe('ka');
    expect(kanaSound({ id: 'kana-k-ka' })).toBe('ka');
    expect(kanaSound({ id: 'kana-h-di' })).toBe('ji');
    expect(kanaSound({ id: 'kana-h-du' })).toBe('zu');
    expect(kanaSound({ id: 'kana-k-wo' })).toBe('o');
    expect(kanaSound({ id: 'kana-k-thi' })).toBe('ti');
    expect(kanaSound({ id: 'kana-k-who' })).toBe('wo');
    expect(kanaSound({ id: 'jm-1000050' })).toBeNull();
    expect(kanaClipName('ka')).toBe('kana-ka');
  });

  it('glosses the three kana whose Hepburn types another kana with how to type them', () => {
    const gloss = (id: string) => ALL_KANA_CARDS.find((c) => c.id === id)!.gloss;
    expect(gloss('kana-k-thi')).toBe('ti (type thi)');
    expect(gloss('kana-k-dhi')).toBe('di (type dhi)');
    expect(gloss('kana-k-who')).toBe('wo (type who)');
    expect(gloss('kana-h-di')).toBe('ji');
    expect(gloss('kana-h-wo')).toBe('wo');
    expect(gloss('kana-h-shi')).toBe('shi');
  });
});
