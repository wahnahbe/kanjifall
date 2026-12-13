import type { FetchedPlan } from './data/planClient';
import { KANA_MIX_POOL, isKanaPool } from './data/loader';
import type { GameMode } from './engine/types';
import { KANA_CARDS, type KanaScript } from './shared/kana';

/**
 * Whether a review of met kana can be played yet, and the line the chooser
 * shows (kana phase 5 design §2.2, §3.2): listening on a kana pool, which
 * needs a met kana of the script, and Both scripts, which opens once both
 * scripts' base rows are solid. Null for any other pool and mode.
 */
export interface KanaReviewAvailability {
  available: boolean;
  line: string;
}

const SCRIPT_WORD: Record<KanaScript, string> = { hiragana: 'hiragana', katakana: 'katakana' };

/** The 92 base kana (rows 1 to 10) of both scripts. */
export const BASE_KANA_GLYPHS: readonly string[] = [...KANA_CARDS.hiragana, ...KANA_CARDS.katakana]
  .filter((card) => (card.tier ?? Infinity) <= 10)
  .map((card) => card.kana[0]);

export function needsKanaReviewCheck(pool: string, mode: GameMode): boolean {
  return (mode === 'listening' && isKanaPool(pool)) || pool === KANA_MIX_POOL;
}

export function kanaReviewAvailability(
  pool: string,
  mode: GameMode,
  plan: FetchedPlan | null,
  solidGlyphs: ReadonlySet<string> | null,
): KanaReviewAvailability | null {
  if (mode === 'listening' && isKanaPool(pool)) {
    // No plan (server down): nothing can be told about what was met, so the
    // run is not held; it falls back to every kana, as any no-plan run does.
    if (plan === null) return null;
    const met = plan.seenCards.length;
    return met === 0
      ? { available: false, line: `Meet some ${SCRIPT_WORD[pool]} in Kana mode first.` }
      : { available: true, line: `The ${met} ${SCRIPT_WORD[pool]} you have met, said aloud. Nothing new is taught.` };
  }
  if (pool === KANA_MIX_POOL && mode === 'kana') {
    if (solidGlyphs === null) return null;
    const solid = BASE_KANA_GLYPHS.filter((glyph) => solidGlyphs.has(glyph)).length;
    return solid < BASE_KANA_GLYPHS.length
      ? {
          available: false,
          line: `Opens when both scripts' first ten rows are solid: ${solid} of ${BASE_KANA_GLYPHS.length} are.`,
        }
      : { available: true, line: 'The 92 base kana of both scripts, look-alikes together. Nothing new is taught.' };
  }
  return null;
}
