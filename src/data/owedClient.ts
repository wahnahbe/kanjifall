import type { GameMode } from '../engine/types';
import { owedSchema, type OwedWord } from '../shared/api';

/**
 * The words the server still holds as owed in this mode, newest drop first,
 * or null when they cannot be had. Never throws and never blocks play: the
 * revenge pool simply starts from what this page has seen (the same posture
 * as fetchRunPlan).
 *
 * Kanji mode is not asked for: what is owed there is a kanji, and the server
 * records attempts by card (a cleared kanji is recorded against the word that
 * was typed, which need not be the word it was dropped from), so it cannot
 * say which kanji are still owed. That debt lasts the sitting.
 */
export async function fetchOwed(mode: GameMode): Promise<OwedWord[] | null> {
  if (mode === 'kanji') return null;
  try {
    const response = await fetch(`/api/stats/owed?mode=${mode}`);
    if (!response.ok) return null;
    return owedSchema.parse(await response.json());
  } catch {
    return null;
  }
}
