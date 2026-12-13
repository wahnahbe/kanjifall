import { Texture } from 'pixi.js';
import { activeTheme, cssRgba, NO_TINT, PALETTE } from '../design/palette';

const SIZE = 256;
// One per look, built the first time that look is wanted and kept: sprites
// of the look before may still be on a stage, so a texture is never
// destroyed on a theme change. There are as many as there are themes.
const cached = new Map<string, Texture>();

/** One radial sprite texture shared by the kill flare, the approach swell
 *  and the miss impact glow (second-pass spec §4.3): ink core, cyan edge,
 *  transparent rim. Tint the sprite for the vermillion uses. Built once per
 *  theme on a canvas; must only be called from an instance method, never
 *  module scope (no DOM in node-environment tests).
 *
 *  On a light ground the same falloff is drawn with no colour in it, and the
 *  sprite's tint is the whole colour (flareTint() for the kill flare). An ink
 *  core there would be a black disc behind the word, and a tint multiplied
 *  into a texture that is already dark gives nothing but black. */
export function flareTexture(): Texture {
  const { core, edge, key } = flareColours();
  const hit = cached.get(key);
  if (hit !== undefined) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('2d canvas unavailable');
  const g = ctx.createRadialGradient(SIZE / 2, SIZE / 2, 0, SIZE / 2, SIZE / 2, SIZE / 2);
  g.addColorStop(0, cssRgba(core, 0.95));
  g.addColorStop(0.3, cssRgba(edge, 0.55));
  g.addColorStop(0.55, cssRgba(edge, 0.18));
  g.addColorStop(0.72, cssRgba(edge, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const texture = Texture.from(canvas);
  cached.set(key, texture);
  return texture;
}

/** The gradient's two colours in the active theme, and a key that names the
 *  look they make. Pure. */
export function flareColours(): { core: number; edge: number; key: string } {
  if (activeTheme().scheme === 'light') return { core: NO_TINT, edge: NO_TINT, key: 'light' };
  const core = PALETTE.ink;
  const edge = PALETTE.system;
  return { core, edge, key: `${core}-${edge}` };
}

/** The tint of the kill flare: none where the texture carries its own
 *  colours, the system colour where it carries none. */
export function flareTint(): number {
  return activeTheme().scheme === 'light' ? PALETTE.system : NO_TINT;
}

let warned = false;
/** `flareTexture()` that never throws: a missing 2D context logs one warning
 *  and returns null, and the caller skips its decoration. A failed flare must
 *  never abort the kill or miss event path (juice-pass spec §9 posture). */
export function tryFlareTexture(): Texture | null {
  try {
    return flareTexture();
  } catch (error) {
    if (!warned) {
      warned = true;
      console.warn('[flareTexture] 2D canvas unavailable — running without flare, swell and impact glow', error);
    }
    return null;
  }
}
