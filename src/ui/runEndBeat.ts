import { useEffect, useState } from 'react';
import { visualParams } from '../design/visualParams';
import { RUN_END_BEAT_MS, RUN_END_MIN_MS } from '../render/inkFlipbook';
import { useSettings } from './useSettings';

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']);

/** The game-over beat (PRD R16, ink-moments spec §5): when a run ends, the
 *  playfield keeps the screen for one beat while its ink plays, and the
 *  results arrive after it. Returns true while the results are held back.
 *
 *  The beat is decoration. Where there is no ink (effects 'off') there is no
 *  beat and the results arrive at once, as they always have; that is decided
 *  while rendering, so not even one frame passes without them.
 *
 *  A key or a click ends the beat early: nobody is made to wait. But the
 *  last life usually goes mid-word, with keys already on their way, so an
 *  early end never comes before RUN_END_MIN_MS: a key pressed sooner is kept
 *  and ends the beat then. A held key repeating is not a new press, and a
 *  modifier on its own is not a press at all. The key only ends the beat: it
 *  never reaches the results screen's buttons, which do not exist yet when
 *  it is pressed. */
export function useRunEndBeat(over: boolean): boolean {
  const hasBeat = visualParams(useSettings().effects).inkAlpha > 0;
  const [done, setDone] = useState(false);
  // A new run starts with its beat still to play. Adjusted during render so
  // the next game over is never judged against the last one's flag.
  if (!over && done) setDone(false);

  const holding = over && hasBeat && !done;
  useEffect(() => {
    if (!holding) return undefined;
    const startedAt = performance.now();
    const finish = (): void => setDone(true);
    const full = window.setTimeout(finish, RUN_END_BEAT_MS);
    let early: number | undefined;
    const endEarly = (): void => {
      if (early !== undefined) return;
      early = window.setTimeout(finish, Math.max(0, RUN_END_MIN_MS - (performance.now() - startedAt)));
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat || MODIFIER_KEYS.has(e.key)) return;
      endEarly();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', endEarly);
    return () => {
      window.clearTimeout(full);
      window.clearTimeout(early);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', endEarly);
    };
  }, [holding]);

  return holding;
}
