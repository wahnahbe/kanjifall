import { describe, expect, it } from 'vitest';
import { accentOf, decodeWav, encodeWav, moraeOf, saidAs, shapeClip, soundsOf, spokenSpan, type AccentPhrase, type ClipShape } from '../voiceClip';

const RATE = 48000;
const SHAPE: ClipShape = { headMs: 10, headFadeMs: 5, tailMs: 100, tailFadeMs: 50, loudness: 0.2, loudnessMs: 200, peak: 0.8, limitMs: 1 };
/** The peak of a levelled sine: its RMS is its peak over root two. */
const TONE_PEAK = SHAPE.loudness * Math.SQRT2;
/** RMS of the loudest 200 ms of a clip. */
function loudnessOf(samples: Float32Array): number {
  const window = Math.round(RATE * 0.2);
  let energy = 0;
  let most = 0;
  for (let i = 0; i < samples.length; i += 1) {
    energy += samples[i] ** 2;
    if (i >= window) energy -= samples[i - window] ** 2;
    most = Math.max(most, energy);
  }
  return Math.sqrt(most / Math.min(window, samples.length));
}

/** Silence, a 440 Hz tone at `level`, silence. */
function tone(leadMs: number, toneMs: number, tailMs: number, level = 0.25): Float32Array {
  const n = (ms: number) => Math.round((ms / 1000) * RATE);
  const out = new Float32Array(n(leadMs) + n(toneMs) + n(tailMs));
  for (let i = 0; i < n(toneMs); i += 1) out[n(leadMs) + i] = level * Math.sin((2 * Math.PI * 440 * i) / RATE);
  return out;
}
const msOf = (clip: { samples: Float32Array }) => (clip.samples.length / RATE) * 1000;
const peakOf = (samples: Float32Array) => samples.reduce((max, s) => Math.max(max, Math.abs(s)), 0);

describe('decodeWav and encodeWav', () => {
  it('round-trip 16-bit mono samples and the sample rate', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 0.999, -1]);
    const back = decodeWav(encodeWav({ sampleRate: RATE, samples }));
    expect(back.sampleRate).toBe(RATE);
    expect(back.samples).toHaveLength(5);
    back.samples.forEach((s, i) => expect(s).toBeCloseTo(samples[i], 3));
  });

  it('skips chunks it does not know before the data', () => {
    const wav = encodeWav({ sampleRate: 16000, samples: new Float32Array([0.25, -0.25]) });
    // Insert a 6-byte "LIST" chunk between fmt and data.
    const extra = new Uint8Array([0x4c, 0x49, 0x53, 0x54, 6, 0, 0, 0, 1, 2, 3, 4, 5, 6]);
    const withList = new Uint8Array(wav.length + extra.length);
    withList.set(wav.subarray(0, 36));
    withList.set(extra, 36);
    withList.set(wav.subarray(36), 36 + extra.length);
    const back = decodeWav(withList);
    expect(back.sampleRate).toBe(16000);
    expect([...back.samples].map((s) => Math.round(s * 100) / 100)).toEqual([0.25, -0.25]);
  });

  it('refuses what is not 16-bit PCM mono, by name', () => {
    expect(() => decodeWav(new Uint8Array([1, 2, 3]))).toThrow('not a WAV file');
    const stereo = encodeWav({ sampleRate: RATE, samples: new Float32Array(4) });
    new DataView(stereo.buffer).setUint16(22, 2, true);
    expect(() => decodeWav(stereo)).toThrow('2 channel(s)');
  });
});

describe('shapeClip', () => {
  it('keeps the word, the head before it and the tail after it, and no more', () => {
    const shaped = shapeClip({ sampleRate: RATE, samples: tone(250, 400, 300) }, { fromMs: 250, toMs: 650 }, SHAPE);
    expect(msOf(shaped)).toBe(400 + SHAPE.headMs + SHAPE.tailMs);
  });

  it('finds the word where the engine says it is, however quiet its edges', () => {
    // A word from 300 to 700 whose first and last 60 ms are a soft sound at
    // 1% of the peak: a threshold would cut them.
    const samples = tone(360, 280, 360);
    for (let i = RATE * 0.3; i < RATE * 0.36; i += 1) samples[i] = 0.0025;
    for (let i = RATE * 0.64; i < RATE * 0.7; i += 1) samples[i] = 0.0025;
    const shaped = shapeClip({ sampleRate: RATE, samples }, { fromMs: 300, toMs: 700 }, { ...SHAPE, headFadeMs: 0, tailFadeMs: 0 });
    expect(msOf(shaped)).toBe(400 + SHAPE.headMs + SHAPE.tailMs);
    const head = Math.round((SHAPE.headMs / 1000) * RATE);
    expect(Math.abs(shaped.samples[head + 10])).toBeGreaterThan(0);
  });

  it('keeps what the engine put after the word: the tail is its sound, not silence', () => {
    // The tone runs on 80 ms past where the word is said to end.
    const shaped = shapeClip({ sampleRate: RATE, samples: tone(100, 380, 200) }, { fromMs: 100, toMs: 400 }, { ...SHAPE, tailFadeMs: 0 });
    const afterWord = shaped.samples.subarray(Math.round(0.33 * RATE), Math.round(0.37 * RATE));
    expect(peakOf(afterWord)).toBeGreaterThan(TONE_PEAK * 0.95);
  });

  it('levels every clip to the same loudness, quiet or loud', () => {
    const span = { fromMs: 50, toMs: 350 };
    const quiet = shapeClip({ sampleRate: RATE, samples: tone(50, 300, 150, 0.05) }, span, SHAPE);
    const loud = shapeClip({ sampleRate: RATE, samples: tone(50, 300, 150, 0.9) }, span, SHAPE);
    expect(loudnessOf(quiet.samples)).toBeCloseTo(SHAPE.loudness, 2);
    expect(loudnessOf(loud.samples)).toBeCloseTo(SHAPE.loudness, 2);
    expect(peakOf(quiet.samples)).toBeCloseTo(TONE_PEAK, 2);
  });

  it('a word shorter than the loudness window is measured over what there is', () => {
    const short = shapeClip({ sampleRate: RATE, samples: tone(50, 80, 50, 0.5) }, { fromMs: 50, toMs: 130 }, { ...SHAPE, headFadeMs: 0, tailFadeMs: 0 });
    expect(peakOf(short.samples)).toBeCloseTo(TONE_PEAK, 1);
  });

  it('a sharp sample is brought down to the peak, and the word stays as loud as the rest', () => {
    // A quiet tone with one sharp sample in it, 18 times its level.
    const samples = tone(50, 300, 150, 0.05);
    samples[RATE * 0.2] = 0.9;
    const spiked = shapeClip({ sampleRate: RATE, samples }, { fromMs: 50, toMs: 350 }, SHAPE);
    expect(peakOf(spiked.samples)).toBeCloseTo(SHAPE.peak, 3);
    // Held down whole for that one sample, it would be at a third of this.
    expect(loudnessOf(spiked.samples)).toBeGreaterThan(SHAPE.loudness * 0.95);
  });

  it('the limiter touches only what is near the sharp sample, and moves smoothly', () => {
    const samples = tone(50, 300, 150, 0.05);
    samples[RATE * 0.2] = 0.9;
    const span = { fromMs: 50, toMs: 350 };
    const flat = { ...SHAPE, headFadeMs: 0, tailFadeMs: 0 };
    const limited = shapeClip({ sampleRate: RATE, samples }, span, flat).samples;
    const free = shapeClip({ sampleRate: RATE, samples }, span, { ...flat, peak: 100 }).samples;
    const spike = Math.round(RATE * 0.2) - Math.round(RATE * 0.04); // the head is 10 ms; the clip starts at 40 ms
    const reach = Math.round((SHAPE.limitMs / 1000) * RATE);
    let last = 1;
    for (let i = 0; i < limited.length; i += 1) {
      if (Math.abs(free[i]) < 1e-6) continue;
      const gain = limited[i] / free[i];
      if (Math.abs(i - spike) > reach) expect(gain).toBeCloseTo(1, 5);
      // Never a step: the gain moves by at most its whole fall spread over the reach.
      expect(Math.abs(gain - last)).toBeLessThan(1.5 / reach);
      last = gain;
    }
  });

  it('the peak is held in the tail too', () => {
    const samples = tone(50, 300, 150, 0.05);
    samples[Math.round(RATE * 0.38)] = 0.9; // after the word, inside the tail
    const spiked = shapeClip({ sampleRate: RATE, samples }, { fromMs: 50, toMs: 350 }, { ...SHAPE, tailFadeMs: 0 });
    expect(peakOf(spiked.samples)).toBeCloseTo(SHAPE.peak, 3);
  });

  it('starts and ends at zero, rising quickly and falling slowly', () => {
    const { samples } = shapeClip({ sampleRate: RATE, samples: tone(0, 600, 0) }, { fromMs: 100, toMs: 400 }, SHAPE);
    expect(Math.abs(samples[0])).toBe(0);
    expect(Math.abs(samples[samples.length - 1])).toBe(0);
    const fadeIn = Math.round((SHAPE.headFadeMs / 1000) * RATE);
    const fadeOut = Math.round((SHAPE.tailFadeMs / 1000) * RATE);
    // Half-way through each fade the tone is at about half its level.
    expect(peakOf(samples.subarray(0, Math.floor(fadeIn / 2)))).toBeLessThan(TONE_PEAK * 0.55);
    expect(peakOf(samples.subarray(samples.length - Math.floor(fadeOut / 2)))).toBeLessThan(TONE_PEAK * 0.55);
    // Past the fade in, and before the fade out, it is at its level.
    expect(peakOf(samples.subarray(fadeIn * 2, fadeIn * 6))).toBeGreaterThan(TONE_PEAK * 0.95);
    const beforeFadeOut = samples.subarray(samples.length - fadeOut - fadeIn * 4, samples.length - fadeOut);
    expect(peakOf(beforeFadeOut)).toBeGreaterThan(TONE_PEAK * 0.95);
  });

  it('does not run past what the engine gave it', () => {
    const samples = tone(2, 100, 2);
    const shaped = shapeClip({ sampleRate: RATE, samples }, { fromMs: 2, toMs: 102 }, SHAPE);
    expect(shaped.samples.length).toBe(samples.length);
    const past = shapeClip({ sampleRate: RATE, samples }, { fromMs: -50, toMs: 5000 }, SHAPE);
    expect(past.samples.length).toBe(samples.length);
  });

  it('a clip with no sound in the word comes back empty', () => {
    expect(shapeClip({ sampleRate: RATE, samples: new Float32Array(1000) }, { fromMs: 0, toMs: 20 }, SHAPE).samples).toHaveLength(0);
  });
});

// Accent phrases as VOICEVOX Engine 0.26.2 answers them (captured 2026-12-06).
const mora = (text: string, consonant: number | null, vowel: number) => ({ text, consonant_length: consonant, vowel_length: vowel });
const HASHI_BRIDGE: AccentPhrase[] = [{ moras: [mora('ハ', 0.0611, 0.0547), mora('シ', 0.1092, 0.1168)], accent: 2, pause_mora: null }];
const phrases = (...texts: string[]): AccentPhrase[] => texts.map((text) => ({
  moras: [...text].map((t) => mora(t, 0.05, 0.1)), accent: 1, pause_mora: null,
}));

describe('soundsOf', () => {
  it('writes a reading as it is said: long vowels are the vowel again', () => {
    expect(soundsOf('がっこう')).toBe('ガッコオ');
    expect(soundsOf('せんせい')).toBe('センセエ');
    expect(soundsOf('コーヒー')).toBe('コオヒイ');
    expect(soundsOf('おとうさん')).toBe('オトオサン');
  });

  it('leaves an う or an い that is not a long vowel alone', () => {
    expect(soundsOf('かう')).toBe('カウ');
    expect(soundsOf('ゆう')).toBe('ユウ');
    expect(soundsOf('あい')).toBe('アイ');
  });

  it('folds the kana that are spelt two ways and said one', () => {
    expect(soundsOf('を')).toBe('オ');
    expect(soundsOf('つづく')).toBe('ツズク');
    expect(soundsOf('はなぢ')).toBe('ハナジ');
  });

  it('treats katakana and hiragana as the same reading', () => {
    expect(soundsOf('カメラ')).toBe(soundsOf('かめら'));
  });
});

describe('saidAs', () => {
  it('is true when the engine says the text as the card reads it, across its phrases', () => {
    expect(saidAs({ accent_phrases: HASHI_BRIDGE }, 'はし')).toBe(true);
    expect(saidAs({ accent_phrases: phrases('アイカワラ', 'ズ') }, 'あいかわらず')).toBe(true);
    expect(saidAs({ accent_phrases: phrases('ガッコオ') }, 'がっこう')).toBe(true);
  });

  it('is false for another reading of the same kanji', () => {
    // 何時: the card says いつ, the engine says ナンジ.
    expect(saidAs({ accent_phrases: phrases('ナンジ') }, 'いつ')).toBe(false);
  });

  it('takes a final は said as ワ for the reading: the particle', () => {
    expect(saidAs({ accent_phrases: phrases('コンニチワ') }, 'こんにちは')).toBe(true);
    expect(saidAs({ accent_phrases: phrases('デワ') }, 'では')).toBe(true);
  });

  it('does not take ワ for は anywhere else', () => {
    expect(saidAs({ accent_phrases: phrases('ワナ') }, 'はな')).toBe(false);
    expect(saidAs({ accent_phrases: phrases('コンニチワ') }, 'こんにちわん')).toBe(false);
  });
});

describe('moraeOf and accentOf', () => {
  it('give the sounds and where the pitch falls, phrase by phrase', () => {
    expect(moraeOf({ accent_phrases: HASHI_BRIDGE })).toBe('ハシ');
    expect(accentOf({ accent_phrases: HASHI_BRIDGE })).toBe('2/2');
    expect(accentOf({ accent_phrases: phrases('アイカワラ', 'ズ') })).toBe('1/5 1/1');
  });
});

describe('spokenSpan', () => {
  it('starts after the silence asked for and lasts as long as the sounds add up to', () => {
    const span = spokenSpan({ accent_phrases: HASHI_BRIDGE, prePhonemeLength: 0.1, speedScale: 1 });
    expect(span.fromMs).toBe(100);
    expect(span.toMs).toBeCloseTo(100 + 341.8, 1);
  });

  it('counts a pause between phrases as part of what is spoken', () => {
    const two = phrases('ア', 'イ');
    two[0].pause_mora = mora('、', null, 0.3);
    const span = spokenSpan({ accent_phrases: two, prePhonemeLength: 0, speedScale: 1 });
    expect(span.toMs).toBeCloseTo(150 + 300 + 150, 5);
  });

  it('a faster voice is a shorter word', () => {
    const span = spokenSpan({ accent_phrases: HASHI_BRIDGE, prePhonemeLength: 0.1, speedScale: 2 });
    expect(span.toMs).toBeCloseTo(100 + 341.8 / 2, 1);
  });

  it('refuses a query with nothing spoken in it', () => {
    expect(() => spokenSpan({ accent_phrases: [], prePhonemeLength: 0.1, speedScale: 1 })).toThrow(/nothing spoken/);
  });
});
