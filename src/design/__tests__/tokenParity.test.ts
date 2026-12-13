import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EASE, MOTION } from '../motion';
import { DEFAULT_THEME, THEME_IDS, THEMES, themeCssVars, type ThemeId } from '../themes';
import { FONT_STACK, UI_FONT_STACK } from '../typography';

/** `--color-ink-dim` → `inkDim`. */
function toCamel(cssName: string): string {
  return cssName
    .replace(/^--color-/, '')
    .replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** A theme's block of tokens.css, comments removed: the bare `:root` block
 *  for the default theme, `:root[data-theme='<id>']` for every other. */
function readThemeBlock(id: ThemeId): string {
  const css = readFileSync(join(process.cwd(), 'src/ui/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const selector = id === DEFAULT_THEME ? ':root' : `:root\\[data-theme='${id}'\\]`;
  const blocks = [...css.matchAll(new RegExp(`(?:^|\\})\\s*${selector}\\s*\\{([^}]*)\\}`, 'g'))];
  if (blocks.length !== 1) throw new Error(`tokens.css has ${blocks.length} blocks for the ${id} theme, expected 1`);
  return blocks[0][1];
}

/** Every declaration in a theme's block, by property name. */
function readThemeDeclarations(id: ThemeId): Map<string, string> {
  const found = new Map<string, string>();
  for (const declaration of readThemeBlock(id).split(/;\s*(?:\n|$)/)) {
    const colon = declaration.indexOf(':');
    if (colon === -1) continue;
    found.set(declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim());
  }
  return found;
}

/** Only hex-valued --color-* tokens participate; rgba() tokens like
 *  --color-surface are CSS-only surfaces Pixi never needs. */
function readCssPalette(id: ThemeId): Map<string, number> {
  const found = new Map<string, number>();
  for (const [name, value] of readThemeDeclarations(id)) {
    const hex = /^#([0-9a-fA-F]{6})$/.exec(value);
    if (name.startsWith('--color-') && hex !== null) found.set(toCamel(name), Number.parseInt(hex[1], 16));
  }
  return found;
}

/** Reads `--font-word` or `--font-ui`'s declared value verbatim (not
 *  colour-shaped, so it can't reuse readCssPalette's hex regex). */
function readCssFont(name: 'word' | 'ui'): string {
  const css = readFileSync(join(process.cwd(), 'src/ui/tokens.css'), 'utf8');
  const match = new RegExp(`--font-${name}:\\s*([^;]+);`).exec(css);
  if (match === null) throw new Error(`tokens.css has no --font-${name} declaration`);
  return match[1].trim();
}

describe('token parity (visual-identity spec §3.3)', () => {
  // One pair of checks per theme: the palette Pixi draws with and the tokens
  // the DOM draws with are the same colours, in both directions.
  describe.each(THEME_IDS)('the %s theme', (id) => {
    const palette = THEMES[id].palette;

    it('every hex --color-* token in its block has an equal palette entry', () => {
      const css = readCssPalette(id);
      expect(css.size).toBeGreaterThan(0);
      for (const [key, value] of css) {
        expect(palette, `tokens.css declares --color-${key} for ${id} but its palette does not`).toHaveProperty(key);
        expect(palette[key as keyof typeof palette]).toBe(value);
      }
    });

    it('every palette entry has a matching token in its block', () => {
      const css = readCssPalette(id);
      for (const key of Object.keys(palette)) {
        expect(css.has(key), `${id}'s palette.${key} has no --color-* token in its block of tokens.css`).toBe(true);
      }
    });

    // The tokens Pixi never reads (surfaces, the sumi texture, the flicker
    // steps, the label fade) are a theme's too, and are held to themes.ts the
    // same way: the value in the block is the value in the object.
    it('every property the theme decides is declared in its block with the value in themes.ts', () => {
      const css = readThemeDeclarations(id);
      for (const [name, value] of Object.entries(themeCssVars(id))) {
        expect(css.get(name), `${name} in the ${id} block`).toBe(value);
      }
    });

    it('its block declares the colour scheme the theme is', () => {
      // The default's is `:root { color-scheme: dark; }` in index.css, as it
      // was before themes; a theme block that left it out would inherit that.
      if (id === DEFAULT_THEME) {
        expect(THEMES[id].scheme).toBe('dark');
        expect(readFileSync(join(process.cwd(), 'src/index.css'), 'utf8')).toMatch(/^:root \{ color-scheme: dark; \}/);
      } else {
        expect(readThemeDeclarations(id).get('color-scheme')).toBe(THEMES[id].scheme);
      }
    });
  });

  // A theme is a re-colouring: a block that set anything else (a font, a
  // size, a duration) would be a second design, and one that left a colour
  // out would show Night's through it.
  it('every other theme block redeclares exactly the properties a theme decides, and nothing else', () => {
    const themed = [...Object.keys(themeCssVars(DEFAULT_THEME)), 'color-scheme'].sort();
    for (const id of THEME_IDS) {
      if (id === DEFAULT_THEME) continue;
      expect([...readThemeDeclarations(id).keys()].sort(), `${id} block`).toEqual(themed);
    }
  });

  it('declares the five ranked colours of the colour order, unchanged, as the default theme', () => {
    const night = THEMES[DEFAULT_THEME].palette;
    expect(DEFAULT_THEME).toBe('night');
    expect(night.ink).toBe(0xf6f1e6);
    expect(night.system).toBe(0x00e5ff);
    expect(night.danger).toBe(0xff2a3c);
    expect(night.accent).toBe(0xfcee0a);
    expect(night.ground).toBe(0x070910);
  });

  // Render-layer fix wave: FONT_STACK (src/design/typography.ts) was a copy
  // re-typed in both WordSprite.ts and PixiStage.ts with nothing catching
  // drift from tokens.css's own --font-word — this pins all three together.
  it('typography.ts FONT_STACK equals tokens.css --font-word', () => {
    expect(FONT_STACK).toBe(readCssFont('word'));
  });

  // Lapse spec §6.2: the reveal tag ("you had this") is drawn by Pixi in the
  // UI face, so Pixi needs `--font-ui` as a plain string too.
  it('typography.ts UI_FONT_STACK equals tokens.css --font-ui', () => {
    expect(UI_FONT_STACK).toBe(readCssFont('ui'));
  });

  /** `--duration-bleed` → `bleedMs`; `--ease-ink` → `ink`. */
  function readCssMotion(): { durations: Map<string, number>; eases: Map<string, string> } {
    const css = readFileSync(join(process.cwd(), 'src/ui/tokens.css'), 'utf8');
    const durations = new Map<string, number>();
    for (const [, name, ms] of css.matchAll(/--duration-([a-z]+):\s*(\d+)ms\s*;/g)) {
      durations.set(`${name}Ms`, Number(ms));
    }
    const eases = new Map<string, string>();
    for (const [, name, value] of css.matchAll(/--ease-([a-z]+):\s*([^;]+);/g)) {
      eases.set(name, value.trim());
    }
    return { durations, eases };
  }

  // Second-pass spec §4.2: motion tokens get the same CSS↔TS parity as colours.
  it('every --duration-* token has an equal MOTION entry, and vice versa', () => {
    const { durations } = readCssMotion();
    for (const [key, ms] of durations) {
      expect(MOTION, `tokens.css declares --duration-${key} but MOTION does not`).toHaveProperty(key);
      expect(MOTION[key as keyof typeof MOTION]).toBe(ms);
    }
    for (const key of Object.keys(MOTION)) {
      expect(durations.has(key), `MOTION.${key} has no --duration-* token`).toBe(true);
    }
  });

  it('every --ease-* token has an equal EASE entry, and vice versa', () => {
    const { eases } = readCssMotion();
    for (const [key, value] of eases) {
      expect(EASE, `tokens.css declares --ease-${key} but EASE does not`).toHaveProperty(key);
      expect(EASE[key as keyof typeof EASE]).toBe(value);
    }
    for (const key of Object.keys(EASE)) {
      expect(eases.has(key), `EASE.${key} has no --ease-* token`).toBe(true);
    }
  });
});
