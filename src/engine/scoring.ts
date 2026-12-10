import type { Card } from './types';

const BASE_POINTS = 100;
const POINTS_PER_KANA = 20;
const WAVE_BONUS_RATE = 0.1;
const COMBO_STEP = 0.1;
const COMBO_CAP = 20;

export function comboMultiplier(combo: number): number {
  return 1 + Math.min(combo, COMBO_CAP) * COMBO_STEP;
}

/** Points for killing `card` during `wave` with `combo` prior consecutive kills.
 *  `wave` is the wave whose pace the word fell at: the engine adds the run's
 *  `paceWaveOffset` to the wave number, so a faster start earns its bonus. */
export function pointsFor(card: Card, wave: number, combo: number): number {
  const base = BASE_POINTS + POINTS_PER_KANA * card.kana[0].length;
  const waveBonus = base * WAVE_BONUS_RATE * (wave - 1);
  return Math.round((base + waveBonus) * comboMultiplier(combo));
}

/** A word cleared at the top of the field is worth this much more. */
const SPEED_BONUS_RATE = 0.5;
/** The bonus runs out here. It is where recall mode's hint appears
 *  (DEFAULT_CONFIG.hintAtY): an answer given after the hint is never a fast one. */
const SPEED_BONUS_UNTIL_Y = 0.6;

/**
 * What a kill scores: `pointsFor`, plus a bonus for clearing the word while
 * it is still high (`y`: 0 = top, 1 = floor). The bonus is linear, from
 * SPEED_BONUS_RATE of the kill's points at the very top to nothing at
 * SPEED_BONUS_UNTIL_Y, so knowing a word at once is worth more than working
 * it out as it lands. `speedBonus` is the part of `points` it added.
 */
export function scoreKill(
  card: Card, wave: number, combo: number, y: number,
): { points: number; speedBonus: number } {
  const plain = pointsFor(card, wave, combo);
  const height = Math.max(0, Math.min(1, (SPEED_BONUS_UNTIL_Y - y) / SPEED_BONUS_UNTIL_Y));
  const speedBonus = Math.round(plain * SPEED_BONUS_RATE * height);
  return { points: plain + speedBonus, speedBonus };
}
