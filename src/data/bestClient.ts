import type { GameMode } from '../engine/types';
import { bestScoreSchema } from '../shared/api';

/**
 * The best finished score for this mode and pool, or null when there is none
 * or it cannot be had. Never throws and never blocks play: the results screen
 * simply shows no best (the same posture as fetchRunPlan).
 */
export async function fetchBestScore(pool: string, mode: GameMode): Promise<number | null> {
  try {
    const response = await fetch(`/api/runs/best?pool=${encodeURIComponent(pool)}&mode=${mode}`);
    if (!response.ok) return null;
    return bestScoreSchema.parse(await response.json()).best;
  } catch {
    return null;
  }
}
