import { PERFECT_FIRST_WAVE } from '../engine/constants';
import type { GameEvent } from '../engine/types';

/** The first wave a perfect clear is marked on (ink-moments spec §6, PRD
 *  Q10). The engine owns the number: the heart a perfect wave gives back
 *  starts on the same wave. */
export { PERFECT_FIRST_WAVE };

/** What an engine event does to the perfect-wave mark: a wave number sets it
 *  (that wave was cleared perfectly), null takes it down, undefined leaves it. */
export type PerfectWaveMark = number | null | undefined;

/** Follows one run's events and says when a wave was perfect (PRD R17): it
 *  cleared with no word reaching the floor and no wrong answer (Q10), and it
 *  is not wave 1. Presentation only, worked out from the events the HUD's
 *  hook already receives; the engine knows nothing about it.
 *
 *  A miss of any kind counts: a lesson, a lapse or a second drop. A buffer
 *  cleared with Escape or Backspace is not a wrong answer and costs nothing.
 *  The mark comes down when the next wave starts or the run ends. */
export function createPerfectWaveTracker(): (event: GameEvent) => PerfectWaveMark {
  let clean = true;
  return (event) => {
    switch (event.type) {
      case 'waveStarting':
        clean = true;
        return null;
      case 'wordMissed':
      case 'wrongSubmit':
        clean = false;
        return undefined;
      case 'waveCleared':
        return clean && event.wave >= PERFECT_FIRST_WAVE ? event.wave : undefined;
      case 'gameOver':
        return null;
      default:
        return undefined;
    }
  };
}
