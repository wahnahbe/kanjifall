import { useEffect, useRef } from 'react';
import { sfx } from '../audio/sfx';
import { MOTION } from '../design/motion';
import { visualParams } from '../design/visualParams';
import { useSettings } from './useSettings';

interface WaveStartProps {
  wave: number;
  /** Called exactly once when the beat is over (or at once at effects off). */
  onDone: () => void;
}

/** Second-pass spec §4.5: 第N波 bleeds in large at the centre while a band of
 *  light rises from the floor, then the header drains. The HUD wave label
 *  stays hidden for the whole intro and bleeds in once play resumes (a
 *  ~40ms gap after the drain, imperceptible). Owns the last --duration-beat
 *  of the waveIntro pause, after any ceremony (ordering amendment, plan
 *  Task 11). The number itself is state: at `waveBeat === 'slot'` nothing
 *  renders here and the HUD label simply appears, because onDone fires
 *  immediately.
 *
 *  The beat has a voice (ink-sound spec §3.4): the light rising, played once
 *  as the beat begins. It belongs to the beat, so where there is no beat
 *  (`slot`) there is no voice either. */
export function WaveStart({ wave, onDone }: WaveStartProps) {
  const { waveBeat } = visualParams(useSettings().effects);
  const doneRef = useRef(false);
  const voicedRef = useRef(false);
  useEffect(() => {
    // Once per beat: not again if the level changes under it, nor on the
    // second pass of a strict-mode mount.
    if (waveBeat === 'slot' || voicedRef.current) return;
    voicedRef.current = true;
    sfx.waveBeat();
  }, [waveBeat]);
  useEffect(() => {
    const finish = (): void => {
      if (doneRef.current) return;
      doneRef.current = true;
      onDone();
    };
    if (waveBeat === 'slot') {
      finish();
      return;
    }
    const timer = window.setTimeout(finish, MOTION.beatMs);
    return () => window.clearTimeout(timer);
  }, [onDone, waveBeat]);

  if (waveBeat === 'slot') return null;
  return (
    <div className="wave-start" data-testid="wave-start" data-beat={waveBeat} aria-live="polite">
      <p className="wave-start-jp" lang="ja">第{wave}波</p>
      <p className="wave-start-lat">wave {wave}</p>
      <div className="wave-start-sweep" aria-hidden="true" />
    </div>
  );
}
