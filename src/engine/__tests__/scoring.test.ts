import { describe, expect, it } from 'vitest';
import type { Card } from '../types';
import { comboMultiplier, pointsFor, scoreKill } from '../scoring';

const card = (reading: string): Card => ({
  id: 'x', kanji: '字', kana: [reading], gloss: 'g', pos: 'noun', jlpt: 5, source: 'jlpt',
});

describe('scoring', () => {
  it('longer readings score more', () => {
    expect(pointsFor(card('がっこう'), 1, 0)).toBeGreaterThan(pointsFor(card('ひ'), 1, 0));
  });

  it('later waves score more', () => {
    expect(pointsFor(card('ねこ'), 5, 0)).toBeGreaterThan(pointsFor(card('ねこ'), 1, 0));
  });

  it('combo multiplies and caps at 20 stacks', () => {
    expect(comboMultiplier(0)).toBe(1);
    expect(comboMultiplier(5)).toBe(1.5);
    expect(comboMultiplier(20)).toBe(3);
    expect(comboMultiplier(99)).toBe(3);
    expect(pointsFor(card('ねこ'), 1, 5)).toBe(Math.round(pointsFor(card('ねこ'), 1, 0) * 1.5));
  });

  it('returns integers', () => {
    expect(Number.isInteger(pointsFor(card('りょうり'), 3, 7))).toBe(true);
  });
});

describe('scoreKill: the speed bonus', () => {
  const neko = card('ねこ');
  const plain = pointsFor(neko, 3, 4);

  it('adds half again at the very top, and reports that part', () => {
    expect(scoreKill(neko, 3, 4, 0)).toEqual({ points: plain + Math.round(plain * 0.5), speedBonus: Math.round(plain * 0.5) });
  });

  it('falls away linearly and is gone from y = 0.6 down', () => {
    expect(scoreKill(neko, 3, 4, 0.3).speedBonus).toBe(Math.round(plain * 0.25));
    for (const y of [0.6, 0.8, 1, 1.2]) expect(scoreKill(neko, 3, 4, y)).toEqual({ points: plain, speedBonus: 0 });
  });

  it('never pays less for being faster', () => {
    let last = Infinity;
    for (let y = 0; y <= 1; y += 0.05) {
      const { points } = scoreKill(neko, 1, 0, y);
      expect(points).toBeLessThanOrEqual(last);
      expect(Number.isInteger(points)).toBe(true);
      last = points;
    }
  });
});

