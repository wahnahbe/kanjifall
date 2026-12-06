import { useEffect, useRef, type CSSProperties } from 'react';
import { cssHex, PALETTE, tokenColor } from '../design/palette';
import { visualParams } from '../design/visualParams';
import {
  ENSO_ALPHA, ENSO_FRINGE_OFFSET_PX, INK_FRINGE_ALPHA_RATIO, INK_FRINGE_LEAD_FRAMES, INK_LIFE_MS, INK_SHEETS,
  inkCellOrigin, inkFrameIndex,
} from '../render/inkFlipbook';
import { useSettings } from './useSettings';

const SHEET = INK_SHEETS.enso;

// One decode for the whole session, shared by every ceremony. Created on
// first use, never at module scope: importing this file must not touch `Image`.
let sheetImage: Promise<HTMLImageElement | null> | null = null;
function loadSheet(): Promise<HTMLImageElement | null> {
  sheetImage ??= new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => {
      console.warn('[InkEnso] ink-enso failed to load — the ceremony runs without it');
      resolve(null);
    };
    image.src = SHEET.image;
  });
  return sheetImage;
}

/** An enso brushed around a new word: the acquisition ceremony's backdrop.
 *  Decoration, so it scales with the effects setting and is absent at 'off'.
 *  It is drawn once, glitches, and breaks up (the clip's last frames fade to
 *  nothing), leaving the word clear to read and type; mount it with a `key`
 *  per word to draw it again.
 *
 *  A canvas, not Pixi: the ceremony is a DOM overlay 88% opaque over the
 *  stage, so anything Pixi drew would sit under it. The canvas is one cell at
 *  native size and CSS stretches it. */
export function InkEnso() {
  const { effects } = useSettings();
  const { inkAlpha } = visualParams(effects);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (inkAlpha === 0) return undefined;
    let cancelled = false;
    let raf = 0;
    void loadSheet().then((image) => {
      const ctx = canvasRef.current?.getContext('2d') ?? null;
      const { cellW, cellH, frames } = SHEET;
      const scratch = document.createElement('canvas');
      scratch.width = cellW;
      scratch.height = cellH;
      const tinted = scratch.getContext('2d');
      if (cancelled || image === null || ctx === null || tinted === null) return;
      const ink = tokenColor('--color-ink', cssHex(PALETTE.ink));
      const fringe = tokenColor('--color-system', cssHex(PALETTE.system));

      // The sheet is grey ink with alpha. Multiply a token over a cell for
      // colour, then cut back to the cell's own alpha.
      const tintCell = (index: number, colour: string): void => {
        const { x, y } = inkCellOrigin(SHEET, index);
        tinted.globalCompositeOperation = 'copy';
        tinted.drawImage(image, x, y, cellW, cellH, 0, 0, cellW, cellH);
        tinted.globalCompositeOperation = 'multiply';
        tinted.fillStyle = colour;
        tinted.fillRect(0, 0, cellW, cellH);
        tinted.globalCompositeOperation = 'destination-in';
        tinted.drawImage(image, x, y, cellW, cellH, 0, 0, cellW, cellH);
      };

      let startMs: number | null = null;
      let shown = -1;
      const tick = (now: number): void => {
        startMs ??= now;
        const index = inkFrameIndex((now - startMs) / INK_LIFE_MS.enso, frames);
        if (index !== shown) {
          shown = index;
          ctx.clearRect(0, 0, cellW, cellH);
          // The neon fringe first, under the ink: the same stroke a frame
          // ahead and a few pixels over, so the two disagree where it tears.
          tintCell(Math.min(index + INK_FRINGE_LEAD_FRAMES, frames - 1), fringe);
          ctx.globalAlpha = INK_FRINGE_ALPHA_RATIO;
          ctx.drawImage(scratch, ENSO_FRINGE_OFFSET_PX, 0);
          tintCell(index, ink);
          ctx.globalAlpha = 1;
          ctx.drawImage(scratch, 0, 0);
        }
        if (index < frames - 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [inkAlpha]);

  if (inkAlpha === 0) return null;
  const style = { '--ink-alpha': String(ENSO_ALPHA * inkAlpha) } as CSSProperties;
  return (
    <canvas
      ref={canvasRef}
      className="ceremony-enso"
      data-testid="ceremony-enso"
      aria-hidden="true"
      width={SHEET.cellW}
      height={SHEET.cellH}
      style={style}
    />
  );
}
