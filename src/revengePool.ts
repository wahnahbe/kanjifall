import type { Card, EnginePlan, GameEvent } from './engine/types';

/** A word still owed, and how many times it has fallen since it became owed
 *  (a comeback dropped again counts; a kill settles it and resets by
 *  removal). The results table marks `drops > 1`, so a word that fell twice
 *  is not mistaken for two words. */
export interface RevengePoolEntry {
  card: Card;
  drops: number;
  /** One of those drops was a lapse: the word fell lit, so the player had it
   *  (lapse spec §5.3). The results table says "forgot" beside it (PRD R18,
   *  ink-learning spec §5); a row without the word is a lesson still being
   *  learned. Kept until the word is cleared: the comeback dropped again is
   *  not itself a lapse (the word fell dark), and the row must still say
   *  what it was. */
  forgot: boolean;
}

/**
 * The revenge pool: every word dropped during this sitting that has not been
 * cleared since, newest drop first. It lives in App for the whole page life
 * (across runs, replays and trips to the title; restoreRevengePool below
 * refills it from the server after a reload) and feeds the results
 * screen's Revenge round, so a word dropped in one run and not yet taken
 * back is still owed on the next results screen. A kill in ANY run — a
 * normal run, a revenge round, a lapse comeback relight — settles the debt;
 * the pool only ever offers what is still owed.
 */
export function updateRevengePool(
  pool: readonly RevengePoolEntry[],
  event: GameEvent,
): readonly RevengePoolEntry[] {
  if (event.type === 'wordMissed') {
    const { card } = event.word;
    const owed = pool.find((e) => e.card.id === card.id);
    return [
      { card, drops: (owed?.drops ?? 0) + 1, forgot: (owed?.forgot ?? false) || event.lapse },
      ...pool.filter((e) => e.card.id !== card.id),
    ];
  }
  if (event.type === 'wordKilled') {
    const { id } = event.word.card;
    return pool.some((e) => e.card.id === id) ? pool.filter((e) => e.card.id !== id) : pool;
  }
  return pool;
}

/**
 * Puts back what a page reload emptied: the words the server still holds as
 * owed (GET /api/stats/owed, newest drop first) join the pool behind what the
 * page already has. The page's own entries are fresher than the server's
 * answer — a run's last events may still be on their way there — so a card
 * already in the pool is left exactly as it is, and the restored ones follow
 * in the server's order: they were all dropped before this page saw anything.
 *
 * An owed id is resolved against `cards`, the pool the run is about to play;
 * one that is not in it is skipped, and comes back with a run of its own
 * pool. `skip` names the ids that must not come back at all: the caller
 * passes the cards this page has seen cleared (the server may not have heard
 * yet) and the ones the run's plan parks as new (unlockForRevenge keeps those
 * out of a revenge round, so they would be owed and never fall).
 */
export function restoreRevengePool(
  pool: readonly RevengePoolEntry[],
  owed: readonly { cardId: string; drops: number; forgot: boolean }[],
  cards: readonly Card[],
  skip: ReadonlySet<string>,
): readonly RevengePoolEntry[] {
  const held = new Set(pool.map((e) => e.card.id));
  const byId = new Map(cards.map((c) => [c.id, c]));
  const restored: RevengePoolEntry[] = [];
  for (const { cardId, drops, forgot } of owed) {
    const card = byId.get(cardId);
    if (card === undefined || held.has(cardId) || skip.has(cardId)) continue;
    held.add(cardId);
    restored.push({ card, drops, forgot });
  }
  return restored.length === 0 ? pool : [...pool, ...restored];
}

/**
 * A revenge round's plan is the LAST run's replay plan, but the pool can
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
