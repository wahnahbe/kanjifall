// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import type { Card } from '../../engine/types';
import { resetAudioForTests } from '../sfx';
import {
  resetSpeechForTests, speech, SPEECH_CACHE, SPEECH_FADE_S, SPEECH_LATE_MS, SPEECH_LEVEL, SPEECH_WAIT_MS, voiceUrl,
} from '../speech';

const card = (id: string, source: Card['source'] = 'jlpt'): Card => ({
  id, kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'n', jlpt: source === 'jlpt' ? 5 : null, source,
});

// A stand-in AudioContext that records what was built and played on it.
function param() {
  return { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() };
}
type FakeSource = { buffer: unknown; connect: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; onended: (() => void) | null };
function fakeAudio(options: { state?: AudioContextState } = {}) {
  const built = {
    contexts: 0, decoded: [] as ArrayBuffer[], sources: [] as FakeSource[],
    gains: [] as { gain: ReturnType<typeof param>; connect: ReturnType<typeof vi.fn> }[],
    resume: vi.fn(async () => { built.state = 'running'; }),
    state: options.state ?? ('running' as AudioContextState),
  };
  class FakeAudioContext {
    currentTime = 5;
    destination = { node: 'destination' };
    constructor() { built.contexts += 1; }
    get state() { return built.state; }
    resume() { return built.resume(); }
    createGain() {
      const node = { gain: param(), connect: vi.fn() };
      built.gains.push(node);
      return node;
    }
    createBufferSource() {
      const node: FakeSource = { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null };
      built.sources.push(node);
      return node;
    }
    async decodeAudioData(bytes: ArrayBuffer) {
      built.decoded.push(bytes);
      if (bytes.byteLength === 0) throw new Error('not audio');
      return { clip: bytes.byteLength };
    }
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);
  return built;
}

/** fetch that answers each URL with a clip whose length is in `sizes`, 404 otherwise. */
function fakeFetch(sizes: Record<string, number>) {
  const mock = vi.fn(async (url: string) => {
    const size = sizes[url];
    return size === undefined
      ? { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }
      : { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(size) };
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}
const settle = async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); };

beforeEach(() => {
  localStorage.clear();
  resetSettingsCache();
  resetAudioForTests();
  resetSpeechForTests();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('voiceUrl', () => {
  it('is one file per JLPT card, named by its id', () => {
    expect(voiceUrl(card('jm-1467640'))).toBe('/voice/jm-1467640.opus');
  });
  it('a custom card has no clip', () => {
    expect(voiceUrl(card('custom-1', 'custom'))).toBeNull();
  });
  it('a custom card that borrows a JLPT clip is said from the shipped clips', () => {
    expect(voiceUrl({ ...card('custom-0123456789ab', 'custom'), voice: 'jm-1467640' })).toBe('/voice/jm-1467640.opus');
  });
  it('a custom card with a clip the player rendered is said from the API', () => {
    expect(voiceUrl({ ...card('custom-0123456789ab', 'custom'), voice: 'custom-0123456789ab' })).toBe('/api/voice/custom-0123456789ab.opus');
  });
  it('a kana card is said by the clip of its sound, shared by both scripts and same-sound kana', () => {
    const kana = (id: string): Card => ({ id, kanji: null, kana: ['か'], gloss: 'ka', pos: 'kana', jlpt: null, source: 'kana' });
    expect(voiceUrl(kana('kana-h-ka'))).toBe('/voice/kana-ka.opus');
    expect(voiceUrl(kana('kana-k-ka'))).toBe('/voice/kana-ka.opus');
    expect(voiceUrl(kana('kana-h-di'))).toBe('/voice/kana-ji.opus');
    expect(voiceUrl(kana('kana-k-thi'))).toBe('/voice/kana-ti.opus');
    expect(voiceUrl(kana('kana-h-nonesuch'))).toBeNull();
  });
  it('a JLPT card is said by its own clip whatever else it carries', () => {
    expect(voiceUrl({ ...card('jm-1467640'), voice: 'custom-0123456789ab' })).toBe('/voice/jm-1467640.opus');
  });
});

describe('a list card with a voice', () => {
  it('is fetched from where its clip is, and said', async () => {
    const built = fakeAudio();
    const fetched = fakeFetch({ '/api/voice/custom-0123456789ab.opus': 9 });
    speech.speak({ ...card('custom-0123456789ab', 'custom'), voice: 'custom-0123456789ab' });
    await settle();
    expect(fetched).toHaveBeenCalledWith('/api/voice/custom-0123456789ab.opus');
    expect(built.sources).toHaveLength(1);
  });
  it('whose clip has gone is silent, and nothing throws', async () => {
    const built = fakeAudio();
    fakeFetch({});
    speech.speak({ ...card('custom-0123456789ab', 'custom'), voice: 'custom-0123456789ab' });
    await settle();
    expect(built.sources).toHaveLength(0);
  });
});

describe('speech.speak', () => {
  it('fetches the clip, decodes it and plays it once through the master gain', async () => {
    const built = fakeAudio();
    const fetchMock = fakeFetch({ '/voice/a.opus': 100 });
    speech.speak(card('a'));
    await settle();
    expect(fetchMock).toHaveBeenCalledWith('/voice/a.opus');
    expect(built.sources).toHaveLength(1);
    expect(built.sources[0].buffer).toEqual({ clip: 100 });
    expect(built.sources[0].start).toHaveBeenCalledWith(5);
    // gains[0] is the master; gains[1] is the word's own.
    expect(built.gains[1].gain.value).toBe(SPEECH_LEVEL);
    expect(built.sources[0].connect).toHaveBeenCalledWith(built.gains[1]);
    expect(built.gains[1].connect).toHaveBeenCalledWith(built.gains[0]);
  });

  it('is silent, and builds nothing, when sound is off or the voice is off', async () => {
    const ctor = vi.fn(() => { throw new Error('must not construct'); });
    vi.stubGlobal('AudioContext', ctor);
    const fetchMock = fakeFetch({ '/voice/a.opus': 100 });
    updateSettings({ sound: false });
    speech.speak(card('a'));
    speech.warm(card('a'));
    updateSettings({ sound: true, voice: false });
    speech.speak(card('a'));
    speech.warm(card('a'));
    await settle();
    expect(ctor).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a custom card asks for nothing', async () => {
    const built = fakeAudio();
    const fetchMock = fakeFetch({});
    speech.speak(card('custom-1', 'custom'));
    speech.warm(card('custom-1', 'custom'));
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(built.sources).toHaveLength(0);
  });

  it('is a silent no-op without AudioContext (jsdom): nothing throws', () => {
    fakeFetch({});
    expect(() => { speech.speak(card('a')); speech.warm(card('a')); }).not.toThrow();
  });

  it('a missing clip and a clip that will not decode cost the voice, not the moment, and are not asked for twice', async () => {
    const built = fakeAudio();
    const fetchMock = fakeFetch({ '/voice/broken.opus': 0 });
    speech.speak(card('missing'));
    speech.speak(card('broken'));
    await settle();
    speech.speak(card('missing'));
    speech.speak(card('broken'));
    await settle();
    expect(built.sources).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('one voice at a time: a newer word fades the older one out as it starts', async () => {
    const built = fakeAudio();
    fakeFetch({ '/voice/a.opus': 100, '/voice/b.opus': 200 });
    speech.speak(card('a'));
    await settle();
    speech.speak(card('b'));
    await settle();
    expect(built.sources).toHaveLength(2);
    const oldGain = built.gains[1].gain;
    expect(oldGain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 5 + SPEECH_FADE_S);
    expect(built.sources[0].stop).toHaveBeenCalledTimes(1);
    expect(built.sources[0].stop.mock.calls[0][0]).toBeGreaterThan(5 + SPEECH_FADE_S);
    expect(built.sources[1].start).toHaveBeenCalledWith(5);
  });

  it('a word that has finished is not stopped again', async () => {
    const built = fakeAudio();
    fakeFetch({ '/voice/a.opus': 100, '/voice/b.opus': 200 });
    speech.speak(card('a'));
    await settle();
    built.sources[0].onended?.();
    speech.speak(card('b'));
    await settle();
    expect(built.sources[0].stop).not.toHaveBeenCalled();
  });

  it('two words asked for at once: only the newer is said', async () => {
    const built = fakeAudio();
    fakeFetch({ '/voice/a.opus': 100, '/voice/b.opus': 200 });
    speech.speak(card('a'));
    speech.speak(card('b'));
    await settle();
    expect(built.sources.map((s) => s.buffer)).toEqual([{ clip: 200 }]);
  });

  it('a clip that arrives too late is not said', async () => {
    const built = fakeAudio();
    fakeFetch({ '/voice/a.opus': 100 });
    const clock = vi.spyOn(performance, 'now');
    clock.mockReturnValue(1000);
    speech.speak(card('a'));
    clock.mockReturnValue(1000 + SPEECH_LATE_MS + 1);
    await settle();
    expect(built.sources).toHaveLength(0);
    // It was still fetched and kept: the next time it is asked for it is there.
    clock.mockReturnValue(5000);
    speech.speak(card('a'));
    await settle();
    expect(built.sources).toHaveLength(1);
  });

  it('a word its caller is still showing is waited for longer, and not for ever', async () => {
    const built = fakeAudio();
    fakeFetch({ '/voice/a.opus': 100, '/voice/b.opus': 200 });
    const clock = vi.spyOn(performance, 'now');
    clock.mockReturnValue(1000);
    speech.speak(card('a'), SPEECH_WAIT_MS);
    clock.mockReturnValue(1000 + SPEECH_LATE_MS + 300);
    await settle();
    expect(built.sources.map((s) => s.buffer)).toEqual([{ clip: 100 }]);

    clock.mockReturnValue(9000);
    speech.speak(card('b'), SPEECH_WAIT_MS);
    clock.mockReturnValue(9000 + SPEECH_WAIT_MS + 1);
    await settle();
    expect(built.sources).toHaveLength(1);
  });

  it('a forgotten word is not said when its clip arrives; a word being said is left to finish', async () => {
    const built = fakeAudio();
    fakeFetch({ '/voice/a.opus': 100, '/voice/b.opus': 200 });
    speech.speak(card('a'));
    await settle();
    speech.speak(card('b'), SPEECH_WAIT_MS);
    speech.forget();
    await settle();
    expect(built.sources.map((s) => s.buffer)).toEqual([{ clip: 100 }]);
    expect(built.sources[0].stop).not.toHaveBeenCalled();
    expect(built.gains.at(-1)!.gain.linearRampToValueAtTime).not.toHaveBeenCalled();
  });

  it('a context that is not running yet is woken first, and the word is dropped if that takes too long', async () => {
    const built = fakeAudio({ state: 'suspended' });
    fakeFetch({ '/voice/a.opus': 100, '/voice/b.opus': 200 });
    const clock = vi.spyOn(performance, 'now');
    clock.mockReturnValue(1000);
    // The shared output asks the context to resume and does not wait. Here
    // that first ask does nothing yet; the word's own wait is what wakes it.
    built.resume.mockImplementationOnce(async () => {});
    speech.speak(card('a'));
    await settle();
    expect(built.resume).toHaveBeenCalledTimes(2);
    expect(built.sources).toHaveLength(1);

    // This time the context wakes late: the page had no key press yet.
    built.state = 'suspended';
    built.resume.mockImplementationOnce(async () => {}).mockImplementationOnce(async () => {
      clock.mockReturnValue(2000 + SPEECH_LATE_MS + 1);
      built.state = 'running';
    });
    clock.mockReturnValue(2000);
    speech.speak(card('b'));
    await settle();
    expect(built.sources).toHaveLength(1);
  });

  it('turning the voice off while a clip loads drops it', async () => {
    const built = fakeAudio();
    fakeFetch({ '/voice/a.opus': 100 });
    speech.speak(card('a'));
    updateSettings({ voice: false });
    await settle();
    expect(built.sources).toHaveLength(0);
  });
});

describe('speech.warm and the cache', () => {
  it('a warmed clip is not fetched again when it is said', async () => {
    const built = fakeAudio();
    const fetchMock = fakeFetch({ '/voice/a.opus': 100 });
    speech.warm(card('a'));
    await settle();
    expect(built.sources).toHaveLength(0);
    speech.speak(card('a'));
    speech.warm(card('a'));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(built.decoded).toHaveLength(1);
    expect(built.sources).toHaveLength(1);
  });

  it('keeps the most recently used clips and lets the oldest go', async () => {
    fakeAudio();
    const sizes: Record<string, number> = {};
    for (let i = 0; i <= SPEECH_CACHE; i += 1) sizes[`/voice/c${i}.opus`] = 10 + i;
    const fetchMock = fakeFetch(sizes);
    speech.warm(card('c0'));
    speech.warm(card('c1'));
    speech.warm(card('c0')); // c0 is now the most recently used; c1 the oldest
    for (let i = 2; i <= SPEECH_CACHE; i += 1) speech.warm(card(`c${i}`));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(SPEECH_CACHE + 1);
    speech.warm(card('c0'));
    expect(fetchMock).toHaveBeenCalledTimes(SPEECH_CACHE + 1);
    speech.warm(card('c1'));
    expect(fetchMock).toHaveBeenCalledTimes(SPEECH_CACHE + 2);
  });
});
