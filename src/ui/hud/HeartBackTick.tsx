import { useEffect, useRef, type CSSProperties } from 'react';
import { cssHex, PALETTE, tokenColor } from '../../design/palette';
import { visualParams } from '../../design/visualParams';
import { HEART_BACK_ALPHA, HEART_BACK_FRINGE_OFFSET_PX, inkSheet, type InkStyle } from '../../render/inkFlipbook';
import { playInkCanvas } from '../inkCanvas';
import { useSettings } from '../useSettings';

/** A heart given back by a perfect wave: one short flick of ink lifted
 *  through the pip that has just come on again. Mount it with a `key` per
 *  wave and it plays once.
 *
 *  Decoration. The pip is the state and the HUD's label says "heart back" in
 *  words, both at every effects level. The flick glitches and breaks up at
 *  'full', is drawn and faded whole at 'reduced', and is absent at 'off'.
 *
 *  It is small on purpose. The same clear already brushes an enso beside the
 *  wave header, and that is the moment's one large mark; this is a footnote
 *  to it at the far end of the HUD, about as wide as two pips, and gone in
 *  the time the pip takes to pop, while the circle is still being drawn.
 *
 *  `pip` is which pip came back, counted from the left. */
export function HeartBackTick({ pip }: { pip: number }) {
  const { inkAlpha, inkGlitch } = visualParams(useSettings().effects);
  const style: InkStyle = inkGlitch === 1 ? 'glitch' : 'calm';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (inkAlpha === 0 || canvas === null) return undefined;
    return playInkCanvas(canvas, {
      clip: 'tick',
      style,
      ink: tokenColor('--color-ink', cssHex(PALETTE.ink)),
      fringe: { colour: tokenColor('--color-system', cssHex(PALETTE.system)), offsetPx: HEART_BACK_FRINGE_OFFSET_PX },
    });
  }, [inkAlpha, style]);

  if (inkAlpha === 0) return null;
  const cell = inkSheet('tick', style);
  const cssVars = { '--ink-alpha': String(HEART_BACK_ALPHA * inkAlpha), '--pip-index': String(pip) } as CSSProperties;
  return (
    <canvas
      ref={canvasRef}
      className="hud-pip-tick"
      data-testid="pip-tick"
      data-ink-style={style}
      aria-hidden="true"
      width={cell.cellW}
      height={cell.cellH}
      style={cssVars}
    />
  );
}
