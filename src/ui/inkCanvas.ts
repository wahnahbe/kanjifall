import {
  INK_FRINGE_ALPHA_RATIO, INK_FRINGE_LEAD_FRAMES, INK_LIFE_MS, INK_SHEETS,
  inkCalmFrame, inkCellOrigin, inkFrameIndex, inkSheet, type InkClip, type InkStyle,
} from '../render/inkFlipbook';

// One decode per sheet for the whole session, shared by every player.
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
        console.warn(`[inkCanvas] ${src} failed to load — the moment runs without its ink`);
        resolve(null);
      };
      image.src = src;
    });
    sheetImages.set(src, pending);
  }
  return pending;
}

/** Starts decoding a clip's sheet, so the first time it is wanted it is
 *  already there. Safe to call any number of times. */
export function warmInkCanvas(clip: InkClip, style: InkStyle): void {
  void loadSheet(inkSheet(clip, style).image);
}

export interface InkCanvasOptions {
  clip: InkClip;
  style: InkStyle;
  /** The ink's colour, a CSS colour read from a token. */
  ink: string;
  /** The neon fringe of the glitch style: its colour and how far to one side
   *  it sits, in cell px. Null for ink with no light in it. The calm style
   *  never has one. */
  fringe: { colour: string; offsetPx: number } | null;
}

/** Plays an ink flipbook once on a canvas that is one cell in size, for the
 *  ink that lives in the DOM (the ceremony's enso, the buffer's strike): Pixi
 *  cannot draw over a DOM overlay or under the kill line. The glitch style
 *  steps through its cells and ends on an empty one. The calm style draws the
 *  stroke at the glitch clip's pace, then holds its last cell and fades it.
 *  Returns a function that stops it. A sheet that fails to load costs the
 *  ink, never the moment. */
export function playInkCanvas(canvas: HTMLCanvasElement, options: InkCanvasOptions): () => void {
  const { clip, style, ink, fringe } = options;
  let cancelled = false;
  let raf = 0;
  const sheet = inkSheet(clip, style);
  const lifeMs = INK_LIFE_MS[clip];
  void loadSheet(sheet.image).then((image) => {
    const ctx = canvas.getContext('2d');
    const { cellW, cellH, frames } = sheet;
    const scratch = document.createElement('canvas');
    scratch.width = cellW;
    scratch.height = cellH;
    const tinted = scratch.getContext('2d');
    if (cancelled || image === null || ctx === null || tinted === null) return;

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
      const index = inkFrameIndex((now - startMs) / lifeMs, frames);
      if (index !== shown) {
        shown = index;
        ctx.clearRect(0, 0, cellW, cellH);
        if (fringe !== null) {
          // The neon fringe first, under the ink: the same stroke a frame
          // ahead and a few pixels over, so the two disagree where it tears.
          tintCell(Math.min(index + INK_FRINGE_LEAD_FRAMES, frames - 1), fringe.colour);
          ctx.globalAlpha = INK_FRINGE_ALPHA_RATIO;
          ctx.drawImage(scratch, fringe.offsetPx, 0);
        }
        tintCell(index, ink);
        ctx.globalAlpha = 1;
        ctx.drawImage(scratch, 0, 0);
      }
      if (index < frames - 1) raf = requestAnimationFrame(glitchTick);
    };
    // Calm: the stroke is drawn at the glitch clip's pace, then its last
    // cell holds and fades. The scratch canvas keeps the tinted cell, so
    // the fade is one draw per frame.
    const calmTick = (now: number): void => {
      startMs ??= now;
      const t = (now - startMs) / lifeMs;
      const frame = inkCalmFrame(t, frames, INK_SHEETS[clip].frames);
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
}
