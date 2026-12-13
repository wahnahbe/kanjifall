import { MOTION } from '../design/motion';

/** The ink flipbooks in public/fx/ink/, drawn in Blender by
 *  scripts/blender/ink_flipbooks.py: brush strokes that glitch apart. Each
 *  sheet is greyscale-shaded ink with alpha: colour comes from a palette token
 *  multiplied over it (a Pixi tint, or the canvas multiply in InkEnso), never
 *  from the sheet itself.
 *
 *  The kill has four slashes, the same kind of stroke from a different hand
 *  each time, and a stroke of its own for a word that had gone dark: `relit`
 *  rises steeply where every slash runs shallow.
 *
 *  The miss has two: `floor` is a splash, for a word being learned, and
 *  `snuff` is a dab on the floor with one thread climbing off it, for a word
 *  that was lit or had already gone dark. `strike` is a wrong answer's
 *  scratch across the buffer, and like the ceremony's enso it is the DOM's.
 *
 *  The run's bigger moments have two more (ink-moments spec §3). `wash` is
 *  a wide flat brush pulled down the whole field: from the top, in ink, when
 *  a wave clears, and from the floor up, in vermillion, when a run is lost.
 *  `seal` is a square seal stamped beside the line that says a tier was
 *  cleared; it is the one clip that stays. The enso is reused twice: small
 *  at the wave header for a perfect wave, large on the field for a run
 *  cleared.
 *
 *  Two small ones mark what had only words. `tick` is a short flick lifted
 *  through the pip a perfect wave gave back, and `underline` is one stroke
 *  pulled under the results' "New best" line, which stays as the seal does.
 *
 *  Every clip tears along horizontal bands, so a sprite showing one may be
 *  mirrored or turned half way round and nothing else. The wash is the one
 *  exception: its cell is stretched to the field, which keeps the bands
 *  level.
 *
 *  Each clip comes in two styles. `glitch` is the whole performance and ends
 *  on an empty cell. `calm` is the same stroke with nothing torn: only the
 *  cells in which it is drawn, the last one whole, which the player holds
 *  and fades. Which one plays is visualParams.inkGlitch. A clip that stays
 *  (INK_STAYS) ends on its whole mark in both styles, and nothing fades it.
 *
 *  Pure numbers only; the Pixi loader is inkTextures.ts and the DOM player
 *  is ui/InkEnso.tsx. */
export type InkClip = 'slash' | 'slash-2' | 'slash-3' | 'slash-4' | 'relit' | 'floor' | 'snuff' | 'strike' | 'enso' | 'wash' | 'seal' | 'tick' | 'underline';
/** The four slashes a kill chooses between (ink-kill spec §3). */
export const SLASH_CLIPS = ['slash', 'slash-2', 'slash-3', 'slash-4'] as const satisfies readonly InkClip[];
export type SlashClip = (typeof SLASH_CLIPS)[number];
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
  'slash-2': sheet('slash-2', 24, 4, 512, 256),
  'slash-3': sheet('slash-3', 24, 4, 512, 256),
  'slash-4': sheet('slash-4', 24, 4, 512, 256),
  relit: sheet('relit', 24, 5, 384, 352),
  floor: sheet('floor', 24, 3, 512, 192),
  snuff: sheet('snuff', 24, 5, 256, 256),
  strike: sheet('strike', 11, 2, 256, 64),
  enso: sheet('enso', 40, 7, 384, 384),
  wash: sheet('wash', 24, 4, 512, 320),
  seal: sheet('seal', 14, 4, 192, 192),
  tick: sheet('tick', 12, 4, 128, 128),
  underline: sheet('underline', 12, 2, 384, 64),
});
/** The calm style of each clip. Same cell as its glitch clip, so whatever
 *  sizes and places one sizes and places the other. */
export const INK_CALM_SHEETS: Readonly<Record<InkClip, InkSheet>> = Object.freeze({
  slash: sheet('slash-calm', 5, 2, 512, 256),
  'slash-2': sheet('slash-2-calm', 5, 2, 512, 256),
  'slash-3': sheet('slash-3-calm', 5, 2, 512, 256),
  'slash-4': sheet('slash-4-calm', 5, 2, 512, 256),
  relit: sheet('relit-calm', 5, 3, 384, 352),
  floor: sheet('floor-calm', 6, 2, 512, 192),
  snuff: sheet('snuff-calm', 10, 4, 256, 256),
  strike: sheet('strike-calm', 3, 1, 256, 64),
  enso: sheet('enso-calm', 9, 3, 384, 384),
  wash: sheet('wash-calm', 7, 3, 512, 320),
  seal: sheet('seal-calm', 2, 2, 192, 192),
  tick: sheet('tick-calm', 3, 2, 128, 128),
  underline: sheet('underline-calm', 4, 1, 384, 64),
});

/** The clips whose mark stays once it is made. Their glitch sheet ends on the
 *  whole mark instead of an empty cell, and a player never fades them: the
 *  tier seal is still on the results screen when the player leaves it, and
 *  so is the line under a new best. */
export const INK_STAYS: ReadonlySet<InkClip> = new Set<InkClip>(['seal', 'underline']);

export function inkSheet(clip: InkClip, style: InkStyle): InkSheet {
  return style === 'calm' ? INK_CALM_SHEETS[clip] : INK_SHEETS[clip];
}

/** How long each clip plays, on the existing duration tokens: a kill stroke
 *  shares the droplets' life so the ink and its spray leave together, the
 *  floor impact and the snuffed light are a slow beat, a wrong answer's
 *  strike is one ordinary step, and the ceremony's enso lingers. The wash
 *  is a slow beat, long gone before the next wave's first word; the seal is
 *  stamped and settled inside one burst. A moment that reuses a clip at
 *  another pace says so itself (the perfect wave's and the cleared run's
 *  enso are both one beat). The tick is as long as the pip's own pop, so the
 *  two leave together, and the underline is pulled inside one burst. */
export const INK_LIFE_MS: Readonly<Record<InkClip, number>> = Object.freeze({
  slash: MOTION.burstMs,
  'slash-2': MOTION.burstMs,
  'slash-3': MOTION.burstMs,
  'slash-4': MOTION.burstMs,
  relit: MOTION.burstMs,
  floor: MOTION.slowMs,
  snuff: MOTION.slowMs,
  strike: MOTION.baseMs,
  enso: MOTION.lingerMs,
  wash: MOTION.slowMs,
  seal: MOTION.burstMs,
  tick: MOTION.burstMs,
  underline: MOTION.burstMs,
});

/** The frame showing at progress `t` in [0, 1]. Holds the last frame at and
 *  past 1; every clip but one that stays (INK_STAYS) fades to nothing by
 *  then, so that frame is empty. */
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

function comboTier(combo: number): number {
  return Math.min(Math.floor(Math.max(combo, 0) / 5), 4);
}

/** Displayed width of the kill slash's cell (its height is half that). Grows
 *  with the same combo tier the droplet count does (every 5 combo, capped at
 *  4 tiers). `wordHalfWidthPx` is 0 when the word's sprite is already gone. */
export function slashInkWidthPx(wordPx: number, wordHalfWidthPx: number, combo: number): number {
  const base = Math.max(wordPx * SLASH_INK_MIN_WIDTH_RATIO, wordHalfWidthPx * 2 * SLASH_INK_WORD_COVER);
  return base * (1 + comboTier(combo) * SLASH_INK_TIER_GROWTH);
}

// The relit stroke: its cell's displayed width. The stroke climbs about 0.6
// of its cell's height, so this stands it a little over two word-heights
// tall: through the word and clear of it at both ends. It does not stretch
// with the word, since it crosses the word instead of running along it.
const RELIT_INK_WIDTH_RATIO = 4.2; // × wordPx
/** Displayed width of the relit stroke's cell, grown by the same combo tier. */
export function relitInkWidthPx(wordPx: number, combo: number): number {
  return wordPx * RELIT_INK_WIDTH_RATIO * (1 + comboTier(combo) * SLASH_INK_TIER_GROWTH);
}

/** Which slash the next stroke is: any of the four but the one played last,
 *  so two strokes in a row are never the same picture. `roll` is in [0, 1):
 *  presentation randomness, never the engine's seeded stream. */
export function nextSlashClip(last: SlashClip | null, roll: number): SlashClip {
  const pool = SLASH_CLIPS.filter((clip) => clip !== last);
  // A roll that is not above 0 (NaN included) takes the first, as inkFrameIndex does.
  const index = roll > 0 ? Math.min(pool.length - 1, Math.floor(roll * pool.length)) : 0;
  return pool[index];
}

/** Every fifth combo step, where the `×N!` flash fires, the kill is a
 *  cross-cut: a second slash laid over the first. */
export function isComboStep(combo: number): boolean {
  return combo > 0 && combo % 5 === 0;
}
// Both strokes start on the kill's frame. A clip is only ever whole in two
// short windows (as it is drawn, and when it snaps back before breaking up
// for good), so a second stroke that started later would be torn whenever
// the first was whole, and the cross would never be seen as one.
/** The second cut's alpha, as a share of the first's. Where the two cross,
 *  ink lies on ink, and the pair must still sit under the words. */
export const CROSS_CUT_ALPHA_RATIO = 0.8;

/** Floor impact: displayed width of the cell, in word-heights. Narrower than
 *  the impact glow (12) it rises out of. */
export const FLOOR_INK_WIDTH_RATIO = 9;
/** Peak alpha of the floor impact at effects 'full'. High, because it is the
 *  dimmest ink there is: danger red, on the dark ground, behind the floor's
 *  own glow. The miss reveal is drawn over it. */
export const FLOOR_INK_ALPHA = 0.9;

/** The snuffed light (a lit or dark word on the floor): displayed width of
 *  its cell, in word-heights. The cell is half as wide as the floor impact's
 *  and drawn at the same scale, so the dab is a brush-width and the thread
 *  stands about three and a half word-heights tall. */
export const SNUFF_INK_WIDTH_RATIO = FLOOR_INK_WIDTH_RATIO / 2;
/** Peak alpha of the snuffed light at effects 'full'. High for the reason
 *  the floor impact's is: dead ink is dim on the dark ground, and with no
 *  fringe and no droplets the thread is all there is to see. Still just
 *  under the splash, which is the louder event. */
export const SNUFF_INK_ALPHA = 0.85;

/** The wrong-answer strike across the buffer: its cell's displayed width, as
 *  a multiple of the buffer's kana size, and its opacity at effects 'full'.
 *  Small and thin on purpose: a wrong answer costs a combo, not a life. */
export const STRIKE_WIDTH_RATIO = 3;
export const STRIKE_ALPHA = 0.75;

/** Ceremony enso opacity at effects 'full'. The circle is drawn around the
 *  new word, not under it, but the lines below the word are wide enough to
 *  cross it and some of them are small and dim. The clip also fades itself
 *  out by its last frame, so the ink is gone while the word is being typed. */
export const ENSO_ALPHA = 0.3;
/** The enso's fringe offset, in cell pixels (the canvas is one cell). */
export const ENSO_FRINGE_OFFSET_PX = 5;

// --- The bigger moments (ink-moments spec) ---------------------------------

/** The wash covers the field. Its cell is stretched to this many times the
 *  field's width and height, pinned by the edge the ink comes in over: the
 *  sheet fades to nothing over the outer 4% of the other three sides (the
 *  edge guard), and these put that band outside the field. */
export const WASH_COVER_X = 1.09;
export const WASH_COVER_Y = 1.05;

/** Wave clear: the wash comes down from the top in ink. It is thin, as a
 *  wash is: this much of a pale ink over the whole dark field is a veil,
 *  where the 0.8 of a stroke would be a flash. Nothing is airborne when a
 *  wave has cleared, and the HUD is the DOM's, above it. */
export const WASH_INK_ALPHA = 0.3;

/** Run lost: the same wash turned half way round, so it climbs from the
 *  floor, in vermillion. Higher in alpha for the reason the floor impact's
 *  is: danger red is dim on the dark ground. It is drawn behind the words
 *  still hanging there, like all ink. */
export const RUN_LOST_INK_ALPHA = 0.45;

/** Run cleared (a capped run, so a revenge round): the enso, large, in the
 *  middle of an empty field. Its cell is this share of the playfield's
 *  height, and it plays over the game-over beat instead of lingering. */
export const RUN_CLEARED_HEIGHT_RATIO = 0.62;
export const RUN_CLEARED_Y_RATIO = 0.46;
export const RUN_CLEARED_INK_ALPHA = 0.8;
/** How long the game-over beat holds the results back at 'full' and
 *  'reduced', and how long its ink plays (Q8: one beat). */
export const RUN_END_BEAT_MS = MOTION.beatMs;
/** A key pressed during the beat ends it, but not before the stroke has been
 *  seen: a key pressed sooner is kept and ends the beat here. The last life
 *  usually goes mid-word, and without this floor the keys already on their
 *  way would end every beat on its first frame. */
export const RUN_END_MIN_MS = MOTION.bleedMs;

/** The perfect wave's enso beside the wave header: its opacity at 'full'
 *  (high: it is small and nothing is under it), its fringe offset in cell
 *  px (the cell is shown at about a sixth of its size), and how long it
 *  plays, which must fit inside the pause between waves
 *  (EngineConfig.interWaveDelayMs, 1500). */
export const PERFECT_ENSO_ALPHA = 0.85;
export const PERFECT_ENSO_FRINGE_OFFSET_PX = 10;
export const PERFECT_ENSO_LIFE_MS = MOTION.beatMs;

/** The tier seal on the results screen: its opacity at 'full' and its
 *  fringe offset in cell px. */
export const SEAL_ALPHA = 0.9;
export const SEAL_FRINGE_OFFSET_PX = 4;

/** The flick through a pip a perfect wave gave back: its opacity at 'full'
 *  and its fringe offset in cell px. It is drawn under the pip, which is the
 *  state, and in the ink colour: the pip is vermillion, and a vermillion
 *  stroke in the HUD is a wrong answer's. */
export const HEART_BACK_ALPHA = 0.85;
export const HEART_BACK_FRINGE_OFFSET_PX = 4;

/** The stroke under a new best on the results screen: its opacity at 'full'
 *  and its fringe offset in cell px. Under the seal's, which it can share a
 *  screen with: the seal is the rarer mark. */
export const NEW_BEST_ALPHA = 0.8;
export const NEW_BEST_FRINGE_OFFSET_PX = 4;
