import type { Card } from '../engine/types';

/**
 * Kana that are easy to mix up, drilled in the same wave (kana PRD R9, kana
 * phase 3 design §4). Data, not code: a group added here is drilled. A kana
 * may be in more than one group (さ is in two). A test checks every glyph is
 * a kana card.
 */
export const KANA_LOOKALIKE_GROUPS: readonly (readonly string[])[] = [
  ['シ', 'ツ'], ['ソ', 'ン'], ['ノ', 'メ'], ['ク', 'ケ', 'タ'], ['ウ', 'ワ', 'フ'],
  ['ぬ', 'め'], ['ね', 'れ', 'わ'], ['る', 'ろ'], ['さ', 'ち'], ['き', 'さ'], ['は', 'ほ'],
  // Across the scripts (kana PRD R18, kana phase 5 design §3.3). A pool holds
  // one script, so these pair only in Both scripts.
  ['へ', 'ヘ'], ['り', 'リ'], ['か', 'カ'], ['き', 'キ'], ['せ', 'セ'], ['も', 'モ'], ['や', 'ヤ'],
];

/** The chance a drawn kana pulls a met look-alike into its wave (§4.2). */
export const LOOKALIKE_ODDS = 0.5;

/**
 * Each kana card's look-alikes, by card id, among `cards` (the engine's
 * pool). Cards that are not kana, or not in any group, have no entry.
 */
export function lookalikePartners(cards: readonly Card[]): Map<string, string[]> {
  const idByGlyph = new Map<string, string>();
  for (const card of cards) if (card.source === 'kana') idByGlyph.set(card.kana[0], card.id);
  const partners = new Map<string, string[]>();
  for (const group of KANA_LOOKALIKE_GROUPS) {
    const ids = group.map((glyph) => idByGlyph.get(glyph)).filter((id): id is string => id !== undefined);
    for (const id of ids) {
      const list = partners.get(id) ?? [];
      for (const other of ids) if (other !== id && !list.includes(other)) list.push(other);
      if (list.length > 0) partners.set(id, list);
    }
  }
  return partners;
}
