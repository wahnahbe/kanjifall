import type { Card, KanjiPart } from './types';

/** The same range scripts/build-data.ts takes `kanjiParts` from. It leaves out
 *  the iteration mark 々 (U+3005), which stands for a kanji and is not one. */
const KANJI = /[一-鿿㐀-䶿]/;

/**
 * The kanji a card can drop in kanji mode: each different kanji of its written
 * form, in order, with the short meaning the data gives it. They are read off
 * `card.kanji`, not off `kanjiParts`, so an imported card (which has no parts)
 * still has its kanji; it only falls without a caption. A kana-only card has
 * none.
 */
export function kanjiOf(card: Card): KanjiPart[] {
  if (card.kanji === null) return [];
  const meanings = new Map((card.kanjiParts ?? []).map((p) => [p.char, p.meaning]));
  return [...new Set([...card.kanji].filter((ch) => KANJI.test(ch)))]
    .map((char) => ({ char, meaning: meanings.get(char) ?? null }));
}

/** Does the card's written form use this kanji? The test for "a word that
 *  contains it": any such card's reading clears the kanji. */
export function hasKanji(card: Card, char: string): boolean {
  return card.kanji !== null && card.kanji.includes(char);
}

/**
 * Fewest different kanji a kanji-mode run needs. It is the most words that
 * can be in the air at once (DEFAULT_CONFIG.maxAirborne) and the size of wave
 * 2: with fewer, the same kanji has to hang in the air twice and every wave is
 * the same handful, which is drill and not play. It is also about what two
 * Reading runs teach (six new words a run), so the mode opens early.
 */
export const KANJI_MODE_MIN_KANJI = 6;

/**
 * How many different kanji a kanji-mode run over `cards` could drop. `seenIds`
 * is the set of cards the player has been introduced to (the plan's seen
 * list); null means it is not known (no server), and then every card counts,
 * as every card is playable in the other modes without a plan.
 */
export function countPlayableKanji(cards: readonly Card[], seenIds: ReadonlySet<string> | null): number {
  const chars = new Set<string>();
  for (const card of cards) {
    if (seenIds !== null && !seenIds.has(card.id)) continue;
    for (const part of kanjiOf(card)) chars.add(part.char);
  }
  return chars.size;
}
