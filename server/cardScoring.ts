import { PLAN } from './planConfig';
import { STATS } from './statsConfig';
import type { attempts } from './db/schema';
import type { GameMode } from '../src/shared/api';

/**
 * What is known about a card, computed from its attempt history: the
 * grouped per-direction buckets, the learned gate, and the strength score.
 * Extracted from statsHelpers so server/plan.ts and server/stats.ts share
 * one definition of card knowledge without the planner importing stats
 * internals (tiered-vocab spec §5.2). Thresholds stay in statsConfig.
 */

type AttemptRow = typeof attempts.$inferSelect;

/** Every attempt on a card in `all`, and each mode's own in its bucket.
 *  `all` is what the planner and the card-level numbers read (review weight,
 *  strength, the tier gate, the light), so a listening attempt counts there
 *  like any other: it is practice on the card. What it does not do is make a
 *  word "learned" for the level estimate and the pace (statsHelpers
 *  computeCardStats): typing what was just said shows the ear, not that the
 *  word is known. */
export interface CardAttemptGroup extends Record<GameMode, AttemptRow[]> {
  all: AttemptRow[];
}

const GAME_MODES: Record<GameMode, true> = { reading: true, recall: true, listening: true, kanji: true, kana: true };
function isGameMode(mode: string): mode is GameMode {
  return Object.hasOwn(GAME_MODES, mode);
}

/**
 * Is this attempt evidence of how well its card is known? Kanji-mode attempts
 * are not, and every computation of card knowledge leaves them out (they are
 * dropped in groupByCard below, which the planner and the stats both read).
 *
 * A kanji-mode kill is recorded against the word the player CHOSE to type for
 * a kanji: they pick the words they know best, so its accuracy says nothing
 * about the words they avoid, and counting it would let a few favourite
 * words pass the learned gate and the tier gate. A kanji-mode miss is
 * recorded against the word the kanji was drawn from, which was never on
 * screen: the player failed to think of ANY word with that kanji, and
 * blaming that one would mark a known word weak. Neither is a reading or a
 * recall of the card.
 *
 * They remain attempts for everything that counts play instead of knowledge:
 * the day's trend and streak, the title's "played today", and the patterns
 * by minute and hour. The same holds for a JLPT word cleared in kana mode
 * (kana phase 2 design §3.3), which kana mode's own plan reads apart.
 */
export function isKnowledgeEvidence(a: Pick<AttemptRow, 'mode' | 'cardId'>): boolean {
  if (a.mode === 'kanji') return false;
  // A word cleared in kana mode was read in kana, and once the kana are known
  // that says nothing of knowing the word (kana phase 2 design §3.3). A kana's
  // own cards (ids `kana-…`) are what kana mode is evidence of.
  if (a.mode === 'kana' && !a.cardId.startsWith('kana-')) return false;
  return true;
}

/** Single pass over attempts (already ordered ascending by createdAt) into per-card buckets, each
 *  itself still ascending — one bucket for each direction plus a combined "all" bucket for the
 *  card-level (leech/lastSeenAt) computations that pool both directions. Attempts that are not
 *  evidence of knowing the card (isKnowledgeEvidence) are in no bucket, so a card with only those
 *  has no group at all. */
export function groupByCard(
  attemptsAsc: readonly AttemptRow[],
  keep: (a: AttemptRow) => boolean = isKnowledgeEvidence,
): Map<string, CardAttemptGroup> {
  const map = new Map<string, CardAttemptGroup>();
  for (const a of attemptsAsc) {
    if (!keep(a)) continue;
    let group = map.get(a.cardId);
    if (!group) {
      // `kanji` is always empty under the default `keep`: its attempts are
      // dropped just above.
      group = { all: [], reading: [], recall: [], listening: [], kanji: [], kana: [] };
      map.set(a.cardId, group);
    }
    group.all.push(a);
    // `mode` is a plain text column: a value this build does not know has no
    // bucket of its own and counts in `all` only.
    if (isGameMode(a.mode)) group[a.mode].push(a);
  }
  return map;
}

/**
 * Is this kana solid (kana PRD R17)? Accurate by the rule every card uses
 * (evaluateDirection over all its attempts) AND fast: each of its last
 * PLAN.kanaSolidClears clears took under PLAN.kanaSolidMs of time on the kana.
 * The last clears, not the last attempts: a miss is already held against it
 * by the accuracy half. A clear with no time on it (an attempt replayed from
 * a build older than kana phase 0) counts as slow, and fewer clears than the
 * bar asks for is not solid. The one definition, for the row gate and for
 * romaji help (kana phase 1 design §4).
 */
export function isKanaSolid(group: CardAttemptGroup): boolean {
  // Kana-mode attempts only: solid is reading the glyph fast, and a kana
  // heard in listening mode was never seen before it was cleared (kana phase
  // 5 design §2.5).
  if (!evaluateDirection(group.kana).learned) return false;
  const clears = group.kana.filter((a) => a.outcome === 'kill');
  if (clears.length < PLAN.kanaSolidClears) return false;
  return clears
    .slice(-PLAN.kanaSolidClears)
    .every((a) => a.msOnWord !== null && a.msOnWord < PLAN.kanaSolidMs);
}

export interface DirectionState {
  /** Current status: the LAST min(learnedWindow, encounters) attempts clear the accuracy gate. This
   *  is a live/rolling check — it can go false again after having been true if recent accuracy drops. */
  learned: boolean;
  /** The createdAt of the first attempt at which this direction EVER crossed the learned gate — an
   *  immutable historical event (does not un-set if the direction later regresses), used only to
   *  build the pace ledger (see computePace). Independent of `learned` above by design. */
  learnedAtMs: number | null;
  encounters: number;
  /** Simple kills/total, unwindowed, hinted kills counted as full kills — a plain descriptive stat for
   *  the word table, distinct from the weighted+windowed accuracy the learned-gate uses internally. */
  accuracy: number;
}

function outcomeWeight(a: AttemptRow): number {
  if (a.outcome === 'miss') return 0;
  return a.hintShown ? STATS.hintedKillWeight : 1;
}

function windowedAccuracy(window: readonly AttemptRow[]): number {
  // Guard kept for safety even though evaluateDirection's only call sites always pass windowSize>=1
  // (learnedMinEncounters is >=1) — an empty window is unreachable today, not just untested.
  if (window.length === 0) return 0;
  const sum = window.reduce((s, a) => s + outcomeWeight(a), 0);
  return sum / window.length; // divide by the window count actually present, per the brief
}

export function evaluateDirection(attemptsAsc: readonly AttemptRow[]): DirectionState {
  const n = attemptsAsc.length;

  let learnedAtMs: number | null = null;
  for (let i = 0; i < n; i++) {
    const encounters = i + 1;
    if (encounters < STATS.learnedMinEncounters) continue;
    const windowSize = Math.min(STATS.learnedWindow, encounters);
    const acc = windowedAccuracy(attemptsAsc.slice(i + 1 - windowSize, i + 1));
    if (acc >= STATS.learnedMinAccuracy) {
      learnedAtMs = attemptsAsc[i].createdAt;
      break;
    }
  }

  let learned = false;
  if (n >= STATS.learnedMinEncounters) {
    const windowSize = Math.min(STATS.learnedWindow, n);
    learned = windowedAccuracy(attemptsAsc.slice(n - windowSize)) >= STATS.learnedMinAccuracy;
  }

  const kills = attemptsAsc.filter((a) => a.outcome === 'kill').length;
  return { learned, learnedAtMs, encounters: n, accuracy: n > 0 ? kills / n : 0 };
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

/** round(100 * (accuracyWeight*recencyAccuracy + speedWeight*speedFactor)) over the last leechWindow
 *  attempts (both directions pooled, most-recent-first, age 0 = most recent). Kills count as a full 1
 *  REGARDLESS of hint status: hintedKillWeight only gates the "learned" rule above, never leech
 *  strength. (Provable from the golden fixture: down-weighting a hinted kill here would rank a
 *  perfect-but-hinted card ahead of a card with a real miss, contradicting the spec's own leech
 *  ordering — see server/__tests__/stats.test.ts's leech comment for the worked numbers.) */
export function cardStrength(allAttemptsAsc: readonly AttemptRow[]): number {
  const window = allAttemptsAsc.slice(-STATS.leechWindow);
  let weightedSum = 0;
  let weightSum = 0;
  let killMsSum = 0;
  let killCount = 0;
  for (let age = 0; age < window.length; age++) {
    const a = window[window.length - 1 - age];
    const weight = STATS.leechRecencyDecay ** age;
    weightSum += weight;
    if (a.outcome === 'kill') {
      weightedSum += weight;
      if (a.msToKill !== null) {
        killMsSum += a.msToKill;
        killCount += 1;
      }
    }
  }
  // weightSum is 0 only when window.length is 0, which groupByCard's invariant (never creates an
  // empty CardAttemptGroup) makes unreachable here — guard kept anyway as a division-by-zero safety net.
  const recencyAccuracy = weightSum > 0 ? weightedSum / weightSum : 0;
  const speedFactor = killCount > 0
    ? clamp01(1 - killMsSum / killCount / STATS.leechSpeedCeilingMs)
    : 0; // "speed factor only over kills (if no kills, factor 0)"
  return Math.round(100 * (STATS.leechAccuracyWeight * recencyAccuracy + STATS.leechSpeedWeight * speedFactor));
}
