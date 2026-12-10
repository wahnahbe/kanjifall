import { describe, expect, it } from 'vitest';
import {
  DAILY, DAILY_MODES, dailyDateOf, dailyMode, dailyPoolKey, dailySchema, dailySeed, isDailyPool, pickDailyCardIds,
} from '../daily';

const ids = (n: number, prefix = 'n5-'): string[] =>
  Array.from({ length: n }, (_, i) => `${prefix}${String(i).padStart(4, '0')}`);

describe('daily pool key', () => {
  it('names the date, and only a well-formed key is a daily pool', () => {
    expect(dailyPoolKey('2026-12-09')).toBe('daily:2026-12-09');
    expect(isDailyPool('daily:2026-12-09')).toBe(true);
    expect(dailyDateOf('daily:2026-12-09')).toBe('2026-12-09');
    for (const other of ['n5', 'mixed', 'revenge', 'list:3', 'daily:', 'daily:today', 'daily:2026-12-09x', 'xdaily:2026-12-09']) {
      expect(isDailyPool(other)).toBe(false);
      expect(dailyDateOf(other)).toBeNull();
    }
  });
});

describe('dailySeed', () => {
  it('is the same for a date every time, and an unsigned 32-bit integer', () => {
    expect(dailySeed('2026-12-09')).toBe(dailySeed('2026-12-09'));
    expect(Number.isInteger(dailySeed('2026-12-09'))).toBe(true);
    expect(dailySeed('2026-12-09')).toBeGreaterThanOrEqual(0);
    expect(dailySeed('2026-12-09')).toBeLessThan(2 ** 32);
  });

  it('differs from one day to the next, a year of them without a repeat', () => {
    const seeds = new Set<number>();
    for (let day = 0; day < 365; day++) {
      const d = new Date(Date.UTC(2026, 0, 1 + day));
      seeds.add(dailySeed(d.toISOString().slice(0, 10)));
    }
    expect(seeds.size).toBe(365);
  });

  it('is pinned: a change to the hash would silently change every day already played', () => {
    expect(dailySeed('2026-12-09')).toMatchInlineSnapshot(`2021661271`);
  });
});

describe('dailyMode', () => {
  it('takes the rotation in turn, one mode a day, across a month and a year end', () => {
    const days = ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map(dailyMode);
    for (let i = 1; i < days.length; i++) {
      const previous = DAILY_MODES.indexOf(days[i - 1]);
      expect(days[i]).toBe(DAILY_MODES[(previous + 1) % DAILY_MODES.length]);
    }
    expect(dailyMode('2026-12-09')).toBe(dailyMode('2026-12-09'));
  });
});

describe('pickDailyCardIds', () => {
  it('draws a fixed-size set, the same set in the same order for a date', () => {
    const eligible = ids(60);
    const first = pickDailyCardIds('2026-12-09', eligible)!;
    expect(first).toHaveLength(DAILY.wordCount);
    expect(new Set(first).size).toBe(DAILY.wordCount);
    expect(pickDailyCardIds('2026-12-09', eligible)).toEqual(first);
  });

  it('does not depend on the order the eligible ids arrive in, or on repeats among them', () => {
    const eligible = ids(60);
    const first = pickDailyCardIds('2026-12-09', eligible);
    expect(pickDailyCardIds('2026-12-09', [...eligible].reverse())).toEqual(first);
    expect(pickDailyCardIds('2026-12-09', [...eligible, ...eligible.slice(0, 10)])).toEqual(first);
  });

  it('draws a different set the next day', () => {
    const eligible = ids(60);
    expect(pickDailyCardIds('2026-12-10', eligible)).not.toEqual(pickDailyCardIds('2026-12-09', eligible));
  });

  it('is null below the set size and a full set at exactly it', () => {
    expect(pickDailyCardIds('2026-12-09', ids(DAILY.wordCount - 1))).toBeNull();
    expect(pickDailyCardIds('2026-12-09', [])).toBeNull();
    // Repeats do not make up the number.
    expect(pickDailyCardIds('2026-12-09', [...ids(DAILY.wordCount - 1), 'n5-0000'])).toBeNull();
    expect(pickDailyCardIds('2026-12-09', ids(DAILY.wordCount))).toHaveLength(DAILY.wordCount);
  });

  it('a late arrival changes at most one word, and the rest keep their order', () => {
    const eligible = ids(60);
    const before = pickDailyCardIds('2026-12-09', eligible)!;
    for (const late of ids(40, 'n4-')) {
      const after = pickDailyCardIds('2026-12-09', [...eligible, late])!;
      const kept = after.filter((id) => id !== late);
      expect(kept.length).toBeGreaterThanOrEqual(DAILY.wordCount - 1);
      // What stayed is the old set in the old order, less at most its last word.
      expect(kept).toEqual(before.slice(0, kept.length));
    }
  });
});

describe('dailySchema', () => {
  const body = {
    date: '2026-12-09', pool: 'daily:2026-12-09', mode: 'reading', seed: 1, available: true,
    wordCount: 15, eligible: 20, cards: [{ id: 'a', owned: false }], tries: 0, best: null, completed: false,
  };

  it('accepts the server shape and rejects a malformed date, a missing field and a bad mode', () => {
    expect(dailySchema.safeParse(body).success).toBe(true);
    expect(dailySchema.safeParse({ ...body, date: '9 Dec' }).success).toBe(false);
    expect(dailySchema.safeParse({ ...body, mode: 'guessing' }).success).toBe(false);
    const { cards: _cards, ...without } = body;
    expect(dailySchema.safeParse(without).success).toBe(false);
  });
});
