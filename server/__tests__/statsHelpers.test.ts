import { describe, expect, it } from 'vitest';
import { attempts, cards } from '../db/schema';
import { STATS } from '../statsConfig';
import {
  computeCardStats, computeEstimatedLevel, computeLapses, computeLevelRows, toLevel, type LevelStat,
} from '../statsHelpers';

type AttemptRow = typeof attempts.$inferSelect;
type CardRow = typeof cards.$inferSelect;

let nextId = 1;
function fakeAttempt(overrides: Partial<AttemptRow> = {}): AttemptRow {
  return {
    id: nextId++,
    runId: 'run-x',
    cardId: 'card-x',
    mode: 'reading',
    outcome: 'kill',
    msToFirstKey: 100,
    msToKill: 900,
    msOnWord: null,
    backspaceCount: 0,
    hintShown: false,
    wasTargeted: true,
    comeback: false,
    lapse: false,
    airborneCount: 1,
    speedLevel: 1,
    createdAt: 1_000_000,
    ...overrides,
  };
}

describe('toLevel', () => {
  it('passes valid JLPT levels through and falls back to 2 for anything else', () => {
    expect(toLevel(5)).toBe(5);
    expect(toLevel(4)).toBe(4);
    expect(toLevel(3)).toBe(3);
    expect(toLevel(2)).toBe(2);
    // Defensive fallback: profile.targetLevel/cards.jlpt are plain `number` columns at the DB layer,
    // not re-validated on read — a corrupt value falls back to the app's own N2 default, not a crash.
    expect(toLevel(7)).toBe(2);
    expect(toLevel(0)).toBe(2);
  });
});

describe('computeCardStats', () => {
  it('computes a finite strength when a kill has a null msToKill (nullable column regardless of outcome)', () => {
    const killWithNullSpeed = fakeAttempt({ outcome: 'kill', msToKill: null });
    const group = { all: [killWithNullSpeed], reading: [killWithNullSpeed], recall: [], listening: [], kanji: [], kana: [] };
    const result = computeCardStats(group);
    // recencyAccuracy = 1 (the only attempt is a kill); killCount stays 0 (msToKill null is never
    // added to the speed average) -> speedFactor = 0 -> strength = round(100*(0.7*1+0.3*0)) = 70.
    expect(result.strength).toBe(70);
  });
});

describe('computeLevelRows', () => {
  it('guards coverage and mastery against 0/0 when a level has zero total cards', () => {
    const rows = computeLevelRows([], new Map());
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row.total).toBe(0);
      expect(row.encountered).toBe(0);
      expect(row.coverage).toBe(0);
      expect(row.mastery).toBe(0);
    }
  });
});

describe('computeEstimatedLevel', () => {
  it('returns null when no level clears both thresholds', () => {
    const levels: LevelStat[] = [
      { level: 5, total: 100, encountered: 50, learned: 50, coverage: 0.5, mastery: 1 }, // coverage 0.5 < 0.6
      { level: 4, total: 100, encountered: 80, learned: 40, coverage: 0.8, mastery: 0.5 }, // mastery 0.5 < 0.7
    ];
    expect(computeEstimatedLevel(levels)).toBeNull();
  });

  it('returns the lowest N-number among levels that pass both thresholds (most advanced clears first)', () => {
    const levels: LevelStat[] = [
      { level: 5, total: 100, encountered: 95, learned: 90, coverage: 0.95, mastery: 90 / 95 }, // passes: 0.95>=.6, .947>=.7
      { level: 4, total: 100, encountered: 65, learned: 50, coverage: 0.65, mastery: 50 / 65 }, // passes: 0.65>=.6, .769>=.7
      { level: 3, total: 100, encountered: 20, learned: 5, coverage: 0.2, mastery: 0.25 }, // fails coverage
      { level: 2, total: 100, encountered: 10, learned: 1, coverage: 0.1, mastery: 0.1 }, // fails both
    ];
    expect(computeEstimatedLevel(levels)).toBe(4); // lowest N-number among {5,4} that pass
  });
});

describe('computeLapses', () => {
  const fakeCard = (id: string): CardRow => ({
    id, kanji: `字${id}`, kana: [`かな${id}`, 'べつ'], gloss: `gloss ${id}`, pos: 'n', jlpt: 5, tier: 1,
    source: 'jlpt', listVersion: 'v1',
  });
  const deck = (...ids: string[]): Map<string, CardRow> => new Map(ids.map((id) => [id, fakeCard(id)]));

  /** One attempt of card `cardId` in run `runId` at time `at`. */
  const at = (at: number, runId: string, cardId: string, overrides: Partial<AttemptRow> = {}): AttemptRow =>
    fakeAttempt({ runId, cardId, createdAt: at, ...overrides });
  const kill = (t: number, runId: string, cardId: string): AttemptRow => at(t, runId, cardId);
  /** A lesson: the miss of a word the player never had. */
  const lesson = (t: number, runId: string, cardId: string): AttemptRow =>
    at(t, runId, cardId, { outcome: 'miss', msToKill: null });
  const lapse = (t: number, runId: string, cardId: string): AttemptRow =>
    at(t, runId, cardId, { outcome: 'miss', msToKill: null, lapse: true });
  const relit = (t: number, runId: string, cardId: string): AttemptRow =>
    at(t, runId, cardId, { comeback: true });
  const droppedAgain = (t: number, runId: string, cardId: string): AttemptRow =>
    at(t, runId, cardId, { outcome: 'miss', msToKill: null, comeback: true });

  it('is all zeros with no attempts, and with only kills and lessons', () => {
    const none = { forgot: 0, words: 0, comebacks: { relit: 0, droppedAgain: 0 }, forgotten: [] };
    expect(computeLapses([], deck('a'))).toEqual(none);
    expect(computeLapses([kill(1, 'r1', 'a'), lesson(2, 'r1', 'a'), kill(3, 'r1', 'a')], deck('a'))).toEqual(none);
  });

  it('a lapse whose comeback never came is one forgotten word, owed, with no comeback counted', () => {
    const result = computeLapses([kill(1, 'r1', 'a'), lapse(2, 'r1', 'a')], deck('a'));
    expect(result).toEqual({
      forgot: 1,
      words: 1,
      comebacks: { relit: 0, droppedAgain: 0 },
      forgotten: [{
        cardId: 'a', kanji: '字a', kana: 'かなa', gloss: 'gloss a', forgot: 1, clearedSince: 0, lastForgotAt: 2,
      }],
    });
  });

  it('a comeback cleared is relit, and is the same lapse, not a second one', () => {
    const result = computeLapses([lapse(2, 'r1', 'a'), relit(5, 'r1', 'a')], deck('a'));
    expect(result.forgot).toBe(1);
    expect(result.comebacks).toEqual({ relit: 1, droppedAgain: 0 });
    expect(result.forgotten[0]).toMatchObject({ forgot: 1, clearedSince: 1, lastForgotAt: 2 });
  });

  it('a comeback missed is dropped again: still one lapse, still owed', () => {
    const result = computeLapses([lapse(2, 'r1', 'a'), droppedAgain(5, 'r1', 'a')], deck('a'));
    expect(result.forgot).toBe(1);
    expect(result.comebacks).toEqual({ relit: 0, droppedAgain: 1 });
    expect(result.forgotten[0]).toMatchObject({ forgot: 1, clearedSince: 0, lastForgotAt: 2 });
  });

  it('a comeback with no lapse row before it in its run stands for one lapse (rows from before the column)', () => {
    // Before 2026-12-06 the miss that was the lapse was stored like any other miss.
    const result = computeLapses(
      [lesson(2, 'r1', 'a'), relit(5, 'r1', 'a'), lesson(12, 'r2', 'b'), droppedAgain(15, 'r2', 'b')],
      deck('a', 'b'),
    );
    expect(result.forgot).toBe(2);
    expect(result.words).toBe(2);
    expect(result.comebacks).toEqual({ relit: 1, droppedAgain: 1 });
    // Dated at the comeback, the only place the lapse left a mark. b is still owed, so it leads.
    expect(result.forgotten).toEqual([
      { cardId: 'b', kanji: '字b', kana: 'かなb', gloss: 'gloss b', forgot: 1, clearedSince: 0, lastForgotAt: 15 },
      { cardId: 'a', kanji: '字a', kana: 'かなa', gloss: 'gloss a', forgot: 1, clearedSince: 1, lastForgotAt: 5 },
    ]);
  });

  it('counts every recorded lapse: twice in one run (relit, then dropped lit again), and once more in the next', () => {
    const result = computeLapses(
      [
        lapse(2, 'r1', 'a'), relit(5, 'r1', 'a'), lapse(8, 'r1', 'a'), // one comeback per run: the second is not owed one
        kill(20, 'r2', 'a'), lapse(22, 'r2', 'a'), droppedAgain(25, 'r2', 'a'),
      ],
      deck('a'),
    );
    expect(result.forgot).toBe(3);
    expect(result.words).toBe(1);
    expect(result.comebacks).toEqual({ relit: 1, droppedAgain: 1 });
    expect(result.forgotten[0]).toMatchObject({ forgot: 3, clearedSince: 0, lastForgotAt: 22 });
  });

  it('"cleared since" counts kills after the last lapse only, in either direction', () => {
    const result = computeLapses(
      [
        kill(1, 'r1', 'a'), kill(2, 'r1', 'a'), // before any lapse: not counted
        lapse(3, 'r1', 'a'), relit(4, 'r1', 'a'), kill(5, 'r1', 'a'),
        lapse(10, 'r2', 'a'), // forgotten again: the count starts over
        relit(11, 'r2', 'a'), at(12, 'r3', 'a', { mode: 'recall' }),
      ],
      deck('a'),
    );
    expect(result.forgotten[0]).toMatchObject({ forgot: 2, clearedSince: 2, lastForgotAt: 10 });
  });

  it('skips attempts whose card is gone', () => {
    const result = computeLapses([lapse(2, 'r1', 'ghost'), relit(3, 'r1', 'ghost'), lapse(4, 'r1', 'a')], deck('a'));
    expect(result.forgot).toBe(1);
    expect(result.comebacks).toEqual({ relit: 0, droppedAgain: 0 });
    expect(result.forgotten.map((r) => r.cardId)).toEqual(['a']);
  });

  it('lists words still owed first, then the most often forgotten, then the most recent', () => {
    const result = computeLapses(
      [
        lapse(1, 'r1', 'cleared-thrice'), lapse(2, 'r2', 'cleared-thrice'), lapse(3, 'r3', 'cleared-thrice'),
        kill(4, 'r3', 'cleared-thrice'),
        lapse(5, 'r1', 'owed-old'),
        lapse(6, 'r1', 'owed-twice'), lapse(7, 'r2', 'owed-twice'),
        lapse(8, 'r1', 'owed-new'),
        lapse(9, 'r1', 'cleared-once'), kill(10, 'r1', 'cleared-once'),
      ],
      deck('cleared-thrice', 'owed-old', 'owed-twice', 'owed-new', 'cleared-once'),
    );
    expect(result.forgotten.map((r) => r.cardId)).toEqual([
      'owed-twice', 'owed-new', 'owed-old', 'cleared-thrice', 'cleared-once',
    ]);
  });

  it('lists at most STATS.forgottenLimit words and still counts them all', () => {
    const ids = Array.from({ length: STATS.forgottenLimit + 3 }, (_, i) => `c${String(i).padStart(2, '0')}`);
    const result = computeLapses(ids.map((id, i) => lapse(i + 1, 'r1', id)), deck(...ids));
    expect(result.forgotten).toHaveLength(STATS.forgottenLimit);
    expect(result.words).toBe(STATS.forgottenLimit + 3);
    expect(result.forgot).toBe(STATS.forgottenLimit + 3);
    // All owed and forgotten once: the most recent lead, the three oldest are the ones left off.
    expect(result.forgotten[0].cardId).toBe(ids[ids.length - 1]);
    expect(result.forgotten.map((r) => r.cardId)).not.toContain('c00');
  });
});
