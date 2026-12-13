import type { Card, GameMode } from '../engine/types';

/** What falls in listening mode in place of the word: a brush circle that
 *  says nothing about it. It is drawn as text, in the word face, so it takes
 *  every state a word shows (plain, lit, dark, the approach, the target, the
 *  lapse) from the code that already draws them for a glyph. */
export const LISTENING_MARK = '〇';

const FIELD_TEXT: Record<GameMode, (card: Card) => string> = {
  reading: (card) => card.kanji ?? card.kana[0],
  recall: (card) => card.gloss,
  listening: () => LISTENING_MARK,
  // Kanji mode draws one kanji of the word (the sprite and the stage take it
  // from the airborne word); this is only what a word without one would show.
  kanji: (card) => card.kanji ?? card.kana[0],
  // Kana mode: the kana itself (kana phase 1 design §2.1).
  kana: (card) => card.kana[0],
};

/** The text a word shows on the field while it falls: its kanji in reading
 *  mode (kana for a kana-only card), its gloss in recall, in listening the
 *  same mark for every word, and in kana mode the kana. One rule for the sprite and for the glyph
 *  copies the stage rebuilds after the sprite is gone. */
export function fieldText(card: Card, mode: GameMode): string {
  return FIELD_TEXT[mode](card);
}
