/**
 * Turning a synthesized word into a clip (PRD R20, ink-voice spec §3). Pure
 * text and sample arithmetic, used by scripts/build-voice.ts and by nothing
 * in the game: reading what the speech engine says it will say, and shaping
 * the WAV it wrote into something trimmed and levelled, ready to be encoded.
 */

/** One mora of a VOICEVOX audio query: the parts read here. Lengths are in
 *  seconds; a mora with no consonant has none. */
export interface Mora {
  text: string;
  consonant_length: number | null;
  vowel_length: number;
}

/** One accent phrase: its morae, and where the pitch falls. `accent` counts
 *  morae from 1; a phrase that never falls is given its last mora, so said
 *  alone it cannot be told from one that falls after its last. */
export interface AccentPhrase {
  moras: Mora[];
  accent: number;
  pause_mora: Mora | null;
}

/** What the engine will say and how, before it says it. Sent back to it to
 *  be synthesized, so everything it carried is kept. */
export interface AudioQuery {
  accent_phrases: AccentPhrase[];
  speedScale: number;
  /** Silence before the first sound and after the last, in seconds. */
  prePhonemeLength: number;
  postPhonemeLength: number;
  outputSamplingRate: number;
  outputStereo: boolean;
  [key: string]: unknown;
}

const VOWEL_ROWS: Record<string, string> = {
  ア: 'アカサタナハマヤラワガザダバパァャヮ',
  イ: 'イキシチニヒミリギジヂビピィ',
  ウ: 'ウクスツヌフムユルグズヅブプゥュヴ',
  エ: 'エケセテネヘメレゲゼデベペェ',
  オ: 'オコソトノホモヨロヲゴゾドボポォョ',
};
const VOWEL_OF = new Map(Object.entries(VOWEL_ROWS).flatMap(([vowel, kana]) => [...kana].map((k) => [k, vowel] as const)));

/** A reading as it is said, in katakana. The engine reports sounds, not
 *  spelling: がっこう is ガッコオ, せんせい is センセエ, コーヒー is コオヒイ.
 *  Folding both sides the same way makes the two comparable, at the cost of
 *  not telling おう from おお, which sound the same. */
export function soundsOf(kana: string): string {
  const out: string[] = [];
  for (const written of kana) {
    const code = written.codePointAt(0)!;
    const k = code >= 0x3041 && code <= 0x3096 ? String.fromCodePoint(code + 0x60) : written;
    const before = VOWEL_OF.get(out[out.length - 1] ?? '');
    if (k === 'ー' && before !== undefined) out.push(before);
    else if (k === 'ウ' && before === 'オ') out.push('オ');
    else if (k === 'イ' && before === 'エ') out.push('エ');
    else if (k === 'ヲ') out.push('オ');
    else if (k === 'ヅ') out.push('ズ');
    else if (k === 'ヂ') out.push('ジ');
    else out.push(k);
  }
  return out.join('');
}

/** The morae of a query, as one string. */
export function moraeOf(query: Pick<AudioQuery, 'accent_phrases'>): string {
  return query.accent_phrases.map((phrase) => phrase.moras.map((mora) => mora.text).join('')).join('');
}

/** Will the engine say the text the way the card reads it? A final は said
 *  as ワ is the card's reading too: では, または, こんにちは end in the particle. */
export function saidAs(query: Pick<AudioQuery, 'accent_phrases'>, kana: string): boolean {
  const said = soundsOf(moraeOf(query));
  if (said === soundsOf(kana)) return true;
  return kana.endsWith('は') && said === `${soundsOf(kana.slice(0, -1))}ワ`;
}

/** The pitch accent of each phrase, as accent/morae. */
export function accentOf(query: Pick<AudioQuery, 'accent_phrases'>): string {
  return query.accent_phrases.map((phrase) => `${phrase.accent}/${phrase.moras.length}`).join(' ');
}

/** A stretch of a clip, in ms from its start. */
export interface Span {
  fromMs: number;
  toMs: number;
}

/** Where the engine itself says the word is in what it will write: after the
 *  silence it was asked to lead with, for as long as its sounds add up to. */
export function spokenSpan(query: Pick<AudioQuery, 'accent_phrases' | 'prePhonemeLength' | 'speedScale'>): Span {
  let seconds = 0;
  for (const phrase of query.accent_phrases) {
    for (const mora of phrase.pause_mora === null ? phrase.moras : [...phrase.moras, phrase.pause_mora]) {
      seconds += (mora.consonant_length ?? 0) + mora.vowel_length;
    }
  }
  if (seconds === 0) throw new Error('the query has nothing spoken in it');
  const fromMs = query.prePhonemeLength * 1000;
  return { fromMs, toMs: fromMs + (seconds / query.speedScale) * 1000 };
}

export interface Pcm {
  sampleRate: number;
  samples: Float32Array; // mono, -1..1
}

/** Reads a 16-bit PCM mono WAV, the only kind the speech engine writes. */
export function decodeWav(bytes: Uint8Array): Pcm {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
  let sampleRate = 0;
  let at = 12;
  while (at + 8 <= bytes.byteLength) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === 'fmt ') {
      const format = view.getUint16(body, true);
      const channels = view.getUint16(body + 2, true);
      const bits = view.getUint16(body + 14, true);
      if (format !== 1 || channels !== 1 || bits !== 16) {
        throw new Error(`expected 16-bit PCM mono, got format ${format}, ${channels} channel(s), ${bits} bits`);
      }
      sampleRate = view.getUint32(body + 4, true);
    } else if (id === 'data') {
      if (sampleRate === 0) throw new Error('WAV data before its format');
      const count = Math.floor(Math.min(size, bytes.byteLength - body) / 2);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i += 1) samples[i] = view.getInt16(body + i * 2, true) / 32768;
      return { sampleRate, samples };
    }
    at = body + size + (size % 2);
  }
  throw new Error('WAV has no data');
}

/** Writes 16-bit PCM mono. */
export function encodeWav({ sampleRate, samples }: Pcm): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const tag = (at: number, text: string): void => { for (let i = 0; i < 4; i += 1) bytes[at + i] = text.charCodeAt(i); };
  tag(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); tag(8, 'WAVE');
  tag(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  }
  return bytes;
}

export interface ClipShape {
  /** What the clip keeps of what the engine wrote before the word, in ms,
   *  and the fade in over the start of it. */
  headMs: number;
  headFadeMs: number;
  /** What it keeps after the word, and the fade out over the end of that.
   *  Longer than the head: a word cut 20 ms after its last sound is heard
   *  as cut off. */
  tailMs: number;
  tailFadeMs: number;
  /** How loud every clip is made: the RMS of the word's loudest
   *  `loudnessMs`, 0..1. */
  loudness: number;
  loudnessMs: number;
  /** No sample is louder than this after levelling, 0..1. What would be is
   *  brought down to it by a limiter that begins `limitMs` ahead of the
   *  sample and lets go as long after. */
  peak: number;
  limitMs: number;
}

/** Brings every sample of `samples` to `peak` or under, in place, by turning
 *  the gain down around the samples that are over and nowhere else. The gain
 *  is the least any sample in the next `reach` samples needs, averaged over
 *  the last `reach` of those: so it is already down when the sample arrives,
 *  and never moves by a step. */
function limit(samples: Float32Array, peak: number, reach: number): void {
  const need = new Float32Array(samples.length);
  let over = false;
  for (let i = 0; i < samples.length; i += 1) {
    const level = Math.abs(samples[i]);
    need[i] = level > peak ? peak / level : 1;
    over ||= level > peak;
  }
  if (!over) return;
  const n = Math.max(1, reach);
  const ahead = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    let least = 1;
    for (let j = i; j < Math.min(samples.length, i + n); j += 1) least = Math.min(least, need[j]);
    ahead[i] = least;
  }
  let sum = ahead[0] * n;
  for (let i = 0; i < samples.length; i += 1) {
    sum += ahead[i] - ahead[Math.max(0, i - n)];
    samples[i] *= Math.min(need[i], sum / n);
  }
}

/** Cuts a clip down to the word and a little either side of it, levels every
 *  clip so no word is louder than another, and fades the two ends so a clip
 *  never starts or stops on a step. A clip with no sound in the word comes
 *  back empty.
 *
 *  The word is where the engine says it is (`spoken`), not where the clip is
 *  loud. A neural voice's silence is not silent: it breathes, and a
 *  threshold either cuts a soft start (h, f) or keeps the breath. What is
 *  kept either side of the word is what the engine put there, which after
 *  the word is the voice dying away as a voice does.
 *
 *  Loud is how a word sounds, not how high its highest sample is: clips
 *  levelled to one peak were measured 12 dB apart (phase 5). So a clip is
 *  levelled by the RMS of the word's loudest stretch. This voice's highest
 *  samples are a few at the burst of a k or a t, up to twelve times the
 *  word's RMS: holding the whole clip down for them left a third of the
 *  words quieter than the rest, by up to 7 dB. So only those samples are
 *  brought down. */
export function shapeClip({ sampleRate, samples }: Pcm, spoken: Span, shape: ClipShape): Pcm {
  const at = (ms: number): number => Math.round((ms / 1000) * sampleRate);
  const first = Math.max(0, Math.min(samples.length, at(spoken.fromMs)));
  const end = Math.max(first, Math.min(samples.length, at(spoken.toMs)));
  const from = Math.max(0, first - at(shape.headMs));
  const to = Math.min(samples.length, end + at(shape.tailMs));

  const window = Math.max(1, Math.min(end - first, at(shape.loudnessMs)));
  let energy = 0;
  let most = 0;
  for (let i = first; i < end; i += 1) {
    energy += samples[i] * samples[i];
    if (i - first >= window) energy -= samples[i - window] * samples[i - window];
    if (energy > most) most = energy;
  }
  if (most === 0) return { sampleRate, samples: new Float32Array(0) };
  const gain = shape.loudness / Math.sqrt(most / window);

  const out = new Float32Array(to - from);
  for (let i = 0; i < out.length; i += 1) out[i] = samples[from + i] * gain;
  limit(out, shape.peak, at(shape.limitMs));
  const fadeIn = Math.min(at(shape.headFadeMs), Math.floor(out.length / 2));
  const fadeOut = Math.min(at(shape.tailFadeMs), Math.floor(out.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    const fromEnd = out.length - 1 - i;
    const edge = Math.min(i < fadeIn ? i / fadeIn : 1, fromEnd < fadeOut ? fromEnd / fadeOut : 1);
    out[i] *= edge;
  }
  return { sampleRate, samples: out };
}
