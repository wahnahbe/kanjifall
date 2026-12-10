import { describe, expect, it } from 'vitest';
import type { AirborneWord, Card, GameEvent } from '../engine/types';
import {
  SLOW_CLEAR_FLOOR_MS, SLOW_CLEARS_SHOWN, formatClearTime, pickSlowestClears, updateSlowestClears,
  type SlowestClear,
} from '../slowestClears';

const card = (id: string): Card => ({
  id, kanji: '字', kana: ['かな'], gloss: 'g', pos: 'n', jlpt: 5, source: 'jlpt',
});

const word = (c: Card): AirborneWord => ({
  instanceId: 1, card: c, lane: 0, x: 0.5, y: 1, speed: 0.1, spawnedAt: 0, firstKeyAt: null,
  backspaceCount: 0, hintShown: false, wasTargeted: false, light: 'plain', comeback: false,
});

const killed = (c: Card, msToKill: number): GameEvent =>
  ({ type: 'wordKilled', word: word(c), msToKill, points: 100, speedBonus: 0, combo: 1, relit: false });
const missed = (c: Card): GameEvent => ({ type: 'wordMissed', word: word(c), lapse: false, light: 'plain' });
const waveStarting = (wave: number): GameEvent => ({ type: 'waveStarting', wave, cards: [], newCards: [] });

const follow = (events: GameEvent[], from: readonly SlowestClear[] = []) =>
  events.reduce(updateSlowestClears, from);
const times = (clears: readonly SlowestClear[]) => clears.map((c) => [c.card.id, c.ms]);

const a = card('a');
const b = card('b');
const c = card('c');
const d = card('d');

describe('updateSlowestClears', () => {
  it('records each cleared card once, in the order first cleared', () => {
    expect(times(follow([killed(a, 900), killed(b, 5000)]))).toEqual([['a', 900], ['b', 5000]]);
  });

  it('a card cleared several times keeps its slowest clear, wherever it falls in the run', () => {
    expect(times(follow([killed(a, 2000), killed(a, 6200), killed(a, 800)]))).toEqual([['a', 6200]]);
    expect(times(follow([killed(a, 6200), killed(b, 1000), killed(a, 7000)]))).toEqual([['a', 7000], ['b', 1000]]);
  });

  it('a clear that is not slower changes nothing, and returns the same list', () => {
    const before = follow([killed(a, 5000)]);
    expect(updateSlowestClears(before, killed(a, 5000))).toBe(before);
    expect(updateSlowestClears(before, killed(a, 1200))).toBe(before);
  });

  it('follows kills only: a miss or any other event leaves the list as it was', () => {
    const before = follow([killed(a, 5000)]);
    expect(updateSlowestClears(before, missed(b))).toBe(before);
    expect(updateSlowestClears(before, { type: 'wrongSubmit', submittedKana: 'か' })).toBe(before);
    expect(updateSlowestClears(before, { type: 'waveCleared', wave: 1 })).toBe(before);
  });

  it('resets when a run starts: wave 1 starting empties it, a later wave does not', () => {
    const before = follow([killed(a, 5000), killed(b, 6000)]);
    expect(updateSlowestClears(before, waveStarting(2))).toBe(before);
    expect(updateSlowestClears(before, waveStarting(1))).toEqual([]);
    expect(times(follow([waveStarting(1), killed(c, 4500)], before))).toEqual([['c', 4500]]);
  });

  it('does not mutate the list it is given', () => {
    const before = follow([killed(a, 5000)]);
    const copy = before.map((e) => ({ ...e }));
    updateSlowestClears(before, killed(a, 9000));
    updateSlowestClears(before, killed(b, 9000));
    expect(before).toEqual(copy);
  });
});

describe('pickSlowestClears', () => {
  it('orders slowest first and keeps at most three', () => {
    const clears = follow([killed(a, 4100), killed(b, 9000), killed(c, 6200), killed(d, 5000)]);
    expect(SLOW_CLEARS_SHOWN).toBe(3);
    expect(times(pickSlowestClears(clears))).toEqual([['b', 9000], ['c', 6200], ['d', 5000]]);
  });

  it('leaves out every clear under the floor; one exactly on it counts', () => {
    const clears = follow([
      killed(a, SLOW_CLEAR_FLOOR_MS - 1), killed(b, SLOW_CLEAR_FLOOR_MS), killed(c, 300),
    ]);
    expect(times(pickSlowestClears(clears))).toEqual([['b', SLOW_CLEAR_FLOOR_MS]]);
    expect(pickSlowestClears(follow([killed(a, 1000), killed(c, 3999)]))).toEqual([]);
    expect(pickSlowestClears([])).toEqual([]);
  });

  it('ties keep the order the cards were first cleared in', () => {
    const clears = follow([killed(a, 5000), killed(b, 7000), killed(c, 5000), killed(d, 5000)]);
    expect(times(pickSlowestClears(clears))).toEqual([['b', 7000], ['a', 5000], ['c', 5000]]);
  });

  it('leaves out excluded cards and fills the list from the next slowest', () => {
    const clears = follow([killed(a, 9000), killed(b, 8000), killed(c, 7000), killed(d, 6000)]);
    expect(times(pickSlowestClears(clears, new Set(['a', 'c'])))).toEqual([['b', 8000], ['d', 6000]]);
  });

  it('does not reorder the list it is given', () => {
    const clears = follow([killed(a, 4100), killed(b, 9000)]);
    pickSlowestClears(clears);
    expect(times(clears)).toEqual([['a', 4100], ['b', 9000]]);
  });
});

describe('formatClearTime', () => {
  it('shows seconds with one decimal', () => {
    expect(formatClearTime(6200)).toBe('6.2s');
    expect(formatClearTime(4000)).toBe('4.0s');
    expect(formatClearTime(12340)).toBe('12.3s');
    expect(formatClearTime(4960)).toBe('5.0s');
  });
});
