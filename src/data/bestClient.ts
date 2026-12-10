import type { GameMode } from '../engine/types';
import { bestScoreSchema } from '../shared/api';

/**
 * What a personal best belongs to: a mode, a pool and a starting pace (as its
 * wave offset). A faster start scores more per kill, so its best is its own.
 */
export function bestKey(mode: GameMode, pool: string, paceWaveOffset: number): string {
  return `${mode}|${paceWaveOffset}|${pool}`;
}

/**
 * The best finished score for this mode, pool and starting pace, or null when
 * there is none or it cannot be had. Never throws and never blocks play: the
 * results screen simply shows no best (the same posture as fetchRunPlan).
 */
export async function fetchBestScore(
  pool: string,
  mode: GameMode,
  paceWaveOffset: number,
): Promise<number | null> {
  try {
    const response = await fetch(
      `/api/runs/best?pool=${encodeURIComponent(pool)}&mode=${mode}&pace=${paceWaveOffset}`,
    );
    if (!response.ok) return null;
    return bestScoreSchema.parse(await response.json()).best;
  } catch {
    return null;
  }
}
