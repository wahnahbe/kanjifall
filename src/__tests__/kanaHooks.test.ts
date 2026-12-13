import { describe, expect, it } from 'vitest';
import { ALL_KANA_CARDS } from '../shared/kana';
import { KANA_HOOKS, kanaHook } from '../shared/kanaHooks';

/** Kana PRD R15, kana phase 5 design §4: a hook for every kana. */
describe('the kana hooks', () => {
  it('give every kana card a hook, and name no card that is not one', () => {
    for (const card of ALL_KANA_CARDS) expect(kanaHook(card.id), card.id).not.toBeNull();
    const ids = new Set(ALL_KANA_CARDS.map((c) => c.id));
    for (const id of Object.keys(KANA_HOOKS)) expect(ids.has(id), id).toBe(true);
    expect(Object.keys(KANA_HOOKS)).toHaveLength(220);
  });

  it('are short: at most 12 words', () => {
    for (const [id, hook] of Object.entries(KANA_HOOKS)) expect(hook.split(/\s+/).length, id).toBeLessThanOrEqual(12);
  });

  it('are each their own line', () => {
    expect(new Set(Object.values(KANA_HOOKS)).size).toBe(220);
  });

  it('have nothing for a word', () => {
    expect(kanaHook('n5-0001')).toBeNull();
  });
});
