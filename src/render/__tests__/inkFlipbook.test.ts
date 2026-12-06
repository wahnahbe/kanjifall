import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOTION } from '../../design/motion';
import {
  ENSO_ALPHA, FLOOR_INK_ALPHA, INK_CALM_SHEETS, INK_FRINGE_ALPHA_RATIO, INK_LIFE_MS, INK_SHEETS, inkCalmFrame,
  inkCellOrigin, inkFrameIndex, inkSheet, SLASH_INK_ALPHA, slashInkWidthPx, type InkClip, type InkStyle,
} from '../inkFlipbook';

const CLIPS: readonly InkClip[] = ['slash', 'floor', 'enso'];
const SHEETS: readonly (readonly [InkClip, InkStyle])[] = CLIPS.flatMap(
  (clip) => [[clip, 'glitch'], [clip, 'calm']] as const,
);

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

describe('inkCalmFrame', () => {
  // The slash: 5 calm cells against the glitch clip's 24.
  it('draws the stroke at the glitch clip\'s pace, one cell per 1/24 of the life', () => {
    expect(inkCalmFrame(0, 5, 24)).toEqual({ index: 0, alpha: 1 });
    expect(inkCalmFrame(1.5 / 24, 5, 24)).toEqual({ index: 1, alpha: 1 });
    expect(inkCalmFrame(3.5 / 24, 5, 24)).toEqual({ index: 3, alpha: 1 });
  });
  it('reaches the whole stroke at full strength before any of it fades', () => {
    expect(inkCalmFrame(4 / 24, 5, 24)).toEqual({ index: 4, alpha: 1 });
  });
  it('then holds the last cell and only ever loses ink', () => {
    let previous = 1;
    for (let i = 0; i <= 200; i += 1) {
      const t = 4 / 24 + (i / 200) * (1 - 4 / 24);
      const frame = inkCalmFrame(t, 5, 24);
      expect(frame.index).toBe(4);
      expect(frame.alpha).toBeLessThanOrEqual(previous);
      previous = frame.alpha;
    }
  });
  it('leaves slowly at first: more than half the ink is still there half way through the fade', () => {
    const half = 4 / 24 + (1 - 4 / 24) / 2;
    expect(inkCalmFrame(half, 5, 24).alpha).toBeCloseTo(0.75, 5);
  });
  it('is gone at the end of the life and stays gone', () => {
    expect(inkCalmFrame(1, 5, 24)).toEqual({ index: 4, alpha: 0 });
    expect(inkCalmFrame(3, 5, 24)).toEqual({ index: 4, alpha: 0 });
  });
  it('never indexes outside the sheet on a negative or NaN progress', () => {
    expect(inkCalmFrame(-0.2, 5, 24)).toEqual({ index: 0, alpha: 1 });
    expect(inkCalmFrame(Number.NaN, 5, 24)).toEqual({ index: 0, alpha: 1 });
  });
});

describe('the calm style', () => {
  it.each(CLIPS)('%s: shares its glitch clip\'s cell, so one placement fits both', (clip) => {
    expect(INK_CALM_SHEETS[clip].cellW).toBe(INK_SHEETS[clip].cellW);
    expect(INK_CALM_SHEETS[clip].cellH).toBe(INK_SHEETS[clip].cellH);
  });
  it.each(CLIPS)('%s: is only the cells the stroke is drawn in, a fraction of the glitch clip', (clip) => {
    expect(INK_CALM_SHEETS[clip].frames).toBeGreaterThan(1);
    expect(INK_CALM_SHEETS[clip].frames).toBeLessThan(INK_SHEETS[clip].frames / 2);
  });
  it('inkSheet picks the sheet for a style', () => {
    expect(inkSheet('slash', 'glitch')).toBe(INK_SHEETS.slash);
    expect(inkSheet('slash', 'calm')).toBe(INK_CALM_SHEETS.slash);
  });
});

describe('inkCellOrigin', () => {
  it('reads the sheet left to right, top to bottom', () => {
    const sheet = INK_SHEETS.enso; // 7 columns of 384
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
    expect(INK_LIFE_MS).toEqual({ slash: MOTION.burstMs, floor: MOTION.slowMs, enso: MOTION.lingerMs });
  });
  it('keeps every ink below full strength: words stay the brightest thing on the field', () => {
    for (const alpha of [SLASH_INK_ALPHA, FLOOR_INK_ALPHA, ENSO_ALPHA, INK_FRINGE_ALPHA_RATIO]) {
      expect(alpha).toBeGreaterThan(0);
      expect(alpha).toBeLessThan(1);
    }
  });
});

/** INK_SHEETS and INK_CALM_SHEETS restate what scripts/blender/ink_flipbooks.py
 *  wrote beside each image. A re-render that changes a clip's frame count or
 *  cell size must fail here, not show up as a sliced-wrong ceremony enso. */
describe.each(SHEETS)('public/fx/ink sheet parity: %s, %s', (clip, style) => {
  const sheet = inkSheet(clip, style);
  const publicDir = join(process.cwd(), 'public');
  const data = JSON.parse(readFileSync(join(publicDir, sheet.json), 'utf8')) as {
    frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }>;
    animations: Record<string, string[]>;
    meta: { image: string; size: { w: number; h: number }; fps: number; endsEmpty: boolean };
  };
  const order = data.animations[sheet.animation];

  it('names the image that is on disk', () => {
    expect(sheet.image).toBe(`/fx/ink/${data.meta.image}`);
    expect(existsSync(join(publicDir, sheet.image))).toBe(true);
  });
  it('has the animation Pixi is asked for, with the declared frame count', () => {
    expect(order).toHaveLength(sheet.frames);
  });
  it('ends the way its player expects: a glitch clip empty, a calm clip on the whole stroke', () => {
    expect(data.meta.endsEmpty).toBe(style === 'glitch');
  });
  it('was packed at its clip\'s frame rate, which is the pace the calm style is drawn at', () => {
    const glitch = JSON.parse(readFileSync(join(publicDir, INK_SHEETS[clip].json), 'utf8')) as { meta: { fps: number } };
    expect(data.meta.fps).toBe(glitch.meta.fps);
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
