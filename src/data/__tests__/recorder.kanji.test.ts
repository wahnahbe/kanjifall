// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AirborneWord, Card, EngineSnapshot } from '../../engine/types';
import { attemptSchema, createRunSchema } from '../../shared/api';

vi.mock('../outbox', () => ({ pushOutbox: vi.fn() }));

import { fetchOwed } from '../owedClient';
import { RunRecorder } from '../recorder';

const NOW = 1_700_000_000_000;
const ok = () => ({ ok: true, status: 200, json: () => Promise.resolve({}) }) as Response;

const card = (id: string, kanji: string, kana: string): Card =>
  ({ id, kanji, kana: [kana], gloss: id, pos: 'n', jlpt: 5, source: 'jlpt' });
const gakkou = card('gakkou', '学校', 'がっこう');
const gakusei = card('gakusei', '学生', 'がくせい');

/** 学, falling out of 学校. */
const falling: AirborneWord = {
  instanceId: 1, card: gakkou, lane: 0, x: 0.5, y: 0.5, speed: 0.1, spawnedAt: 1_000, firstKeyAt: 1_400,
  backspaceCount: 1, hintShown: false, wasTargeted: true, light: 'plain', comeback: false,
  kanji: { char: '学', meaning: 'study' },
};

const snapshot: EngineSnapshot = {
  status: 'playing', mode: 'kanji', score: 0, lives: 3, wave: 2, combo: 0, maxCombo: 0,
  kills: 0, wrongSubmits: 0, bufferKana: '', bufferRomaji: '', lockedIds: [], missed: [], timeMs: 0,
  maxWaves: 0, cleared: false,
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  fetchMock = vi.fn().mockResolvedValue(ok());
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const bodyOf = (suffix: string) => {
  const call = fetchMock.mock.calls.find((args) => (args[0] as string).endsWith(suffix));
  if (!call) throw new Error(`no ${suffix} call was made`);
  return JSON.parse((call[1] as RequestInit).body as string);
};

describe('RunRecorder in kanji mode', () => {
  const recorder = () =>
    new RunRecorder({ runId: 'run-k', mode: 'kanji', pool: 'n5', cards: [gakkou, gakusei], listVersion: 'v1' });

  it('creates the run with mode kanji, in a shape the server’s schema takes', async () => {
    recorder();
    await vi.advanceTimersByTimeAsync(0);
    const body = bodyOf('/api/runs');
    expect(body.mode).toBe('kanji');
    expect(createRunSchema.safeParse({ ...body, id: crypto.randomUUID() }).success).toBe(true);
  });

  it('records a clear against the card whose reading was typed, and a landing against the card the kanji was drawn from', async () => {
    const r = recorder();
    const view = { words: [], snapshot };
    // 学 (from 学校) cleared by typing 学生; then 学 (from 学校) lands.
    r.onEvent({ type: 'wordKilled', word: falling, msToKill: 2_400, msOnWord: 2_400, points: 100, speedBonus: 0, combo: 1, relit: false, answer: gakusei }, view);
    r.onEvent({ type: 'wordMissed', word: falling, lapse: false, light: 'plain' }, view);
    r.onEvent({ type: 'waveCleared', wave: 2 }, view);
    await vi.advanceTimersByTimeAsync(0);

    const { attempts } = bodyOf('/events');
    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toMatchObject({
      cardId: 'gakusei', mode: 'kanji', outcome: 'kill', msToKill: 2_400, msToFirstKey: 400,
      backspaceCount: 1, hintShown: false, comeback: false, lapse: false, speedLevel: 2,
    });
    expect(attempts[1]).toMatchObject({ cardId: 'gakkou', mode: 'kanji', outcome: 'miss', msToKill: null, lapse: false });
    for (const a of attempts) expect(attemptSchema.safeParse(a).success).toBe(true);
  });

  it('a clear by the card it was drawn from is recorded against that card', async () => {
    const r = recorder();
    const view = { words: [], snapshot };
    r.onEvent({ type: 'wordKilled', word: falling, msToKill: 900, msOnWord: 900, points: 100, speedBonus: 0, combo: 1, relit: false, answer: gakkou }, view);
    r.onEvent({ type: 'waveCleared', wave: 2 }, view);
    await vi.advanceTimersByTimeAsync(0);
    expect(bodyOf('/events').attempts.map((a: { cardId: string }) => a.cardId)).toEqual(['gakkou']);
  });
});

describe('fetchOwed in kanji mode', () => {
  it('asks the server nothing and has nothing to restore', async () => {
    await expect(fetchOwed('kanji')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
