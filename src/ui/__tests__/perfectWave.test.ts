import { describe, expect, it } from 'vitest';
import type { AirborneWord, Card, GameEvent } from '../../engine/types';
import { createPerfectWaveTracker, PERFECT_FIRST_WAVE } from '../perfectWave';

const card: Card = { id: 'neko', kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'n', jlpt: 5, source: 'jlpt' };
const word = { instanceId: 1, card, x: 0.5, y: 1, light: 'plain' } as unknown as AirborneWord;

const starting = (wave: number): GameEvent => ({ type: 'waveStarting', wave, cards: [card], newCards: [] });
const cleared = (wave: number): GameEvent => ({ type: 'waveCleared', wave });
const killed: GameEvent = { type: 'wordKilled', word, msToKill: 900, msOnWord: 900, points: 10, speedBonus: 0, combo: 1, relit: false };
const lesson: GameEvent = { type: 'wordMissed', word, lapse: false, light: 'plain' };
const lapse: GameEvent = { type: 'wordMissed', word: { ...word, light: 'lit' }, lapse: true, light: 'lit' };
const wrong: GameEvent = { type: 'wrongSubmit', submittedKana: 'ねk' };
const over: GameEvent = { type: 'gameOver', score: 0, wave: 3, ownedIds: [] };

/** Feeds a run's events and returns what the last one did to the mark. */
function run(events: GameEvent[]) {
  const track = createPerfectWaveTracker();
  return events.map((event) => track(event));
}

describe('the perfect-wave rule (PRD R17, Q10)', () => {
  it('a wave from the second on, cleared with no miss and no wrong answer, is perfect', () => {
    expect(run([starting(2), killed, killed, cleared(2)]).at(-1)).toBe(2);
    expect(run([starting(7), killed, cleared(7)]).at(-1)).toBe(7);
  });

  it('wave 1 does not count, however clean (Q10)', () => {
    expect(PERFECT_FIRST_WAVE).toBe(2);
    expect(run([starting(1), killed, cleared(1)]).at(-1)).toBeUndefined();
  });

  it.each([['a lesson on the floor', lesson], ['a lapse', lapse], ['a wrong answer', wrong]] as const)(
    '%s disqualifies the wave it happens in (Q10)',
    (_name, spoiler) => {
      expect(run([starting(2), killed, spoiler, killed, cleared(2)]).at(-1)).toBeUndefined();
    },
  );

  it('each wave is judged on its own: a spoiled wave does not spoil the next', () => {
    const marks = run([starting(2), wrong, killed, cleared(2), starting(3), killed, cleared(3)]);
    expect(marks[3]).toBeUndefined();
    expect(marks.at(-1)).toBe(3);
  });

  it('the mark comes down when the next wave starts and when the run ends', () => {
    expect(run([starting(2), killed, cleared(2), starting(3)]).at(-1)).toBeNull();
    expect(run([starting(2), killed, cleared(2), over]).at(-1)).toBeNull();
  });

  it('events that are neither a miss nor a wrong answer leave the mark alone', () => {
    const track = createPerfectWaveTracker();
    track(starting(2));
    expect(track(killed)).toBeUndefined();
    expect(track({ type: 'bufferChanged', kana: 'ね', romaji: 'ne', lockedIds: [] })).toBeUndefined();
    expect(track({ type: 'resumed', wave: 2 })).toBeUndefined();
    expect(track(cleared(2))).toBe(2);
  });
});
