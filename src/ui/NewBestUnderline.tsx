import { useEffect, useRef, type CSSProperties } from 'react';
import { cssHex, PALETTE, tokenColor } from '../design/palette';
import { visualParams } from '../design/visualParams';
import { inkSheet, NEW_BEST_ALPHA, NEW_BEST_FRINGE_OFFSET_PX, type InkStyle } from '../render/inkFlipbook';
import { playInkCanvas } from './inkCanvas';
import { useSettings } from './useSettings';

/** A new personal best on the results screen: one brush stroke pulled under
 *  the line that says so. Like the tier seal it is a mark left on a
 *  document, so it stays once it is drawn.
 *
 *  Decoration. The line ("New best · was N") is the state and renders at
 *  every effects level. The stroke is pulled, torn once and settled at
 *  'full', is drawn whole with no tear and no fringe at 'reduced', and is
 *  absent at 'off'. It is in the ink colour, as the seal is: an underline in
 *  vermillion is the target's.
 *
 *  A canvas, not Pixi, for the reason the seal is: the results are a DOM
 *  overlay over the stage. One cell at native size; CSS sizes it, out of
 *  flow, so the line never moves. */
export function NewBestUnderline() {
  const { inkAlpha, inkGlitch } = visualParams(useSettings().effects);
  const style: InkStyle = inkGlitch === 1 ? 'glitch' : 'calm';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (inkAlpha === 0 || canvas === null) return undefined;
    return playInkCanvas(canvas, {
      clip: 'underline',
      style,
      ink: tokenColor('--color-ink', cssHex(PALETTE.ink)),
      fringe: style === 'glitch'
        ? { colour: tokenColor('--color-system', cssHex(PALETTE.system)), offsetPx: NEW_BEST_FRINGE_OFFSET_PX }
        : null,
    });
  }, [inkAlpha, style]);

  if (inkAlpha === 0) return null;
  const cell = inkSheet('underline', style);
  const cssVars = { '--ink-alpha': String(NEW_BEST_ALPHA * inkAlpha) } as CSSProperties;
  return (
    <canvas
      ref={canvasRef}
      className="best-score-underline"
      data-testid="best-underline"
      data-ink-style={style}
      aria-hidden="true"
      width={cell.cellW}
      height={cell.cellH}
      style={cssVars}
    />
  );
}
