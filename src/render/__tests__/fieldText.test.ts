import { describe, expect, it } from 'vitest';
import type { Card } from '../../engine/types';
import { fieldText, LISTENING_MARK } from '../fieldText';

const neko: Card = { id: 'neko', kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'noun', jlpt: 5, source: 'jlpt' };
const sore: Card = { id: 'sore', kanji: null, kana: ['それ', 'そいつ'], gloss: 'that', pos: 'pron', jlpt: 5, source: 'jlpt' };

describe('fieldText: what a falling word shows', () => {
  it('reading: the kanji, or the kana of a kana-only card', () => {
    expect(fieldText(neko, 'reading')).toBe('猫');
    expect(fieldText(sore, 'reading')).toBe('それ');
  });

  it('recall: the gloss', () => {
    expect(fieldText(neko, 'recall')).toBe('cat');
  });

  it('listening: the same mark for every word, with nothing of the word in it', () => {
    expect(fieldText(neko, 'listening')).toBe(LISTENING_MARK);
    expect(fieldText(sore, 'listening')).toBe(LISTENING_MARK);
    for (const card of [neko, sore]) {
      for (const given of [card.kanji, ...card.kana, card.gloss]) {
        if (given !== null) expect(LISTENING_MARK).not.toContain(given);
      }
    }
  });
});
