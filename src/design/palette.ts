import { getSettings } from '../data/settings';
import { THEMES, type Palette, type PaletteKey, type Theme } from './themes';

export type { PaletteKey } from './themes';

/** The theme the settings name, right now. */
export function activeTheme(): Theme {
  return THEMES[getSettings().theme];
}

/** The colour order (visual-identity spec §3.1) in the active theme. Mirrors
 *  the hex --color-* tokens of that theme's block in src/ui/tokens.css;
 *  tokenParity.test.ts fails if they diverge. Pixi cannot read CSS custom
 *  properties, which is why this exists.
 *
 *  Every key is a getter over the settings, so a read is always the active
 *  theme's value and there is no second copy of "which theme" to keep in
 *  step. That only holds for a read made when something is drawn: a value
 *  copied into a module-scope constant, or baked into a cached texture, is
 *  the theme of the moment it was copied. Read `PALETTE.x` where it is used. */
export const PALETTE: Readonly<Palette> = Object.defineProperties(
  {},
  Object.fromEntries(
    (Object.keys(THEMES.night.palette) as PaletteKey[]).map((key) => [
      key,
      { enumerable: true, get: (): number => activeTheme().palette[key] },
    ]),
  ),
) as Palette;

/** Converts a `PALETTE` `0xRRGGBB` number into a CSS colour string, for the
 *  render-layer code paths (e.g. brush-stroke textures) that need a colour
 *  as a string rather than a Pixi tint. */
export function cssHex(n: number): string {
  return `#${n.toString(16).padStart(6, '0')}`;
}

/** `rgba(r, g, b, a)` for canvas gradients that need alpha stops. */
export function cssRgba(n: number, alpha: number): string {
  return `rgba(${(n >> 16) & 0xff}, ${(n >> 8) & 0xff}, ${n & 0xff}, ${alpha})`;
}

/** Recharts and other string-colour APIs need a CSS colour, not a number.
 *  Reads the live custom property so tokens.css stays the source of truth.
 *  Guarded for non-browser test environments: under Node (this repo's
 *  default vitest environment), `getComputedStyle` doesn't exist at all; under
 *  jsdom (the per-file `@vitest-environment jsdom` opt-in used by component
 *  tests), it exists but nothing has imported tokens.css, so the custom
 *  property resolves to '' — both paths fall through to `fallback`. */
export function tokenColor(name: string, fallback: string): string {
  if (typeof getComputedStyle !== 'function') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value === '' ? fallback : value;
}

/** A tint of no colour: what a sprite or a glyph is drawn in when a tint is
 *  to be its whole colour. Not a palette colour, and never seen as itself. */
export const NO_TINT = 0xffffff;

/** The fill of a glyph copy that a tint will then colour (the chromatic
 *  split's ghosts). A tint multiplies, so it can only take light away. On a
 *  dark ground the copy is drawn in ink, as it always was, and the tint
 *  brings that down to the tint's own hue. On paper ink is the darkest thing
 *  there is and a tint over it is still ink, so the copy is drawn in no
 *  colour and the tint is all of it. */
export function tintBase(): number {
  return activeTheme().scheme === 'dark' ? PALETTE.ink : NO_TINT;
}

/** How a copy made of light is laid over what is under it (the neon fringe
 *  of the ink flipbooks). Added on a dark ground. On paper adding light to
 *  the page shows nothing, so it is laid down like any other ink. */
export function lightBlend(): 'add' | 'normal' {
  return activeTheme().scheme === 'dark' ? 'add' : 'normal';
}
