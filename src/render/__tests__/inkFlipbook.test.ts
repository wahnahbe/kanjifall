import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOTION } from '../../design/motion';
import {
  BLOOM_ALPHA, FLOOR_INK_ALPHA, INK_LIFE_MS, INK_SHEETS, inkCellOrigin, inkFrameIndex, SLASH_GHOST_ALPHA_RATIO,
  SLASH_INK_ALPHA, slashInkWidthPx, type InkClip,
} from '../inkFlipbook';

const CLIPS: readonly InkClip[] = ['slash', 'floor', 'bloom'];

describe('inkFrameIndex', () => {
  it('walks every frame once across the life', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i += 1) seen.add(inkFrameIndex(i / 2000, 20));
    expect([...seen]).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });
  it('starts on the first frame and rests on the last', () => {
    expect(inkFrameIndex(0, 24)).toBe(0);
    expect(inkFrameIndex(1, 24)).toBe(23);
    expect(inkFrameIndex(7, 24)).toBe(23);
  });
  it('never indexes outside the sheet on a negative or NaN progress', () => {
    // rAF's timestamp can trail the clock a clip was started against.
    expect(inkFrameIndex(-0.2, 24)).toBe(0);
    expect(inkFrameIndex(Number.NaN, 24)).toBe(0);
  });
});

describe('inkCellOrigin', () => {
  it('reads the sheet left to right, top to bottom', () => {
    const sheet = INK_SHEETS.bloom; // 7 columns of 384
    expect(inkCellOrigin(sheet, 0)).toEqual({ x: 0, y: 0 });
    expect(inkCellOrigin(sheet, 6)).toEqual({ x: 6 * 384, y: 0 });
    expect(inkCellOrigin(sheet, 7)).toEqual({ x: 0, y: 384 });
    expect(inkCellOrigin(sheet, 39)).toEqual({ x: 4 * 384, y: 5 * 384 });
  });
});

describe('slashInkWidthPx', () => {
  it('has a floor in word-heights, so a one-kanji word still gets a real stroke', () => {
    expect(slashInkWidthPx(52, 26, 0)).toBeCloseTo(52 * 4.6, 5);
    // The sprite was already swept: no measured width, the floor still holds.
    expect(slashInkWidthPx(52, 0, 0)).toBeCloseTo(52 * 4.6, 5);
  });
  it('stretches to overhang a wide word', () => {
    expect(slashInkWidthPx(52, 104, 0)).toBeCloseTo(208 * 1.7, 5);
  });
  it('grows a tier every 5 combo, capped at 4 tiers', () => {
    const base = slashInkWidthPx(52, 26, 0);
    expect(slashInkWidthPx(52, 26, 4)).toBeCloseTo(base, 5);
    expect(slashInkWidthPx(52, 26, 5)).toBeCloseTo(base * 1.08, 5);
    expect(slashInkWidthPx(52, 26, 20)).toBeCloseTo(base * 1.32, 5);
    expect(slashInkWidthPx(52, 26, 500)).toBeCloseTo(slashInkWidthPx(52, 26, 20), 5);
  });
});

describe('ink clip tuning', () => {
  it('plays each clip on an existing duration token', () => {
    expect(INK_LIFE_MS).toEqual({ slash: MOTION.burstMs, floor: MOTION.slowMs, bloom: MOTION.lingerMs });
  });
  it('keeps every ink below full strength: words stay the brightest thing on the field', () => {
    for (const alpha of [SLASH_INK_ALPHA, SLASH_INK_ALPHA * SLASH_GHOST_ALPHA_RATIO, FLOOR_INK_ALPHA, BLOOM_ALPHA]) {
      expect(alpha).toBeGreaterThan(0);
      expect(alpha).toBeLessThan(1);
    }
  });
});

/** INK_SHEETS restates what scripts/blender/ink_flipbooks.py wrote beside each
 *  image. A re-render that changes a clip's frame count or cell size must
 *  fail here, not show up as a sliced-wrong ceremony bloom. */
describe.each(CLIPS)('public/fx/ink sheet parity: %s', (clip) => {
  const sheet = INK_SHEETS[clip];
  const publicDir = join(process.cwd(), 'public');
  const data = JSON.parse(readFileSync(join(publicDir, sheet.json), 'utf8')) as {
    frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }>;
    animations: Record<string, string[]>;
    meta: { image: string; size: { w: number; h: number } };
  };
  const order = data.animations[`ink-${clip}`];

  it('names the image that is on disk', () => {
    expect(sheet.image).toBe(`/fx/ink/${data.meta.image}`);
    expect(existsSync(join(publicDir, sheet.image))).toBe(true);
  });
  it('has the animation Pixi is asked for, with the declared frame count', () => {
    expect(order).toHaveLength(sheet.frames);
  });
  it('lays every frame out on the declared grid, inside the image', () => {
    order.forEach((key, index) => {
      const { x, y } = inkCellOrigin(sheet, index);
      expect(data.frames[key].frame).toEqual({ x, y, w: sheet.cellW, h: sheet.cellH });
      expect(x + sheet.cellW).toBeLessThanOrEqual(data.meta.size.w);
      expect(y + sheet.cellH).toBeLessThanOrEqual(data.meta.size.h);
    });
  });
});
