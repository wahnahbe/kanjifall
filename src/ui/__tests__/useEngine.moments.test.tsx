// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card, EnginePlan } from '../../engine/types';

const stage = vi.hoisted(() => ({
  sync: vi.fn(), playKill: vi.fn(), playMiss: vi.fn(), playWaveClear: vi.fn(), playRunEnd: vi.fn(),
  warmRunCleared: vi.fn(), wordBoxes: vi.fn(() => []), destroy: vi.fn(),
}));
vi.mock('../../render/PixiStage', () => ({
  PixiStage: { create: vi.fn().mockResolvedValue(stage) },
}));

import { useEngine } from '../useEngine';

const cards: Card[] = [
  { id: 'neko', kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'n', jlpt: 5, source: 'jlpt' },
  { id: 'inu', kanji: '犬', kana: ['いぬ'], gloss: 'dog', pos: 'n', jlpt: 5, source: 'jlpt' },
];
// One word a wave, a short pause between waves, nothing new to introduce.
const FAST = {
  baseWaveSize: 1, waveSizeGrowth: 0, maxWaveSize: 1, maxAirborne: 2,
  baseFallSpeed: 0.01, baseSpawnIntervalMs: 50, minSpawnIntervalMs: 10,
  interWaveDelayMs: 300,
};
const SEEN: EnginePlan = {
  newCardIds: [], seenCards: [{ id: 'neko', weight: 1 }, { id: 'inu', weight: 1 }], runBudget: 0, perWaveNewCap: 0,
};

const pressKeys = (keys: string[]) => {
  for (const key of keys) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }
};

function startRun(config: object) {
  const host = document.createElement('div');
  const hook = renderHook(() => useEngine());
  (hook.result.current.hostRef as { current: HTMLDivElement | null }).current = host;
  act(() => {
    hook.result.current.start({ mode: 'reading', cards, seed: 1, config, plan: SEEN, introduceWords: false });
  });
  return hook;
}

/** Types both readings until the wave's one word dies. */
async function killWave(result: { current: ReturnType<typeof useEngine> }, kills: number) {
  await waitFor(() => {
    act(() => pressKeys([...'neko', 'Enter']));
    if (result.current.snapshot.kills < kills) act(() => pressKeys([...'inu', 'Enter']));
    expect(result.current.snapshot.kills).toBe(kills);
  }, { timeout: 4000 });
}

describe('useEngine: the bigger moments (ink-moments spec)', () => {
  beforeEach(() => { vi.useRealTimers(); for (const fn of Object.values(stage)) fn.mockClear(); });
  afterEach(() => vi.restoreAllMocks());

  it('a wave clear plays the stage\'s stroke; a clean wave 2 is perfect until wave 3 starts, and wave 1 never is', async () => {
    const { result } = startRun(FAST);
    await waitFor(() => expect(result.current.snapshot.status).toBe('playing'), { timeout: 3000 });
    expect(result.current.perfectWave).toBeNull();

    await killWave(result, 1);
    await waitFor(() => expect(stage.playWaveClear).toHaveBeenCalledTimes(1));
    // Wave 1 does not count (Q10), however it was cleared. (The keys typed
    // for the other card's reading are wrong answers anyway.)
    expect(result.current.perfectWave).toBeNull();

    await waitFor(() => expect(result.current.snapshot.wave).toBe(2), { timeout: 3000 });
    // Type only the reading of the word that is in the air: no wrong answer.
    await waitFor(() => expect(window.__kotoba?.snapshot().firstAirborneReading).toBeTruthy(), { timeout: 3000 });
    const reading = window.__kotoba!.snapshot().firstAirborneReading;
    act(() => pressKeys([...(reading === 'ねこ' ? 'neko' : 'inu'), 'Enter']));
    await waitFor(() => expect(stage.playWaveClear).toHaveBeenCalledTimes(2));
    expect(result.current.snapshot.wrongSubmits).toBeLessThanOrEqual(1); // wave 1's, if any
    expect(result.current.perfectWave).toBe(2);

    await waitFor(() => expect(result.current.snapshot.wave).toBe(3), { timeout: 3000 });
    expect(result.current.perfectWave).toBeNull();
    // An endless run never asks for the cleared run's enso.
    expect(stage.warmRunCleared).not.toHaveBeenCalled();
  });

  it('a wrong answer costs the wave its mark', async () => {
    const { result } = startRun(FAST);
    await waitFor(() => expect(result.current.snapshot.status).toBe('playing'), { timeout: 3000 });
    await killWave(result, 1);
    await waitFor(() => expect(result.current.snapshot.wave).toBe(2), { timeout: 3000 });
    await waitFor(() => expect(window.__kotoba?.snapshot().firstAirborneReading).toBeTruthy(), { timeout: 3000 });
    const before = result.current.snapshot.wrongSubmits;
    act(() => pressKeys([...'zzz', 'Enter']));
    expect(result.current.snapshot.wrongSubmits).toBe(before + 1);
    const reading = window.__kotoba!.snapshot().firstAirborneReading;
    act(() => pressKeys([...(reading === 'ねこ' ? 'neko' : 'inu'), 'Enter']));
    await waitFor(() => expect(stage.playWaveClear).toHaveBeenCalledTimes(2));
    expect(result.current.perfectWave).toBeNull();
  });

  it('a lost run plays the lost beat once, on the event that ends it', async () => {
    const { result } = startRun({ ...FAST, lives: 1, baseFallSpeed: 1, maxFallSpeed: 1 });
    await waitFor(() => expect(result.current.snapshot.status).toBe('gameOver'), { timeout: 4000 });
    expect(result.current.snapshot.cleared).toBe(false);
    expect(stage.playMiss).toHaveBeenCalledTimes(1);
    expect(stage.playRunEnd).toHaveBeenCalledTimes(1);
    expect(stage.playRunEnd).toHaveBeenCalledWith(false);
    expect(stage.playWaveClear).not.toHaveBeenCalled();
  });

  it('a capped run warms the enso and, cleared, plays the cleared beat after its last wave clear', async () => {
    const { result } = startRun({ ...FAST, maxWaves: 1 });
    await waitFor(() => expect(result.current.snapshot.status).toBe('playing'), { timeout: 3000 });
    expect(stage.warmRunCleared).toHaveBeenCalledTimes(1);
    await killWave(result, 1);
    await waitFor(() => expect(result.current.snapshot.status).toBe('gameOver'), { timeout: 3000 });
    expect(result.current.snapshot.cleared).toBe(true);
    expect(stage.playWaveClear).toHaveBeenCalledTimes(1);
    expect(stage.playRunEnd).toHaveBeenCalledTimes(1);
    expect(stage.playRunEnd).toHaveBeenCalledWith(true);
    expect(stage.playWaveClear.mock.invocationCallOrder[0]).toBeLessThan(stage.playRunEnd.mock.invocationCallOrder[0]);
  });
});
