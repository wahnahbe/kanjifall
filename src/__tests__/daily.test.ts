import { describe, expect, it } from 'vitest';
import {
  DAILY_CONFIG, dailyCards, dailyIsWaiting, dailyLine, dailyPlan, dailyResultLine,
} from '../daily';
import { DEFAULT_CONFIG } from '../engine/constants';
import { GameEngine } from '../engine/GameEngine';
import type { Card, GameEvent } from '../engine/types';
import { DAILY, dailySeed, type Daily } from '../shared/daily';

const card = (id: string): Card => ({
  id, kanji: `字${id}`, kana: [`かな${id}`], gloss: `gloss ${id}`, pos: 'n', jlpt: 5, source: 'jlpt', tier: 1,
});
const SET = Array.from({ length: DAILY.wordCount }, (_, i) => card(`c${i}`));

const daily = (over: Partial<Daily> = {}): Daily => ({
  date: '2026-12-09', pool: 'daily:2026-12-09', mode: 'reading', seed: dailySeed('2026-12-09'),
  available: true, wordCount: DAILY.wordCount, eligible: 40,
  cards: SET.map((c) => ({ id: c.id, owned: false })),
  tries: 0, best: null, completed: false, ...over,
});

/** Every word that falls in a run where nothing is typed, in order, with its
 *  lane: what "the same run" means. The run ends when the hearts are gone. */
function falls(day: Daily, cards: Card[]): string[] {
  const engine = new GameEngine({
    cards, mode: day.mode, seed: day.seed, plan: dailyPlan(day), config: DAILY_CONFIG,
  });
  const seen: string[] = [];
  let over = false;
  engine.subscribe((event: GameEvent) => {
    if (event.type === 'wordSpawned') seen.push(`${event.word.card.id}@${event.word.lane}`);
    if (event.type === 'gameOver') over = true;
  });
  engine.start();
  for (let now = 0; !over && now < 600_000; now += 50) engine.tick(now);
  expect(over).toBe(true);
  return seen;
}

describe('a daily run is the same run all day', () => {
  it('the same date, cards and plan give the same falls in the same lanes', () => {
    const first = falls(daily(), SET);
    expect(first.length).toBeGreaterThan(0);
    expect(falls(daily(), SET)).toEqual(first);
  });

  it("the next date's seed gives different falls from the same cards", () => {
    const next = daily({ date: '2026-12-10', pool: 'daily:2026-12-10', seed: dailySeed('2026-12-10') });
    expect(falls(next, SET)).not.toEqual(falls(daily(), SET));
  });

  it('the order of the cards is part of the run: dailyCards keeps the server\'s', () => {
    const loaded = [...SET].reverse();
    const ordered = dailyCards(daily(), loaded)!;
    expect(ordered.map((c) => c.id)).toEqual(SET.map((c) => c.id));
    // The same ids handed over in another order are another run.
    expect(falls(daily(), loaded)).not.toEqual(falls(daily(), ordered));
  });

  it('is capped, and no wave is larger than the set', () => {
    expect(DAILY_CONFIG.maxWaves).toBe(DAILY.waves);
    const config = { ...DEFAULT_CONFIG, ...DAILY_CONFIG };
    const sizes = Array.from({ length: DAILY.waves }, (_, i) =>
      Math.round(Math.min(config.baseWaveSize + config.waveSizeGrowth * i, config.maxWaveSize)));
    expect(sizes).toEqual([6, 8, 10, 12, 14]);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(DAILY.wordCount);
    // The pace is App's to fix, not the config's to carry.
    expect(DAILY_CONFIG.paceWaveOffset).toBeUndefined();
  });
});

describe('dailyPlan', () => {
  it('introduces nothing, lists exactly the day\'s words at one weight, and keeps what the server says is owned', () => {
    const day = daily({ cards: [{ id: 'a', owned: true }, { id: 'b', owned: false }] });
    expect(dailyPlan(day)).toEqual({
      newCardIds: [],
      seenCards: [{ id: 'a', weight: 1, owned: true }, { id: 'b', weight: 1, owned: false }],
      runBudget: 0,
      perWaveNewCap: 0,
    });
  });
});

describe('dailyCards', () => {
  it('is null when the loaded word data lacks one of the day\'s words', () => {
    expect(dailyCards(daily(), SET.slice(1))).toBeNull();
  });
});

describe('dailyLine (title screen)', () => {
  it("says today's is waiting when no try has been finished", () => {
    expect(dailyLine(daily())).toBe("Daily challenge · Reading · today's is waiting");
    expect(dailyIsWaiting(daily())).toBe(true);
  });

  it("gives today's best and the number of tries, singular and plural", () => {
    expect(dailyLine(daily({ tries: 1, best: 840 }))).toBe('Daily challenge · Reading · best 840 in 1 try');
    expect(dailyLine(daily({ tries: 3, best: 1240, mode: 'recall' })))
      .toBe('Daily challenge · Recall · best 1240 in 3 tries');
    expect(dailyIsWaiting(daily({ tries: 1, best: 840 }))).toBe(false);
  });

  it('says so once the challenge has been completed', () => {
    expect(dailyLine(daily({ tries: 2, best: 2100, completed: true })))
      .toBe('Daily challenge · Reading · best 2100 in 2 tries · completed');
  });

  it('says in a plain sentence why there is none, with both numbers', () => {
    const none = daily({ available: false, eligible: 7, cards: [] });
    expect(dailyLine(none)).toBe('Daily challenge: needs 15 kanji words you met before today. You have 7.');
    expect(dailyIsWaiting(none)).toBe(false);
  });

  it('names a mode it has never heard of by its id', () => {
    expect(dailyLine(daily({ mode: 'listening' as Daily['mode'] }))).toContain('· Listening ·');
  });
});

describe('dailyResultLine (results screen)', () => {
  it('the first try has no best to beat', () => {
    expect(dailyResultLine({ tryNumber: 1 }, 500, null)).toEqual({ text: 'First try today', isNewBest: false });
  });

  it("a later try that beats today's best says so, and what the best was", () => {
    expect(dailyResultLine({ tryNumber: 3 }, 1300, 1240))
      .toEqual({ text: 'Try 3 today · new best today, was 1240', isNewBest: true });
  });

  it("one that does not shows today's best; a tie is not a new best", () => {
    expect(dailyResultLine({ tryNumber: 2 }, 900, 1240))
      .toEqual({ text: "Try 2 today · today's best 1240", isNewBest: false });
    expect(dailyResultLine({ tryNumber: 2 }, 1240, 1240).isNewBest).toBe(false);
  });

  it('a later try whose best is not known says only which try it was', () => {
    expect(dailyResultLine({ tryNumber: 2 }, 900, null)).toEqual({ text: 'Try 2 today', isNewBest: false });
  });
});
