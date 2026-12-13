import { describe, expect, it } from 'vitest';
import { ALL_KANA_CARDS, KANA_CARDS, kanaSound } from '../../shared/kana';
import { InputBuffer } from '../InputBuffer';
import { findExactMatches, selectTarget } from '../matcher';
import type { AirborneWord, Card } from '../types';

/**
 * Kana phase 0 design §3 and §7: every way of typing a kana reaches it, by
 * the matcher as it stands, with listening's by-ear tier (`byEar = true`),
 * which kana mode will pass in phase 1.
 */

const airborne = (id: number, card: Card, y = 0.5): AirborneWord => ({
  instanceId: id, card, lane: 0, x: 0.5, y, speed: 0.1,
  spawnedAt: 0, firstKeyAt: null, backspaceCount: 0, hintShown: false, wasTargeted: false,
  light: 'plain', comeback: false,
});

/** The buffer a spelling leaves, committed as Enter would. */
function typed(romaji: string): string {
  const buffer = new InputBuffer();
  for (const ch of romaji) buffer.pushKey(ch);
  return buffer.commitKana();
}

const suffix = (card: Card) => card.id.replace(/^kana-[hk]-/, '');

/** Kunrei spellings, where they differ from the id's Hepburn. */
const KUNREI: Record<string, string> = {
  shi: 'si', chi: 'ti', tsu: 'tu', fu: 'hu', ji: 'zi',
  sha: 'sya', shu: 'syu', sho: 'syo', cha: 'tya', chu: 'tyu', cho: 'tyo', ja: 'zya', ju: 'zyu', jo: 'zyo',
};

/** By sound: the Hepburn of a kana that sounds like another (§2.3). */
const BY_SOUND: Record<string, string> = { di: 'ji', du: 'zu', wo: 'o' };

function spellings(card: Card): string[] {
  const s = suffix(card);
  return [s, KUNREI[s], BY_SOUND[s]].filter((x): x is string => x !== undefined);
}

const byId = (id: string) => ALL_KANA_CARDS.find((c) => c.id === id)!;

describe('typing a kana (kana phase 0 design §3)', () => {
  for (const card of ALL_KANA_CARDS) {
    it(`${card.kana[0]} (${card.id}) is cleared by ${spellings(card).join(', ')}`, () => {
      for (const spelling of spellings(card)) {
        const hits = findExactMatches(typed(spelling), [airborne(1, card)], true);
        expect(hits.map((w) => w.card.id), spelling).toEqual([card.id]);
      }
    });
  }

  for (const script of ['hiragana', 'katakana'] as const) {
    it(`no spelling of a ${script} kana clears a kana of another sound, with the whole script falling`, () => {
      const field = KANA_CARDS[script].map((c, i) => airborne(i, c));
      for (const card of KANA_CARDS[script]) {
        for (const spelling of spellings(card)) {
          const hits = findExactMatches(typed(spelling), field, true);
          // A by-sound spelling may be taken by the kana it spells exactly
          // (o is お's before it is を's); its own spellings always reach it.
          if (spelling === BY_SOUND[suffix(card)]) expect(hits.length, `${card.id} by ${spelling}`).toBeGreaterThan(0);
          else expect(hits.map((w) => w.card.id), `${card.id} by ${spelling}`).toContain(card.id);
          for (const hit of hits) expect(kanaSound(hit.card), `${card.id} by ${spelling} hit ${hit.card.id}`).toBe(kanaSound(card));
        }
      }
    });
  }

  it('with お and を both falling, o clears お and wo clears を: the exact spelling wins', () => {
    const field = [airborne(1, byId('kana-h-o')), airborne(2, byId('kana-h-wo'))];
    expect(findExactMatches(typed('o'), field, true).map((w) => w.card.id)).toEqual(['kana-h-o']);
    expect(findExactMatches(typed('wo'), field, true).map((w) => w.card.id)).toEqual(['kana-h-wo']);
  });

  it('with ず and づ both falling, either spelling may clear either, and the lower one goes (§3.3)', () => {
    const zu = airborne(1, byId('kana-h-zu'), 0.3);
    const du = airborne(2, byId('kana-h-du'), 0.7);
    for (const spelling of ['zu', 'du']) {
      const hits = findExactMatches(typed(spelling), [zu, du], true);
      expect(hits.map((w) => w.card.id).sort()).toEqual(['kana-h-du', 'kana-h-zu']);
      expect(selectTarget(hits)?.card.id).toBe('kana-h-du');
    }
  });

  it('o clears を only by ear: without byEar it does not', () => {
    expect(findExactMatches(typed('o'), [airborne(1, byId('kana-h-wo'))], false)).toEqual([]);
    expect(findExactMatches(typed('o'), [airborne(1, byId('kana-h-wo'))], true)).toHaveLength(1);
  });

  it('ti types チ, not ティ, which is why ティ is glossed with thi (§2.3)', () => {
    const field = [airborne(1, byId('kana-k-chi')), airborne(2, byId('kana-k-thi'))];
    expect(findExactMatches(typed('ti'), field, true).map((w) => w.card.id)).toEqual(['kana-k-chi']);
    expect(findExactMatches(typed('thi'), field, true).map((w) => w.card.id)).toEqual(['kana-k-thi']);
  });
});
