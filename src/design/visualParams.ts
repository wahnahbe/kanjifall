import type { Settings } from '../data/settings';
import { MOTION } from './motion';

export type WaveBeat = 'centre' | 'fade' | 'slot';

/** Rendering numbers derived from the effects level (first spec §7,
 *  second-pass spec §6). Decoration only — anything that conveys game state
 *  (the floor, the deadline, the reticle, lives, score, the buffer, the miss
 *  reveal, the wave number) renders regardless of these values, at flat
 *  intensity when they are 0. */
export interface VisualParams {
  /** Red/cyan offset on falling words, in px. 0 disables the split. */
  chromaticSplitPx: number;
  /** Word halo strength, 0..1. */
  haloAlpha: number;
  /** Floor / reticle / accent glow strength, 0..1. */
  glowAlpha: number;
  /** Backdrop grain + fibre strength, 0..1. */
  grainAlpha: number;
  /** Atmosphere washes, shaft, vignette, ghost glyphs, 0..1 (§3.1). */
  atmosphereAlpha: number;
  /** 1 = ambient layers drift/fall; 0 = they hold still (§6: the atmosphere,
   *  the game's ghost glyphs and the title/chooser ghost words). */
  drift: 0 | 1;
  /** Spawn bleed-in blur radius, px. 0 = alpha-only (§4.3). */
  spawnBlurPx: number;
  /** 1 = forms bleed in (alpha, plus blur when spawnBlurPx > 0): spawn, title sign; 0 = they appear (§6 "Appear"). The copy stagger is gated by flicker, not by bleed. */
  bleed: 0 | 1;
  /** 1 = flickers happen (lock, spawn halo, settle, deadline, sign); 0 = none (§7.7). */
  flicker: 0 | 1;
  /** Kill flare, 0..1 (§4.3). */
  flareAlpha: number;
  /** Approach halo tint toward vermillion, 0..1 (§4.3). */
  approachTintAlpha: number;
  /** Red swell under the floor during approach, 0..1 (§4.3). */
  swellAlpha: number;
  /** Miss impact glow, 0..1 (§4.3). */
  impactAlpha: number;
  /** Ink flipbooks: kill strokes, floor impact, ceremony enso, and the
   *  bigger moments (wave clear, game-over beat, perfect wave, tier seal),
   *  0..1. At 0 the game-over beat is not held either. */
  inkAlpha: number;
  /** 1 = the ink flipbooks glitch apart and carry their neon fringe; 0 = the
   *  calm stroke: drawn, held and faded, nothing torn. The glitch is the one
   *  decoration allowed to tear a form more than three times, so it is `full`
   *  only (ink spec §4). */
  inkGlitch: 0 | 1;
  /** 1 = a kill may pop a label over the word (`×N!`, `relit`); 0 = none.
   *  The combo itself is state and stays in the HUD at every level. */
  killFlash: 0 | 1;
  /** Share of a burst's particles that fly (kill droplets, miss splash),
   *  0..1. Counts round up. */
  particleScale: number;
  /** 1 = the stage blooms (juice-pass spec §5.2); 0 = no bloom filter. */
  bloom: 0 | 1;
  /** Miss screen-shake jitter, px (§4.3). */
  shakePx: number;
  /** Screen transition blur radius, px (§4.4). */
  transitionBlurPx: number;
  /** Screen transition duration, ms — never 0: a transition is never a cut (§4.4). */
  transitionMs: number;
  /** How the wave header arrives (§4.5). */
  waveBeat: WaveBeat;
}

const FULL: VisualParams = Object.freeze({
  chromaticSplitPx: 1.4, haloAlpha: 1, glowAlpha: 1, grainAlpha: 1, atmosphereAlpha: 1, drift: 1,
  spawnBlurPx: 8, bleed: 1, flicker: 1, flareAlpha: 1, approachTintAlpha: 1, swellAlpha: 1,
  impactAlpha: 1, inkAlpha: 1, inkGlitch: 1, killFlash: 1, particleScale: 1, bloom: 1, shakePx: 2, transitionBlurPx: 12, transitionMs: MOTION.transitionMs, waveBeat: 'centre',
});
const REDUCED: VisualParams = Object.freeze({
  chromaticSplitPx: 0, haloAlpha: 0.5, glowAlpha: 0.5, grainAlpha: 0.5, atmosphereAlpha: 0.5, drift: 0,
  spawnBlurPx: 0, bleed: 1, flicker: 0, flareAlpha: 0.5, approachTintAlpha: 1, swellAlpha: 0,
  impactAlpha: 0.5, inkAlpha: 0.5, inkGlitch: 0, killFlash: 1, particleScale: 0.5, bloom: 0, shakePx: 0, transitionBlurPx: 0, transitionMs: MOTION.transitionMs, waveBeat: 'fade',
});
const OFF: VisualParams = Object.freeze({
  chromaticSplitPx: 0, haloAlpha: 0, glowAlpha: 0, grainAlpha: 0, atmosphereAlpha: 0, drift: 0,
  spawnBlurPx: 0, bleed: 0, flicker: 0, flareAlpha: 0, approachTintAlpha: 0, swellAlpha: 0,
  impactAlpha: 0, inkAlpha: 0, inkGlitch: 0, killFlash: 0, particleScale: 0, bloom: 0, shakePx: 0, transitionBlurPx: 0, transitionMs: MOTION.fastMs, waveBeat: 'slot',
});

export function visualParams(effects: Settings['effects']): VisualParams {
  if (effects === 'off') return OFF;
  if (effects === 'reduced') return REDUCED;
  return FULL;
}
