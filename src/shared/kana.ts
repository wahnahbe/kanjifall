/**
 * The kana, as cards (kana phase 0 design §2). One hand-written table that
 * the game, the server's seed and scripts/build-voice.ts all read: 104
 * hiragana and 116 katakana, a gojūon row to a tier.
 *
 * A card's id is `kana-h-` or `kana-k-` and the spelling that types it in
 * this game: Hepburn wherever Hepburn types it, otherwise the spelling the
 * input buffer turns into that kana (§2.3). So ids are unique, and typing an
 * id's suffix produces its card's kana (the tests hold every card to that).
 *
 * A sound is what a clip says (§4.1): か and カ are both `ka`, and kana that
 * sound alike share one (ぢ is `ji`, づ is `zu`, を is `o`).
 *
 * Nothing here is imported at run time but a type: the build script is
 * checked under Node's own module rules and the server under the bundler's.
 */
import type { Card } from '../engine/types.ts';

/** Written to `cards.list_version` by the seed. A later table that drops an
 *  id gets a new version, and the seed purges the old rows. */
export const KANA_LIST_VERSION = 'kana-v1';

export type KanaScript = 'hiragana' | 'katakana';

/** R17's speed bar: a kana clear counts as fast under this much time on the
 *  kana (ms_on_word). One number for the server's solid rule (PLAN) and the
 *  client's placement count (kana phase 3 design §2.2). */
export const KANA_SPEED_BAR_MS = 1_500;

/** [hiragana or null for katakana-only, katakana, typed, sound?, gloss?].
 *  `sound` and `gloss` default to `typed`. */
type Entry = readonly [string | null, string, string, string?, string?];

/** Tier by tier, in teaching order (§2.4). */
const TIERS: readonly (readonly Entry[])[] = [
  /* 1 */ [['あ', 'ア', 'a'], ['い', 'イ', 'i'], ['う', 'ウ', 'u'], ['え', 'エ', 'e'], ['お', 'オ', 'o']],
  /* 2 */ [['か', 'カ', 'ka'], ['き', 'キ', 'ki'], ['く', 'ク', 'ku'], ['け', 'ケ', 'ke'], ['こ', 'コ', 'ko']],
  /* 3 */ [['さ', 'サ', 'sa'], ['し', 'シ', 'shi'], ['す', 'ス', 'su'], ['せ', 'セ', 'se'], ['そ', 'ソ', 'so']],
  /* 4 */ [['た', 'タ', 'ta'], ['ち', 'チ', 'chi'], ['つ', 'ツ', 'tsu'], ['て', 'テ', 'te'], ['と', 'ト', 'to']],
  /* 5 */ [['な', 'ナ', 'na'], ['に', 'ニ', 'ni'], ['ぬ', 'ヌ', 'nu'], ['ね', 'ネ', 'ne'], ['の', 'ノ', 'no']],
  /* 6 */ [['は', 'ハ', 'ha'], ['ひ', 'ヒ', 'hi'], ['ふ', 'フ', 'fu'], ['へ', 'ヘ', 'he'], ['ほ', 'ホ', 'ho']],
  /* 7 */ [['ま', 'マ', 'ma'], ['み', 'ミ', 'mi'], ['む', 'ム', 'mu'], ['め', 'メ', 'me'], ['も', 'モ', 'mo']],
  /* 8 */ [['や', 'ヤ', 'ya'], ['ゆ', 'ユ', 'yu'], ['よ', 'ヨ', 'yo']],
  /* 9 */ [['ら', 'ラ', 'ra'], ['り', 'リ', 'ri'], ['る', 'ル', 'ru'], ['れ', 'レ', 're'], ['ろ', 'ロ', 'ro']],
  /* 10 */ [['わ', 'ワ', 'wa'], ['を', 'ヲ', 'wo', 'o'], ['ん', 'ン', 'n']],
  /* 11 */ [['が', 'ガ', 'ga'], ['ぎ', 'ギ', 'gi'], ['ぐ', 'グ', 'gu'], ['げ', 'ゲ', 'ge'], ['ご', 'ゴ', 'go']],
  /* 12 */ [['ざ', 'ザ', 'za'], ['じ', 'ジ', 'ji'], ['ず', 'ズ', 'zu'], ['ぜ', 'ゼ', 'ze'], ['ぞ', 'ゾ', 'zo']],
  /* 13 */ [['だ', 'ダ', 'da'], ['ぢ', 'ヂ', 'di', 'ji', 'ji'], ['づ', 'ヅ', 'du', 'zu', 'zu'], ['で', 'デ', 'de'], ['ど', 'ド', 'do']],
  /* 14 */ [['ば', 'バ', 'ba'], ['び', 'ビ', 'bi'], ['ぶ', 'ブ', 'bu'], ['べ', 'ベ', 'be'], ['ぼ', 'ボ', 'bo']],
  /* 15 */ [['ぱ', 'パ', 'pa'], ['ぴ', 'ピ', 'pi'], ['ぷ', 'プ', 'pu'], ['ぺ', 'ペ', 'pe'], ['ぽ', 'ポ', 'po']],
  /* 16 */ [
    ['きゃ', 'キャ', 'kya'], ['きゅ', 'キュ', 'kyu'], ['きょ', 'キョ', 'kyo'],
    ['しゃ', 'シャ', 'sha'], ['しゅ', 'シュ', 'shu'], ['しょ', 'ショ', 'sho'],
  ],
  /* 17 */ [
    ['ちゃ', 'チャ', 'cha'], ['ちゅ', 'チュ', 'chu'], ['ちょ', 'チョ', 'cho'],
    ['にゃ', 'ニャ', 'nya'], ['にゅ', 'ニュ', 'nyu'], ['にょ', 'ニョ', 'nyo'],
  ],
  /* 18 */ [
    ['ひゃ', 'ヒャ', 'hya'], ['ひゅ', 'ヒュ', 'hyu'], ['ひょ', 'ヒョ', 'hyo'],
    ['みゃ', 'ミャ', 'mya'], ['みゅ', 'ミュ', 'myu'], ['みょ', 'ミョ', 'myo'],
  ],
  /* 19 */ [
    ['りゃ', 'リャ', 'rya'], ['りゅ', 'リュ', 'ryu'], ['りょ', 'リョ', 'ryo'],
    ['ぎゃ', 'ギャ', 'gya'], ['ぎゅ', 'ギュ', 'gyu'], ['ぎょ', 'ギョ', 'gyo'],
  ],
  /* 20 */ [
    ['じゃ', 'ジャ', 'ja'], ['じゅ', 'ジュ', 'ju'], ['じょ', 'ジョ', 'jo'],
    ['びゃ', 'ビャ', 'bya'], ['びゅ', 'ビュ', 'byu'], ['びょ', 'ビョ', 'byo'],
  ],
  /* 21 */ [['ぴゃ', 'ピャ', 'pya'], ['ぴゅ', 'ピュ', 'pyu'], ['ぴょ', 'ピョ', 'pyo']],
  // Katakana only: the extended kana JLPT loanwords use, with their rows
  // completed (§2.4). Their Hepburn types a different kana (ti is ち, di is
  // ぢ, wo is を), so the gloss says what to type (§2.3, decided 2026-12-12).
  /* 22 */ [[null, 'ファ', 'fa'], [null, 'フィ', 'fi'], [null, 'フェ', 'fe'], [null, 'フォ', 'fo']],
  /* 23 */ [
    [null, 'ティ', 'thi', 'ti', 'ti (type thi)'], [null, 'ディ', 'dhi', 'di', 'di (type dhi)'],
    [null, 'シェ', 'she'], [null, 'ジェ', 'je'], [null, 'チェ', 'che'],
  ],
  /* 24 */ [[null, 'ウィ', 'wi'], [null, 'ウェ', 'we'], [null, 'ウォ', 'who', 'wo', 'wo (type who)']],
];

const ID_PREFIX: Record<KanaScript, string> = { hiragana: 'kana-h-', katakana: 'kana-k-' };

const soundById = new Map<string, string>();

function build(script: KanaScript): Card[] {
  const cards: Card[] = [];
  TIERS.forEach((tier, index) => {
    for (const [hiragana, katakana, typed, sound = typed, gloss = typed] of tier) {
      const written = script === 'hiragana' ? hiragana : katakana;
      if (written === null) continue;
      const id = `${ID_PREFIX[script]}${typed}`;
      soundById.set(id, sound);
      cards.push({
        id, kanji: null, kana: [written], gloss, pos: 'kana', jlpt: null, tier: index + 1, source: 'kana',
      });
    }
  });
  return cards;
}

export const KANA_CARDS: Readonly<Record<KanaScript, readonly Card[]>> = {
  hiragana: build('hiragana'),
  katakana: build('katakana'),
};

/** Every kana card, hiragana first. */
export const ALL_KANA_CARDS: readonly Card[] = [...KANA_CARDS.hiragana, ...KANA_CARDS.katakana];

/** The sound a kana card says (`ka`, `ji`, `ti`), or null for any other card. */
export function kanaSound(card: Pick<Card, 'id'>): string | null {
  return soundById.get(card.id) ?? null;
}

/** The name of the clip that says a sound: `kana-ka`, served as
 *  `/voice/kana-ka.opus`. Shared by both scripts (§4.1). */
export function kanaClipName(sound: string): string {
  return `kana-${sound}`;
}

/** Every distinct sound, in table order: one clip each (§4.1). */
export function kanaSounds(): string[] {
  return [...new Set(ALL_KANA_CARDS.map((card) => kanaSound(card)!))];
}

/** Every kana's glyph, both scripts: か, きゃ, ティ. */
const GLYPHS: ReadonlySet<string> = new Set(ALL_KANA_CARDS.map((card) => card.kana[0]));
const GLYPH_BY_ID: ReadonlyMap<string, string> = new Map(ALL_KANA_CARDS.map((card) => [card.id, card.kana[0]]));

/** The glyph of a kana card by its id, or undefined for any other id. */
export function kanaGlyph(id: string): string | undefined {
  return GLYPH_BY_ID.get(id);
}

/**
 * A reading split into the kana it is made of, as the table names them
 * (kana phase 1 design §6.2): a kana and a following small ゃ, ゅ, ょ (or, in
 * katakana, a small ァ–ォ) are one unit when the table has them together, so
 * きょう is きょ and う. っ, ッ and ー are not kana of their own and are
 * skipped, as is anything the table does not hold (ゔ, punctuation, kanji).
 */
export function kanaUnits(reading: string): string[] {
  const chars = [...reading];
  const units: string[] = [];
  for (let i = 0; i < chars.length; i++) {
    const pair = i + 1 < chars.length ? chars[i] + chars[i + 1] : '';
    if (pair !== '' && GLYPHS.has(pair)) {
      units.push(pair);
      i += 1;
    } else if (GLYPHS.has(chars[i])) {
      units.push(chars[i]);
    }
  }
  return units;
}

/** True when every character of `reading` is in one of its kanaUnits, or is
 *  っ, ッ or ー: a reading made only of kana the table teaches. A reading
 *  with ゔ, a lone small kana or anything else is not (kana phase 2 design
 *  §3.1: a kana word falls only once its every kana has been met). */
export function isTaughtKana(reading: string): boolean {
  const chars = [...reading];
  if (chars.length === 0) return false;
  for (let i = 0; i < chars.length; i++) {
    const pair = i + 1 < chars.length ? chars[i] + chars[i + 1] : '';
    if (pair !== '' && GLYPHS.has(pair)) i += 1;
    else if (!GLYPHS.has(chars[i]) && !'っッー'.includes(chars[i])) return false;
  }
  return true;
}

/** An example for a kana's ceremony, shown in kana (kana phase 1 design §5). */
export interface KanaExample {
  kana: string;
  romaji: string;
  gloss: string;
}

/** Kana no JLPT word of their script contains, with an example written for
 *  them. を is only ever a particle (phase 1 design §5.1); ヌ is in no JLPT
 *  loanword (phase 2 design §2). ヲ has none: no loanword is written with it. */
export const KANA_FIXED_EXAMPLES: Readonly<Record<string, KanaExample>> = {
  を: { kana: 'ほんを よむ', romaji: 'hon o yomu', gloss: 'read a book' },
  ヌ: { kana: 'カヌー', romaji: 'kanuu', gloss: 'canoe' },
};

/** A reading written in hiragana alone, or katakana alone (a long-vowel mark
 *  allowed in either). */
const HIRAGANA_ONLY = /^[ぁ-ゖー]+$/;
const KATAKANA_ONLY = /^[ァ-ヺー]+$/;

/** The script a reading is written in alone, or null for a reading that
 *  mixes them or holds anything else. */
export function readingScript(reading: string): KanaScript | null {
  if (HIRAGANA_ONLY.test(reading)) return 'hiragana';
  if (KATAKANA_ONLY.test(reading)) return 'katakana';
  return null;
}

/** The script of a kana card, by its id. */
export function kanaScriptOf(id: string): KanaScript | null {
  if (id.startsWith('kana-h-')) return 'hiragana';
  if (id.startsWith('kana-k-')) return 'katakana';
  return null;
}
