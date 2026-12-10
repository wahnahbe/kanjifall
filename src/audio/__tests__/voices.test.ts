import { describe, expect, it } from 'vitest';
import { isComboStep } from '../../render/inkFlipbook';
import {
  ceremonyChimeVoice, comboPitch, gameOverVoice, HEART_BACK_AT_MS, heartBackVoice, isCrossCut, killVoice, lapseVoice,
  missVoice, NOTE_PEAK, relitVoice, tierFanfareVoice, voiceDurationMs, voicePeakSum, waveBeatVoice, waveClearVoice,
  wrongSubmitVoice,
  type Voice,
} from '../voices';

const IN_RUN: Record<string, Voice> = {
  kill: killVoice(3), 'kill, cross-cut': killVoice(5), relit: relitVoice(3), 'relit, cross-cut': relitVoice(10),
  miss: missVoice(), lapse: lapseVoice(), wrongSubmit: wrongSubmitVoice(), waveBeat: waveBeatVoice(),
  waveClear: waveClearVoice(), heartBack: heartBackVoice(), gameOver: gameOverVoice(), ceremonyChime: ceremonyChimeVoice(),
};
const ALL: Record<string, Voice> = { ...IN_RUN, tierFanfare: tierFanfareVoice() };

describe('voice arithmetic', () => {
  it('a voice lasts until its last layer ends', () => {
    expect(voiceDurationMs({ notes: [{ type: 'sine', freq: 440, startMs: 20, durMs: 100 }], noise: [] })).toBe(120);
    expect(voiceDurationMs({
      notes: [{ type: 'sine', freq: 440, startMs: 0, durMs: 100 }],
      noise: [{ filter: 'lowpass', freq: 200, startMs: 90, durMs: 60, peak: 0.1 }],
    })).toBe(150);
    expect(voiceDurationMs({ notes: [], noise: [] })).toBe(0);
  });

  it('the peak sum counts only layers that sound together', () => {
    const a = { type: 'sine' as const, freq: 440, startMs: 0, durMs: 100, peak: 0.3 };
    const b = { type: 'sine' as const, freq: 440, startMs: 100, durMs: 100, peak: 0.4 };
    expect(voicePeakSum({ notes: [a, b], noise: [] })).toBeCloseTo(0.4, 6); // one after the other
    expect(voicePeakSum({ notes: [a, { ...b, startMs: 50 }], noise: [] })).toBeCloseTo(0.7, 6);
    expect(voicePeakSum({ notes: [{ type: 'sine', freq: 440, startMs: 0, durMs: 10 }], noise: [] })).toBeCloseTo(NOTE_PEAK, 6);
  });
});

describe('every voice (ink-sound spec §3)', () => {
  it.each(Object.entries(IN_RUN))('%s is at most 700 ms', (_name, voice) => {
    expect(voiceDurationMs(voice)).toBeLessThanOrEqual(700);
  });

  it('the tier fanfare is the one longer voice, as it was', () => {
    expect(voiceDurationMs(tierFanfareVoice())).toBe(840);
  });

  it.each(Object.entries(ALL))('%s cannot clip the master on its own', (_name, voice) => {
    expect(voicePeakSum(voice)).toBeLessThan(1);
  });

  it.each(Object.entries(ALL))('%s is made of sane layers', (_name, voice) => {
    for (const layer of [...voice.notes, ...voice.noise]) {
      expect(layer.freq).toBeGreaterThan(0);
      expect(layer.durMs).toBeGreaterThan(0);
      expect(layer.startMs).toBeGreaterThanOrEqual(0);
      expect(layer.endFreq ?? 1).toBeGreaterThan(0);
      expect(layer.peak ?? NOTE_PEAK).toBeGreaterThan(0);
      expect(layer.peak ?? NOTE_PEAK).toBeLessThan(1);
      expect(layer.attackMs ?? 0).toBeLessThan(layer.durMs);
    }
    for (const layer of voice.noise) {
      if (layer.gate === undefined) continue;
      expect(layer.gate.length).toBeGreaterThan(0);
      expect(layer.gate.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(layer.durMs);
      for (const slice of layer.gate) expect(slice).toBeGreaterThan(0);
    }
  });
});

describe('the kill (R13)', () => {
  it('keeps the blip: a triangle at the combo pitch, from the first sample, and nothing else pitched', () => {
    for (const combo of [0, 1, 4, 5, 12, 30]) {
      expect(killVoice(combo).notes).toEqual([{ type: 'triangle', freq: comboPitch(combo), startMs: 0, durMs: 90 }]);
    }
  });

  it('lays a swish under it: a band of noise that climbs, starting with the blip', () => {
    const [swish] = killVoice(1).noise;
    expect(swish.filter).toBe('bandpass');
    expect(swish.endFreq!).toBeGreaterThan(swish.freq);
    expect(swish.startMs).toBe(0);
    expect(swish.gate).toBeUndefined();
  });

  it('and a tear: high noise, gated, short, inside the swish', () => {
    const [swish, tear] = killVoice(1).noise;
    expect(tear.filter).toBe('highpass');
    expect(tear.gate!.length).toBeGreaterThanOrEqual(3);
    expect(tear.durMs).toBeLessThan(60);
    expect(tear.startMs).toBeGreaterThan(swish.startMs);
    expect(tear.startMs + tear.durMs).toBeLessThanOrEqual(swish.startMs + swish.durMs);
  });

  it('the blip is the loudest thing in it at every combo, so the ramp stays audible', () => {
    for (const combo of [0, 3, 5, 10, 12]) {
      const voice = killVoice(combo);
      const blip = voice.notes[0].peak ?? NOTE_PEAK;
      // A layer's peak is its gain. Noise leaves its filter well under full
      // scale (a swish at about a quarter of it), so a gain under the blip's
      // is a level far under it: the rendered margins are in the QA checklist.
      for (const layer of voice.noise) expect(layer.peak).toBeLessThan(blip);
    }
  });

  it('an ordinary kill is two noise layers; a fifth combo step adds the second stroke', () => {
    for (const combo of [0, 1, 4, 6, 9, 11]) expect(killVoice(combo).noise).toHaveLength(2);
    for (const combo of [5, 10, 15, 100]) expect(killVoice(combo).noise).toHaveLength(3);
  });

  it('the second stroke is the first one mirrored: it falls, starts after it, and is 0.8 of it', () => {
    const [swish, , back] = killVoice(5).noise;
    expect(back.filter).toBe('bandpass');
    expect(back.endFreq!).toBeLessThan(back.freq);
    expect(back.startMs).toBeGreaterThan(swish.startMs);
    expect(back.startMs).toBeLessThan(swish.startMs + swish.durMs); // heard as one gesture, not an echo
    expect(back.durMs).toBe(swish.durMs);
    expect(back.peak / swish.peak).toBeCloseTo(0.8, 6);
  });

  it('agrees with the renderer about which kills are cross-cuts', () => {
    for (let combo = -2; combo <= 200; combo += 1) expect(isCrossCut(combo)).toBe(isComboStep(combo));
  });
});

describe('the relit kill', () => {
  it('keeps its four notes: the tick, two tones rising, then the blip at 200 ms', () => {
    expect(relitVoice(4).notes).toEqual([
      { type: 'sine', freq: 1600, startMs: 0, durMs: 20, peak: 0.14 },
      { type: 'sine', freq: 330, endFreq: 660, startMs: 20, durMs: 160, peak: 0.16 },
      { type: 'sine', freq: 495, endFreq: 990, startMs: 60, durMs: 180, peak: 0.12 },
      { type: 'triangle', freq: comboPitch(4), startMs: 200, durMs: 90 },
    ]);
  });

  it('its stroke rises further and for longer than a slash', () => {
    const [rise] = relitVoice(1).noise;
    const [swish] = killVoice(1).noise;
    expect(rise.filter).toBe('bandpass');
    expect(rise.endFreq! / rise.freq).toBeGreaterThan(swish.endFreq! / swish.freq);
    expect(rise.durMs).toBeGreaterThan(swish.durMs);
    expect(rise.startMs + rise.durMs).toBeLessThanOrEqual(220); // done as the kill lands
  });

  it('tears after the kill lands, and on a fifth step the crossing slash is heard with the blip', () => {
    const plain = relitVoice(4).noise;
    const cross = relitVoice(5).noise;
    expect(plain).toHaveLength(2);
    expect(plain[1].gate).toBeDefined();
    expect(plain[1].startMs).toBeGreaterThanOrEqual(200);
    expect(cross).toHaveLength(3);
    expect(cross[2].startMs).toBe(200);
    expect(cross[2].endFreq!).toBeLessThan(cross[2].freq);
  });
});

describe('the miss', () => {
  it('keeps the thunk as its first note', () => {
    expect(missVoice().notes[0]).toEqual({ type: 'sawtooth', freq: 160, endFreq: 70, startMs: 0, durMs: 320, peak: 0.3 });
  });

  it('puts a low impact under it: a sine in the bottom octave and noise under a low-pass', () => {
    const voice = missVoice();
    const sub = voice.notes[1];
    expect(sub.type).toBe('sine');
    expect(sub.freq).toBeLessThan(100);
    expect(sub.endFreq!).toBeLessThan(sub.freq);
    const low = voice.noise.find((layer) => layer.filter === 'lowpass')!;
    expect(low.freq).toBeLessThanOrEqual(500);
    expect(low.endFreq!).toBeLessThan(low.freq);
    expect(low.startMs).toBe(0);
  });

  it('adds nothing that outlasts the thunk', () => {
    const voice = missVoice();
    expect(voiceDurationMs(voice)).toBe(320);
  });

  it('nothing in it climbs: every layer falls', () => {
    for (const layer of [...missVoice().notes, ...missVoice().noise]) expect(layer.endFreq!).toBeLessThan(layer.freq);
  });
});

describe('the lapse', () => {
  it('is Power-down exactly as it was, with no noise in it', () => {
    expect(lapseVoice()).toEqual({
      notes: [
        { type: 'sine', freq: 1800, startMs: 0, durMs: 25, peak: 0.18 },
        { type: 'triangle', freq: 196, endFreq: 38, startMs: 20, durMs: 680, peak: 0.26 },
        { type: 'sawtooth', freq: 98, endFreq: 22, startMs: 20, durMs: 680, peak: 0.1 },
      ],
      noise: [],
    });
  });
});

describe('the wrong answer', () => {
  it('keeps the double blip and adds one dry scratch under the first, quieter than either', () => {
    const voice = wrongSubmitVoice();
    expect(voice.notes).toEqual([
      { type: 'square', freq: 220, startMs: 0, durMs: 60, peak: 0.12 },
      { type: 'square', freq: 196, startMs: 90, durMs: 60, peak: 0.12 },
    ]);
    expect(voice.noise).toHaveLength(1);
    const [scratch] = voice.noise;
    expect(scratch.filter).toBe('highpass');
    expect(scratch.startMs).toBe(0);
    expect(scratch.startMs + scratch.durMs).toBeLessThanOrEqual(90); // over before the second blip
    expect(scratch.peak).toBeLessThan(0.12 / 2);
  });

  it('is quieter than a miss', () => {
    expect(voicePeakSum(wrongSubmitVoice())).toBeLessThan(voicePeakSum(missVoice()) / 2);
  });
});

describe('the wave beat', () => {
  it('is one rising gesture: every note glides up, and they all sound together', () => {
    const voice = waveBeatVoice();
    for (const note of voice.notes) expect(note.endFreq!).toBeGreaterThan(note.freq);
    const first = voice.notes[0];
    for (const note of voice.notes) expect(note.startMs).toBeLessThan(first.startMs + first.durMs);
    expect(voice.noise).toHaveLength(1);
    expect(voice.noise[0].endFreq!).toBeGreaterThan(voice.noise[0].freq);
  });

  it('swells in: nothing in it has the 10 ms attack of a blip', () => {
    for (const layer of [...waveBeatVoice().notes, ...waveBeatVoice().noise]) expect(layer.attackMs!).toBeGreaterThanOrEqual(100);
  });

  it('is not the wave-clear arpeggio: that one steps through fixed notes and has no noise', () => {
    const clear = waveClearVoice();
    expect(clear.noise).toEqual([]);
    for (const note of clear.notes) expect(note.endFreq).toBeUndefined();
    expect(clear.notes.map((n) => n.startMs)).toEqual([0, 110, 220]); // one after another
    expect(waveBeatVoice().notes.every((n) => n.type === 'sine')).toBe(true);
    expect(clear.notes.every((n) => n.type === 'triangle')).toBe(true);
  });

  it('fits inside the light sweep it goes with (700 ms)', () => {
    expect(voiceDurationMs(waveBeatVoice())).toBeLessThanOrEqual(700);
  });
});

describe('the heart coming back', () => {
  const [low, high] = heartBackVoice().notes;
  const [relitLow, relitHigh] = relitVoice(1).notes.slice(1, 3);

  it('is two soft tones and nothing else: no noise, no tick, no blip', () => {
    const voice = heartBackVoice();
    expect(voice.notes).toHaveLength(2);
    expect(voice.noise).toEqual([]);
    for (const note of voice.notes) expect(note.type).toBe('sine');
  });

  it('is the relit voice\'s gesture: each tone rises an octave, a fifth apart, the second 40 ms behind', () => {
    expect(low.endFreq! / low.freq).toBeCloseTo(relitLow.endFreq! / relitLow.freq, 3);
    expect(high.endFreq! / high.freq).toBeCloseTo(relitHigh.endFreq! / relitHigh.freq, 3);
    expect(high.freq / low.freq).toBeCloseTo(relitHigh.freq / relitLow.freq, 2);
    expect(high.startMs - low.startMs).toBe(relitHigh.startMs - relitLow.startMs);
    expect([low.durMs, high.durMs]).toEqual([relitLow.durMs, relitHigh.durMs]);
  });

  it('waits for the wave-clear voice it is triggered with: it comes in on the beat after its third note', () => {
    const starts = waveClearVoice().notes.map((n) => n.startMs);
    const beat = starts[1] - starts[0];
    expect(HEART_BACK_AT_MS).toBe(starts[2] + beat);
    for (const note of heartBackVoice().notes) expect(note.startMs).toBeGreaterThanOrEqual(HEART_BACK_AT_MS);
    expect(low.startMs).toBe(HEART_BACK_AT_MS);
  });

  it('climbs out of the arpeggio\'s own chord: it starts on its first and last notes', () => {
    const chord = waveClearVoice().notes.map((n) => n.freq);
    expect(low.freq).toBe(chord[0]);
    expect(high.freq).toBe(chord[2]);
  });

  it('is quiet beside it: each tone under half a wave-clear note and under its relit counterpart', () => {
    const clearPeak = waveClearVoice().notes[0].peak ?? NOTE_PEAK;
    expect(low.peak!).toBeLessThan(clearPeak / 2);
    expect(high.peak!).toBeLessThan(low.peak!);
    expect(low.peak!).toBeLessThan(relitLow.peak!);
    expect(high.peak!).toBeLessThan(relitHigh.peak!);
    expect(voicePeakSum(heartBackVoice())).toBeLessThan(voicePeakSum(waveClearVoice()));
  });

  it('played over the wave-clear voice, the two cannot clip and are over within 700 ms', () => {
    const both: Voice = { notes: [...waveClearVoice().notes, ...heartBackVoice().notes], noise: [] };
    expect(voicePeakSum(both)).toBeLessThan(0.5);
    expect(voiceDurationMs(both)).toBeLessThanOrEqual(700);
  });
});

describe('the voices this pass did not touch', () => {
  it('have no noise in them', () => {
    for (const voice of [waveClearVoice(), gameOverVoice(), ceremonyChimeVoice(), tierFanfareVoice()]) expect(voice.noise).toEqual([]);
  });
});
