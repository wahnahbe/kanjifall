import type { GameMode } from '../engine/types';
import { owedSchema, type OwedWord } from '../shared/api';

/**
 * The words the server still holds as owed in this mode, newest drop first,
 * or null when they cannot be had. Never throws and never blocks play: the
 * revenge pool simply starts from what this page has seen (the same posture
 * as fetchRunPlan).
 */
export async function fetchOwed(mode: GameMode): Promise<OwedWord[] | null> {
  try {
    const response = await fetch(`/api/stats/owed?mode=${mode}`);
    if (!response.ok) return null;
    return owedSchema.parse(await response.json());
  } catch {
    return null;
  }
}
