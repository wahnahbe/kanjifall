/** The SFX recipes (juice-pass spec §4, ink-sound spec §3): what each voice is
 *  made of, as plain data. No assets and no audio API here; sfx.ts turns a
 *  recipe into nodes, and the same recipe can be rendered offline, so what
 *  is tested, what is previewed and what plays are one thing.
 *
 *  A voice is oscillator notes, noise layers, or both. Noise is what the ink
 *  sounds like: a brush across paper is a band of noise sweeping, ink driven
 *  into the floor is noise under a low-pass, and a digital tear is noise
 *  chopped by a gate. Pitch is still the oscillators' job, and the pitched
 *  part of a voice is always its loudest. */

export interface NoteSpec {
  type: OscillatorType;
  freq: number;
  startMs: number;
  durMs: number;
  /** Peak gain. Default NOTE_PEAK. */
  peak?: number;
  /** Glide to this frequency by the end of the note. */
  endFreq?: number;
  /** How long the note takes to reach its peak. Default ATTACK_MS. */
  attackMs?: number;
}

export interface NoiseSpec {
  filter: 'bandpass' | 'lowpass' | 'highpass';
  /** The filter's frequency, Hz. */
  freq: number;
  /** Sweep the filter to this frequency by the end of the layer. */
  endFreq?: number;
  /** The filter's Q. Default NOISE_Q. */
  q?: number;
  startMs: number;
  durMs: number;
  peak: number;
  /** How long the layer takes to reach its peak. Default ATTACK_MS. Ignored
   *  when `gate` is set: a gated layer has no envelope but the gate. */
  attackMs?: number;
  /** A digital tear: the layer is switched hard on and off instead of
   *  shaped. Milliseconds, alternating on and off, starting on. Anything
   *  left of `durMs` after the list is off. */
  gate?: readonly number[];
}

export interface Voice {
  notes: readonly NoteSpec[];
  noise: readonly NoiseSpec[];
}

export const NOTE_PEAK = 0.25;
export const ATTACK_MS = 10;
export const NOISE_Q = 1;

/** Pitch for the kill blip: a semitone per combo step above A4, capped one
 *  octave (juice-pass spec §4.1). */
export function comboPitch(combo: number): number {
  return 440 * 2 ** (Math.min(Math.max(combo, 0), 12) / 12);
}

/** Every fifth combo step, where the kill is a cross-cut (ink-kill spec
 *  §4.2). Restated here, not imported: audio does not depend on the
 *  renderer, and a test holds the two to the same answer. */
export function isCrossCut(combo: number): boolean {
  return combo > 0 && combo % 5 === 0;
}

/** When the last layer of a voice ends, ms. */
export function voiceDurationMs(voice: Voice): number {
  let end = 0;
  for (const layer of [...voice.notes, ...voice.noise]) end = Math.max(end, layer.startMs + layer.durMs);
  return end;
}

/** The most gain a voice can reach if every layer sounding at one moment
 *  peaked together: the largest sum of peaks over layers that overlap in
 *  time. Under 1, a voice cannot clip the master on its own. */
export function voicePeakSum(voice: Voice): number {
  const layers = [...voice.notes.map((n) => ({ ...n, peak: n.peak ?? NOTE_PEAK })), ...voice.noise];
  let worst = 0;
  for (const at of layers) {
    let sum = 0;
    for (const other of layers) {
      if (other.startMs <= at.startMs && at.startMs < other.startMs + other.durMs) sum += other.peak;
    }
    worst = Math.max(worst, sum);
  }
  return worst;
}

// --- The kill ---------------------------------------------------------------

/** The blip: the kill's pitch, and the only part of it that carries the
 *  combo. Louder than everything laid under it. */
function blip(combo: number, startMs: number): NoteSpec {
  return { type: 'triangle', freq: comboPitch(combo), startMs, durMs: 90 };
}

/** A brush drawn fast across paper: a band of noise whose centre climbs as
 *  the stroke speeds up, about as long as the slash takes to be drawn. */
const SWISH: NoiseSpec = { filter: 'bandpass', freq: 1400, endFreq: 5200, q: 1.1, startMs: 0, durMs: 130, peak: 0.2, attackMs: 18 };
/** The cross-cut's second stroke, mirrored: the same band falling, a beat
 *  behind the first so two strokes are heard as two, and at 0.8 of it, the
 *  share the second cut's ink has of the first's. */
const SWISH_BACK: NoiseSpec = { filter: 'bandpass', freq: 4800, endFreq: 1300, q: 1.1, startMs: 55, durMs: 130, peak: 0.16, attackMs: 18 };
/** The stroke tearing: high noise switched on and off in uneven slices,
 *  where the glitch first breaks the ink. Quiet, and over in 44 ms. */
const TEAR: NoiseSpec = { filter: 'highpass', freq: 3800, startMs: 70, durMs: 44, peak: 0.04, gate: [8, 6, 5, 9, 16] };

function later<T extends { startMs: number }>(layer: T, byMs: number): T {
  return { ...layer, startMs: layer.startMs + byMs };
}

/** A kill: the swish and its tear under the blip. On a fifth combo step the
 *  second stroke is heard too. */
export function killVoice(combo: number): Voice {
  return {
    notes: [blip(combo, 0)],
    noise: isCrossCut(combo) ? [SWISH, TEAR, SWISH_BACK] : [SWISH, TEAR],
  };
}

/** When the relit voice's kill lands: its two rising tones come first. */
const RELIT_KILL_AT_MS = 200;
/** The relit stroke: slower than a slash and it climbs, so the band climbs
 *  further and takes longer, under the two rising tones. */
const RISE: NoiseSpec = { filter: 'bandpass', freq: 500, endFreq: 3600, q: 1.4, startMs: 20, durMs: 200, peak: 0.2, attackMs: 40 };

/** A dark word cleared, leaving its card owned again (lapse spec §7): a
 *  tick, two tones rising, then the kill's blip. The stroke rises under the
 *  tones and tears as the kill lands. On a fifth combo step the mirrored
 *  slash that crosses it is heard with the blip. */
export function relitVoice(combo: number): Voice {
  return {
    notes: [
      { type: 'sine', freq: 1600, startMs: 0, durMs: 20, peak: 0.14 },
      { type: 'sine', freq: 330, endFreq: 660, startMs: 20, durMs: 160, peak: 0.16 },
      { type: 'sine', freq: 495, endFreq: 990, startMs: 60, durMs: 180, peak: 0.12 },
      blip(combo, RELIT_KILL_AT_MS),
    ],
    noise: isCrossCut(combo)
      ? [RISE, later(TEAR, RELIT_KILL_AT_MS - 40), { ...SWISH_BACK, startMs: RELIT_KILL_AT_MS }]
      : [RISE, later(TEAR, RELIT_KILL_AT_MS - 40)],
  };
}

// --- The miss ---------------------------------------------------------------

/** A lesson on the floor: the saw thunk it always had, with something under
 *  it. A sine dropping through the bottom octave is the weight landing;
 *  noise closing under a low-pass is the ink driven into the floor; a band
 *  falling more slowly is it rolling out along it. */
export function missVoice(): Voice {
  return {
    notes: [
      { type: 'sawtooth', freq: 160, endFreq: 70, startMs: 0, durMs: 320, peak: 0.3 },
      { type: 'sine', freq: 85, endFreq: 40, startMs: 0, durMs: 180, peak: 0.16 },
    ],
    noise: [
      { filter: 'lowpass', freq: 500, endFreq: 110, q: 0.7, startMs: 0, durMs: 260, peak: 0.3, attackMs: 5 },
      { filter: 'bandpass', freq: 1100, endFreq: 380, q: 0.9, startMs: 10, durMs: 300, peak: 0.12, attackMs: 25 },
    ],
  };
}

/** Power-down: an owned word dropped, or a dark word dropped again (lapse
 *  spec §7). Unchanged, and on purpose it has no noise in it: nothing is
 *  thrown when a light goes out. */
export function lapseVoice(): Voice {
  return {
    notes: [
      { type: 'sine', freq: 1800, startMs: 0, durMs: 25, peak: 0.18 },
      { type: 'triangle', freq: 196, endFreq: 38, startMs: 20, durMs: 680, peak: 0.26 },
      { type: 'sawtooth', freq: 98, endFreq: 22, startMs: 20, durMs: 680, peak: 0.1 },
    ],
    noise: [],
  };
}

// --- The rest of a run --------------------------------------------------------

/** A wrong answer: the muted double blip, with the strike's dry scratch
 *  under the first of the two. */
export function wrongSubmitVoice(): Voice {
  return {
    notes: [
      { type: 'square', freq: 220, startMs: 0, durMs: 60, peak: 0.12 },
      { type: 'square', freq: 196, startMs: 90, durMs: 60, peak: 0.12 },
    ],
    noise: [{ filter: 'highpass', freq: 2600, startMs: 0, durMs: 70, peak: 0.045, attackMs: 4 }],
  };
}

/** The wave-start beat: the band of light rising from the floor. One
 *  gesture, not notes: a tone gliding up an octave from A3 with its octave
 *  faint above it, and a band of noise opening as it climbs. The wave-clear
 *  voice is three separate notes; this never steps. */
export function waveBeatVoice(): Voice {
  return {
    notes: [
      { type: 'sine', freq: 220, endFreq: 440, startMs: 0, durMs: 620, peak: 0.1, attackMs: 180 },
      { type: 'sine', freq: 440, endFreq: 880, startMs: 120, durMs: 500, peak: 0.04, attackMs: 160 },
    ],
    noise: [{ filter: 'bandpass', freq: 260, endFreq: 2600, q: 2.2, startMs: 0, durMs: 660, peak: 0.18, attackMs: 260 }],
  };
}

export function waveClearVoice(): Voice {
  return {
    notes: [
      { type: 'triangle', freq: 523.25, startMs: 0, durMs: 110 },
      { type: 'triangle', freq: 659.25, startMs: 110, durMs: 110 },
      { type: 'triangle', freq: 783.99, startMs: 220, durMs: 160 },
    ],
    noise: [],
  };
}

/** When the heart-back voice comes in: the beat after the wave-clear voice's
 *  third note (its notes fall at 0, 110 and 220 ms). */
export const HEART_BACK_AT_MS = 330;

/** A heart coming back after a perfect wave. It is triggered in the same
 *  engine step as the wave-clear voice and is heard with it, so it waits for
 *  that voice's three notes and answers them: the relit voice's two rising
 *  tones (sines an octave up, a fifth apart, the second 40 ms behind), which
 *  is already what getting something back sounds like here. They start on the
 *  arpeggio's own C5 and G5, so they climb out of its chord, at three
 *  quarters of the relit tones' level: under half a wave-clear note. No tick,
 *  no stroke and no blip: nothing is cut. */
export function heartBackVoice(): Voice {
  return {
    notes: [
      { type: 'sine', freq: 523.25, endFreq: 1046.5, startMs: HEART_BACK_AT_MS, durMs: 160, peak: 0.12 },
      { type: 'sine', freq: 783.99, endFreq: 1567.98, startMs: HEART_BACK_AT_MS + 40, durMs: 180, peak: 0.09 },
    ],
    noise: [],
  };
}

export function gameOverVoice(): Voice {
  return {
    notes: [
      { type: 'sawtooth', freq: 392, startMs: 0, durMs: 180, peak: 0.2 },
      { type: 'sawtooth', freq: 311.13, startMs: 180, durMs: 180, peak: 0.2 },
      { type: 'sawtooth', freq: 261.63, startMs: 360, durMs: 320, peak: 0.2 },
    ],
    noise: [],
  };
}

export function ceremonyChimeVoice(): Voice {
  return {
    notes: [
      { type: 'sine', freq: 880, startMs: 0, durMs: 240, peak: 0.15 },
      { type: 'sine', freq: 1318.5, startMs: 60, durMs: 300, peak: 0.1 },
    ],
    noise: [],
  };
}

export function tierFanfareVoice(): Voice {
  return {
    notes: [
      { type: 'triangle', freq: 523.25, startMs: 0, durMs: 140 },
      { type: 'triangle', freq: 659.25, startMs: 140, durMs: 140 },
      { type: 'triangle', freq: 783.99, startMs: 280, durMs: 140 },
      { type: 'triangle', freq: 1046.5, startMs: 420, durMs: 420, peak: 0.3 },
      { type: 'sine', freq: 2093, startMs: 460, durMs: 380, peak: 0.08 },
    ],
    noise: [],
  };
}
