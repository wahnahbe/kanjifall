import { describe, expect, it } from 'vitest';
import type { AirborneWord, Card, GameEvent } from '../engine/types';
import {
  EMPTY_SLOW_CLEAR_LOG, SLOW_CLEAR_FLOOR_MS, SLOW_CLEARS_SHOWN, formatClearTime, pickSlowestClears,
  updateSlowestClears,
  type SlowClearLog, type SlowestClear,
} from '../slowestClears';

const card = (id: string): Card => ({
  id, kanji: '字', kana: ['かな'], gloss: 'g', pos: 'n', jlpt: 5, source: 'jlpt',
});

const word = (c: Card, spawnedAt = 0): AirborneWord => ({
  instanceId: 1, card: c, lane: 0, x: 0.5, y: 1, speed: 0.1, spawnedAt, firstKeyAt: null,
  backspaceCount: 0, hintShown: false, wasTargeted: false, light: 'plain', comeback: false,
});

/** An event and the engine clock it happened at, as App hands them over. */
type Timed = [event: GameEvent, atMs: number];

/** A kill as the engine emits it: `msToKill` counts from the spawn. */
const killed = (c: Card, spawnedAt: number, killedAt: number): Timed => [
  { type: 'wordKilled', word: word(c, spawnedAt), msToKill: killedAt - spawnedAt, msOnWord: killedAt - spawnedAt, points: 100, speedBonus: 0, combo: 1, relit: false },
  killedAt,
];
const missed = (c: Card, atMs: number): Timed =>
  [{ type: 'wordMissed', word: word(c), lapse: false, light: 'plain' }, atMs];
const wrong = (atMs: number): Timed => [{ type: 'wrongSubmit', submittedKana: 'か' }, atMs];
const waveStarting = (wave: number, atMs = 0): Timed =>
  [{ type: 'waveStarting', wave, cards: [], newCards: [] }, atMs];

const follow = (events: Timed[], from: SlowClearLog = EMPTY_SLOW_CLEAR_LOG) =>
  events.reduce((log, [event, atMs]) => updateSlowestClears(log, event, atMs), from);
const step = (log: SlowClearLog, [event, atMs]: Timed) => updateSlowestClears(log, event, atMs);
const times = (clears: readonly SlowestClear[]) => clears.map((c) => [c.card.id, c.ms]);
const shown = (log: SlowClearLog) => times(pickSlowestClears(log.clears));

const a = card('a');
const b = card('b');
const c = card('c');
const d = card('d');

describe('updateSlowestClears: the time on the word', () => {
  it('the first clear is timed from its spawn', () => {
    expect(times(follow([killed(a, 1000, 1900)]).clears)).toEqual([['a', 900]]);
  });

  it('a word that waited behind others is timed from the kill before it, not from its spawn', () => {
    // Three words in the air from the start. The player takes them in turn,
    // about a second and a half each; c was known at once but was in the
    // air for 4.6s before its turn came.
    const log = follow([killed(a, 0, 1500), killed(b, 200, 3100), killed(c, 400, 4600)]);
    expect(times(log.clears)).toEqual([['a', 1500], ['b', 1600], ['c', 1500]]);
    expect(shown(log)).toEqual([]);
  });

  it('a word stared at for six seconds is listed, with the six seconds', () => {
    // a is cleared quickly; b has been in the air since 500 and takes six
    // seconds after a is gone.
    const log = follow([killed(a, 0, 1200), killed(b, 500, 7200)]);
    expect(times(log.clears)).toEqual([['a', 1200], ['b', 6000]]);
    expect(shown(log)).toEqual([['b', 6000]]);
  });

  it('a word that spawned after the last kill is timed from its spawn', () => {
    const log = follow([killed(a, 0, 1000), killed(b, 5000, 6200)]);
    expect(times(log.clears)).toEqual([['a', 1000], ['b', 1200]]);
  });

  it('a word landing restarts the clock: the next clear does not carry the lost word\'s seconds', () => {
    // Nothing is cleared for eight seconds, a lands at 8000, and b (in the
    // air since 2000) is cleared 1.1s later.
    const log = follow([missed(a, 8000), killed(b, 2000, 9100)]);
    expect(times(log.clears)).toEqual([['b', 1100]]);
  });

  it('a wrong answer does not restart the clock: the guess is part of the time on the word', () => {
    const log = follow([killed(a, 0, 1000), wrong(5000), killed(b, 500, 7000)]);
    expect(times(log.clears)).toEqual([['a', 1000], ['b', 6000]]);
    expect(shown(log)).toEqual([['b', 6000]]);
  });

  it('a card cleared several times keeps its slowest clear, wherever it falls in the run', () => {
    expect(times(follow([killed(a, 0, 2000), killed(a, 3000, 9200), killed(a, 10000, 10800)]).clears))
      .toEqual([['a', 6200]]);
    expect(times(follow([killed(a, 0, 6200), killed(b, 7000, 8000), killed(a, 9000, 16000)]).clears))
      .toEqual([['a', 7000], ['b', 1000]]);
  });

  it('a clear that is not slower keeps the same list of clears', () => {
    const before = follow([killed(a, 0, 5000)]);
    expect(step(before, killed(a, 6000, 11000)).clears).toBe(before.clears);
    expect(step(before, killed(a, 6000, 7200)).clears).toBe(before.clears);
  });

  it('events that are neither a kill nor a landing leave the log as it was', () => {
    const before = follow([killed(a, 0, 5000)]);
    expect(step(before, wrong(6000))).toBe(before);
    expect(step(before, [{ type: 'waveCleared', wave: 1 }, 6000])).toBe(before);
    expect(step(before, [{ type: 'paused' }, 6000])).toBe(before);
    // A landing changes when the player was last free, never the clears.
    expect(step(before, missed(b, 6000)).clears).toBe(before.clears);
  });

  it('resets when a run starts: wave 1 starting empties it, a later wave does not', () => {
    const before = follow([killed(a, 0, 5000), killed(b, 5000, 11000)]);
    expect(step(before, waveStarting(2, 12000))).toBe(before);
    expect(step(before, waveStarting(1))).toEqual(EMPTY_SLOW_CLEAR_LOG);
    expect(step(EMPTY_SLOW_CLEAR_LOG, waveStarting(1))).toBe(EMPTY_SLOW_CLEAR_LOG);
    // The new run's clock starts over too: c is timed from its own spawn.
    expect(times(follow([waveStarting(1), killed(c, 100, 4600)], before).clears)).toEqual([['c', 4500]]);
  });

  it('never gives a negative time, whatever clock it is handed', () => {
    const stale: SlowClearLog = { clears: [], freeAtMs: 99_000 };
    expect(times(step(stale, killed(a, 0, 1000)).clears)).toEqual([['a', 0]]);
  });

  it('does not mutate the log it is given', () => {
    const before = follow([killed(a, 0, 5000)]);
    const copy = { clears: before.clears.map((e) => ({ ...e })), freeAtMs: before.freeAtMs };
    step(before, killed(a, 5000, 14000));
    step(before, killed(b, 5000, 14000));
    step(before, missed(c, 14000));
    expect(before).toEqual(copy);
  });
});

describe('pickSlowestClears', () => {
  const clear = (cd: Card, ms: number): SlowestClear => ({ card: cd, ms });

  it('orders slowest first and keeps at most three', () => {
    const clears = [clear(a, 4100), clear(b, 9000), clear(c, 6200), clear(d, 5000)];
    expect(SLOW_CLEARS_SHOWN).toBe(3);
    expect(times(pickSlowestClears(clears))).toEqual([['b', 9000], ['c', 6200], ['d', 5000]]);
  });

  it('leaves out every clear under the floor; one exactly on it counts', () => {
    const clears = [clear(a, SLOW_CLEAR_FLOOR_MS - 1), clear(b, SLOW_CLEAR_FLOOR_MS), clear(c, 300)];
    expect(times(pickSlowestClears(clears))).toEqual([['b', SLOW_CLEAR_FLOOR_MS]]);
    expect(pickSlowestClears([clear(a, 1000), clear(c, 3999)])).toEqual([]);
    expect(pickSlowestClears([])).toEqual([]);
  });

  it('ties keep the order the cards were first cleared in', () => {
    const clears = [clear(a, 5000), clear(b, 7000), clear(c, 5000), clear(d, 5000)];
    expect(times(pickSlowestClears(clears))).toEqual([['b', 7000], ['a', 5000], ['c', 5000]]);
  });

  it('leaves out excluded cards and fills the list from the next slowest', () => {
    const clears = [clear(a, 9000), clear(b, 8000), clear(c, 7000), clear(d, 6000)];
    expect(times(pickSlowestClears(clears, new Set(['a', 'c'])))).toEqual([['b', 8000], ['d', 6000]]);
  });

  it('does not reorder the list it is given', () => {
    const clears = [clear(a, 4100), clear(b, 9000)];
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
