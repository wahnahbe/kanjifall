import { describe, expect, it } from 'vitest';
import type { AirborneWord, Card, EnginePlan, GameEvent } from '../engine/types';
import {
  owedInMode, restoreRevengePool, unlockForRevenge, updateRevengePool, type RevengePoolEntry,
} from '../revengePool';

const card = (id: string): Card => ({
  id, kanji: '字', kana: ['かな'], gloss: 'g', pos: 'n', jlpt: 5, source: 'jlpt',
});

const word = (c: Card): AirborneWord => ({
  instanceId: 1, card: c, lane: 0, x: 0.5, y: 1, speed: 0.1, spawnedAt: 0, firstKeyAt: null,
  backspaceCount: 0, hintShown: false, wasTargeted: false, light: 'plain', comeback: false,
});

const missed = (c: Card): GameEvent => ({ type: 'wordMissed', word: word(c), lapse: false, light: 'plain' });
/** The miss of a word that fell lit: the player had it (lapse spec §5.3). */
const lapsed = (c: Card): GameEvent => ({ type: 'wordMissed', word: word(c), lapse: true, light: 'lit' });
/** The comeback dropped again: the word fell dark, so this miss is no lapse. */
const droppedAgain = (c: Card): GameEvent => ({ type: 'wordMissed', word: word(c), lapse: false, light: 'dark' });
const killed = (c: Card): GameEvent =>
  ({ type: 'wordKilled', word: word(c), msToKill: 500, msOnWord: 500, points: 100, speedBonus: 0, combo: 1, relit: false });

const ids = (pool: readonly RevengePoolEntry[]) => pool.map((e) => e.card.id);

describe('updateRevengePool', () => {
  it('a miss adds the card at the front with one drop, newest first', () => {
    const a = card('a');
    const b = card('b');
    const pool = updateRevengePool(updateRevengePool([], missed(a), 'reading'), missed(b), 'reading');
    expect(pool).toEqual([{ card: b, mode: 'reading', drops: 1, forgot: false }, { card: a, mode: 'reading', drops: 1, forgot: false }]);
  });

  it('missing a card already owed moves it to the front and counts the drop', () => {
    const a = card('a');
    const b = card('b');
    const pool = updateRevengePool([{ card: b, mode: 'reading', drops: 1, forgot: false }, { card: a, mode: 'reading', drops: 1, forgot: false }], missed(a), 'reading');
    expect(pool).toEqual([{ card: a, mode: 'reading', drops: 2, forgot: false }, { card: b, mode: 'reading', drops: 1, forgot: false }]);
  });

  it('a kill settles the card completely, however many times it fell', () => {
    const a = card('a');
    const b = card('b');
    const pool = updateRevengePool([{ card: b, mode: 'reading', drops: 1, forgot: false }, { card: a, mode: 'reading', drops: 3, forgot: false }], killed(a), 'reading');
    expect(ids(pool)).toEqual(['b']);
  });

  it('a lapse marks the word forgot; a lesson is not marked', () => {
    const a = card('a');
    const b = card('b');
    const pool = updateRevengePool(updateRevengePool([], missed(a), 'reading'), lapsed(b), 'reading');
    expect(pool).toEqual([{ card: b, mode: 'reading', drops: 1, forgot: true }, { card: a, mode: 'reading', drops: 1, forgot: false }]);
  });

  it('forgot outlives the comeback dropped again, which is not itself a lapse', () => {
    const a = card('a');
    const pool = updateRevengePool(updateRevengePool([], lapsed(a), 'reading'), droppedAgain(a), 'reading');
    expect(pool).toEqual([{ card: a, mode: 'reading', drops: 2, forgot: true }]);
  });

  it('a lesson that later lapses becomes forgot', () => {
    const a = card('a');
    const pool = updateRevengePool(updateRevengePool([], missed(a), 'reading'), lapsed(a), 'reading');
    expect(pool).toEqual([{ card: a, mode: 'reading', drops: 2, forgot: true }]);
  });

  it('a kill clears forgot with the debt: the next plain miss starts unmarked', () => {
    const a = card('a');
    const settled = updateRevengePool(updateRevengePool([], lapsed(a), 'reading'), killed(a), 'reading');
    expect(settled).toEqual([]);
    expect(updateRevengePool(settled, missed(a), 'reading')).toEqual([{ card: a, mode: 'reading', drops: 1, forgot: false }]);
  });

  it('a kill of a card not owed, and every other event, return the same pool', () => {
    const pool: readonly RevengePoolEntry[] = [{ card: card('a'), mode: 'reading', drops: 1, forgot: false }];
    expect(updateRevengePool(pool, killed(card('zzz')), 'reading')).toBe(pool);
    expect(updateRevengePool(pool, { type: 'waveCleared', wave: 1 }, 'reading')).toBe(pool);
    expect(updateRevengePool(pool, { type: 'gameOver', score: 0, wave: 1, ownedIds: [] }, 'reading')).toBe(pool);
  });
});

/** A debt belongs to a mode, as it does on the server (server/owed.ts). */
describe('updateRevengePool: one debt per mode', () => {
  const a = card('a');
  const b = card('b');

  it('a drop in reading is owed in reading only: recall has nothing to show or replay', () => {
    const pool = updateRevengePool([], missed(a), 'reading');
    expect(pool).toEqual([{ card: a, mode: 'reading', drops: 1, forgot: false }]);
    expect(ids(owedInMode(pool, 'reading'))).toEqual(['a']);
    expect(owedInMode(pool, 'recall')).toEqual([]);
  });

  it('a kill in recall does not settle a reading debt; a kill in reading does', () => {
    const pool = updateRevengePool([], missed(a), 'reading');
    expect(updateRevengePool(pool, killed(a), 'recall')).toBe(pool);
    expect(updateRevengePool(pool, killed(a), 'reading')).toEqual([]);
  });

  it('the same card can be owed in both modes at once, each with its own drops and forgot', () => {
    let pool = updateRevengePool([], lapsed(a), 'reading');
    pool = updateRevengePool(pool, missed(a), 'recall');
    pool = updateRevengePool(pool, missed(a), 'recall');
    expect(pool).toEqual([
      { card: a, mode: 'recall', drops: 2, forgot: false },
      { card: a, mode: 'reading', drops: 1, forgot: true },
    ]);
    // Settling one leaves the other exactly as it was.
    expect(updateRevengePool(pool, killed(a), 'recall')).toEqual([{ card: a, mode: 'reading', drops: 1, forgot: true }]);
    expect(updateRevengePool(pool, killed(a), 'reading')).toEqual([{ card: a, mode: 'recall', drops: 2, forgot: false }]);
  });

  it('a drop moves only its own mode\'s entry to the front; the other mode\'s keeps its place', () => {
    let pool = updateRevengePool([], missed(a), 'reading');
    pool = updateRevengePool(pool, missed(a), 'recall');
    pool = updateRevengePool(pool, missed(b), 'recall');
    pool = updateRevengePool(pool, missed(a), 'reading');
    expect(pool).toEqual([
      { card: a, mode: 'reading', drops: 2, forgot: false },
      { card: b, mode: 'recall', drops: 1, forgot: false },
      { card: a, mode: 'recall', drops: 1, forgot: false },
    ]);
  });

  it('owedInMode keeps the pool\'s order, newest drop first, within the mode', () => {
    let pool = updateRevengePool([], missed(a), 'recall');
    pool = updateRevengePool(pool, missed(a), 'reading');
    pool = updateRevengePool(pool, missed(b), 'recall');
    expect(ids(owedInMode(pool, 'recall'))).toEqual(['b', 'a']);
    expect(ids(owedInMode(pool, 'reading'))).toEqual(['a']);
  });
});

describe('restoreRevengePool', () => {
  const a = card('a');
  const b = card('b');
  const c = card('c');
  const cards = [a, b, c];
  const owed = (cardId: string, drops = 1, forgot = false) => ({ cardId, drops, forgot, lastDroppedAt: 0 });
  const none: ReadonlySet<string> = new Set();

  it('an empty pool takes the owed words in the server\'s order, with their drops and forgot', () => {
    expect(restoreRevengePool([], [owed('b', 3, true), owed('a')], cards, none, 'reading')).toEqual([
      { card: b, mode: 'reading', drops: 3, forgot: true },
      { card: a, mode: 'reading', drops: 1, forgot: false },
    ]);
  });

  it('what the page already holds wins and stays in front; the restored follow', () => {
    const pool: readonly RevengePoolEntry[] = [{ card: b, mode: 'reading', drops: 1, forgot: false }];
    expect(restoreRevengePool(pool, [owed('c'), owed('b', 5, true), owed('a', 2)], cards, none, 'reading')).toEqual([
      { card: b, mode: 'reading', drops: 1, forgot: false },
      { card: c, mode: 'reading', drops: 1, forgot: false },
      { card: a, mode: 'reading', drops: 2, forgot: false },
    ]);
  });

  it('an id that is not in this pool\'s cards is skipped', () => {
    expect(ids(restoreRevengePool([], [owed('elsewhere'), owed('a')], cards, none, 'reading'))).toEqual(['a']);
  });

  it('an id in the skip set is not restored', () => {
    expect(ids(restoreRevengePool([], [owed('a'), owed('b'), owed('c')], cards, new Set(['a', 'c']), 'reading'))).toEqual(['b']);
  });

  it('an id the server names twice is restored once', () => {
    expect(ids(restoreRevengePool([], [owed('a'), owed('a', 4)], cards, none, 'reading'))).toEqual(['a']);
  });

  it('with nothing to add, the same pool comes back', () => {
    const pool: readonly RevengePoolEntry[] = [{ card: a, mode: 'reading', drops: 1, forgot: false }];
    expect(restoreRevengePool(pool, [], cards, none, 'reading')).toBe(pool);
    expect(restoreRevengePool(pool, [owed('a', 9), owed('elsewhere'), owed('b')], cards, new Set(['b']), 'reading')).toBe(pool);
  });

  it('restoring twice changes nothing the second time', () => {
    const once = restoreRevengePool([], [owed('b'), owed('a')], cards, none, 'reading');
    expect(restoreRevengePool(once, [owed('b'), owed('a')], cards, none, 'reading')).toBe(once);
  });
});

describe('restoreRevengePool: per mode', () => {
  const a = card('a');
  const b = card('b');
  const cards = [a, b];
  const owed = (cardId: string, drops = 1, forgot = false) => ({ cardId, drops, forgot, lastDroppedAt: 0 });
  const none: ReadonlySet<string> = new Set();

  it('the restored words become entries of the mode asked for', () => {
    expect(restoreRevengePool([], [owed('a', 2, true)], cards, none, 'recall')).toEqual([
      { card: a, mode: 'recall', drops: 2, forgot: true },
    ]);
  });

  it('a card the page holds in the other mode is still restored in this one, and that entry is untouched', () => {
    const pool: readonly RevengePoolEntry[] = [{ card: a, mode: 'reading', drops: 1, forgot: false }];
    expect(restoreRevengePool(pool, [owed('a', 4, true), owed('b')], cards, none, 'recall')).toEqual([
      { card: a, mode: 'reading', drops: 1, forgot: false },
      { card: a, mode: 'recall', drops: 4, forgot: true },
      { card: b, mode: 'recall', drops: 1, forgot: false },
    ]);
  });

  it('a card the page holds in this mode wins over the server, whatever the other mode holds', () => {
    const pool: readonly RevengePoolEntry[] = [
      { card: a, mode: 'recall', drops: 1, forgot: false },
      { card: b, mode: 'reading', drops: 1, forgot: false },
    ];
    expect(restoreRevengePool(pool, [owed('a', 9, true)], cards, none, 'recall')).toBe(pool);
  });

  it('restoring each mode in turn gives each its own list', () => {
    const reading = restoreRevengePool([], [owed('a')], cards, none, 'reading');
    const both = restoreRevengePool(reading, [owed('b'), owed('a', 3)], cards, none, 'recall');
    expect(ids(owedInMode(both, 'reading'))).toEqual(['a']);
    expect(owedInMode(both, 'recall')).toEqual([
      { card: b, mode: 'recall', drops: 1, forgot: false },
      { card: a, mode: 'recall', drops: 3, forgot: false },
    ]);
  });
});

describe('unlockForRevenge', () => {
  const plan: EnginePlan = {
    newCardIds: ['parked'],
    seenCards: [{ id: 'seen', weight: 0.3, owned: true }],
    runBudget: 0,
    perWaveNewCap: 0,
  };

  it('adds a pool card from an earlier run to the seen list so it can spawn', () => {
    const out = unlockForRevenge(plan, [card('seen'), card('earlier')], new Set(['earlier']));
    expect(out.seenCards).toEqual([
      { id: 'seen', weight: 0.3, owned: true },
      { id: 'earlier', weight: 1, owned: true },
    ]);
    expect(out.newCardIds).toEqual(['parked']);
  });

  it('leaves a never-introduced (parked) card out of revenge', () => {
    const out = unlockForRevenge(plan, [card('parked')], new Set());
    expect(out.seenCards).toEqual(plan.seenCards);
  });

  it('does not duplicate a card the plan already lists as seen', () => {
    const out = unlockForRevenge(plan, [card('seen')], new Set());
    expect(out.seenCards).toEqual(plan.seenCards);
  });
});
