import { STATS } from './statsConfig';
import type { attempts, cards } from './db/schema';
import { localDateKey } from './dates';
import {
  cardStrength, evaluateDirection, isKnowledgeEvidence, type CardAttemptGroup, type DirectionState,
} from './cardScoring';

type AttemptRow = typeof attempts.$inferSelect;
type CardRow = typeof cards.$inferSelect;

export type Level = 5 | 4 | 3 | 2;

/** profile.targetLevel / cards.jlpt are plain `number` columns at the DB layer (validated on write by
 *  zod, not re-validated on read); defensively narrow to the closed level set, falling back to N2
 *  (the app's own default) rather than propagating a corrupt value into pace/level math. */
export function toLevel(n: number): Level {
  return n === 5 || n === 4 || n === 3 || n === 2 ? n : 2;
}

export interface CardComputed {
  reading: DirectionState;
  recall: DirectionState;
  /** Counted and shown on its own; it is not part of `anyLearned` or
   *  `learnedAtMs` (see CardAttemptGroup). */
  listening: DirectionState;
  /** min of both directions' learnedAtMs (whichever direction crossed the gate FIRST), or null if
   *  neither ever has. */
  learnedAtMs: number | null;
  anyLearned: boolean;
  encounters: number;
  strength: number;
  lastSeenAt: number;
}

export function computeCardStats(group: CardAttemptGroup): CardComputed {
  const reading = evaluateDirection(group.reading);
  const recall = evaluateDirection(group.recall);
  const crossings = [reading.learnedAtMs, recall.learnedAtMs].filter((v): v is number => v !== null);
  return {
    reading,
    recall,
    listening: evaluateDirection(group.listening),
    learnedAtMs: crossings.length > 0 ? Math.min(...crossings) : null,
    anyLearned: reading.learned || recall.learned,
    encounters: group.all.length,
    strength: cardStrength(group.all),
    lastSeenAt: group.all[group.all.length - 1].createdAt, // group.all is always non-empty (see groupByCard)
  };
}

export interface LevelStat {
  level: Level;
  total: number;
  encountered: number;
  learned: number;
  coverage: number;
  mastery: number;
}

const LEVELS: readonly Level[] = [5, 4, 3, 2];

/** Level rows count `source==='jlpt'` cards only — custom cards never contribute to level coverage
 *  or mastery denominators (spec §5.1). */
export function computeLevelRows(
  cardRows: readonly CardRow[],
  cardStats: ReadonlyMap<string, CardComputed>,
): LevelStat[] {
  return LEVELS.map((level) => {
    const levelCards = cardRows.filter((c) => c.source === 'jlpt' && c.jlpt === level);
    const total = levelCards.length;
    let encountered = 0;
    let learned = 0;
    for (const card of levelCards) {
      const stats = cardStats.get(card.id);
      if (!stats) continue;
      encountered += 1;
      if (stats.anyLearned) learned += 1;
    }
    return {
      level,
      total,
      encountered,
      learned,
      coverage: total > 0 ? encountered / total : 0,
      mastery: encountered > 0 ? learned / encountered : 0,
    };
  });
}

/** "Highest" JLPT level cleared == LOWEST N-number (N2 is more advanced than N5): spec §5.3 item 2's
 *  "highest level with coverage>=60% and mastery>=70%" is restated here as a literal numeric-minimum
 *  rule since JLPT N-numbers decrease as proficiency increases. */
export function computeEstimatedLevel(levels: readonly LevelStat[]): Level | null {
  let best: Level | null = null;
  for (const l of levels) {
    const passes = l.coverage >= STATS.coverageThreshold && l.mastery >= STATS.masteryThreshold;
    if (passes && (best === null || l.level < best)) best = l.level;
  }
  return best;
}

export interface PaceStat {
  learnRatePerDay: number;
  requiredRatePerDay: number;
  remainingTargetWords: number;
  daysToExam: number;
  onPace: boolean;
}

const DAY_MS = 86_400_000;

export function computePace(
  cardStats: ReadonlyMap<string, CardComputed>,
  levels: readonly LevelStat[],
  targetLevel: Level,
  examDate: string,
  nowMs: number,
): PaceStat {
  const windowStartMs = nowMs - STATS.paceWindowDays * DAY_MS;
  let learnedInWindow = 0;
  for (const stats of cardStats.values()) {
    if (stats.learnedAtMs !== null && stats.learnedAtMs >= windowStartMs && stats.learnedAtMs <= nowMs) {
      learnedInWindow += 1;
    }
  }
  const learnRatePerDay = learnedInWindow / STATS.paceWindowDays;

  // targetLevel always passed through toLevel() and `levels` always has one row per Level (see
  // computeLevelRows), so this lookup can never miss — guarded anyway rather than trusting callers.
  const targetRow = levels.find((l) => l.level === targetLevel);
  const remainingTargetWords = targetRow ? targetRow.total - targetRow.learned : 0;

  // Date-only ISO strings are UTC-midnight per spec, but constructed explicitly here rather than
  // relying on that implicit parsing rule, since examDate is a raw DB string, not zod-revalidated on
  // this read path (see toLevel's comment for the same "defend against a DB-layer value" stance).
  const examMs = Date.parse(`${examDate}T00:00:00.000Z`);
  const daysToExam = Math.max(1, Math.ceil((examMs - nowMs) / DAY_MS));
  const requiredRatePerDay = remainingTargetWords / daysToExam;

  return {
    learnRatePerDay,
    requiredRatePerDay,
    remainingTargetWords,
    daysToExam,
    onPace: learnRatePerDay >= requiredRatePerDay,
  };
}

export interface TrendRow {
  date: string;
  words: number;
  accuracy: number;
}

/** Last `trendDays` calendar days ending today, bucketed by LOCAL date (see `./dates`) so the
 *  trend agrees with the daily new-word budget about what "today" means. Days are walked with
 *  setDate() rather than fixed 24h offsets, which would duplicate or skip a date across a
 *  daylight-saving transition. `trend` has one entry per day in the window (including
 *  zero-activity days); `streakDates` is the subset that actually saw an attempt. */
export function computeTrendAndStreak(
  attemptsAsc: readonly AttemptRow[],
  nowMs: number,
): { trend: TrendRow[]; streakDates: string[] } {
  const dates: string[] = [];
  const cursor = new Date(nowMs);
  cursor.setHours(0, 0, 0, 0);
  for (let i = STATS.trendDays - 1; i >= 0; i--) {
    const day = new Date(cursor);
    day.setDate(cursor.getDate() - i);
    dates.push(localDateKey(day.getTime()));
  }
  const buckets = new Map(dates.map((d) => [d, { cardIds: new Set<string>(), kills: 0, misses: 0 }]));
  for (const a of attemptsAsc) {
    const dateKey = localDateKey(a.createdAt);
    const bucket = buckets.get(dateKey);
    if (!bucket) continue; // older than the trend window
    bucket.cardIds.add(a.cardId);
    if (a.outcome === 'kill') bucket.kills += 1;
    else bucket.misses += 1;
  }
  const trend = dates.map((date) => {
    const b = buckets.get(date)!;
    const total = b.kills + b.misses;
    return { date, words: b.cardIds.size, accuracy: total > 0 ? b.kills / total : 0 };
  });
  const streakDates = dates.filter((date) => buckets.get(date)!.cardIds.size > 0);
  return { trend, streakDates };
}

export interface LeechRow {
  cardId: string;
  kanji: string | null;
  kana: string;
  gloss: string;
  strength: number;
  encounters: number;
}

/** Ascending by strength (weakest first) — encounters gate + top-K limit both come from statsConfig. */
export function computeLeeches(
  cardStats: ReadonlyMap<string, CardComputed>,
  cardsById: ReadonlyMap<string, CardRow>,
): LeechRow[] {
  const candidates: LeechRow[] = [];
  for (const [cardId, stats] of cardStats) {
    if (stats.encounters < STATS.leechMinEncounters) continue;
    const card = cardsById.get(cardId);
    // Defense in depth: computeOverview's only caller already pre-filters cardStats to known card
    // ids (see stats.ts), so this never fires today — kept in case a future caller passes an
    // unfiltered map directly, same reasoning as the guards in windowedAccuracy/cardStrength above.
    if (!card) continue;
    candidates.push({
      cardId,
      kanji: card.kanji,
      kana: card.kana[0],
      gloss: card.gloss,
      strength: stats.strength,
      encounters: stats.encounters,
    });
  }
  candidates.sort((a, b) => a.strength - b.strength);
  return candidates.slice(0, STATS.leechLimit);
}

export interface ForgottenRow {
  cardId: string;
  kanji: string | null;
  kana: string;
  gloss: string;
  /** Times the word was dropped while the player had it. */
  forgot: number;
  /** Kills of the word since it was last forgotten, its comeback included. */
  clearedSince: number;
  lastForgotAt: number;
}

export interface LapseStats {
  /** Lapses, every word, all time. */
  forgot: number;
  /** How many different words were forgotten at least once. */
  words: number;
  /** The one return each lapse is owed (lapse spec §5.4): cleared, or dropped again. */
  comebacks: { relit: number; droppedAgain: number };
  /** The words to worry about first, at most STATS.forgottenLimit of them. */
  forgotten: ForgottenRow[];
}

/** What the player forgot, as opposed to never knew (PRD R18, ink-learning
 *  spec §4). Reads two flags the recorder writes and nothing else, so the
 *  learned gate and the review weights cannot be touched from here.
 *
 *  A lapse is an attempt with `lapse` set. That column has existed since
 *  2026-12-06; before it, a lapse left a mark only if its comeback came, as
 *  an attempt with `comeback` set. So a comeback in a run with no lapse row
 *  for that card before it stands for one lapse, dated at the comeback. A
 *  lapse older than the column whose comeback never came (the run ended
 *  first) is not in the database and cannot be counted.
 *
 *  `attemptsAsc` must be ascending by time: a lapse always precedes its own
 *  comeback, and "cleared since" is counted forward from the last lapse.
 *  Kanji-mode attempts are passed over: that mode has no lapse, and its kill
 *  of a word (typed for a kanji, by the player's choice) is not the word
 *  cleared again as a word.
 *
 *  Sorted for the question "which of these should I worry about": words not
 *  cleared since they were forgotten first, then the most often forgotten,
 *  then the most recently. */
export function computeLapses(
  attemptsAsc: readonly AttemptRow[],
  cardsById: ReadonlyMap<string, CardRow>,
): LapseStats {
  const byCard = new Map<string, { forgot: number; clearedSince: number; lastForgotAt: number }>();
  /** `${runId} ${cardId}` of every pair that already has a lapse counted. */
  const lapsedInRun = new Set<string>();
  let forgot = 0;
  let relit = 0;
  let droppedAgain = 0;

  const forget = (cardId: string, at: number): void => {
    const row = byCard.get(cardId) ?? { forgot: 0, clearedSince: 0, lastForgotAt: 0 };
    row.forgot += 1;
    row.clearedSince = 0;
    row.lastForgotAt = at;
    byCard.set(cardId, row);
    forgot += 1;
  };

  for (const a of attemptsAsc) {
    if (!cardsById.has(a.cardId)) continue; // orphans are invisible everywhere (see computeOverview)
    if (!isKnowledgeEvidence(a)) continue;
    const runCard = `${a.runId} ${a.cardId}`;
    if (a.lapse) {
      forget(a.cardId, a.createdAt);
      lapsedInRun.add(runCard);
    }
    if (a.comeback) {
      if (!lapsedInRun.has(runCard)) {
        forget(a.cardId, a.createdAt);
        lapsedInRun.add(runCard);
      }
      if (a.outcome === 'kill') relit += 1;
      else droppedAgain += 1;
    }
    if (a.outcome === 'kill') {
      const row = byCard.get(a.cardId);
      if (row) row.clearedSince += 1;
    }
  }

  const forgotten: ForgottenRow[] = [...byCard].map(([cardId, row]) => {
    const card = cardsById.get(cardId)!;
    return { cardId, kanji: card.kanji, kana: card.kana[0], gloss: card.gloss, ...row };
  });
  forgotten.sort((a, b) => (
    Number(a.clearedSince > 0) - Number(b.clearedSince > 0)
    || b.forgot - a.forgot
    || b.lastForgotAt - a.lastForgotAt
    || a.cardId.localeCompare(b.cardId)
  ));
  return {
    forgot,
    words: forgotten.length,
    comebacks: { relit, droppedAgain },
    forgotten: forgotten.slice(0, STATS.forgottenLimit),
  };
}
