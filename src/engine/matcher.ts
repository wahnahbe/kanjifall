import { toHiragana, toKatakana, toRomaji } from 'wanakana';
import type { AirborneWord, Card, KanjiAnswer } from './types';

/**
 * Canonical comparison form for readings. The katakana round-trip makes
 * long-vowel marks (ー) resolve identically whether the source was
 * hiragana, katakana, or an IME buffer (spec §3.5 katakana mitigation).
 */
export function normalizeReading(s: string): string {
  return toHiragana(toKatakana(s.trim()));
}

/**
 * Phonetic canonicalization on top of script normalization: づ/ず and ぢ/じ
 * are pronounced identically, so typing-by-sound must not distinguish them.
 */
function canonical(s: string): string {
  return normalizeReading(s).replace(/づ/g, 'ず').replace(/ぢ/g, 'じ');
}

const HIRAGANA_VOWEL: Record<string, string> = { a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お' };
const NA_ROW_VOWEL: Record<string, string> = { な: 'あ', に: 'い', ぬ: 'う', ね: 'え', の: 'お' };
const NYA_ROW_PLAIN: Record<string, string> = { にゃ: 'や', にゅ: 'ゆ', にょ: 'よ' };

/** The plain vowel kana that extends `prev` under a literal ー expansion. */
function literalVowel(prev: string): string {
  const last = toRomaji(prev).slice(-1).toLowerCase();
  return HIRAGANA_VOWEL[last] ?? '';
}

/**
 * コーヒー typed the natural way ("koohii") arrives as こおひい — the ー
 * replaced by the previous mora's literal vowel. wanakana's default ー
 * expansion instead yields こうひい, so both forms must be accepted.
 */
function expandLongVowelsLiteral(reading: string): string {
  let s = toKatakana(reading.trim());
  let prev = '';
  while (s.includes('ー') && s !== prev) {
    prev = s;
    s = s.replace(/([^ー])ー/, (_, p: string) => p + toKatakana(literalVowel(p)));
  }
  return canonical(s);
}

/**
 * おんな typed the universal IME way ("onna") arrives as おんあ, because
 * wanakana's IME mode always pairs "nn" into ん and leaves the vowel bare.
 * This produces that naive-typing variant of a reading for acceptance.
 */
function geminateNaiveVariant(s: string): string {
  return s
    .replace(/ん(に[ゃゅょ])/g, (_, nya: string) => `ん${NYA_ROW_PLAIN[nya]}`)
    .replace(/ん([なにぬねの])/g, (_, na: string) => `ん${NA_ROW_VOWEL[na]}`);
}

/**
 * Every comparison form a reading is accepted under: the canonical form plus
 * naive-typing variants (literal ー expansion, geminate-n). Exact canonical
 * matches always outrank variant matches — see findExactMatches.
 */
export function readingForms(reading: string): string[] {
  const forms = new Set<string>([canonical(reading)]);
  if (toKatakana(reading.trim()).includes('ー')) {
    forms.add(expandLongVowelsLiteral(reading));
  }
  for (const form of [...forms]) {
    const naive = geminateNaiveVariant(form);
    if (naive !== form) forms.add(naive);
  }
  return [...forms];
}

/**
 * A reading as it sounds, for listening mode, where the spelling is never on
 * screen: an お-row kana's う is a long お and an え-row kana's い a long え
 * (とおり and とうり are said alike, and so are えいが and ええが), and を is
 * お. Each kana is folded by the kana before it as written, so a folded
 * prefix is still a prefix of the folded whole.
 */
export function heardForm(reading: string): string {
  const s = canonical(reading);
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const before = i > 0 ? toRomaji(s[i - 1]).slice(-1) : '';
    if (s[i] === 'う' && before === 'o') out += 'お';
    else if (s[i] === 'い' && before === 'e') out += 'え';
    else if (s[i] === 'を') out += 'お';
    else out += s[i];
  }
  return out;
}

function heardForms(reading: string): string[] {
  return readingForms(reading).map(heardForm);
}

/** Kana-only prefix of a buffer that may end in unconverted romaji. */
function convertedPrefix(kanaBuffer: string): string {
  return kanaBuffer.replace(/[a-z-]+$/i, '');
}

/**
 * Three tiers: words whose canonical reading equals the buffer win outright;
 * naive-typing variants are consulted only when no canonical match exists,
 * so a variant can never steal a kill from the word actually typed
 * (きんえん kills 禁煙, never 近年, when both are airborne). Last come recall
 * mode's same-gloss synonyms (`altKana`): "blue" falls and あおい is typed
 * for the 青 card. They are consulted only when nothing airborne owns the
 * reading, so with both 青 and 青い falling, あお always kills 青.
 *
 * `byEar` is listening mode's: after the tiers above, a word whose reading
 * sounds like the buffer (heardForm) matches too. Last, so a word spelled as
 * typed is never passed over for one that only sounds the same.
 *
 * Known complete collision set (verified by scanning all 4,652 cards): only
 * 親友(しんゆう)/侵入(しんにゅう) and 単位(たんい)/単に(たんに) collide —
 * typing the shorter exact reading kills the exact word; the geminate word
 * stays reachable via explicit nn (しんnにゅう → shinnnyuu, たんnに → tannni).
 */
export function findExactMatches(
  kanaBuffer: string,
  words: readonly AirborneWord[],
  byEar = false,
): AirborneWord[] {
  const target = canonical(kanaBuffer);
  if (target.length === 0) return [];
  const exact = words.filter((w) => w.card.kana.some((r) => canonical(r) === target));
  if (exact.length > 0) return exact;
  const variant = words.filter((w) => w.card.kana.some((r) => readingForms(r).includes(target)));
  if (variant.length > 0) return variant;
  const alt = words.filter((w) => (w.altKana ?? []).some((r) => readingForms(r).includes(target)));
  if (alt.length > 0 || !byEar) return alt;
  const heard = heardForm(target);
  return words.filter((w) => w.card.kana.some((r) => heardForms(r).includes(heard)));
}

export function findPrefixMatches(
  kanaBuffer: string,
  words: readonly AirborneWord[],
  byEar = false,
): AirborneWord[] {
  const prefix = canonical(convertedPrefix(kanaBuffer));
  if (prefix.length === 0) return [];
  const heard = byEar ? heardForm(prefix) : null;
  return words.filter((w) =>
    [...w.card.kana, ...(w.altKana ?? [])].some((r) =>
      readingForms(r).some((form) => form.startsWith(prefix))
      // By ear, a word stays locked while what is typed still sounds like it.
      || (heard !== null && heardForms(r).some((form) => form.startsWith(heard)))),
  );
}

/**
 * Homophone rule (spec §3.1): the word closest to the floor dies.
 * Equal-y ties resolve to the first match in array order (spawn order).
 */
export function selectTarget(matches: readonly AirborneWord[]): AirborneWord | null {
  if (matches.length === 0) return null;
  return matches.reduce((lowest, w) => (w.y > lowest.y ? w : lowest));
}

/** A card as a kanji-mode answer: its readings in comparison form, worked out
 *  once (the engine keeps them per kanji). */
export function kanjiAnswer(card: Card): KanjiAnswer {
  return {
    card,
    exact: card.kana.map(canonical),
    forms: [...new Set(card.kana.flatMap(readingForms))],
  };
}

/**
 * Kanji mode's kill rule. A falling kanji is cleared by the reading of any of
 * its `answers`, and ONE typed word clears ONE kanji:
 *
 * - With several airborne kanji the word could clear (学校 typed while 学 and
 *   校 both fall, or two 学), the one closest to the floor goes, as with
 *   homophones everywhere else (selectTarget). The other stays, and takes an
 *   answer of its own; the same word again is allowed. Clearing both at once
 *   would make one Enter two kills, and score, combo, accuracy and the
 *   recorded attempts all count one answer as one kill.
 * - Exact readings outrank naive-typing variants across the whole field, as
 *   in findExactMatches: a variant never takes the kill from a kanji whose
 *   word was typed exactly.
 * - The answer is the first of that kanji's `answers` the typed reading
 *   matches. They are ordered by the engine (the card the kanji was drawn
 *   from, then the other met cards, then the rest), so of two words with one
 *   reading the player is shown the one they have met.
 */
export function findKanjiKill(
  kanaBuffer: string,
  words: readonly AirborneWord[],
): { word: AirborneWord; answer: Card } | null {
  const target = canonical(kanaBuffer);
  if (target.length === 0) return null;
  for (const tier of ['exact', 'forms'] as const) {
    const hit = (a: KanjiAnswer): boolean => a[tier].includes(target);
    const word = selectTarget(words.filter((w) => (w.answers ?? []).some(hit)));
    if (word !== null) return { word, answer: word.answers!.find(hit)!.card };
  }
  return null;
}

/** Kanji mode's "you are typing toward this" highlight: every airborne kanji
 *  with an answer whose reading starts with what is typed so far. */
export function findKanjiPrefixMatches(
  kanaBuffer: string,
  words: readonly AirborneWord[],
): AirborneWord[] {
  const prefix = canonical(convertedPrefix(kanaBuffer));
  if (prefix.length === 0) return [];
  return words.filter((w) =>
    (w.answers ?? []).some((a) => a.forms.some((form) => form.startsWith(prefix))));
}

/**
 * Does this typed buffer match this one card's reading, with exactly the
 * leniency gameplay allows? Used by the acquisition ceremony, where there is
 * no competition between cards, so the two-tier exact-beats-variant rule in
 * findExactMatches collapses to "any accepted form of this card".
 */
export function matchesReading(kanaBuffer: string, card: Card): boolean {
  const target = canonical(kanaBuffer);
  if (target.length === 0) return false;
  return card.kana.some((reading) => readingForms(reading).includes(target));
}
