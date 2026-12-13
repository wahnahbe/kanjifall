import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mixColor } from '../colorMix';
import { THEME_IDS, THEMES, type Palette, type ThemeId } from '../themes';

/** WCAG 2.1 relative luminance of a `0xRRGGBB` colour. */
function luminance(colour: number): number {
  const channel = (shift: number): number => {
    const c = ((colour >> shift) & 0xff) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
}

/** WCAG 2.1 contrast ratio, 1 to 21. */
function contrast(a: number, b: number): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `fg` at `alpha` painted over an opaque `bg`. */
function over(fg: number, alpha: number, bg: number): number {
  return mixColor(bg, fg, alpha);
}

/** An `rgba(r, g, b, a)` surface token painted over an opaque ground. */
function surfaceOver(css: string, bg: number): number {
  const m = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(css);
  if (m === null) throw new Error(`not an rgba() surface: ${css}`);
  return over((Number(m[1]) << 16) | (Number(m[2]) << 8) | Number(m[3]), Number(m[4]), bg);
}

const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** How much of the pause and results overlay is its own colour (index.css
 *  `.overlay`: ground-deep mixed with transparent). Read from the rule, so
 *  the table below is about the overlay that ships. */
const OVERLAY_ALPHA = ((): number => {
  const m = /\.overlay \{[^}]*background: color-mix\(in srgb, var\(--color-ground-deep\) (\d+)%, transparent\)/.exec(css);
  if (m === null) throw new Error('index.css .overlay no longer mixes --color-ground-deep with transparent');
  return Number(m[1]) / 100;
})();

/** The part-opacity micro-labels (index.css: `opacity: calc(1 - K *
 *  var(--label-fade))`): each K, read from the rules. */
const LABEL_FADES = [...css.matchAll(/opacity: calc\(1 - ([\d.]+) \* var\(--label-fade\)\)/g)].map((m) => Number(m[1]));

const GROUNDS = ['ground', 'groundLift', 'groundDeep'] as const;
const TEXT = ['ink', 'inkDim', 'inkFaint', 'system', 'danger', 'accent'] as const;

/** The least contrast `colour` has against any of the three grounds. */
function onGrounds(p: Palette, colour: number): number {
  return Math.min(...GROUNDS.map((g) => contrast(colour, p[g])));
}

/** The overlay as it can end up: its colour over each ground of the field
 *  beneath it. (The canvas is hidden under both overlays, index.css
 *  `[data-paused]` and `[data-results]`, so no word is ever under one.) */
function overlays(p: Palette): number[] {
  return GROUNDS.map((g) => over(p.groundDeep, OVERLAY_ALPHA, p[g]));
}

function onOverlay(p: Palette, colour: number): number {
  return Math.min(...overlays(p).map((o) => contrast(colour, o)));
}

const round = (n: number): number => Math.round(n * 100) / 100;

/** Every number the assertions below rest on, to two places. */
function table(id: ThemeId): Record<string, number> {
  const { palette: p, surfaces, labelFade } = THEMES[id];
  const row: Record<string, number> = {};
  for (const key of TEXT) row[`${key} on ground`] = round(onGrounds(p, p[key]));
  for (const key of TEXT) row[`${key} on overlay`] = round(onOverlay(p, p[key]));
  row['primary label on system'] = round(contrast(p.groundDeep, p.system));
  row['primary label on ink (hover)'] = round(contrast(p.groundDeep, p.ink));
  row['disabled label on its fill'] = round(contrast(p.inkDim, p.groundLift));
  row['faded accent label'] = round(Math.min(...LABEL_FADES.map((k) => onGrounds(p, over(p.accent, 1 - k * labelFade, p.ground)))));
  row['faded system label'] = round(Math.min(...LABEL_FADES.map((k) => contrast(over(p.system, 1 - k * labelFade, p.groundDeep), p.groundDeep))));
  row['line off its ground'] = round(contrast(surfaceOver(surfaces.line, p.ground), p.ground));
  row['spent pip off its ground'] = round(contrast(surfaceOver(surfaces.dangerSoft, p.ground), p.ground));
  return row;
}

// The identity states one threshold: 4.5:1 for the small text every text
// token is used at (first spec §3.1's ink-faint amendment, §9.3). Where it is
// silent this uses WCAG 2.1 AA: 4.5:1 for text, 3:1 for the marks that carry
// state (1.4.11).
const AA_TEXT = 4.5;
const AA_MARK = 3;

describe.each(THEME_IDS)('contrast in the %s theme', (id) => {
  const { palette: p } = THEMES[id];
  const t = table(id);

  it('body, dim and faint text clear 4.5:1 on every ground', () => {
    for (const key of ['ink', 'inkDim', 'inkFaint'] as const) expect(t[`${key} on ground`], key).toBeGreaterThanOrEqual(AA_TEXT);
  });

  // System (the ceremony label and reading, the buffer's IN), accent (every
  // micro-label and count) and danger (the missed words, the lapse tag) are
  // all set as small text somewhere, so each is held to the text floor, not
  // the mark's.
  it('system, accent and danger clear 4.5:1 on every ground', () => {
    for (const key of ['system', 'accent', 'danger'] as const) expect(t[`${key} on ground`], key).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('every text colour clears 4.5:1 on the pause and results overlay', () => {
    for (const key of TEXT) expect(t[`${key} on overlay`], key).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('the overlay covers the field: nothing under it keeps 3:1 against it', () => {
    // The HUD stays mounted under the overlay. Its strongest ink, seen
    // through what the overlay lets through, must not read as content.
    for (const g of GROUNDS) {
      const veiled = over(p.groundDeep, OVERLAY_ALPHA, p.ink);
      expect(contrast(veiled, over(p.groundDeep, OVERLAY_ALPHA, p[g]))).toBeLessThan(AA_MARK);
    }
  });

  it('ink is the strongest colour on the ground, and the three inks keep their order', () => {
    // First spec §3.1: ink is "always the brightest thing on screen". On a
    // light ground that is the darkest; either way, the most contrast.
    for (const key of ['inkDim', 'inkFaint', 'system', 'danger', 'accent'] as const) {
      expect(t['ink on ground']).toBeGreaterThan(t[`${key} on ground`]);
    }
    // A lit or plain word is ink and a dark one is dim ink (lapse spec §6.1);
    // dead ink is fainter still. The states are told apart by that order.
    expect(t['inkDim on ground']).toBeGreaterThan(t['inkFaint on ground']);
  });

  it('the primary button and a disabled one keep their labels at 4.5:1', () => {
    expect(t['primary label on system']).toBeGreaterThanOrEqual(AA_TEXT);
    expect(t['primary label on ink (hover)']).toBeGreaterThanOrEqual(AA_TEXT);
    expect(t['disabled label on its fill']).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('micro-labels at part opacity still clear 4.5:1', () => {
    expect(LABEL_FADES.length).toBeGreaterThan(0);
    expect(t['faded accent label']).toBeGreaterThanOrEqual(AA_TEXT);
    expect(t['faded system label']).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('the marks that carry state clear 3:1: focus ring, reticle and floor, pips and deadline, caret', () => {
    for (const key of ['system', 'danger', 'accent'] as const) expect(t[`${key} on ground`], key).toBeGreaterThanOrEqual(AA_MARK);
  });

  it('its lines and its spent pips stand as far off the ground as Night\'s do', () => {
    // Neither is specified as a ratio, and Night's own are under 3:1 by
    // design (a frame is not a control's only boundary, a spent pip is told
    // by position). A theme may not make them fainter than the identity did.
    const night = table('night');
    expect(t['line off its ground']).toBeGreaterThanOrEqual(night['line off its ground']);
    expect(t['spent pip off its ground']).toBeGreaterThanOrEqual(night['spent pip off its ground']);
  });
});

// The numbers themselves, so a palette change shows up here as a diff and
// not only as a threshold that still happens to pass. "on ground" is the
// least of the three grounds; "on overlay" the least over the overlay as it
// lies on each of them.
describe('the contrast table', () => {
  it('night', () => {
    expect(table('night')).toEqual({
      'ink on ground': 17.23, 'inkDim on ground': 8.94, 'inkFaint on ground': 4.72,
      'system on ground': 12.62, 'danger on ground': 5.22, 'accent on ground': 16.06,
      'ink on overlay': 17.89, 'inkDim on overlay': 9.28, 'inkFaint on overlay': 4.9,
      'system on overlay': 13.1, 'danger on overlay': 5.42, 'accent on overlay': 16.67,
      'primary label on system': 13.18, 'primary label on ink (hover)': 17.99, 'disabled label on its fill': 8.94,
      'faded accent label': 6, 'faded system label': 5.06,
      'line off its ground': 2.16, 'spent pip off its ground': 1.13,
    });
  });

  it('paper', () => {
    expect(table('paper')).toEqual({
      'ink on ground': 12.72, 'inkDim on ground': 6.95, 'inkFaint on ground': 4.84,
      'system on ground': 5.5, 'danger on ground': 4.57, 'accent on ground': 4.76,
      'ink on overlay': 12.72, 'inkDim on overlay': 6.95, 'inkFaint on overlay': 4.84,
      'system on overlay': 5.5, 'danger on overlay': 4.57, 'accent on overlay': 4.76,
      'primary label on system': 5.5, 'primary label on ink (hover)': 12.72, 'disabled label on its fill': 8.27,
      'faded accent label': 4.76, 'faded system label': 5.5,
      'line off its ground': 2.26, 'spent pip off its ground': 1.37,
    });
  });

  it('sumi', () => {
    expect(table('sumi')).toEqual({
      'ink on ground': 16.68, 'inkDim on ground': 8.66, 'inkFaint on ground': 4.87,
      'system on ground': 12.12, 'danger on ground': 5.54, 'accent on ground': 11.71,
      'ink on overlay': 17.72, 'inkDim on overlay': 9.19, 'inkFaint on overlay': 5.18,
      'system on overlay': 12.87, 'danger on overlay': 5.88, 'accent on overlay': 12.43,
      'primary label on system': 12.95, 'primary label on ink (hover)': 17.82, 'disabled label on its fill': 8.66,
      'faded accent label': 4.7, 'faded system label': 5,
      'line off its ground': 2.18, 'spent pip off its ground': 1.18,
    });
  });
});
