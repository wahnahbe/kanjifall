import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOTION } from '../../design/motion';
import { PALETTE } from '../../design/palette';
import { DEFAULT_CONFIG } from '../../engine/constants';
import {
  CROSS_CUT_ALPHA_RATIO, ENSO_ALPHA, FLOOR_INK_ALPHA, INK_CALM_SHEETS, INK_FRINGE_ALPHA_RATIO,
  INK_LIFE_MS, INK_SHEETS, INK_STAYS, inkCalmFrame, inkCellOrigin, inkFrameIndex, inkSheet, isComboStep, nextSlashClip,
  PERFECT_ENSO_ALPHA, PERFECT_ENSO_LIFE_MS, relitInkWidthPx, RUN_CLEARED_INK_ALPHA, RUN_END_BEAT_MS, RUN_END_MIN_MS,
  RUN_LOST_INK_ALPHA, SEAL_ALPHA, SLASH_CLIPS, SLASH_INK_ALPHA, slashInkWidthPx, SNUFF_INK_ALPHA, SNUFF_INK_WIDTH_RATIO,
  WASH_COVER_X, WASH_COVER_Y, WASH_INK_ALPHA,
  FLOOR_INK_WIDTH_RATIO, HEART_BACK_ALPHA, NEW_BEST_ALPHA, STRIKE_ALPHA, STRIKE_WIDTH_RATIO, type InkClip, type InkStyle, type SlashClip,
} from '../inkFlipbook';

const CLIPS: readonly InkClip[] = ['slash', 'slash-2', 'slash-3', 'slash-4', 'relit', 'floor', 'snuff', 'strike', 'enso', 'wash', 'seal', 'tick', 'underline'];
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

describe('the four slashes (ink-kill spec §3)', () => {
  it('are four different sheets with one cell, so a kill sizes and places any of them alike', () => {
    expect(SLASH_CLIPS).toHaveLength(4);
    expect(new Set(SLASH_CLIPS.map((clip) => INK_SHEETS[clip].image)).size).toBe(4);
    for (const clip of SLASH_CLIPS) {
      for (const sheets of [INK_SHEETS, INK_CALM_SHEETS]) {
        expect(sheets[clip].cellW).toBe(INK_SHEETS.slash.cellW);
        expect(sheets[clip].cellH).toBe(INK_SHEETS.slash.cellH);
        expect(sheets[clip].frames).toBe(sheets.slash.frames);
      }
    }
  });
  it('are not the same picture: no two sheets are the same file', () => {
    const bytes = SLASH_CLIPS.map((clip) => readFileSync(join(process.cwd(), 'public', INK_SHEETS[clip].image)));
    for (let a = 0; a < bytes.length; a += 1) {
      for (let b = a + 1; b < bytes.length; b += 1) expect(bytes[a].equals(bytes[b])).toBe(false);
    }
  });
});

describe('nextSlashClip', () => {
  it('never plays the slash that played last, whatever the roll', () => {
    for (const last of SLASH_CLIPS) {
      for (let i = 0; i < 200; i += 1) expect(nextSlashClip(last, i / 200)).not.toBe(last);
    }
  });
  it('reaches every other slash, each over an equal share of the roll', () => {
    for (const last of SLASH_CLIPS) {
      const counts = new Map<SlashClip, number>();
      for (let i = 0; i < 300; i += 1) {
        const clip = nextSlashClip(last, (i + 0.5) / 300);
        counts.set(clip, (counts.get(clip) ?? 0) + 1);
      }
      expect([...counts.keys()].sort()).toEqual(SLASH_CLIPS.filter((clip) => clip !== last).sort());
      expect([...counts.values()]).toEqual([100, 100, 100]);
    }
  });
  it('chooses among all four when nothing has played yet', () => {
    const seen = new Set<SlashClip>();
    for (let i = 0; i < 400; i += 1) seen.add(nextSlashClip(null, (i + 0.5) / 400));
    expect(seen.size).toBe(4);
  });
  it('holds a long run to the rule: no two strokes in a row alike', () => {
    let state = 12345;
    const roll = (): number => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
    let last: SlashClip | null = null;
    for (let i = 0; i < 2000; i += 1) {
      const clip = nextSlashClip(last, roll());
      expect(clip).not.toBe(last);
      last = clip;
    }
  });
  it('stays inside the list on a roll of 1, a negative roll or NaN', () => {
    for (const roll of [1, 1.5, -0.3, Number.NaN]) expect(SLASH_CLIPS).toContain(nextSlashClip('slash', roll));
  });
});

describe('the cross-cut (ink-kill spec §4.2)', () => {
  it('falls on every fifth combo step, where the ×N! flash fires, and never at combo 0', () => {
    expect([0, 1, 4, 5, 6, 9, 10, 15, 23, 100].filter(isComboStep)).toEqual([5, 10, 15, 100]);
  });
  it('keeps the pair under full strength where the two strokes cross', () => {
    const first = SLASH_INK_ALPHA;
    const second = SLASH_INK_ALPHA * CROSS_CUT_ALPHA_RATIO;
    expect(second).toBeLessThan(first);
    expect(first + second * (1 - first)).toBeLessThan(1);
  });
});

describe('relitInkWidthPx', () => {
  it('stands the stroke a little over two word-heights tall: through the word and clear of it', () => {
    const cell = INK_SHEETS.relit;
    const cellHeightPx = (relitInkWidthPx(52, 0) / cell.cellW) * cell.cellH;
    // The stroke climbs 1.6 of the cell's 2.75 units (ink_brush.py relit_clip).
    const strokeHeight = (cellHeightPx * 1.6) / 2.75;
    expect(strokeHeight / 52).toBeGreaterThan(2);
    expect(strokeHeight / 52).toBeLessThan(2.6);
  });
  it('does not stretch with the word, and grows by the slash\'s combo tiers', () => {
    const base = relitInkWidthPx(52, 0);
    expect(relitInkWidthPx(52, 4)).toBeCloseTo(base, 5);
    expect(relitInkWidthPx(52, 5)).toBeCloseTo(base * 1.08, 5);
    expect(relitInkWidthPx(52, 500)).toBeCloseTo(base * 1.32, 5);
  });
  it('is a different shape of cell from a slash: taller than it is wide by more', () => {
    const relit = INK_SHEETS.relit.cellH / INK_SHEETS.relit.cellW;
    const slash = INK_SHEETS.slash.cellH / INK_SHEETS.slash.cellW;
    expect(relit).toBeGreaterThan(slash * 1.5);
  });
});

describe('the snuffed light (ink-miss spec §3)', () => {
  it('is a different outline from the floor impact: as tall as it is wide, where the splash is wide and low', () => {
    expect(INK_SHEETS.snuff.cellH / INK_SHEETS.snuff.cellW).toBe(1);
    expect(INK_SHEETS.floor.cellH / INK_SHEETS.floor.cellW).toBeLessThan(0.5);
  });
  it('is drawn at the floor impact\'s scale, so a brush is the same width in both', () => {
    const floorPxPerCellPx = FLOOR_INK_WIDTH_RATIO / INK_SHEETS.floor.cellW;
    expect(SNUFF_INK_WIDTH_RATIO / INK_SHEETS.snuff.cellW).toBeCloseTo(floorPxPerCellPx, 10);
  });
  it('lasts as long as the splash it stands in for', () => {
    expect(INK_LIFE_MS.snuff).toBe(INK_LIFE_MS.floor);
    expect(INK_SHEETS.snuff.frames).toBe(INK_SHEETS.floor.frames);
  });
  it('sits under the reveal drawn over it, which is the same dead ink', () => {
    expect(SNUFF_INK_ALPHA).toBeLessThan(FLOOR_INK_ALPHA);
  });
});

describe('the wrong-answer strike (ink-miss spec §4)', () => {
  it('is the shortest clip there is: over in one ordinary step', () => {
    expect(INK_LIFE_MS.strike).toBe(MOTION.baseMs);
    for (const life of Object.values(INK_LIFE_MS)) expect(INK_LIFE_MS.strike).toBeLessThanOrEqual(life);
  });
  it('is the smallest cell there is, and index.css stretches the canvas at its 4:1', () => {
    expect(INK_SHEETS.strike.cellW / INK_SHEETS.strike.cellH).toBe(4);
    const area = (clip: InkClip): number => INK_SHEETS[clip].cellW * INK_SHEETS[clip].cellH;
    for (const clip of CLIPS) expect(area('strike')).toBeLessThanOrEqual(area(clip));
  });
  it('is quieter than a miss: narrower than the floor impact and no stronger', () => {
    expect(STRIKE_WIDTH_RATIO).toBeLessThan(FLOOR_INK_WIDTH_RATIO);
    expect(STRIKE_ALPHA).toBeLessThan(FLOOR_INK_ALPHA);
  });
});

describe('ink clip tuning', () => {
  it('plays each clip on an existing duration token', () => {
    expect(INK_LIFE_MS).toEqual({
      slash: MOTION.burstMs, 'slash-2': MOTION.burstMs, 'slash-3': MOTION.burstMs, 'slash-4': MOTION.burstMs,
      relit: MOTION.burstMs, floor: MOTION.slowMs, snuff: MOTION.slowMs, strike: MOTION.baseMs, enso: MOTION.lingerMs,
      wash: MOTION.slowMs, seal: MOTION.burstMs, tick: MOTION.burstMs, underline: MOTION.burstMs,
    });
  });
  it('keeps every ink below full strength: words stay the brightest thing on the field', () => {
    for (const alpha of [
      SLASH_INK_ALPHA, FLOOR_INK_ALPHA, SNUFF_INK_ALPHA, STRIKE_ALPHA, ENSO_ALPHA, INK_FRINGE_ALPHA_RATIO, CROSS_CUT_ALPHA_RATIO,
      WASH_INK_ALPHA, RUN_LOST_INK_ALPHA, RUN_CLEARED_INK_ALPHA, PERFECT_ENSO_ALPHA, SEAL_ALPHA, HEART_BACK_ALPHA, NEW_BEST_ALPHA,
    ]) {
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
  it('ends the way its player expects: a glitch clip empty, a calm clip and a mark that stays on the whole stroke', () => {
    expect(data.meta.endsEmpty).toBe(style === 'glitch' && !INK_STAYS.has(clip));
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

describe('the bigger moments (ink-moments spec)', () => {
  it('only the marks left on the results stay, the tier seal and the line under a new best; every other clip leaves', () => {
    expect([...INK_STAYS]).toEqual(['seal', 'underline']);
  });
  it('the heart-back tick is gone with the pip\'s pop, long before the perfect wave\'s enso is', () => {
    // index.css pops the pip over 480 ms; the enso beside the header is the
    // moment's one large mark and plays on for a whole beat.
    expect(INK_LIFE_MS.tick).toBe(480);
    expect(INK_LIFE_MS.tick).toBeLessThan(PERFECT_ENSO_LIFE_MS / 2);
  });
  it('the tick and the underline are small: neither cell is a quarter of the seal\'s or the enso\'s', () => {
    const area = (clip: InkClip): number => INK_SHEETS[clip].cellW * INK_SHEETS[clip].cellH;
    expect(area('tick')).toBeLessThan(area('seal') / 2);
    expect(area('tick')).toBeLessThan(area('enso') / 4);
    // index.css stretches the underline's canvas at its 6:1.
    expect(INK_SHEETS.underline.cellW / INK_SHEETS.underline.cellH).toBe(6);
  });
  it('the wave-clear wash is gone long before the next wave can begin', () => {
    expect(INK_LIFE_MS.wash).toBeLessThan(DEFAULT_CONFIG.interWaveDelayMs / 2);
  });
  it('the perfect wave\'s enso fits inside the pause between waves', () => {
    expect(PERFECT_ENSO_LIFE_MS).toBeLessThan(DEFAULT_CONFIG.interWaveDelayMs);
  });
  it('the game-over beat is one beat (Q8), and a key can end it once the stroke has been seen', () => {
    expect(RUN_END_BEAT_MS).toBe(MOTION.beatMs);
    expect(RUN_END_MIN_MS).toBeGreaterThan(0);
    expect(RUN_END_MIN_MS).toBeLessThan(RUN_END_BEAT_MS / 4);
  });
  it('the wash covers the field: its edge guard falls outside on the three sides it has one', () => {
    // scripts/blender/ink_flipbooks.py fades the wash over the outer 4% of its
    // cell on every side but the top, which is the edge the ink comes in over.
    const GUARD = 0.04;
    // Centred across: a band of GUARD each side must be past the field's edges.
    expect(WASH_COVER_X * (1 - 2 * GUARD)).toBeGreaterThanOrEqual(1);
    // Pinned by the top: one band, at the far end.
    expect(WASH_COVER_Y * (1 - GUARD)).toBeGreaterThanOrEqual(1);
    // And not so much larger that the ink's leading edge is drawn off the field.
    expect(WASH_COVER_X).toBeLessThan(1.15);
    expect(WASH_COVER_Y).toBeLessThan(1.15);
  });
  it('a wash over the whole field is a veil, not a flash', () => {
    // WCAG 2.3.1 calls a change a flash when relative luminance moves by 0.1
    // or more. The wash at its most opaque, everywhere at once, stays under
    // that in both colours, so it is not one however it tears.
    const channel = (c: number): number => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const luminance = (rgb: number): number =>
      0.2126 * channel((rgb >> 16) & 255) + 0.7152 * channel((rgb >> 8) & 255) + 0.0722 * channel(rgb & 255);
    const over = (ink: number, alpha: number): number => {
      const mix = (shift: number): number => { const g = (PALETTE.ground >> shift) & 255; return Math.round(g + (((ink >> shift) & 255) - g) * alpha); };
      return (mix(16) << 16) | (mix(8) << 8) | mix(0);
    };
    const ground = luminance(PALETTE.ground);
    expect(luminance(over(PALETTE.ink, WASH_INK_ALPHA)) - ground).toBeLessThan(0.1);
    expect(luminance(over(PALETTE.danger, RUN_LOST_INK_ALPHA)) - ground).toBeLessThan(0.1);
  });
});
