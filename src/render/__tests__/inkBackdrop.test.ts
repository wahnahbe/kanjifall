import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PALETTE } from '../../design/palette';
import {
  BACKDROP_ALPHA, BACKDROP_HEIGHT, BACKDROP_WIDTH, BACKDROPS, backdropFor, type BackdropId,
} from '../inkBackdrop';

const IDS: readonly BackdropId[] = ['n5', 'n4', 'n3', 'n2', 'open'];

const channel = (c: number): number => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const luminance = (rgb: number): number =>
  0.2126 * channel((rgb >> 16) & 255) + 0.7152 * channel((rgb >> 8) & 255) + 0.0722 * channel(rgb & 255);
const over = (ink: number, alpha: number, ground: number): number => {
  const mix = (shift: number): number => { const g = (ground >> shift) & 255; return Math.round(g + (((ink >> shift) & 255) - g) * alpha); };
  return (mix(16) << 16) | (mix(8) << 8) | mix(0);
};
const contrast = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

describe('backdropFor', () => {
  it('gives each JLPT level its own place', () => {
    expect((['n5', 'n4', 'n3', 'n2'] as const).map(backdropFor)).toEqual(['n5', 'n4', 'n3', 'n2']);
    expect(new Set(IDS.map((id) => BACKDROPS[id].image)).size).toBe(IDS.length);
  });
  it('plays a run that belongs to no one level over open water', () => {
    for (const pool of ['mixed', 'revenge', 'list:abc123', '', 'n1']) expect(backdropFor(pool)).toBe('open');
  });
  it('names every backdrop there is', () => {
    expect(Object.keys(BACKDROPS).sort()).toEqual([...IDS].sort());
  });
});

describe('the contrast budget behind falling words', () => {
  // The picture is `--color-ink-faint` at BACKDROP_ALPHA where its ink is
  // heaviest. The field's ground runs from --color-ground at the top through
  // --color-ground-lift at 58% of its height to --color-ground-deep at the
  // floor (tokens.css --gradient-ground).
  const field = [PALETTE.ground, PALETTE.groundLift, PALETTE.groundDeep];
  const behind = (ground: number): number => luminance(over(PALETTE.inkFaint, BACKDROP_ALPHA, ground));

  it('a falling word loses under a tenth of its contrast to the heaviest stroke, anywhere on the field', () => {
    for (const ground of field) {
      expect(contrast(luminance(PALETTE.ink), behind(ground))).toBeGreaterThan(contrast(luminance(PALETTE.ink), luminance(ground)) * 0.9);
    }
  });
  it('a word that has gone dark stays far above 7:1 across it', () => {
    for (const ground of field) expect(contrast(luminance(PALETTE.inkDim), behind(ground))).toBeGreaterThan(8);
  });
  it('the miss reveal\'s faint ink, set on the floor, still clears 4.5:1 across it', () => {
    // render/light.ts sets a lapse's reveal in inkFaint, standing on the kill
    // line: the lower end of the gradient, between the base ground and the
    // deep one. No faint text is set higher on the field.
    for (const ground of [PALETTE.ground, PALETTE.groundDeep]) {
      expect(contrast(luminance(PALETTE.inkFaint), behind(ground))).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('lifts the ground by a small part of what the atmosphere may (second-pass spec §3.1: about 8%)', () => {
    for (const ground of field) expect(behind(ground) - luminance(ground)).toBeLessThan(0.01);
  });
  it('is there at all', () => {
    expect(BACKDROP_ALPHA).toBeGreaterThan(0.04);
  });
});

/** BACKDROPS restates what scripts/blender/ink_backdrops.py writes. */
describe.each(IDS)('public/fx/backdrop parity: %s', (id) => {
  const file = join(process.cwd(), 'public', BACKDROPS[id].image);
  const bytes = readFileSync(file);

  it('is a WebP with alpha at the declared size, the shape index.css lays it out at', () => {
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP');
    // The extended header: a flags byte (0x10 = has alpha), then the canvas
    // width and height, each less one, in three bytes.
    expect(bytes.subarray(12, 16).toString('latin1')).toBe('VP8X');
    expect(bytes[20] & 0x10).toBe(0x10);
    expect(bytes.readUIntLE(24, 3) + 1).toBe(BACKDROP_WIDTH);
    expect(bytes.readUIntLE(27, 3) + 1).toBe(BACKDROP_HEIGHT);
    expect(BACKDROP_WIDTH / BACKDROP_HEIGHT).toBeCloseTo(37.5 / (37.5 * 3 / 8), 10);
  });
  it('is light enough to fetch at the start of a run', () => {
    expect(statSync(file).size).toBeLessThan(80_000);
  });
  it('is drawn by the script, under the same name', () => {
    const script = readFileSync(join(process.cwd(), 'scripts', 'blender', 'ink_backdrops.py'), 'utf8');
    const table = /^BACKDROPS = \{(.+)\}$/m.exec(script)?.[1] ?? '';
    expect(table).toContain(`"${id}":`);
    expect(table.match(/"[^"]+":/g)).toHaveLength(IDS.length);
  });
});
