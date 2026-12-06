import { useEffect, useRef, type CSSProperties } from 'react';
import { cssHex, PALETTE, tokenColor } from '../design/palette';
import { visualParams } from '../design/visualParams';
import { inkSheet, SEAL_ALPHA, SEAL_FRINGE_OFFSET_PX, type InkStyle } from '../render/inkFlipbook';
import { playInkCanvas } from './inkCanvas';
import { useSettings } from './useSettings';

/** The tier celebration's mark (PRD R14, ink-moments spec §3): a seal
 *  stamped beside the line that says a tier was cleared. A square frame
 *  with 上 inside it, in the ink colour with the system fringe: it is a seal
 *  by its shape, never by a seal's red, which here means danger.
 *
 *  Decoration. The line it stands beside is the state and renders at every
 *  effects level; the seal is stamped, torn twice and settled at 'full', is
 *  simply there (no tear, no fringe) at 'reduced', and is absent at 'off'.
 *  Unlike every other ink in the game it stays once it is made.
 *
 *  A canvas, not Pixi, for the reason the ceremony's enso is: the results
 *  are a DOM overlay over the stage. One cell at native size; CSS sizes it. */
export function TierSeal() {
  const { inkAlpha, inkGlitch } = visualParams(useSettings().effects);
  const style: InkStyle = inkGlitch === 1 ? 'glitch' : 'calm';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (inkAlpha === 0 || canvas === null) return undefined;
    return playInkCanvas(canvas, {
      clip: 'seal',
      style,
      ink: tokenColor('--color-ink', cssHex(PALETTE.ink)),
      fringe: style === 'glitch'
        ? { colour: tokenColor('--color-system', cssHex(PALETTE.system)), offsetPx: SEAL_FRINGE_OFFSET_PX }
        : null,
    });
  }, [inkAlpha, style]);

  if (inkAlpha === 0) return null;
  const cell = inkSheet('seal', style);
  const cssVars = { '--ink-alpha': String(SEAL_ALPHA * inkAlpha) } as CSSProperties;
  return (
    <canvas
      ref={canvasRef}
      className={`tier-seal tier-seal-${style}`}
      data-testid="tier-seal"
      data-ink-style={style}
      aria-hidden="true"
      width={cell.cellW}
      height={cell.cellH}
      style={cssVars}
    />
  );
}
