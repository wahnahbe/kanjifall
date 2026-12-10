import type { Card, EngineConfig, EnginePlan } from './engine/types';
import { DAILY, type Daily } from './shared/daily';

/**
 * A daily challenge's engine overrides. Capped, so the run can be completed:
 * five waves of 6, 8, 10, 12 and 14 words, 50 falls over the day's 15. No
 * wave is larger than the set, so no word falls twice in a wave, and the
 * sizes add up to enough draws that the whole set nearly always falls (on
 * about one day in fifty, one word of the fifteen is never drawn). Lives,
 * speeds and the perfect-wave heart are the normal run's: the daily is the
 * same game, with an end.
 *
 * The pace is not here because it is not a choice: App starts every daily at
 * the normal pace whatever the starting-pace setting says, so a day has one
 * best and one day's score means what another's does.
 */
export const DAILY_CONFIG: Partial<EngineConfig> = {
  maxWaves: DAILY.waves,
  baseWaveSize: 6,
  waveSizeGrowth: 2,
  maxWaveSize: 14,
};

/** Said under the playfield during a daily, where a normal run says why it
 *  has no new words. */
export const DAILY_NOTICE = 'Daily challenge: the same words all day, no new ones.';

/** Why the entry cannot start anything when the server does not answer. */
export const DAILY_OFFLINE = 'The daily challenge needs the game server, and it is not answering.';

/** The page's word data does not hold one of the day's words. */
export const DAILY_DATA_MISMATCH = "The daily challenge could not be loaded: today's words are not in this page's word data. Reload the page.";

/**
 * The plan a daily is played with: nothing new, the day's words and no
 * others, every one at the same weight. The server's review weights are left
 * out on purpose: they move with every attempt, and the second try of a day
 * would then draw different waves than the first.
 */
export function dailyPlan(daily: Daily): EnginePlan {
  return {
    newCardIds: [],
    seenCards: daily.cards.map(({ id, owned }) => ({ id, weight: 1, owned })),
    runBudget: 0,
    perWaveNewCap: 0,
  };
}

/**
 * The day's cards in the day's order, out of the loaded word data, or null
 * when one is missing from it. The order matters: the spawner draws by
 * position, so the same ids in another order are another run. A missing card
 * means the page's word data and the server's disagree, and a set one word
 * short would be a different challenge, so there is none.
 */
export function dailyCards(daily: Daily, loaded: readonly Card[]): Card[] | null {
  const byId = new Map(loaded.map((card) => [card.id, card]));
  const cards: Card[] = [];
  for (const { id } of daily.cards) {
    const card = byId.get(id);
    if (card === undefined) return null;
    cards.push(card);
  }
  return cards;
}

/** A mode as a word in a line. The id itself, so a mode added to the game
 *  needs nothing here. */
function modeWord(mode: string): string {
  return mode.charAt(0).toUpperCase() + mode.slice(1);
}

/** Today's challenge can be started and no try of it has been finished:
 *  what the title's entry marks as waiting. */
export function dailyIsWaiting(daily: Daily): boolean {
  return daily.available && daily.tries === 0;
}

/**
 * The title screen's one line about the daily challenge: that today's is
 * waiting, or today's best and how many tries it took, or why there is none.
 */
export function dailyLine(daily: Daily): string {
  if (!daily.available) {
    return `Daily challenge: needs ${daily.wordCount} kanji words you met before today. You have ${daily.eligible}.`;
  }
  const head = `Daily challenge · ${modeWord(daily.mode)}`;
  if (daily.tries === 0) return `${head} · today's is waiting`;
  const tries = daily.tries === 1 ? '1 try' : `${daily.tries} tries`;
  return `${head} · best ${daily.best ?? 0} in ${tries}${daily.completed ? ' · completed' : ''}`;
}

/** What the results screen needs to know when the run was a daily. */
export interface DailyResult {
  /** Which of today's tries this was, counting finished ones: 1 for the first. */
  tryNumber: number;
}

/**
 * The results screen's line under the score for a daily: which try this was,
 * and how it stands against today's best BEFORE it (null on the first try,
 * or when the best is not known).
 */
export function dailyResultLine(result: DailyResult, score: number, bestBefore: number | null): {
  text: string;
  isNewBest: boolean;
} {
  const tryPart = `Try ${result.tryNumber} today`;
  if (bestBefore === null) {
    return { text: result.tryNumber === 1 ? 'First try today' : tryPart, isNewBest: false };
  }
  return score > bestBefore
    ? { text: `${tryPart} · new best today, was ${bestBefore}`, isNewBest: true }
    : { text: `${tryPart} · today's best ${bestBefore}`, isNewBest: false };
}
