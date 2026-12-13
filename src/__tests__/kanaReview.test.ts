import { describe, expect, it } from 'vitest';
import type { FetchedPlan } from '../data/planClient';
import { BASE_KANA_GLYPHS, kanaReviewAvailability, needsKanaReviewCheck } from '../kanaReview';

/** Kana phase 5 design §2.2 and §3.2: whether a review of met kana can be played. */

const plan = (seen: string[]): FetchedPlan => ({
  newCardIds: [], seenCards: seen.map((id) => ({ id, weight: 1 })), tiers: [], runBudget: 0, perWaveNewCap: 0,
});

describe('kanaReviewAvailability', () => {
  it('holds listening on a kana pool until a kana of the script is met', () => {
    expect(kanaReviewAvailability('hiragana', 'listening', plan([]), null))
      .toEqual({ available: false, line: 'Meet some hiragana in Kana mode first.' });
    expect(kanaReviewAvailability('katakana', 'listening', plan(['kana-k-a', 'kana-k-i']), null))
      .toEqual({ available: true, line: 'The 2 katakana you have met, said aloud. Nothing new is taught.' });
  });

  it('does not hold listening when the server cannot say', () => {
    expect(kanaReviewAvailability('hiragana', 'listening', null, null)).toBeNull();
  });

  it('opens Both scripts once all 92 base kana are solid, and says how many are', () => {
    expect(BASE_KANA_GLYPHS).toHaveLength(92);
    const almost = new Set(BASE_KANA_GLYPHS.slice(1));
    expect(kanaReviewAvailability('kana-mix', 'kana', null, almost)).toEqual({
      available: false, line: "Opens when both scripts' first ten rows are solid: 91 of 92 are.",
    });
    expect(kanaReviewAvailability('kana-mix', 'kana', null, new Set(BASE_KANA_GLYPHS))?.available).toBe(true);
    expect(kanaReviewAvailability('kana-mix', 'kana', null, null)).toBeNull();
  });

  it('has nothing to say about other pools and modes', () => {
    expect(needsKanaReviewCheck('hiragana', 'kana')).toBe(false);
    expect(needsKanaReviewCheck('n5', 'listening')).toBe(false);
    expect(needsKanaReviewCheck('hiragana', 'listening')).toBe(true);
    expect(needsKanaReviewCheck('kana-mix', 'kana')).toBe(true);
    expect(kanaReviewAvailability('n5', 'listening', plan([]), null)).toBeNull();
  });
});
