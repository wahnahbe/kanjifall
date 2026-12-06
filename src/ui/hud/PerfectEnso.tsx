import { useEffect, useRef, type CSSProperties } from 'react';
import { cssHex, PALETTE, tokenColor } from '../../design/palette';
import { visualParams } from '../../design/visualParams';
import {
  inkSheet, PERFECT_ENSO_ALPHA, PERFECT_ENSO_FRINGE_OFFSET_PX, PERFECT_ENSO_LIFE_MS, type InkStyle,
} from '../../render/inkFlipbook';
import { playInkCanvas } from '../inkCanvas';
import { useSettings } from '../useSettings';

/** A perfect wave's enso (PRD R17, ink-moments spec §6): a small circle
 *  brushed beside the wave header as the wave closes, the mark a teacher
 *  draws for a right answer. Mount it with a `key` per wave and it plays once.
 *
 *  Decoration: the fact that the wave was perfect is the label next to it,
 *  which the HUD renders at every effects level. The circle glitches and
 *  breaks up at 'full', is drawn and faded whole at 'reduced', and is absent
 *  at 'off'. It is the ceremony's clip at a quicker pace: one beat, so it is
 *  gone inside the pause between waves and never meets a word.
 *
 *  A canvas in the HUD, not Pixi: the header is DOM laid over the stage. */
export function PerfectEnso() {
  const { inkAlpha, inkGlitch } = visualParams(useSettings().effects);
  const style: InkStyle = inkGlitch === 1 ? 'glitch' : 'calm';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (inkAlpha === 0 || canvas === null) return undefined;
    return playInkCanvas(canvas, {
      clip: 'enso',
      style,
      ink: tokenColor('--color-ink', cssHex(PALETTE.ink)),
      fringe: { colour: tokenColor('--color-system', cssHex(PALETTE.system)), offsetPx: PERFECT_ENSO_FRINGE_OFFSET_PX },
      lifeMs: PERFECT_ENSO_LIFE_MS,
    });
  }, [inkAlpha, style]);

  if (inkAlpha === 0) return null;
  const cell = inkSheet('enso', style);
  const cssVars = { '--ink-alpha': String(PERFECT_ENSO_ALPHA * inkAlpha) } as CSSProperties;
  return (
    <canvas
      ref={canvasRef}
      className="hud-wave-enso"
      data-testid="wave-enso"
      data-ink-style={style}
      aria-hidden="true"
      width={cell.cellW}
      height={cell.cellH}
      style={cssVars}
    />
  );
}
