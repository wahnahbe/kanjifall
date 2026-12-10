import { getSettings } from '../data/settings';
import {
  ATTACK_MS, ceremonyChimeVoice, gameOverVoice, heartBackVoice, killVoice, lapseVoice, missVoice, NOISE_Q, NOTE_PEAK,
  relitVoice, tierFanfareVoice, waveBeatVoice, waveClearVoice, wrongSubmitVoice, type Voice,
} from './voices';

/**
 * Synthesized SFX (juice-pass spec §4, ink-sound spec): no assets. Every
 * voice is a recipe in voices.ts, built here from oscillators and filtered
 * noise on a lazily-created AudioContext. Every trigger sits downstream of
 * a user key press, so autoplay policy is satisfied; a missing or broken
 * AudioContext makes every call a silent no-op, and sound:false
 * short-circuits before any node, the noise included, exists.
 */

export { comboPitch } from './voices';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let contextFailed = false;

/** The one AudioContext and its master gain, created on first use. Shared
 *  with the spoken words (speech.ts), so the volume setting governs both. */
export function audioOutput(): { ctx: AudioContext; master: GainNode } | null {
  if (contextFailed || typeof AudioContext === 'undefined') return null;
  if (ctx === null) {
    try {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.connect(ctx.destination);
    } catch {
      contextFailed = true;
      ctx = null;
      master = null;
      return null;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  master!.gain.value = getSettings().volume;
  return { ctx, master: master! };
}

export function resetAudioForTests(): void {
  ctx = null;
  master = null;
  contextFailed = false;
}

/** One second of white noise, the same second every time: a fixed seed, so
 *  a voice rendered twice is the same samples twice. */
export const NOISE_SECONDS = 1;
const NOISE_SEED = 0x1f2e3d4c;
/** The envelopes fall to this, not to zero: an exponential ramp cannot
 *  reach zero. About -60 dB. */
const SILENCE = 0.001;

// Built on the first voice that has noise in it and kept for the context's
// life. Keyed by context, so an offline render gets its own.
const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(audio: BaseAudioContext): AudioBuffer {
  let buffer = noiseBuffers.get(audio);
  if (buffer === undefined) {
    buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * NOISE_SECONDS), audio.sampleRate);
    const samples = buffer.getChannelData(0);
    let state = NOISE_SEED;
    for (let i = 0; i < samples.length; i += 1) {
      // mulberry32
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      samples[i] = (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
    }
    noiseBuffers.set(audio, buffer);
  }
  return buffer;
}

// Each noise layer of a voice reads the buffer from a different place, so
// two layers sounding together are not the same samples added twice.
const NOISE_LAYER_OFFSET_S = 0.137;

/** Builds a voice's nodes on `audio`, into `out`, starting at `t0` (in the
 *  context's time). Exported for the preview page and for rendering a voice
 *  offline; the game goes through `sfx`. */
export function scheduleVoice(audio: BaseAudioContext, out: AudioNode, voice: Voice, t0: number): void {
  for (const note of voice.notes) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    gain.gain.value = 0; // closed until its first event: see the noise layers
    osc.type = note.type;
    const start = t0 + note.startMs / 1000;
    const end = start + note.durMs / 1000;
    osc.frequency.setValueAtTime(note.freq, start);
    if (note.endFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(note.endFreq, end);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(note.peak ?? NOTE_PEAK, start + (note.attackMs ?? ATTACK_MS) / 1000);
    gain.gain.exponentialRampToValueAtTime(SILENCE, end);
    osc.connect(gain);
    gain.connect(out);
    osc.start(start);
    osc.stop(end + 0.02);
  }
  voice.noise.forEach((layer, index) => {
    const source = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    const gain = audio.createGain();
    // A gain node is open (1) until its first event. The source's start and
    // that event are both rounded to a sample, not always to the same one, so
    // a layer left open could let one sample of noise through at full level
    // before its envelope began: a click five times louder than a tear.
    gain.gain.value = 0;
    source.buffer = noiseBuffer(audio);
    source.loop = true;
    filter.type = layer.filter;
    filter.Q.value = layer.q ?? NOISE_Q;
    const start = t0 + layer.startMs / 1000;
    const end = start + layer.durMs / 1000;
    filter.frequency.setValueAtTime(layer.freq, start);
    if (layer.endFreq !== undefined) filter.frequency.exponentialRampToValueAtTime(layer.endFreq, end);
    if (layer.gate !== undefined) {
      // A tear: switched, not shaped. On, off, on... and off at the end.
      let at = start;
      layer.gate.forEach((ms, slice) => {
        if (at < end) gain.gain.setValueAtTime(slice % 2 === 0 ? layer.peak : 0, at);
        at += ms / 1000;
      });
      gain.gain.setValueAtTime(0, Math.min(at, end));
    } else {
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(layer.peak, start + (layer.attackMs ?? ATTACK_MS) / 1000);
      gain.gain.exponentialRampToValueAtTime(SILENCE, end);
    }
    source.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    source.start(start, (index * NOISE_LAYER_OFFSET_S) % NOISE_SECONDS);
    source.stop(end + 0.02);
  });
}

function play(voice: Voice): void {
  if (!getSettings().sound) return; // BEFORE ensureContext — mute never builds audio
  const audio = audioOutput();
  if (audio === null) return;
  try {
    scheduleVoice(audio.ctx, audio.master, voice, audio.ctx.currentTime);
  } catch {
    // A context that cannot build a node costs the sound, never the moment.
  }
}

export const sfx = {
  /** A kill: the brush's swish and its tear under the combo's blip. Every
   *  fifth combo step the second stroke of the cross-cut is heard too. */
  kill(combo: number): void {
    play(killVoice(combo));
  },
  /** A dark word cleared, leaving its card owned again (lapse spec §7). */
  relit(combo: number): void {
    play(relitVoice(combo));
  },
  /** A lesson on the floor: the thunk, with the impact under it. */
  miss(): void {
    play(missVoice());
  },
  /** Power-down: an owned word dropped, or a dark word dropped again (lapse spec §7). */
  lapse(): void {
    play(lapseVoice());
  },
  wrongSubmit(): void {
    play(wrongSubmitVoice());
  },
  /** The wave-start beat: the light rising from the floor. React-owned
   *  (WaveStart), like the ceremony's chime. */
  waveBeat(): void {
    play(waveBeatVoice());
  },
  waveClear(): void {
    play(waveClearVoice());
  },
  /** A heart back after a perfect wave: two tones rising, after the
   *  wave-clear voice it is triggered with. */
  heartBack(): void {
    play(heartBackVoice());
  },
  gameOver(): void {
    play(gameOverVoice());
  },
  ceremonyChime(): void {
    play(ceremonyChimeVoice());
  },
  tierFanfare(): void {
    play(tierFanfareVoice());
  },
};
export type Sfx = typeof sfx;
