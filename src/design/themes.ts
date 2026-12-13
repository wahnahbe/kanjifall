/** Colour themes: one object per theme, and the only place a theme's colours
 *  are written down in TypeScript. Everything that draws reads from here:
 *
 *  - Pixi and canvas code read `PALETTE` (palette.ts), which resolves every
 *    key against the theme in the settings at the moment it is read.
 *  - The DOM reads the custom properties in src/ui/tokens.css, one block per
 *    theme, selected by `data-theme` on the root element (src/ui/theme.ts).
 *    tokenParity.test.ts fails if a block and its object here disagree.
 *
 *  A theme is a re-colouring, not a redesign (visual-identity spec §3.1): the
 *  nine palette keys keep their jobs and their rank in every theme, and
 *  themeContrast.test.ts holds each theme to the same contrast floors. */

export const THEME_IDS = ['night', 'paper', 'sumi'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
/** The look the game shipped with. Its values are also the bare `:root`
 *  block of tokens.css, so a page with no `data-theme` is this theme. */
export const DEFAULT_THEME: ThemeId = 'night';

/** The colour order (visual-identity spec §3.1), as `0xRRGGBB`. */
export interface Palette {
  /** 01 — falling words, score, the kana being typed. Always the strongest
   *  thing on the ground: the brightest on a dark one, the darkest on paper. */
  ink: number;
  inkDim: number;
  inkFaint: number;
  /** 02 — system chrome and ambient light: floor, panels, reticle, buffer frame. */
  system: number;
  /** 03 — now-or-never: target underline, pips, deadline, misses. */
  danger: number;
  /** 04 — accent only: micro-labels, combo, caret, hazard stripe. Never a surface. */
  accent: number;
  /** 05 — ground. */
  ground: number;
  groundLift: number;
  groundDeep: number;
}

export type PaletteKey = keyof Palette;

/** Tokens only the DOM uses, as CSS values (first spec §3.1 "supporting
 *  tokens", second-pass spec §3.5). Each is a palette colour at an alpha, or
 *  a ground-family wash; none is ever on text. */
export interface ThemeSurfaces {
  surface: string;
  line: string;
  lineSoft: string;
  dangerSoft: string;
  gridLine: string;
  underglow: string;
  fibre: string;
  groundWash: string;
  groundWashDeep: string;
}

/** How light behaves on this ground. On a dark ground light is added: a
 *  flicker is a brightness step, a neon fringe is an additive copy, the
 *  stage blooms. None of that reads on paper, where there is nothing
 *  brighter than the ground to add to: there a flicker is a step in how much
 *  ink is on the page, and a fringe is laid down like any other ink. */
export type Scheme = 'dark' | 'light';

/** The four steps the CSS flickers are built from (second-pass spec §4.1,
 *  §7.7), as whole `filter` values so a theme can change what a flicker is
 *  made of and not only how far it goes. */
export interface ThemeFlicker {
  /** The sign before it comes on. */
  off: string;
  /** The overshoot as it catches. */
  over: string;
  /** The sign's dip after the overshoot. */
  dip: string;
  /** A screen's dip as it settles. */
  under: string;
}

export interface Theme {
  /** The name the Settings picker shows. */
  label: string;
  scheme: Scheme;
  palette: Palette;
  surfaces: ThemeSurfaces;
  /** The tint of the atmosphere's sumi noise (second-pass spec §3.1, layer
   *  3): red, green, blue, each 0 to 1. It is baked into the texture's SVG
   *  (sumiTextureUrl), because that layer has no blend mode and no mask. */
  sumiTint: readonly [number, number, number];
  flicker: ThemeFlicker;
  /** 1 = the micro-labels that sit back at part opacity do so (`wave 03`,
   *  the buffer's `IN`); 0 = they are drawn solid, because at part opacity
   *  they would fall under 4.5:1 on this ground. */
  labelFade: 0 | 1;
}

export const THEMES: Record<ThemeId, Theme> = {
  // Brushed ink lit as neon, on an indigo night. The identity as specified;
  // every value here predates themes and must not move.
  night: {
    label: 'Night',
    scheme: 'dark',
    palette: {
      ink: 0xf6f1e6,
      inkDim: 0xa8b0c4,
      inkFaint: 0x737d97,
      system: 0x00e5ff,
      danger: 0xff2a3c,
      accent: 0xfcee0a,
      ground: 0x070910,
      groundLift: 0x0a0d16,
      groundDeep: 0x04060b,
    },
    surfaces: {
      surface: 'rgba(0, 229, 255, 0.06)',
      line: 'rgba(0, 229, 255, 0.32)',
      lineSoft: 'rgba(0, 229, 255, 0.16)',
      dangerSoft: 'rgba(255, 42, 60, 0.16)',
      gridLine: 'rgba(0, 229, 255, 0.05)',
      underglow: 'rgba(0, 229, 255, 0.10)',
      fibre: 'rgba(207, 216, 238, 0.015)',
      groundWash: 'rgba(110, 130, 180, 0.12)',
      groundWashDeep: 'rgba(90, 100, 140, 0.11)',
    },
    sumiTint: [0.75, 0.9, 1],
    flicker: { off: 'brightness(0.1)', over: 'brightness(2)', dip: 'brightness(0.4)', under: 'brightness(0.5)' },
    labelFade: 1,
  },
  // The inversion: sumi ink on warm washi. Ink is the darkest thing on the
  // page instead of the brightest; the system colour is aizome indigo, which
  // bleeds round a word the way the cyan glows round it at night; danger is
  // seal vermillion and the accent an ochre, both taken dark enough to be
  // small text on paper.
  paper: {
    label: 'Paper',
    scheme: 'light',
    palette: {
      ink: 0x1b1714,
      inkDim: 0x4a433b,
      inkFaint: 0x625a50,
      system: 0x14568a,
      danger: 0xb8221a,
      accent: 0x755800,
      ground: 0xefe7d5,
      groundLift: 0xf3ecdc,
      groundDeep: 0xe4d9c2,
    },
    // Indigo is far closer to paper than cyan is to night, so the lines carry
    // more of it to stand as far off their ground as night's do.
    surfaces: {
      surface: 'rgba(20, 86, 138, 0.06)',
      line: 'rgba(20, 86, 138, 0.5)',
      lineSoft: 'rgba(20, 86, 138, 0.22)',
      dangerSoft: 'rgba(184, 34, 26, 0.2)',
      gridLine: 'rgba(20, 86, 138, 0.06)',
      underglow: 'rgba(20, 86, 138, 0.10)',
      fibre: 'rgba(74, 58, 36, 0.02)',
      groundWash: 'rgba(120, 98, 62, 0.10)',
      groundWashDeep: 'rgba(96, 80, 56, 0.09)',
    },
    sumiTint: [0.33, 0.27, 0.2],
    flicker: { off: 'opacity(0.1)', over: 'opacity(1)', dip: 'opacity(0.4)', under: 'opacity(0.75)' },
    labelFade: 0,
  },
  // A warmer dark: charcoal ground, warm ink, and the light turned from cyan
  // to jade, the patina green that sits beside vermillion in sumi-e. The
  // accent warms from lemon to gold with the ground.
  sumi: {
    label: 'Sumi',
    scheme: 'dark',
    palette: {
      ink: 0xf7f0e1,
      inkDim: 0xb9ae9d,
      inkFaint: 0x8a8071,
      system: 0x3fe8b8,
      danger: 0xff4530,
      accent: 0xffc21a,
      ground: 0x0e0b09,
      groundLift: 0x14100c,
      groundDeep: 0x080605,
    },
    surfaces: {
      surface: 'rgba(63, 232, 184, 0.06)',
      line: 'rgba(63, 232, 184, 0.32)',
      lineSoft: 'rgba(63, 232, 184, 0.16)',
      dangerSoft: 'rgba(255, 69, 48, 0.16)',
      gridLine: 'rgba(63, 232, 184, 0.05)',
      underglow: 'rgba(63, 232, 184, 0.10)',
      fibre: 'rgba(238, 222, 200, 0.015)',
      groundWash: 'rgba(180, 140, 100, 0.10)',
      groundWashDeep: 'rgba(140, 110, 84, 0.09)',
    },
    sumiTint: [1, 0.89, 0.75],
    flicker: { off: 'brightness(0.1)', over: 'brightness(2)', dip: 'brightness(0.4)', under: 'brightness(0.5)' },
    labelFade: 1,
  },
};

/** `0xRRGGBB` as `#rrggbb`. */
function hex(n: number): string {
  return `#${n.toString(16).padStart(6, '0')}`;
}

/** `inkDim` → `ink-dim`. */
function kebab(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/** The atmosphere's sumi texture with a tint baked in, as the `url("…")`
 *  value tokens.css declares for --texture-sumi: low-frequency fractal noise,
 *  given the tint and thresholded on its alpha by the feColorMatrix, then
 *  softened. Written out here so the parity test can hold each theme's
 *  declaration to its `sumiTint`. */
export function sumiTextureUrl([r, g, b]: readonly [number, number, number]): string {
  return (
    `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='400'%3E` +
    `%3Cfilter id='s'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.006 0.012' numOctaves='3' seed='4'/%3E` +
    `%3CfeColorMatrix values='0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  0 0 0 1.5 -0.55'/%3E` +
    `%3CfeGaussianBlur stdDeviation='5'/%3E%3C/filter%3E%3Crect width='600' height='400' filter='url(%23s)'/%3E%3C/svg%3E")`
  );
}

/** Every custom property a theme decides, by name, with the value tokens.css
 *  must declare for it. The parity test compares each theme's block to this;
 *  nothing at runtime writes these onto an element. */
export function themeCssVars(id: ThemeId): Record<string, string> {
  const theme = THEMES[id];
  const vars: Record<string, string> = {};
  for (const [key, value] of Object.entries(theme.palette)) vars[`--color-${kebab(key)}`] = hex(value);
  for (const [key, value] of Object.entries(theme.surfaces)) vars[`--color-${kebab(key)}`] = value;
  vars['--texture-sumi'] = sumiTextureUrl(theme.sumiTint);
  for (const [key, value] of Object.entries(theme.flicker)) vars[`--flicker-${key}`] = value;
  vars['--label-fade'] = String(theme.labelFade);
  return vars;
}

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value);
}
