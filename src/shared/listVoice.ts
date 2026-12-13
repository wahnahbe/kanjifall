/**
 * A voice for the words of imported lists. Pure rules, shared by the server
 * (which tells the game what each list card says), the game (which turns
 * that into a URL) and scripts/build-voice.ts (which makes what is missing).
 *
 * An imported line the bundled data knows is a JLPT card already, and is
 * said like any other. What is left are the custom cards, and a custom card
 * is said in one of two ways:
 *
 * - by a JLPT card's clip, when that clip is the same word said (`borrowedClip`);
 * - by a clip the player rendered on this machine, named by the card's own
 *   id and kept with the player's data, never in public/voice.
 *
 * Nothing here imports anything: the build script is checked under Node's
 * own module rules and the server under the bundler's.
 */

/** Where the server answers for the clips the player rendered. Under /api,
 *  so Vite's dev proxy and `npm start` both reach it with no rule of their
 *  own. */
export const USER_VOICE_ROUTE = '/api/voice';

/** A custom card's id as server/listImport.ts makes it. It is the only kind
 *  of name a rendered clip may have, which is what keeps a request for one
 *  inside its folder. */
const CUSTOM_CARD_ID = /^custom-[0-9a-f]{12}$/;

export function isCustomCardId(id: string): boolean {
  return CUSTOM_CARD_ID.test(id);
}

/** What of a card decides how it is said. A clip says `kana[0]`. */
export interface SpokenWord {
  id: string;
  kanji: string | null;
  kana: readonly string[];
}

/** The JLPT cards, by the reading their clip says. */
export type ClipIndex = ReadonlyMap<string, readonly SpokenWord[]>;

export function buildClipIndex(jlpt: readonly SpokenWord[]): ClipIndex {
  const index = new Map<string, SpokenWord[]>();
  for (const card of jlpt) {
    const said = index.get(card.kana[0]);
    if (said) said.push(card);
    else index.set(card.kana[0], [card]);
  }
  return index;
}

/**
 * The JLPT card whose clip is this word said, or null.
 *
 * Written with kanji: the JLPT card with the same kanji and the same first
 * reading. The import resolves such a line to the JLPT card itself, so this
 * is for a custom card made before the bundled data knew the word.
 *
 * Written in kana only (きれい where the data has 綺麗): the one JLPT card
 * whose clip says exactly that reading. When several do (はし is 橋 and 箸,
 * and they differ in pitch) there is no telling which was meant, and the
 * word is left for the engine. The match is on the kana as written: カギ
 * does not borrow 鍵's かぎ.
 */
export function borrowedClip(word: Pick<SpokenWord, 'kanji' | 'kana'>, index: ClipIndex): string | null {
  const said = index.get(word.kana[0]) ?? [];
  if (word.kanji !== null) return said.find((card) => card.kanji === word.kanji)?.id ?? null;
  return said.length === 1 ? said[0].id : null;
}

/** The id of the clip that says a custom card: a JLPT card's, its own, or
 *  undefined when it is silent. A borrowed clip comes first, so a clip
 *  rendered before the word could borrow one is simply no longer used. */
export function voiceOf(word: SpokenWord, index: ClipIndex, clips: ReadonlySet<string>): string | undefined {
  return borrowedClip(word, index) ?? (clips.has(word.id) ? word.id : undefined);
}

export interface ListVoicePlan<T> {
  /** Said by a JLPT card's clip: nothing to make. */
  borrowed: { id: string; from: string }[];
  /** Already rendered. */
  have: T[];
  /** To be rendered. */
  missing: T[];
  /** Rendered clips no list needs any more: the card is in no list (lists
   *  are deleted, cards never are), or it borrows a clip now. */
  orphans: string[];
}

/**
 * What a build has to do for the custom cards that are in a list. `clips`
 * are the ids already rendered. With `remake`, every clip is made again:
 * the ones on disk were made with other settings than the build's.
 */
export function planListVoice<T extends SpokenWord>(
  listed: readonly T[], index: ClipIndex, clips: ReadonlySet<string>, remake = false,
): ListVoicePlan<T> {
  const plan: ListVoicePlan<T> = { borrowed: [], have: [], missing: [], orphans: [] };
  const needed = new Set<string>();
  const seen = new Set<string>();
  for (const word of listed) {
    if (seen.has(word.id)) continue; // a card may be in several lists
    seen.add(word.id);
    const from = borrowedClip(word, index);
    if (from !== null) {
      plan.borrowed.push({ id: word.id, from });
      continue;
    }
    needed.add(word.id);
    if (clips.has(word.id) && !remake) plan.have.push(word);
    else plan.missing.push(word);
  }
  plan.orphans = [...clips].filter((id) => !needed.has(id)).sort();
  return plan;
}
