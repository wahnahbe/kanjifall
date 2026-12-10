// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import type { Card } from '../../engine/types';
import { resetAudioForTests } from '../sfx';
import { resetSpeechForTests, speech } from '../speech';

/** speech.speak's `onDone`: how listening mode, which says words one after
 *  another, learns that a word is over. It must be told exactly once, however
 *  the word ended, or the words behind it would wait for ever. The audio
 *  stand-ins are speech.test.ts's, cut down to what these cases read. */

const card = (id: string, source: Card['source'] = 'jlpt'): Card => ({
  id, kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'n', jlpt: source === 'jlpt' ? 5 : null, source,
});

type FakeSource = { buffer: unknown; connect: () => void; start: () => void; stop: () => void; onended: (() => void) | null };
function fakeAudio() {
  const sources: FakeSource[] = [];
  const param = () => ({ value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() });
  class FakeAudioContext {
    currentTime = 5;
    destination = {};
    state: AudioContextState = 'running';
    async resume() { /* already running */ }
    createGain() { return { gain: param(), connect: vi.fn() }; }
    createBufferSource() {
      const node: FakeSource = { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null };
      sources.push(node);
      return node;
    }
    async decodeAudioData(bytes: ArrayBuffer) {
      if (bytes.byteLength === 0) throw new Error('not audio');
      return { clip: bytes.byteLength };
    }
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);
  return sources;
}
function fakeFetch(sizes: Record<string, number>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const size = sizes[url];
    return size === undefined
      ? { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }
      : { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(size) };
  }));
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

describe('speech.speak tells its caller when the word is over', () => {
  it('when the clip has played to its end, and not before', async () => {
    const sources = fakeAudio();
    fakeFetch({ '/voice/a.opus': 100 });
    const done = vi.fn();
    speech.speak(card('a'), 4000, done);
    await settle();
    expect(sources).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
    sources[0].onended?.();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('at once when nothing will be said: sound off, the voice off, a card with no clip', () => {
    fakeAudio();
    fakeFetch({ '/voice/a.opus': 100 });
    const done = vi.fn();
    updateSettings({ sound: false });
    speech.speak(card('a'), 4000, done);
    updateSettings({ sound: true, voice: false });
    speech.speak(card('a'), 4000, done);
    updateSettings({ voice: true });
    speech.speak(card('custom-1', 'custom'), 4000, done);
    expect(done).toHaveBeenCalledTimes(3);
  });

  it('when the clip is missing, or will not decode', async () => {
    const sources = fakeAudio();
    fakeFetch({ '/voice/broken.opus': 0 });
    const missing = vi.fn();
    const broken = vi.fn();
    speech.speak(card('missing'), 4000, missing);
    await settle();
    speech.speak(card('broken'), 4000, broken);
    await settle();
    expect(sources).toHaveLength(0);
    expect(missing).toHaveBeenCalledTimes(1);
    expect(broken).toHaveBeenCalledTimes(1);
  });

  it('when the word was given up before it was said', async () => {
    const sources = fakeAudio();
    fakeFetch({ '/voice/a.opus': 100 });
    const done = vi.fn();
    speech.speak(card('a'), 4000, done);
    speech.forget();
    await settle();
    expect(sources).toHaveLength(0);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('when a newer word cuts it off: the older word\'s end is still its own', async () => {
    const sources = fakeAudio();
    fakeFetch({ '/voice/a.opus': 100, '/voice/b.opus': 200 });
    const first = vi.fn();
    const second = vi.fn();
    speech.speak(card('a'), 4000, first);
    await settle();
    speech.speak(card('b'), 4000, second);
    await settle();
    sources[0].onended?.(); // the faded source stops
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it('is optional: the callers that say a word and move on pass nothing', async () => {
    const sources = fakeAudio();
    fakeFetch({ '/voice/a.opus': 100 });
    speech.speak(card('a'));
    await settle();
    expect(() => sources[0].onended?.()).not.toThrow();
  });
});
