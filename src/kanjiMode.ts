import { countPlayableKanji, KANJI_MODE_MIN_KANJI } from './engine/kanji';
import type { Card, EnginePlan } from './engine/types';

/** The run notice of a kanji-mode run started without a plan. */
export const KANJI_NO_SERVER_NOTICE =
  'The server is not answering, so kanji fall from every word in this pool, met or not.';

export interface KanjiAvailability {
  /** Different kanji a run could drop. */
  count: number;
  available: boolean;
  /** What the run chooser says under the modes: why the mode cannot be
   *  played, or what it will draw from. */
  line: string;
}

/**
 * Whether kanji mode can be played over `cards`, and the plain sentence that
 * says so (the run chooser shows it; App refuses a run on the same answer).
 *
 * The kanji come from the words the player has been introduced to: the
 * plan's seen cards. A kanji whose words they have never met is not a fair
 * question, and this mode teaches no words. So with too few met words it is
 * unavailable, and the way to open it is to play Reading.
 *
 * `plan` null means the server did not answer and nobody can say what has
 * been met. The other modes then play the whole pool without introductions
 * (gameplay never depends on the API), and so does this one, said plainly.
 * A pool with too few kanji altogether (a short or kana-only list) is
 * unavailable either way.
 */
export function kanjiAvailability(cards: readonly Card[], plan: Pick<EnginePlan, 'seenCards'> | null): KanjiAvailability {
  const inPool = countPlayableKanji(cards, null);
  if (inPool < KANJI_MODE_MIN_KANJI) {
    return {
      count: inPool,
      available: false,
      line: `Kanji mode needs ${KANJI_MODE_MIN_KANJI} different kanji, and the words of this pool have ${inPool}.`,
    };
  }
  if (plan === null) return { count: inPool, available: true, line: KANJI_NO_SERVER_NOTICE };
  const count = countPlayableKanji(cards, new Set(plan.seenCards.map((s) => s.id)));
  if (count < KANJI_MODE_MIN_KANJI) {
    return {
      count,
      available: false,
      line: `Kanji mode draws its kanji from words you have already met, and needs ${KANJI_MODE_MIN_KANJI} of them. `
        + `In this pool you have ${count} so far — play Reading first.`,
    };
  }
  return { count, available: true, line: `${count} kanji from the words you have met in this pool.` };
}
