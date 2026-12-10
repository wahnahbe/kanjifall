import { describe, expect, it } from 'vitest';
import type { Today } from './shared/api';
import { todayLine } from './todayLine';

const today = (over: Partial<Today> = {}): Today => ({
  newWords: 0, dailyWordGoal: 6, streakDays: 0, playedToday: false, ...over,
});

describe('todayLine', () => {
  it('says nothing for a database with no play in it', () => {
    expect(todayLine(today())).toBeNull();
  });

  it('counts new words against the goal, and the streak once today is played', () => {
    expect(todayLine(today({ newWords: 3, streakDays: 4, playedToday: true })))
      .toBe('3 of 6 new words today · 4-day streak');
  });

  it('says when the goal is met, including when it was passed', () => {
    expect(todayLine(today({ newWords: 6, streakDays: 1, playedToday: true })))
      .toBe("Today's 6 new words are done · 1-day streak");
    expect(todayLine(today({ newWords: 9, streakDays: 1, playedToday: true })))
      .toContain("Today's 6 new words are done");
  });

  it('a streak not yet extended today asks for today', () => {
    expect(todayLine(today({ streakDays: 4 })))
      .toBe('0 of 6 new words today · 4-day streak: play today to keep it');
  });

  it('played today with no streak row and no goal still says what it can', () => {
    expect(todayLine(today({ dailyWordGoal: 0, streakDays: 2, playedToday: true }))).toBe('2-day streak');
    expect(todayLine(today({ newWords: 2 }))).toBe('2 of 6 new words today');
  });
});
