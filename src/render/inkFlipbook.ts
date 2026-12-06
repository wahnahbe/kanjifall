import { MOTION } from '../design/motion';

/** The ink flipbooks in public/fx/ink/, drawn in Blender by
 *  scripts/blender/ink_flipbooks.py: brush strokes that glitch apart. Each
 *  sheet is greyscale-shaded ink with alpha: colour comes from a palette token
 *  multiplied over it (a Pixi tint, or the canvas multiply in InkEnso), never
 *  from the sheet itself.
 *
 *  Every clip tears along horizontal bands, so a sprite showing one may be
 *  mirrored or turned half way round and nothing else.
 *
 *  Each clip comes in two styles. `glitch` is the whole performance and ends
 *  on an empty cell. `calm` is the same stroke with nothing torn: only the
 *  cells in which it is drawn, the last one whole, which the player holds
 *  and fades. Which one plays is visualParams.inkGlitch.
 *
 *  Pure numbers only; the Pixi loader is inkTextures.ts and the DOM player
 *  is ui/InkEnso.tsx. */
export type InkClip = 'slash' | 'floor' | 'enso';
export type InkStyle = 'glitch' | 'calm';

export interface InkSheet {
  /** Spritesheet JSON, Pixi's format; the image sits beside it. */
  json: string;
  image: string;
  /** The animation's name inside the JSON. */
  animation: string;
  frames: number;
  cols: number;
  cellW: number;
  cellH: number;
}

/** Sheet geometry. The JSON beside each image says the same thing, and
 *  inkFlipbook.test.ts fails if a re-render lets the two drift: the DOM
 *  player reads these so the ceremony needs one image and no fetch. */
function sheet(name: string, frames: number, cols: number, cellW: number, cellH: number): InkSheet {
  return { json: `/fx/ink/ink-${name}.json`, image: `/fx/ink/ink-${name}.webp`, animation: `ink-${name}`, frames, cols, cellW, cellH };
}
export const INK_SHEETS: Readonly<Record<InkClip, InkSheet>> = Object.freeze({
  slash: sheet('slash', 24, 4, 512, 256),
  floor: sheet('floor', 24, 3, 512, 192),
  enso: sheet('enso', 40, 7, 384, 384),
});
/** The calm style of each clip. Same cell as its glitch clip, so whatever
 *  sizes and places one sizes and places the other. */
export const INK_CALM_SHEETS: Readonly<Record<InkClip, InkSheet>> = Object.freeze({
  slash: sheet('slash-calm', 5, 2, 512, 256),
  floor: sheet('floor-calm', 6, 2, 512, 192),
  enso: sheet('enso-calm', 9, 3, 384, 384),
});

export function inkSheet(clip: InkClip, style: InkStyle): InkSheet {
  return style === 'calm' ? INK_CALM_SHEETS[clip] : INK_SHEETS[clip];
}

/** How long each clip plays, on the existing duration tokens: the kill slash
 *  shares the droplets' life so the ink and its spray leave together, the
 *  floor impact is a slow beat, and the ceremony's enso lingers. */
export const INK_LIFE_MS: Readonly<Record<InkClip, number>> = Object.freeze({
  slash: MOTION.burstMs,
  floor: MOTION.slowMs,
  enso: MOTION.lingerMs,
});

/** The frame showing at progress `t` in [0, 1]. Holds the last frame at and
 *  past 1; every clip fades to nothing by then, so that frame is empty. */
export function inkFrameIndex(t: number, frameCount: number): number {
  if (!(t > 0)) return 0;
  return Math.min(frameCount - 1, Math.floor(t * frameCount));
}

/** Where a calm clip is at progress `t` in [0, 1]: which cell, and how much
 *  of its ink is left. Its cells are the stroke being drawn, and they play at
 *  the pace of the glitch clip (`clipFrames` cells to the same life), so the
 *  brush moves at one speed in both styles. Then the last cell holds and
 *  fades, slowly at first: forms leave accelerating. Gone at 1. */
export function inkCalmFrame(t: number, calmFrames: number, clipFrames: number): { index: number; alpha: number } {
  const index = Math.min(calmFrames - 1, inkFrameIndex(t, clipFrames));
  const drawn = (calmFrames - 1) / clipFrames;
  if (!(t > drawn)) return { index, alpha: 1 };
  const x = Math.min((t - drawn) / (1 - drawn), 1);
  return { index, alpha: 1 - x * x };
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

/** The glitch's neon fringe, on every clip: a second copy of the ink in the
 *  system colour, nudged sideways and one frame ahead, so wherever the stroke
 *  tears the two disagree. Its alpha is a share of the ink's own. The calm
 *  style has none: nothing tears, so there is nothing for it to disagree on. */
export const INK_FRINGE_ALPHA_RATIO = 0.6;
export const INK_FRINGE_OFFSET_RATIO = 0.1; // × wordPx, on the stage
export const INK_FRINGE_LEAD_FRAMES = 1;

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
export const FLOOR_INK_WIDTH_RATIO = 9;
/** Peak alpha of the floor impact at effects 'full'. High, because it is the
 *  dimmest ink there is: danger red, on the dark ground, behind the floor's
 *  own glow. The miss reveal is drawn over it. */
export const FLOOR_INK_ALPHA = 0.9;

/** Ceremony enso opacity at effects 'full'. The circle is drawn around the
 *  new word, not under it, but the lines below the word are wide enough to
 *  cross it and some of them are small and dim. The clip also fades itself
 *  out by its last frame, so the ink is gone while the word is being typed. */
export const ENSO_ALPHA = 0.3;
/** The enso's fringe offset, in cell pixels (the canvas is one cell). */
export const ENSO_FRINGE_OFFSET_PX = 5;
