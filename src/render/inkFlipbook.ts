import { MOTION } from '../design/motion';

/** The ink-in-water flipbooks in public/fx/ink/, simulated and rendered by
 *  scripts/blender/ink_flipbooks.py. Each sheet is greyscale-shaded ink with
 *  alpha: colour comes from a palette token multiplied over it (a Pixi tint,
 *  or the canvas multiply in InkBloom), never from the sheet itself.
 *
 *  Pure numbers only; the Pixi loader is inkTextures.ts and the DOM player
 *  is ui/InkBloom.tsx. */
export type InkClip = 'splat' | 'floor' | 'bloom';

export interface InkSheet {
  /** Spritesheet JSON, Pixi's format; the image sits beside it. */
  json: string;
  image: string;
  frames: number;
  cols: number;
  cellW: number;
  cellH: number;
}

/** Sheet geometry. The JSON beside each image says the same thing, and
 *  inkFlipbook.test.ts fails if a re-render lets the two drift: the DOM
 *  player reads these so the ceremony needs one image and no fetch. */
export const INK_SHEETS: Readonly<Record<InkClip, InkSheet>> = Object.freeze({
  splat: { json: '/fx/ink/ink-splat.json', image: '/fx/ink/ink-splat.webp', frames: 20, cols: 5, cellW: 256, cellH: 256 },
  floor: { json: '/fx/ink/ink-floor.json', image: '/fx/ink/ink-floor.webp', frames: 24, cols: 3, cellW: 512, cellH: 192 },
  bloom: { json: '/fx/ink/ink-bloom.json', image: '/fx/ink/ink-bloom.webp', frames: 40, cols: 7, cellW: 384, cellH: 384 },
});

/** How long each clip plays, on the existing duration tokens: the kill burst
 *  shares the droplets' life so the ink and its spray leave together, the
 *  floor impact is a slow beat, and the ceremony bloom lingers. */
export const INK_LIFE_MS: Readonly<Record<InkClip, number>> = Object.freeze({
  splat: MOTION.burstMs,
  floor: MOTION.slowMs,
  bloom: MOTION.lingerMs,
});

/** The frame showing at progress `t` in [0, 1]. Holds the last frame at and
 *  past 1; every clip fades to nothing by then, so that frame is empty. */
export function inkFrameIndex(t: number, frameCount: number): number {
  if (!(t > 0)) return 0;
  return Math.min(frameCount - 1, Math.floor(t * frameCount));
}

/** Top-left corner of frame `index` in its sheet, in sheet pixels. */
export function inkCellOrigin(sheet: InkSheet, index: number): { x: number; y: number } {
  return { x: (index % sheet.cols) * sheet.cellW, y: Math.floor(index / sheet.cols) * sheet.cellH };
}

// Kill burst: the cell's displayed edge, in word-heights. The ink fills about
// two thirds of its cell at full spread, so this lands near three words wide,
// a little inside the flare (3.2) it sits in front of.
const SPLAT_SIZE_RATIO = 4.2;
const SPLAT_TIER_GROWTH = 0.1;
/** Peak alpha of the kill burst at effects 'full'. Well under 1 on purpose:
 *  it is ink-coloured and plays behind neighbouring words, which must stay
 *  the brightest thing on the field. */
export const SPLAT_ALPHA = 0.55;

/** Displayed edge of the kill burst's cell. Grows with the same combo tier
 *  the droplet count does (every 5 combo, capped at 4 tiers). */
export function splatSizePx(wordPx: number, combo: number): number {
  const tier = Math.min(Math.floor(Math.max(combo, 0) / 5), 4);
  return wordPx * SPLAT_SIZE_RATIO * (1 + tier * SPLAT_TIER_GROWTH);
}

/** Floor impact: displayed width of the cell, in word-heights. Narrower than
 *  the impact glow (12) it rises out of. */
export const FLOOR_INK_WIDTH_RATIO = 8;
/** Peak alpha of the floor impact at effects 'full'. */
export const FLOOR_INK_ALPHA = 0.7;

/** Ceremony bloom opacity at effects 'full': a backdrop behind text that has
 *  to stay easy to read, some of it small and dim. The clip also fades itself
 *  out by its last frame, so the ink is gone while the word is being typed. */
export const BLOOM_ALPHA = 0.2;
