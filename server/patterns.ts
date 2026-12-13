import { asc, eq } from 'drizzle-orm';
import type { StatsPatterns } from '../src/shared/api';
import type { DbHandle } from './db/connect';
import { ALL_KANA_CARDS, kanaSound } from '../src/shared/kana';
import { lookalikePartners } from '../src/shared/kanaLookalikes';
import { isKnowledgeEvidence } from './cardScoring';
import { attempts, cards, runs, wrongSubmits } from './db/schema';
import { STATS } from './statsConfig';

type AttemptRow = typeof attempts.$inferSelect;
type CardRow = typeof cards.$inferSelect;
type WrongSubmitRow = typeof wrongSubmits.$inferSelect;
type Tally = { attempts: number; kills: number };

const DAY_MS = 86_400_000;
const HAN = /\p{Script=Han}/u;

const tally = (): Tally => ({ attempts: 0, kills: 0 });
function count(t: Tally, a: AttemptRow): void {
  t.attempts += 1;
  if (a.outcome === 'kill') t.kills += 1;
}

/** Kanji missed when read (PRD R19, ink-patterns spec §4.1). Reading mode
 *  only: in recall the gloss falls and the kanji is never on screen. Each
 *  attempt on a word counts once for every different kanji in it. A kanji
 *  is ranked once it has STATS.patternsMinSample attempts and at least one
 *  miss, by miss rate, then by misses, then by attempts. */
export function computeKanjiWeakness(
  windowAttempts: readonly AttemptRow[],
  cardsById: ReadonlyMap<string, CardRow>,
): StatsPatterns['kanji'] {
  const byKanji = new Map<string, { attempts: number; misses: number; missesByWord: Map<string, number>; words: Set<string> }>();
  for (const a of windowAttempts) {
    if (a.mode !== 'reading') continue;
    const word = cardsById.get(a.cardId)?.kanji;
    if (!word) continue;
    for (const kanji of new Set([...word].filter((ch) => HAN.test(ch)))) {
      const row = byKanji.get(kanji) ?? { attempts: 0, misses: 0, missesByWord: new Map(), words: new Set() };
      row.attempts += 1;
      row.words.add(word);
      if (a.outcome === 'miss') {
        row.misses += 1;
        row.missesByWord.set(word, (row.missesByWord.get(word) ?? 0) + 1);
      }
      byKanji.set(kanji, row);
    }
  }
  const ranked = [...byKanji]
    .filter(([, r]) => r.attempts >= STATS.patternsMinSample && r.misses > 0)
    .sort(([ka, a], [kb, b]) => (
      b.misses / b.attempts - a.misses / a.attempts
      || b.misses - a.misses
      || b.attempts - a.attempts
      || ka.localeCompare(kb)
    ));
  return {
    ranked: ranked.length,
    rows: ranked.slice(0, STATS.kanjiLimit).map(([kanji, r]) => ({
      kanji,
      words: r.words.size,
      attempts: r.attempts,
      misses: r.misses,
      examples: [...r.missesByWord]
        .sort(([wa, a], [wb, b]) => b - a || wa.localeCompare(wb))
        .slice(0, STATS.kanjiExamples)
        .map(([word]) => word),
    })),
  };
}

/** Accuracy by how long it had been since the word was last attempted, in
 *  either direction (§4.2). The gap is measured over the whole history, so
 *  an attempt early in the window still knows when its word was last seen;
 *  only attempts inside the window are counted. A word's first attempt ever
 *  has no gap and is in no bucket. Kanji-mode attempts are neither counted
 *  nor a "last seen": this is a view of how well words are remembered, and
 *  they are not evidence of that (cardScoring.isKnowledgeEvidence). */
export function computeRetention(
  attemptsAsc: readonly AttemptRow[],
  sinceMs: number,
): StatsPatterns['retention'] {
  const edges: readonly number[] = STATS.retentionGapEdgesMs;
  const buckets = [...edges.map(() => tally()), tally()];
  const lastSeen = new Map<string, number>();
  for (const a of attemptsAsc) {
    if (!isKnowledgeEvidence(a)) continue;
    const last = lastSeen.get(a.cardId);
    lastSeen.set(a.cardId, a.createdAt);
    if (last === undefined || a.createdAt < sinceMs) continue;
    const gap = a.createdAt - last;
    const index = edges.findIndex((edge) => gap < edge);
    count(buckets[index === -1 ? edges.length : index], a);
  }
  return buckets.map((b, i) => ({ ...b, maxGapMs: edges[i] ?? null }));
}

/** Accuracy by minutes into a session (§4.4). A session is play with no
 *  pause longer than STATS.sessionGapMs between attempts, across runs, and
 *  starts at its first attempt. Sessions are found over the whole history,
 *  so one that straddles the start of the window keeps its real start. */
export function computeSessionMinutes(
  attemptsAsc: readonly AttemptRow[],
  sinceMs: number,
): StatsPatterns['minutes'] {
  const step = STATS.sessionBucketMinutes;
  const last = STATS.sessionLastBucketStartMinutes;
  const buckets = Array.from({ length: last / step + 1 }, (_, i) => ({
    ...tally(), fromMinute: i * step, toMinute: i * step < last ? (i + 1) * step : null,
  }));
  let sessionStart = 0;
  let previous: number | null = null;
  for (const a of attemptsAsc) {
    if (previous === null || a.createdAt - previous > STATS.sessionGapMs) sessionStart = a.createdAt;
    previous = a.createdAt;
    if (a.createdAt < sinceMs) continue;
    const minute = Math.floor((a.createdAt - sessionStart) / 60_000);
    count(buckets[Math.min(Math.floor(minute / step), buckets.length - 1)], a);
  }
  return buckets;
}

/** Accuracy by local time of day, in blocks of STATS.hourBlock hours (§4.5).
 *  Local, like every other date in the stats (server/dates.ts). */
export function computeHours(windowAttempts: readonly AttemptRow[]): StatsPatterns['hours'] {
  const block = STATS.hourBlock;
  const buckets = Array.from({ length: 24 / block }, (_, i) => ({
    ...tally(), fromHour: i * block, toHour: (i + 1) * block,
  }));
  for (const a of windowAttempts) count(buckets[Math.floor(new Date(a.createdAt).getHours() / block)], a);
  return buckets;
}

/** Katakana to hiragana, trimmed: the same script folding the matcher does
 *  (src/engine/matcher.ts) before it compares a reading. */
export function foldKana(s: string): string {
  return [...s.trim()]
    .map((ch) => {
      const code = ch.codePointAt(0)!;
      return code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : ch;
    })
    .join('');
}

/** Levenshtein distance in characters, stopping early once it must exceed `max`. */
export function editDistance(a: string, b: string, max: number): number {
  const s = [...a];
  const t = [...b];
  if (Math.abs(s.length - t.length) > max) return max + 1;
  let row = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i++) {
    const next = [i];
    for (let j = 1; j <= t.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[t.length];
}

/** Wrong answers, sorted into three kinds (§4.3).
 *
 *  A confusion is what the recorder already found: the answer is exactly the
 *  reading of another word in the run's pool that was not falling. It is
 *  checked first, because a real word typed whole is not a slip of the
 *  finger even when it is one character from the right one. A typo is an
 *  answer within STATS.typoMaxEdits characters of a reading of a word that
 *  was falling. Everything else is other: a wrong guess, or a reading of a
 *  word outside the pool. */
export function computeWrongAnswers(
  windowWrong: readonly WrongSubmitRow[],
  cardsById: ReadonlyMap<string, CardRow>,
): StatsPatterns['wrong'] {
  let typo = 0;
  let other = 0;
  const confusedWith = new Map<string, number>();
  for (const w of windowWrong) {
    if (w.matchedOtherCardId !== null) {
      confusedWith.set(w.matchedOtherCardId, (confusedWith.get(w.matchedOtherCardId) ?? 0) + 1);
      continue;
    }
    const typed = foldKana(w.submittedKana);
    const near = w.airborneCardIds.some((id) => (cardsById.get(id)?.kana ?? []).some(
      (reading) => editDistance(typed, foldKana(reading), STATS.typoMaxEdits) <= STATS.typoMaxEdits,
    ));
    if (near) typo += 1;
    else other += 1;
  }
  const confusion = [...confusedWith.values()].reduce((sum, n) => sum + n, 0);
  const confusions = [...confusedWith]
    .filter(([cardId]) => cardsById.has(cardId)) // a card since deleted still counts above, and cannot be named
    .sort(([ia, a], [ib, b]) => b - a || ia.localeCompare(ib))
    .slice(0, STATS.confusionLimit)
    .map(([cardId, n]) => {
      const card = cardsById.get(cardId)!;
      return { cardId, kanji: card.kanji, kana: card.kana[0], gloss: card.gloss, count: n };
    });
  return { total: typo + confusion + other, typo, confusion, other, confusions };
}

const KANA_PARTNERS = lookalikePartners(ALL_KANA_CARDS);
const KANA_BY_ID = new Map(ALL_KANA_CARDS.map((card) => [card.id, card]));
const isKanaId = (id: string): boolean => KANA_BY_ID.has(id);

/** Kana read as another kana (kana PRD R12, kana phase 4 design §3). A wrong
 *  answer in a kana-mode run counts when the recorder matched it to a kana
 *  of the pool (`matchedOtherCardId`: the kana typed) and a kana was falling
 *  (the kana seen). Of those falling, a look-alike of the typed kana is taken
 *  first, then the first in spawn order, the oldest and so the lowest (§3.2).
 *  Pairs are directed, most first, then by the seen kana's table order. */
export function computeKanaMixups(
  kanaWrong: readonly WrongSubmitRow[],
  kanaAttempts: number,
): NonNullable<StatsPatterns['kanaMixups']> {
  const counts = new Map<string, { seen: string; typed: string; count: number }>();
  let total = 0;
  for (const w of kanaWrong) {
    const typed = w.matchedOtherCardId;
    if (typed === null || !isKanaId(typed)) continue;
    const falling = w.airborneCardIds.filter(isKanaId);
    if (falling.length === 0) continue;
    const partners = KANA_PARTNERS.get(typed) ?? [];
    const seen = falling.find((id) => partners.includes(id)) ?? falling[0];
    const key = `${seen} ${typed}`;
    const entry = counts.get(key) ?? { seen, typed, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
    total += 1;
  }
  const order = new Map(ALL_KANA_CARDS.map((card, i) => [card.id, i]));
  const named = (id: string) => {
    const card = KANA_BY_ID.get(id)!;
    return { id, glyph: card.kana[0], sound: kanaSound(card) ?? card.gloss };
  };
  const pairs = [...counts.values()]
    .sort((a, b) => b.count - a.count || order.get(a.seen)! - order.get(b.seen)! || order.get(a.typed)! - order.get(b.typed)!)
    .slice(0, STATS.confusionLimit)
    .map(({ seen, typed, count }) => ({ seen: named(seen), typed: named(typed), count }));
  return { kanaAttempts, total, pairs };
}

/** The patterns tab's data (PRD R19). Reads attempts and wrong answers and
 *  writes nothing. Like the overview, it never looks past `nowMs` and never
 *  counts an attempt whose card is gone.
 *
 *  Kanji-mode play is in the views of when the player plays well (minutes
 *  into a session, hour of day, and the attempts total those are drawn
 *  from) and in none of the others. Kanji weakness is about kanji read
 *  inside words and stays reading-only: a kanji-mode attempt names a card,
 *  not the kanji that fell. Retention leaves it out (computeRetention). And
 *  a kanji run's wrong answers are left out of the wrong-answer kinds, which
 *  are told apart by the words that were falling: there a kanji fell, and
 *  the card recorded as airborne is one of many words the player could have
 *  been typing. Kana runs' wrong answers are left out of them too: a kana
 *  typed by mistake is a kana mix-up (computeKanaMixups), not a word
 *  confusion, and kana are not words (kana phase 4 design §3.3). */
export function computePatterns(handle: DbHandle, nowMs: number): StatsPatterns {
  const sinceMs = nowMs - STATS.patternsWindowDays * DAY_MS;
  const cardsById = new Map(handle.db.select().from(cards).all().map((c) => [c.id, c]));
  const attemptsAsc = handle.db.select().from(attempts)
    .orderBy(asc(attempts.createdAt), asc(attempts.id))
    .all()
    .filter((a) => a.createdAt <= nowMs && cardsById.has(a.cardId));
  const windowAttempts = attemptsAsc.filter((a) => a.createdAt >= sinceMs);
  const kanjiRunIds = new Set(
    handle.db.select({ id: runs.id }).from(runs).where(eq(runs.mode, 'kanji')).all().map((r) => r.id),
  );
  const kanaRunIds = new Set(
    handle.db.select({ id: runs.id }).from(runs).where(eq(runs.mode, 'kana')).all().map((r) => r.id),
  );
  const inWindow = handle.db.select().from(wrongSubmits).all()
    .filter((w) => w.createdAt >= sinceMs && w.createdAt <= nowMs);
  const windowWrong = inWindow.filter((w) => !kanjiRunIds.has(w.runId) && !kanaRunIds.has(w.runId));
  const kanaWrong = inWindow.filter((w) => kanaRunIds.has(w.runId));
  const kanaAttempts = windowAttempts.filter((a) => a.mode === 'kana').length;
  return {
    windowDays: STATS.patternsWindowDays,
    minSample: STATS.patternsMinSample,
    attempts: windowAttempts.length,
    kanji: computeKanjiWeakness(windowAttempts, cardsById),
    retention: computeRetention(attemptsAsc, sinceMs),
    wrong: computeWrongAnswers(windowWrong, cardsById),
    minutes: computeSessionMinutes(attemptsAsc, sinceMs),
    hours: computeHours(windowAttempts),
    kanaMixups: computeKanaMixups(kanaWrong, kanaAttempts),
  };
}
