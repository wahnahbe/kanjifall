// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import { comboPitch, NOISE_SECONDS, resetAudioForTests, scheduleVoice, sfx } from '../sfx';
import { killVoice } from '../voices';

beforeEach(() => {
  localStorage.clear();
  resetSettingsCache();
  resetAudioForTests();
});
afterEach(() => vi.unstubAllGlobals());

describe('comboPitch', () => {
  it('is A4 at combo 0 and rises a semitone per step', () => {
    expect(comboPitch(0)).toBeCloseTo(440, 6);
    expect(comboPitch(1)).toBeCloseTo(440 * 2 ** (1 / 12), 6);
    expect(comboPitch(12)).toBeCloseTo(880, 6);
  });

  it('caps at one octave and clamps negatives', () => {
    expect(comboPitch(30)).toBeCloseTo(880, 6);
    expect(comboPitch(-3)).toBeCloseTo(440, 6);
  });
});

describe('sfx voices', () => {
  it('are silent no-ops without AudioContext (jsdom) — nothing throws', () => {
    expect(() => {
      sfx.kill(3); sfx.kill(5); sfx.relit(3); sfx.miss(); sfx.lapse(); sfx.wrongSubmit(); sfx.waveBeat(); sfx.waveClear();
      sfx.heartBack(); sfx.gameOver(); sfx.ceremonyChime(); sfx.tierFanfare();
    }).not.toThrow();
  });

  it('sound:false short-circuits before the context is even constructed', () => {
    const ctor = vi.fn(() => {
      throw new Error('must not construct');
    });
    vi.stubGlobal('AudioContext', ctor);
    updateSettings({ sound: false });
    sfx.kill(1);
    expect(ctor).not.toHaveBeenCalled();
  });

  it('a throwing AudioContext is tried once, then cached as failed', () => {
    resetAudioForTests();
    const ctor = vi.fn(() => {
      throw new Error('denied');
    });
    vi.stubGlobal('AudioContext', ctor);
    // sound defaults to true
    expect(() => {
      sfx.kill(1);
      sfx.kill(2);
      sfx.miss();
    }).not.toThrow();
    expect(ctor).toHaveBeenCalledTimes(1);
  });
});

// A stand-in AudioContext that records what was built on it.
function param() {
  return { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
}
function fakeAudio(options: { failNoise?: boolean } = {}) {
  const built = { contexts: 0, oscillators: [] as { type: string; start: ReturnType<typeof vi.fn> }[], gains: [] as { gain: ReturnType<typeof param> }[],
                  filters: [] as { type: string; Q: { value: number }; frequency: ReturnType<typeof param> }[],
                  sources: [] as { loop: boolean; buffer: unknown; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[],
                  buffers: [] as Float32Array[] };
  class FakeAudioContext {
    currentTime = 2;
    sampleRate = 8000;
    state = 'running';
    destination = {};
    constructor() { built.contexts += 1; }
    createGain() { const node = { gain: param(), connect: vi.fn() }; built.gains.push(node); return node; }
    createOscillator() { const node = { type: 'sine', frequency: param(), connect: vi.fn(), start: vi.fn(), stop: vi.fn() }; built.oscillators.push(node); return node; }
    createBiquadFilter() { const node = { type: 'lowpass', Q: { value: 1 }, frequency: param(), connect: vi.fn() }; built.filters.push(node); return node; }
    createBufferSource() {
      if (options.failNoise) throw new Error('no buffer sources here');
      const node = { loop: false, buffer: null as unknown, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      built.sources.push(node);
      return node;
    }
    createBuffer(_channels: number, length: number) { const data = new Float32Array(length); built.buffers.push(data); return { getChannelData: () => data }; }
  }
  return { built, FakeAudioContext };
}

describe('the noise source (R13)', () => {
  it('a kill builds its blip, and a filtered noise source for the swish and for the tear', () => {
    const { built, FakeAudioContext } = fakeAudio();
    vi.stubGlobal('AudioContext', FakeAudioContext);
    sfx.kill(1);
    expect(built.oscillators.map((o) => o.type)).toEqual(['triangle']);
    expect(built.sources).toHaveLength(2);
    expect(built.filters.map((f) => f.type)).toEqual(['bandpass', 'highpass']);
    for (const source of built.sources) {
      expect(source.loop).toBe(true);
      expect(source.buffer).not.toBeNull();
      expect(source.start).toHaveBeenCalledTimes(1);
      expect(source.stop).toHaveBeenCalledTimes(1);
    }
  });

  it('the noise is made once for the context, however many voices use it', () => {
    const { built, FakeAudioContext } = fakeAudio();
    vi.stubGlobal('AudioContext', FakeAudioContext);
    sfx.kill(1); sfx.kill(5); sfx.miss(); sfx.waveBeat();
    expect(built.contexts).toBe(1);
    expect(built.buffers).toHaveLength(1);
    expect(built.buffers[0]).toHaveLength(8000 * NOISE_SECONDS);
  });

  it('a voice with no noise in it never makes the buffer', () => {
    const { built, FakeAudioContext } = fakeAudio();
    vi.stubGlobal('AudioContext', FakeAudioContext);
    sfx.lapse(); sfx.waveClear(); sfx.gameOver(); sfx.ceremonyChime(); sfx.tierFanfare();
    expect(built.oscillators.length).toBeGreaterThan(0);
    expect(built.buffers).toHaveLength(0);
    expect(built.sources).toHaveLength(0);
  });

  it('muted, a voice with noise builds nothing at all', () => {
    const { built, FakeAudioContext } = fakeAudio();
    vi.stubGlobal('AudioContext', FakeAudioContext);
    updateSettings({ sound: false });
    sfx.kill(5); sfx.miss(); sfx.waveBeat(); sfx.wrongSubmit();
    expect(built).toMatchObject({ contexts: 0, oscillators: [], gains: [], filters: [], sources: [], buffers: [] });
  });

  it('the noise is white, full range, and the same samples every time', () => {
    const a = fakeAudio();
    vi.stubGlobal('AudioContext', a.FakeAudioContext);
    sfx.miss();
    resetAudioForTests();
    const b = fakeAudio();
    vi.stubGlobal('AudioContext', b.FakeAudioContext);
    sfx.kill(1);
    const samples = a.built.buffers[0];
    expect(Array.from(b.built.buffers[0])).toEqual(Array.from(samples));
    let sum = 0, min = 1, max = -1;
    for (const v of samples) { sum += v; min = Math.min(min, v); max = Math.max(max, v); }
    expect(Math.abs(sum / samples.length)).toBeLessThan(0.02);
    expect(min).toBeLessThan(-0.99);
    expect(max).toBeGreaterThan(0.99);
    expect(min).toBeGreaterThanOrEqual(-1);
    expect(max).toBeLessThanOrEqual(1);
  });

  it('a tear is switched, not shaped: on, off, on, off, on, then off for good', () => {
    const { built, FakeAudioContext } = fakeAudio();
    const audio = new FakeAudioContext();
    scheduleVoice(audio as unknown as BaseAudioContext, {} as AudioNode, killVoice(1), 10);
    const tear = killVoice(1).noise[1];
    const gain = built.gains[2].gain; // blip, swish, tear
    expect(gain.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(gain.exponentialRampToValueAtTime).not.toHaveBeenCalled();
    const steps = gain.setValueAtTime.mock.calls as [number, number][];
    expect(steps.map(([value]) => value)).toEqual([tear.peak, 0, tear.peak, 0, tear.peak, 0]);
    expect(steps[0][1]).toBeCloseTo(10 + tear.startMs / 1000, 6);
    const times = steps.map(([, at]) => at);
    expect([...times].sort((x, y) => x - y)).toEqual(times);
    expect(times[times.length - 1]).toBeLessThanOrEqual(10 + (tear.startMs + tear.durMs) / 1000 + 1e-9);
  });

  it('a swish is shaped: up over its attack, then down, with its band swept', () => {
    const { built, FakeAudioContext } = fakeAudio();
    const audio = new FakeAudioContext();
    scheduleVoice(audio as unknown as BaseAudioContext, {} as AudioNode, killVoice(1), 0);
    const swish = killVoice(1).noise[0];
    const gain = built.gains[1].gain;
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledWith(swish.peak, swish.attackMs! / 1000);
    expect(gain.exponentialRampToValueAtTime).toHaveBeenCalledTimes(1);
    const filter = built.filters[0];
    expect(filter.Q.value).toBe(swish.q);
    expect(filter.frequency.setValueAtTime).toHaveBeenCalledWith(swish.freq, 0);
    expect(filter.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(swish.endFreq, swish.durMs / 1000);
  });

  it('two noise layers of one voice do not read the same samples', () => {
    const { built, FakeAudioContext } = fakeAudio();
    vi.stubGlobal('AudioContext', FakeAudioContext);
    sfx.kill(5);
    const offsets = built.sources.map((s) => (s.start.mock.calls[0] as [number, number])[1]);
    expect(new Set(offsets).size).toBe(offsets.length);
    for (const offset of offsets) expect(offset).toBeLessThan(NOISE_SECONDS);
  });

  it('a context that cannot build noise costs the sound, never the moment', () => {
    const { FakeAudioContext } = fakeAudio({ failNoise: true });
    vi.stubGlobal('AudioContext', FakeAudioContext);
    expect(() => { sfx.kill(1); sfx.miss(); sfx.waveBeat(); }).not.toThrow();
  });
});
