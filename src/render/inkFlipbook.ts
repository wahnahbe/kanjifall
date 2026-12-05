import { MOTION } from '../design/motion';

/** The ink flipbooks in public/fx/ink/, made in Blender by
 *  scripts/blender/ink_flipbooks.py: a drawn brush slash that glitches apart,
 *  and two clips of ink in water. Each sheet is greyscale-shaded ink with
 *  alpha: colour comes from a palette token multiplied over it (a Pixi tint,
 *  or the canvas multiply in InkBloom), never from the sheet itself.
 *
 *  Pure numbers only; the Pixi loader is inkTextures.ts and the DOM player
 *  is ui/InkBloom.tsx. */
export type InkClip = 'slash' | 'floor' | 'bloom';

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
  slash: { json: '/fx/ink/ink-slash.json', image: '/fx/ink/ink-slash.webp', frames: 24, cols: 4, cellW: 512, cellH: 256 },
  floor: { json: '/fx/ink/ink-floor.json', image: '/fx/ink/ink-floor.webp', frames: 24, cols: 3, cellW: 512, cellH: 192 },
  bloom: { json: '/fx/ink/ink-bloom.json', image: '/fx/ink/ink-bloom.webp', frames: 40, cols: 7, cellW: 384, cellH: 384 },
});

/** How long each clip plays, on the existing duration tokens: the kill slash
 *  shares the droplets' life so the ink and its spray leave together, the
 *  floor impact is a slow beat, and the ceremony bloom lingers. */
export const INK_LIFE_MS: Readonly<Record<InkClip, number>> = Object.freeze({
  slash: MOTION.burstMs,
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

// Kill slash: the cell's displayed width. The stroke runs about 0.7 of its
// cell, so the floor is a stroke a little over three word-heights long, and a
// wide word stretches it until the stroke overhangs the word at both ends.
const SLASH_INK_MIN_WIDTH_RATIO = 4.6; // × wordPx
const SLASH_INK_WORD_COVER = 1.7; // × the word's own width
const SLASH_INK_TIER_GROWTH = 0.08;
/** Peak alpha of the kill slash at effects 'full'. Under 1 on purpose: it is
 *  ink-coloured and cuts behind neighbouring words, which must stay the
 *  brightest thing on the field. */
export const SLASH_INK_ALPHA = 0.85;
/** The glitch's neon fringe: a second copy of the slash in the system colour,
 *  nudged sideways and one frame ahead, so wherever the stroke tears the two
 *  disagree. Its alpha is a share of the slash's own. */
export const SLASH_GHOST_ALPHA_RATIO = 0.6;
export const SLASH_GHOST_OFFSET_RATIO = 0.1; // × wordPx
export const SLASH_GHOST_LEAD_FRAMES = 1;

/** Displayed width of the kill slash's cell (its height is half that). Grows
 *  with the same combo tier the droplet count does (every 5 combo, capped at
 *  4 tiers). `wordHalfWidthPx` is 0 when the word's sprite is already gone. */
export function slashInkWidthPx(wordPx: number, wordHalfWidthPx: number, combo: number): number {
  const tier = Math.min(Math.floor(Math.max(combo, 0) / 5), 4);
  const base = Math.max(wordPx * SLASH_INK_MIN_WIDTH_RATIO, wordHalfWidthPx * 2 * SLASH_INK_WORD_COVER);
  return base * (1 + tier * SLASH_INK_TIER_GROWTH);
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
