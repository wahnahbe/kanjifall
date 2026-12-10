import type { Card, EnginePlan, GameEvent, GameMode } from './engine/types';

/** A word still owed in one mode, and how many times it has fallen there
 *  since it became owed (a comeback dropped again counts; a kill in that mode
 *  settles it and resets by removal). The results table marks `drops > 1`, so
 *  a word that fell twice is not mistaken for two words. */
export interface RevengePoolEntry {
  card: Card;
  /** The mode the word was dropped in. Reading a word is not recalling it, and
   *  the server keeps the two debts apart (server/owed.ts), so the page does
   *  too: one card can be owed in both modes at once, as two entries. */
  mode: GameMode;
  drops: number;
  /** One of those drops was a lapse: the word fell lit, so the player had it
   *  (lapse spec §5.3). The results table says "forgot" beside it (PRD R18,
   *  ink-learning spec §5); a row without the word is a lesson still being
   *  learned. Kept until the word is cleared: the comeback dropped again is
   *  not itself a lapse (the word fell dark), and the row must still say
   *  what it was. */
  forgot: boolean;
  /** Kanji mode only: the kanji that was dropped. There the debt is to the
   *  kanji and not to `card`, which is the word it was last dropped from: any
   *  word containing the kanji settles it, and the same kanji dropped out of
   *  another word is the same debt. */
  kanji?: string;
}

/** What the results screen needs of an entry. It is handed one mode's
 *  entries (owedInMode), so the mode itself is not its business. */
export type OwedRow = Omit<RevengePoolEntry, 'mode'>;

/**
 * The revenge pool: every word dropped during this sitting that has not been
 * cleared since, newest drop first. It lives in App for the whole page life
 * (across runs, replays and trips to the title; restoreRevengePool below
 * refills it from the server after a reload) and feeds the results
 * screen's Revenge round, so a word dropped in one run and not yet taken
 * back is still owed on the next results screen.
 *
 * A debt belongs to a mode. `mode` is the mode of the run the event came
 * from: a miss adds or updates that mode's entry for the card, and a kill in
 * ANY run of that mode — a normal run, a revenge round, a lapse comeback
 * relight — settles that mode's entry and no other. The pool holds both
 * modes' entries in one list; owedInMode below picks one mode's.
 *
 * In kanji mode an entry is a kanji (the event's `word.kanji`), and `card`
 * is the word it was last dropped from, the one the results table offers as
 * an answer. Clearing that kanji with any word settles it. The lapse does
 * not exist there, so `forgot` is never set.
 */
export function updateRevengePool(
  pool: readonly RevengePoolEntry[],
  event: GameEvent,
  mode: GameMode,
): readonly RevengePoolEntry[] {
  if (event.type !== 'wordMissed' && event.type !== 'wordKilled') return pool;
  const { card } = event.word;
  const kanji = event.word.kanji?.char;
  const owed = pool.find((e) => e.mode === mode
    && (kanji === undefined ? e.kanji === undefined && e.card.id === card.id : e.kanji === kanji));
  if (event.type === 'wordMissed') {
    return [
      {
        card, mode, drops: (owed?.drops ?? 0) + 1, forgot: (owed?.forgot ?? false) || event.lapse,
        ...(kanji === undefined ? {} : { kanji }),
      },
      ...pool.filter((e) => e !== owed),
    ];
  }
  return owed === undefined ? pool : pool.filter((e) => e !== owed);
}

/** One mode's entries, in the pool's order (newest drop first): what a
 *  results screen in that mode lists and its Revenge round replays. */
export function owedInMode(
  pool: readonly RevengePoolEntry[],
  mode: GameMode,
): readonly RevengePoolEntry[] {
  return pool.filter((e) => e.mode === mode);
}

/**
 * Puts back what a page reload emptied: the words the server still holds as
 * owed in `mode` (GET /api/stats/owed?mode=, newest drop first) join the pool
 * behind what the page already has, as entries of that mode. The page's own
 * entries are fresher than the server's answer — a run's last events may
 * still be on their way there — so a card the pool already holds in this
 * mode is left exactly as it is, and the restored ones follow in the
 * server's order: they were all dropped before this page saw anything. The
 * other mode's entries are neither read nor changed: a card owed there can
 * be restored here as well.
 *
 * An owed id is resolved against `cards`, the pool the run is about to play;
 * one that is not in it is skipped, and comes back with a run of its own
 * pool. `skip` names the ids that must not come back at all: the caller
 * passes the cards this page has seen cleared in this mode (the server may
 * not have heard yet) and the ones the run's plan parks as new (unlockForRevenge keeps those
 * out of a revenge round, so they would be owed and never fall).
 */
export function restoreRevengePool(
  pool: readonly RevengePoolEntry[],
  owed: readonly { cardId: string; drops: number; forgot: boolean }[],
  cards: readonly Card[],
  skip: ReadonlySet<string>,
  mode: GameMode,
): readonly RevengePoolEntry[] {
  const held = new Set(owedInMode(pool, mode).map((e) => e.card.id));
  const byId = new Map(cards.map((c) => [c.id, c]));
  const restored: RevengePoolEntry[] = [];
  for (const { cardId, drops, forgot } of owed) {
    const card = byId.get(cardId);
    if (card === undefined || held.has(cardId) || skip.has(cardId)) continue;
    held.add(cardId);
    restored.push({ card, mode, drops, forgot });
  }
  return restored.length === 0 ? pool : [...pool, ...restored];
}

/**
 * A revenge round's plan is the LAST run's replay plan, but the pool (here
 * the cards owed in that run's mode: owedInMode) can
 * hold cards from earlier runs that plan never listed — and a card in
 * neither list is locked and never spawns (tiered-vocab spec §5.3). Add
 * those as ordinary seen cards (weight 1, owned per the previous run's
 * light map) so every owed word falls. A card the plan parks in newCardIds
 * stays parked: it was never introduced, and its ceremony is preserved for
 * a later planned run (see App.replayPlan's doc comment).
 */
export function unlockForRevenge(
  plan: EnginePlan,
  pool: readonly Card[],
  ownedIds: ReadonlySet<string>,
): EnginePlan {
  const seen = new Set(plan.seenCards.map((s) => s.id));
  const parked = new Set(plan.newCardIds);
  const added = pool
    .filter((c) => !seen.has(c.id) && !parked.has(c.id))
    .map((c) => ({ id: c.id, weight: 1, owned: ownedIds.has(c.id) }));
  if (added.length === 0) return plan;
  return { ...plan, seenCards: [...plan.seenCards, ...added] };
}
