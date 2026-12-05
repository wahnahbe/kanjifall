import { useEffect, useRef, type CSSProperties } from 'react';
import { cssHex, PALETTE, tokenColor } from '../design/palette';
import { visualParams } from '../design/visualParams';
import { BLOOM_ALPHA, INK_LIFE_MS, INK_SHEETS, inkCellOrigin, inkFrameIndex } from '../render/inkFlipbook';
import { useSettings } from './useSettings';

const SHEET = INK_SHEETS.bloom;

// One decode for the whole session, shared by every ceremony. Created on
// first use, never at module scope: importing this file must not touch `Image`.
let sheetImage: Promise<HTMLImageElement | null> | null = null;
function loadSheet(): Promise<HTMLImageElement | null> {
  sheetImage ??= new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => {
      console.warn('[InkBloom] ink-bloom failed to load — the ceremony runs without it');
      resolve(null);
    };
    image.src = SHEET.image;
  });
  return sheetImage;
}

/** A drop of ink sinking and blooming behind a new word: the acquisition
 *  ceremony's backdrop. Decoration, so it scales with the effects setting and
 *  is absent at 'off'. It plays once and disperses (the clip's last frames
 *  fade to nothing), leaving the word clear to read and type; mount it with
 *  a `key` per word to play it again.
 *
 *  A canvas, not Pixi: the ceremony is a DOM overlay 88% opaque over the
 *  stage, so anything Pixi drew would sit under it. The canvas is one cell at
 *  native size and CSS stretches it. Soft ink scales up cleanly. */
export function InkBloom() {
  const { effects } = useSettings();
  const { inkAlpha } = visualParams(effects);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (inkAlpha === 0) return undefined;
    let cancelled = false;
    let raf = 0;
    void loadSheet().then((image) => {
      const ctx = canvasRef.current?.getContext('2d') ?? null;
      if (cancelled || image === null || ctx === null) return;
      const tint = tokenColor('--color-ink', cssHex(PALETTE.ink));
      const { cellW, cellH, frames } = SHEET;
      let startMs: number | null = null;
      let shown = -1;
      const tick = (now: number): void => {
        startMs ??= now;
        const index = inkFrameIndex((now - startMs) / INK_LIFE_MS.bloom, frames);
        if (index !== shown) {
          shown = index;
          const { x, y } = inkCellOrigin(SHEET, index);
          // The sheet is grey ink with alpha. Multiply the token over it for
          // colour, then cut back to the cell's own alpha.
          ctx.globalCompositeOperation = 'copy';
          ctx.drawImage(image, x, y, cellW, cellH, 0, 0, cellW, cellH);
          ctx.globalCompositeOperation = 'multiply';
          ctx.fillStyle = tint;
          ctx.fillRect(0, 0, cellW, cellH);
          ctx.globalCompositeOperation = 'destination-in';
          ctx.drawImage(image, x, y, cellW, cellH, 0, 0, cellW, cellH);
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
  const style = { '--ink-alpha': String(BLOOM_ALPHA * inkAlpha) } as CSSProperties;
  return (
    <canvas
      ref={canvasRef}
      className="ceremony-bloom"
      data-testid="ceremony-bloom"
      aria-hidden="true"
      width={SHEET.cellW}
      height={SHEET.cellH}
      style={style}
    />
  );
}
