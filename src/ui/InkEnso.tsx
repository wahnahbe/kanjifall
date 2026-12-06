import { useEffect, useRef, type CSSProperties } from 'react';
import { cssHex, PALETTE, tokenColor } from '../design/palette';
import { visualParams } from '../design/visualParams';
import {
  ENSO_ALPHA, ENSO_FRINGE_OFFSET_PX, INK_FRINGE_ALPHA_RATIO, INK_FRINGE_LEAD_FRAMES, INK_LIFE_MS, INK_SHEETS,
  inkCalmFrame, inkCellOrigin, inkFrameIndex, inkSheet, type InkStyle,
} from '../render/inkFlipbook';
import { useSettings } from './useSettings';

// One decode per sheet for the whole session, shared by every ceremony.
// Created on first use, never at module scope: importing this file must not
// touch `Image`.
const sheetImages = new Map<string, Promise<HTMLImageElement | null>>();
function loadSheet(src: string): Promise<HTMLImageElement | null> {
  let pending = sheetImages.get(src);
  if (pending === undefined) {
    pending = new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => {
        console.warn(`[InkEnso] ${src} failed to load — the ceremony runs without it`);
        resolve(null);
      };
      image.src = src;
    });
    sheetImages.set(src, pending);
  }
  return pending;
}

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
    if (inkAlpha === 0) return undefined;
    let cancelled = false;
    let raf = 0;
    const sheet = inkSheet('enso', style);
    void loadSheet(sheet.image).then((image) => {
      const ctx = canvasRef.current?.getContext('2d') ?? null;
      const { cellW, cellH, frames } = sheet;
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
        const { x, y } = inkCellOrigin(sheet, index);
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
      const glitchTick = (now: number): void => {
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
        if (index < frames - 1) raf = requestAnimationFrame(glitchTick);
      };
      // Calm: the circle is drawn at the glitch clip's pace, then its last
      // cell holds and fades. The scratch canvas keeps the tinted cell, so
      // the fade is one draw per frame.
      const calmTick = (now: number): void => {
        startMs ??= now;
        const t = (now - startMs) / INK_LIFE_MS.enso;
        const frame = inkCalmFrame(t, frames, INK_SHEETS.enso.frames);
        if (frame.index !== shown) {
          shown = frame.index;
          tintCell(frame.index, ink);
        }
        ctx.clearRect(0, 0, cellW, cellH);
        ctx.globalAlpha = frame.alpha;
        ctx.drawImage(scratch, 0, 0);
        if (t < 1) raf = requestAnimationFrame(calmTick);
      };
      raf = requestAnimationFrame(style === 'glitch' ? glitchTick : calmTick);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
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
