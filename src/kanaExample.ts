import { toRomaji } from 'wanakana';
import type { Card } from './engine/types';
import { KANA_FIXED_EXAMPLES, kanaUnits, readingScript, type KanaExample } from './shared/kana';

interface Candidate { card: Card; reading: string; unmet: number; level: number }

/**
 * The example word for a kana's ceremony (kana phase 1 design §5.1, phase 2
 * §2): from `words` (the JLPT cards), one whose reading is written in the
 * kana's own script alone and has the kana as one of its units, shown in kana
 * whatever its kanji form. N5 first; only when N5 has none, the other levels.
 * Then the first by: fewest kana the player has not met (`met` holds glyphs:
 * the kana met before and those of this ceremony), the easier level, the
 * shorter reading, card id, so the same kana on the same history always gets
 * the same word. A kana with a written example (を, ヌ) gets that; one with
 * no candidate, null.
 */
export function chooseKanaExample(kana: string, words: readonly Card[], met: ReadonlySet<string>): KanaExample | null {
  const fixed = KANA_FIXED_EXAMPLES[kana];
  if (fixed !== undefined) return fixed;
  const script = readingScript(kana);
  if (script === null) return null;
  const candidates: Candidate[] = [];
  for (const card of words) {
    const reading = card.kana[0];
    if (readingScript(reading) !== script) continue;
    const units = kanaUnits(reading);
    if (!units.includes(kana)) continue;
    const unmet = units.filter((unit) => unit !== kana && !met.has(unit)).length;
    candidates.push({ card, reading, unmet, level: card.jlpt ?? 0 });
  }
  const n5 = candidates.filter((c) => c.level === 5);
  const pool = n5.length > 0 ? n5 : candidates;
  let best: Candidate | null = null;
  for (const candidate of pool) if (best === null || isBetter(candidate, best)) best = candidate;
  if (best === null) return null;
  return { kana: best.reading, romaji: toRomaji(best.reading), gloss: best.card.gloss };
}

function isBetter(a: Candidate, b: Candidate): boolean {
  if (a.unmet !== b.unmet) return a.unmet < b.unmet;
  if (a.level !== b.level) return a.level > b.level; // N5 (5) is easier than N2 (2)
  if (a.reading.length !== b.reading.length) return a.reading.length < b.reading.length;
  return a.card.id < b.card.id;
}
