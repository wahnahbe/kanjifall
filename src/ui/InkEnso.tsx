import { useEffect, useRef, type CSSProperties } from 'react';
import { cssHex, PALETTE, tokenColor } from '../design/palette';
import { visualParams } from '../design/visualParams';
import { ENSO_ALPHA, ENSO_FRINGE_OFFSET_PX, inkSheet, type InkStyle } from '../render/inkFlipbook';
import { playInkCanvas } from './inkCanvas';
import { useSettings } from './useSettings';

/** An enso brushed around a new word: the acquisition ceremony's backdrop.
 *  Decoration, so it scales with the effects setting and is absent at 'off'.
 *  At 'full' it is drawn once, glitches, and breaks up (the clip's last frames
 *  fade to nothing); at 'reduced' it is the calm style, the circle drawn and
 *  then faded with nothing torn and no fringe. Either way it leaves the word
 *  clear to read and type; mount it with a `key` per word to draw it again.
 *
 *  A canvas, not Pixi: the ceremony is a DOM overlay 88% opaque over the
 *  stage, so anything Pixi drew would sit under it. The canvas is one cell at
 *  native size and CSS stretches it. */
export function InkEnso() {
  const { effects } = useSettings();
  const { inkAlpha, inkGlitch } = visualParams(effects);
  const style: InkStyle = inkGlitch === 1 ? 'glitch' : 'calm';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (inkAlpha === 0 || canvas === null) return undefined;
    return playInkCanvas(canvas, {
      clip: 'enso',
      style,
      ink: tokenColor('--color-ink', cssHex(PALETTE.ink)),
      fringe: { colour: tokenColor('--color-system', cssHex(PALETTE.system)), offsetPx: ENSO_FRINGE_OFFSET_PX },
    });
  }, [inkAlpha, style]);

  if (inkAlpha === 0) return null;
  const cell = inkSheet('enso', style);
  const cssVars = { '--ink-alpha': String(ENSO_ALPHA * inkAlpha) } as CSSProperties;
  return (
    <canvas
      ref={canvasRef}
      className="ceremony-enso"
      data-testid="ceremony-enso"
      data-ink-style={style}
      aria-hidden="true"
      width={cell.cellW}
      height={cell.cellH}
      style={cssVars}
    />
  );
}
