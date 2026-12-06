import { toHiragana } from 'wanakana';

/**
 * Turning a synthesized word into a clip (PRD R20, ink-voice spec §3). Pure
 * text and sample arithmetic, used by scripts/build-voice.ts and by nothing
 * in the game: reading what the speech engine says it read, and shaping the
 * WAV it wrote into something trimmed and levelled, ready to be encoded.
 */

/** One word of the engine's own analysis of the text it was given. */
export interface AnalysedWord {
  surface: string;
  partOfSpeech: string;
  /** How the engine read it, in katakana. */
  reading: string;
  /** Where it put the pitch accent, as it writes it: accent/morae. */
  accent: string;
}

/** The "[Text analysis result]" section of an Open JTalk trace: one line per
 *  word, comma-separated, reading in the ninth field and accent in the
 *  eleventh. A word the dictionary does not know has neither; its reading is
 *  then what was written. */
export function parseAnalysis(trace: string): AnalysedWord[] {
  const start = trace.indexOf('[Text analysis result]');
  if (start === -1) throw new Error('trace has no text analysis');
  const end = trace.indexOf('[Output label]', start);
  return trace
    .slice(start, end === -1 ? undefined : end)
    .split('\n')
    .slice(1)
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const fields = line.split(',');
      const reading = fields[8];
      return {
        surface: fields[0],
        partOfSpeech: fields[1] ?? '',
        reading: reading === undefined || reading === '*' ? fields[0] : reading,
        accent: fields[10] ?? '',
      };
    });
}

const fold = (kana: string): string => toHiragana(kana, { convertLongVowelMark: false });

/** Did the engine read the text the way the card does? Katakana and
 *  hiragana are the same reading. */
export function readAs(words: readonly AnalysedWord[], kana: string): boolean {
  return fold(words.map((w) => w.reading).join('')) === fold(kana);
}

/** A stretch of a clip, in ms from its start. */
export interface Span {
  fromMs: number;
  toMs: number;
}

/** Where the engine itself says the word is: the "[Output label]" section of
 *  the trace times every sound, in units of 100 ns, and the silences it puts
 *  around the word are sounds called "sil". */
export function parseSpoken(trace: string): Span {
  const start = trace.indexOf('[Output label]');
  if (start === -1) throw new Error('trace has no output labels');
  const sounds = trace
    .slice(start)
    .split('\n')
    .map((line) => /^(\d+) (\d+) [^-]*-([^+]+)\+/.exec(line))
    .filter((match) => match !== null)
    .map((match) => ({ fromMs: Number(match[1]) / 10_000, toMs: Number(match[2]) / 10_000, silent: match[3] === 'sil' }));
  const spoken = sounds.filter((sound) => !sound.silent);
  if (spoken.length === 0) throw new Error('trace has no spoken sound');
  return { fromMs: spoken[0].fromMs, toMs: spoken[spoken.length - 1].toMs };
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
  /** A sample quieter than this share of the clip's own peak is silence. */
  silenceRatio: number;
  /** Silence left before the first sound and after the last, in ms. */
  padMs: number;
  /** The fade at each end, inside the pad, in ms. */
  fadeMs: number;
  /** How loud every clip is made: the RMS of its loudest `loudnessMs`,
   *  0..1. */
  loudness: number;
  loudnessMs: number;
  /** No sample is louder than this after levelling, 0..1. A clip that would
   *  have to break it to be as loud as the rest stays quieter instead. */
  peak: number;
}

/** Cuts the silence the engine leaves around a word, levels every clip so
 *  no word is louder than another, and fades the two ends so a clip never
 *  starts or stops on a step. A clip with no sound in it comes back empty.
 *
 *  Loud is how a word sounds, not how high its highest sample is: clips
 *  levelled to one peak were measured 12 dB apart (phase 5). So a clip is
 *  levelled by the RMS of its loudest stretch, and its peak only limits it.
 *
 *  Loudness alone finds the word badly: a soft start (h, f) and a vowel
 *  dying away are quieter than the threshold, and would be cut. So `spoken`,
 *  where the engine says the word is, is kept too: the clip runs from
 *  whichever start is earlier to whichever end is later. */
export function shapeClip({ sampleRate, samples }: Pcm, shape: ClipShape, spoken?: Span): Pcm {
  let loudest = 0;
  for (const s of samples) loudest = Math.max(loudest, Math.abs(s));
  if (loudest === 0) return { sampleRate, samples: new Float32Array(0) };
  const floor = loudest * shape.silenceRatio;
  let first = 0;
  while (Math.abs(samples[first]) <= floor) first += 1;
  let last = samples.length - 1;
  while (Math.abs(samples[last]) <= floor) last -= 1;
  if (spoken !== undefined) {
    first = Math.min(first, Math.max(0, Math.round((spoken.fromMs / 1000) * sampleRate)));
    last = Math.max(last, Math.min(samples.length, Math.round((spoken.toMs / 1000) * sampleRate)) - 1);
  }
  const pad = Math.round((shape.padMs / 1000) * sampleRate);
  const from = Math.max(0, first - pad);
  const to = Math.min(samples.length, last + 1 + pad);
  const out = new Float32Array(to - from);
  const window = Math.max(1, Math.min(last + 1 - first, Math.round((shape.loudnessMs / 1000) * sampleRate)));
  let energy = 0;
  let most = 0;
  for (let i = first; i <= last; i += 1) {
    energy += samples[i] * samples[i];
    if (i - first >= window) energy -= samples[i - window] * samples[i - window];
    if (energy > most) most = energy;
  }
  const gain = Math.min(shape.loudness / Math.sqrt(most / window), shape.peak / loudest);
  const fade = Math.min(Math.round((shape.fadeMs / 1000) * sampleRate), Math.floor(out.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    const edge = Math.min(i, out.length - 1 - i);
    out[i] = samples[from + i] * gain * (edge < fade ? edge / fade : 1);
  }
  return { sampleRate, samples: out };
}
