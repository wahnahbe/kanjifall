import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// First spec §3.3: "No component may introduce a raw hex literal." With
// themes that rule is what makes a theme possible at all: a colour written
// anywhere but a theme's own data is a colour no theme can change. So the
// rule is a test now. It reads every stylesheet and every non-test source
// file and fails on a colour written out: #rgb / #rrggbb, 0xRRGGBB, or
// rgb() / rgba() / hsl() / hsla() with a number in it.
//
// It does not catch a colour hidden in a number that is not shaped like one
// (the multipliers of an feColorMatrix were such a case, and are a token
// now), or a named colour: 'white' is used for masks, which carry no colour.

const SRC = join(process.cwd(), 'src');

/** Where a colour may be written. */
const ALLOWED = new Set([
  'ui/tokens.css', // the tokens: every theme's colours, for the DOM
  'design/themes.ts', // the same colours, for Pixi, held to tokens.css by tokenParity.test.ts
]);

/** Literals that are not a palette colour, each with its reason. */
const EXCEPTIONS: Record<string, RegExp[]> = {
  // NO_TINT: Pixi's "no tint", the multiplicative identity. Never seen as a colour.
  'design/palette.ts': [/^0xffffff$/],
};

const LITERAL = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b|\b0x[0-9a-fA-F]{6}\b|\b(?:rgba?|hsla?)\(\s*[\d.]/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(path);
    return /\.(css|ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Comments are prose about colours, not colours. */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

describe('no colour bypasses the tokens (visual-identity spec §3.3)', () => {
  const files = sourceFiles(SRC);

  it('finds the source files it is meant to read', () => {
    const names = files.map((f) => relative(SRC, f));
    for (const expected of ['index.css', 'ui/tokens.css', 'render/PixiStage.ts', 'ui/Atmosphere.tsx', 'ui/inkCanvas.ts', 'ui/screens/titleFloor.ts']) {
      expect(names).toContain(expected);
    }
  });

  it('no stylesheet or source file outside the theme data writes a colour out', () => {
    const found: string[] = [];
    for (const file of files) {
      const name = relative(SRC, file);
      if (ALLOWED.has(name)) continue;
      const allowed = EXCEPTIONS[name] ?? [];
      for (const match of stripComments(readFileSync(file, 'utf8')).matchAll(LITERAL)) {
        if (!allowed.some((re) => re.test(match[0]))) found.push(`${name}: ${match[0]}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('the scan itself sees each kind of literal', () => {
    const seen = (text: string): string[] => [...stripComments(text).matchAll(LITERAL)].map((m) => m[0]);
    expect(seen('color: #00e5ff; fill: 0x00e5ff; a: rgba(0, 229, 255, 0.3); b: hsl(180 50% 50%); c: #fff')).toHaveLength(5);
    // Not colours: a commented one, an SVG fragment id, a bit mask, a template that builds one from a token.
    expect(seen('/* #00e5ff */ // 0x00e5ff\nurl(%23s) url(#g) n & 0xff `rgba(${r}, ${g})` var(--color-ink)')).toEqual([]);
  });
});
