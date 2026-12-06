import { useEffect, useRef, type CSSProperties } from 'react';
import { cssHex, PALETTE, tokenColor } from '../../design/palette';
import { visualParams } from '../../design/visualParams';
import { inkSheet, STRIKE_ALPHA, STRIKE_WIDTH_RATIO, type InkStyle } from '../../render/inkFlipbook';
import { playInkCanvas } from '../inkCanvas';
import { useSettings } from '../useSettings';

/** A wrong answer, shown on the buffer (ink-miss spec §4). Mount it with a
 *  `key` per rejection and it plays once.
 *
 *  Two parts. The frame is state and renders at every effects level: the
 *  buffer's brush frame turns danger for one step and snaps back. It is a
 *  line, never coloured text, and it is not the ceremony's shake: nothing
 *  here moves the buffer or waits on the next keystroke.
 *
 *  The strike is decoration: one short dry scratch of ink across the buffer,
 *  under whatever is typed next. It glitches at 'full', is drawn and faded
 *  whole at 'reduced', and is absent at 'off'. It has no neon fringe: it is
 *  the quietest ink in the game. */
export function BufferReject() {
  const { inkAlpha, inkGlitch } = visualParams(useSettings().effects);
  const style: InkStyle = inkGlitch === 1 ? 'glitch' : 'calm';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (inkAlpha === 0 || canvas === null) return undefined;
    return playInkCanvas(canvas, {
      clip: 'strike',
      style,
      ink: tokenColor('--color-danger', cssHex(PALETTE.danger)),
      fringe: null,
    });
  }, [inkAlpha, style]);

  const cell = inkSheet('strike', style);
  const cssVars = { '--ink-alpha': String(STRIKE_ALPHA * inkAlpha), '--strike-width-ratio': String(STRIKE_WIDTH_RATIO) } as CSSProperties;
  return (
    <>
      <span className="hud-buffer-reject" data-testid="buffer-reject" aria-hidden="true" />
      {inkAlpha > 0 && (
        <canvas
          ref={canvasRef}
          className="hud-buffer-strike"
          data-testid="buffer-strike"
          data-ink-style={style}
          aria-hidden="true"
          width={cell.cellW}
          height={cell.cellH}
          style={cssVars}
        />
      )}
    </>
  );
}
