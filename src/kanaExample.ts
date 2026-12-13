import { toRomaji } from 'wanakana';
import type { Card } from './engine/types';
import { KANA_FIXED_EXAMPLES, kanaUnits, type KanaExample } from './shared/kana';

/** A reading written in hiragana alone (a long-vowel mark allowed). */
const HIRAGANA_ONLY = /^[ぁ-ゖー]+$/;

/**
 * The example word for a kana's ceremony (kana phase 1 design §5.1): from
 * `words` (the N5 cards), one whose reading is all hiragana and has the kana
 * as one of its units, shown in kana whatever its kanji form. The first by:
 * fewest kana the player has not met (`met` holds glyphs: the kana met
 * before and those of this ceremony), then the shortest reading, then card
 * id, so the same kana on the same history always gets the same word. A
 * kana with a written example (を) gets that; one with no candidate, null.
 */
export function chooseKanaExample(kana: string, words: readonly Card[], met: ReadonlySet<string>): KanaExample | null {
  const fixed = KANA_FIXED_EXAMPLES[kana];
  if (fixed !== undefined) return fixed;
  let best: { card: Card; reading: string; unmet: number } | null = null;
  for (const card of words) {
    const reading = card.kana[0];
    if (!HIRAGANA_ONLY.test(reading)) continue;
    const units = kanaUnits(reading);
    if (!units.includes(kana)) continue;
    const unmet = units.filter((unit) => unit !== kana && !met.has(unit)).length;
    if (best === null || isBetter({ card, reading, unmet }, best)) best = { card, reading, unmet };
  }
  if (best === null) return null;
  return { kana: best.reading, romaji: toRomaji(best.reading), gloss: best.card.gloss };
}

function isBetter(
  a: { card: Card; reading: string; unmet: number },
  b: { card: Card; reading: string; unmet: number },
): boolean {
  if (a.unmet !== b.unmet) return a.unmet < b.unmet;
  if (a.reading.length !== b.reading.length) return a.reading.length < b.reading.length;
  return a.card.id < b.card.id;
}
