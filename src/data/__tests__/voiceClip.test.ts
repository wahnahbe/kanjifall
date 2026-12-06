import { describe, expect, it } from 'vitest';
import { decodeWav, encodeWav, parseAnalysis, parseSpoken, readAs, shapeClip, type ClipShape } from '../voiceClip';

const RATE = 48000;
const SHAPE: ClipShape = { silenceRatio: 0.02, padMs: 10, fadeMs: 5, loudness: 0.2, loudnessMs: 200, peak: 0.8 };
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
  it('cuts the silence around the word, down to the pad', () => {
    const shaped = shapeClip({ sampleRate: RATE, samples: tone(250, 400, 300) }, SHAPE);
    const ms = (shaped.samples.length / RATE) * 1000;
    expect(ms).toBeGreaterThan(400 + 2 * SHAPE.padMs - 3);
    expect(ms).toBeLessThan(400 + 2 * SHAPE.padMs + 3);
  });

  it('levels every clip to the same loudness, quiet or loud', () => {
    const quiet = shapeClip({ sampleRate: RATE, samples: tone(50, 300, 50, 0.05) }, SHAPE);
    const loud = shapeClip({ sampleRate: RATE, samples: tone(50, 300, 50, 0.9) }, SHAPE);
    expect(loudnessOf(quiet.samples)).toBeCloseTo(SHAPE.loudness, 2);
    expect(loudnessOf(loud.samples)).toBeCloseTo(SHAPE.loudness, 2);
    expect(peakOf(quiet.samples)).toBeCloseTo(TONE_PEAK, 2);
  });

  it('a clip shorter than the loudness window is measured over what there is', () => {
    const short = shapeClip({ sampleRate: RATE, samples: tone(50, 80, 50, 0.5) }, { ...SHAPE, padMs: 0, fadeMs: 0 });
    expect(peakOf(short.samples)).toBeCloseTo(TONE_PEAK, 1);
  });

  it('a clip that would have to break the peak to be that loud stays quieter', () => {
    // A quiet tone with one sharp sample in it, 18 times its level.
    const samples = tone(50, 300, 50, 0.05);
    samples[RATE * 0.2] = 0.9;
    const spiked = shapeClip({ sampleRate: RATE, samples }, SHAPE);
    expect(peakOf(spiked.samples)).toBeCloseTo(SHAPE.peak, 3);
    expect(loudnessOf(spiked.samples)).toBeLessThan(SHAPE.loudness / 3);
  });

  it('starts and ends at zero and rises over the fade', () => {
    const { samples } = shapeClip({ sampleRate: RATE, samples: tone(0, 300, 0) }, SHAPE);
    expect(Math.abs(samples[0])).toBe(0);
    expect(Math.abs(samples[samples.length - 1])).toBe(0);
    const fade = Math.round((SHAPE.fadeMs / 1000) * RATE);
    // Half-way through the fade the tone is at about half its level.
    const early = peakOf(samples.subarray(0, Math.floor(fade / 2)));
    expect(early).toBeLessThan(TONE_PEAK * 0.55);
    expect(peakOf(samples.subarray(fade * 2, fade * 6))).toBeGreaterThan(TONE_PEAK * 0.95);
  });

  it('does not pad past what the engine gave it', () => {
    const shaped = shapeClip({ sampleRate: RATE, samples: tone(2, 100, 2) }, SHAPE);
    expect(shaped.samples.length).toBe(Math.round(0.104 * RATE));
  });

  it('keeps what the engine calls the word, where that is quieter than the threshold', () => {
    // 300 ms of silence, a word from 300 to 700 whose first and last 60 ms
    // are a soft sound at 1% of the peak, then silence.
    const samples = tone(360, 280, 360);
    for (let i = RATE * 0.3; i < RATE * 0.36; i += 1) samples[i] = 0.0025;
    for (let i = RATE * 0.64; i < RATE * 0.7; i += 1) samples[i] = 0.0025;
    const byLoudness = shapeClip({ sampleRate: RATE, samples }, SHAPE);
    expect(msOf(byLoudness)).toBeCloseTo(280 + 2 * SHAPE.padMs, 0);
    const whole = shapeClip({ sampleRate: RATE, samples }, SHAPE, { fromMs: 300, toMs: 700 });
    expect(msOf(whole)).toBe(400 + 2 * SHAPE.padMs);
  });

  it('keeps what is loud, where the engine says the word is over', () => {
    const samples = tone(300, 400, 300);
    const narrow = shapeClip({ sampleRate: RATE, samples }, SHAPE, { fromMs: 350, toMs: 600 });
    expect(msOf(narrow)).toBeCloseTo(400 + 2 * SHAPE.padMs, 0);
    const past = shapeClip({ sampleRate: RATE, samples }, SHAPE, { fromMs: -50, toMs: 5000 });
    expect(past.samples.length).toBe(samples.length);
  });

  it('a clip with no sound in it comes back empty', () => {
    expect(shapeClip({ sampleRate: RATE, samples: new Float32Array(1000) }, SHAPE).samples).toHaveLength(0);
  });
});

// Traces as Open JTalk 1.11 writes them (captured 2026-12-06).
const TRACE_KYOU = `[Text analysis result]
今日,名詞,副詞可能,*,*,*,*,今日,キョウ,キョー,1/2,C3,-1

[Output label]
0 50000 xx^xx-sil+ky=o/A:xx+xx+xx
`;
const TRACE_AIKAWARAZU = `[Text analysis result]
相変わら,動詞,自立,*,*,五段・ラ行,未然形,相変わる,アイカワラ,アイカワラ,5/5,*,-1
ず,助動詞,*,*,*,特殊・ヌ,連用ニ接続,ぬ,ズ,ズ,1/1,動詞%F4@0,1

[Output label]
`;

describe('parseAnalysis', () => {
  it('reads each word the engine found: surface, part of speech, reading, accent', () => {
    expect(parseAnalysis(TRACE_KYOU)).toEqual([{ surface: '今日', partOfSpeech: '名詞', reading: 'キョウ', accent: '1/2' }]);
    expect(parseAnalysis(TRACE_AIKAWARAZU).map((w) => `${w.surface}:${w.reading}:${w.accent}`)).toEqual(['相変わら:アイカワラ:5/5', 'ず:ズ:1/1']);
  });

  it('a word the dictionary does not know reads as it is written', () => {
    expect(parseAnalysis('[Text analysis result]\nモゲラ,名詞,一般,*,*,*,*\n\n[Output label]\n')[0].reading).toBe('モゲラ');
    expect(parseAnalysis('[Text analysis result]\nモゲラ,名詞,一般,*,*,*,*,*,*,*,*\n')[0].reading).toBe('モゲラ');
  });

  it('refuses a trace with no analysis in it', () => {
    expect(() => parseAnalysis('[Output label]\n')).toThrow('no text analysis');
  });
});

describe('readAs', () => {
  it('is true when the engine read the text as the card does, across its words', () => {
    expect(readAs(parseAnalysis(TRACE_KYOU), 'きょう')).toBe(true);
    expect(readAs(parseAnalysis(TRACE_AIKAWARAZU), 'あいかわらず')).toBe(true);
  });

  it('is false for another reading of the same kanji', () => {
    expect(readAs(parseAnalysis(TRACE_KYOU), 'こんにち')).toBe(false);
  });

  it('treats katakana and hiragana as the same reading, long marks included', () => {
    const terebi = [{ surface: 'テレビ', partOfSpeech: '名詞', reading: 'テレビ', accent: '1/3' }];
    expect(readAs(terebi, 'テレビ')).toBe(true);
    expect(readAs(terebi, 'てれび')).toBe(true);
    const ko = [{ surface: 'コーヒー', partOfSpeech: '名詞', reading: 'コーヒー', accent: '3/4' }];
    expect(readAs(ko, 'コーヒー')).toBe(true);
    expect(readAs(ko, 'コオヒイ')).toBe(false);
  });
});

const TRACE_HASHI = `[Text analysis result]
はし,名詞,一般,*,*,*,*,はし,ハシ,ハシ,1/2,C3,-1

[Output label]
0 3100000 xx^xx-sil+h=a/A:xx+xx+xx/B:xx-xx_xx
3100000 3950000 xx^sil-h+a=sh/A:0+1+2/B:xx-xx_xx
3950000 4550000 sil^h-a+sh=i/A:0+1+2/B:xx-xx_xx
4550000 5550000 h^a-sh+i=sil/A:1+2+1/B:xx-xx_xx
5550000 6650000 a^sh-i+sil=xx/A:1+2+1/B:xx-xx_xx
6650000 11900000 sh^i-sil+xx=xx/A:xx+xx+xx/B:xx-xx_xx

[Global parameter]
`;

describe('parseSpoken', () => {
  it('finds the word between the silences the engine put around it', () => {
    expect(parseSpoken(TRACE_HASHI)).toEqual({ fromMs: 310, toMs: 665 });
  });

  it('a pause inside the text is part of what was spoken', () => {
    const trace = '[Output label]\n0 100000 xx^xx-sil+a=pau/A:\n100000 300000 xx^sil-a+pau=i/A:\n300000 400000 sil^a-pau+i=sil/A:\n400000 900000 a^pau-i+sil=xx/A:\n900000 1500000 pau^i-sil+xx=xx/A:\n';
    expect(parseSpoken(trace)).toEqual({ fromMs: 10, toMs: 90 });
  });

  it('refuses a trace with no labels, or with nothing spoken in them', () => {
    expect(() => parseSpoken('[Text analysis result]\n')).toThrow('no output labels');
    expect(() => parseSpoken('[Output label]\n0 3100000 xx^xx-sil+xx=xx/A:\n')).toThrow('no spoken sound');
  });
});
