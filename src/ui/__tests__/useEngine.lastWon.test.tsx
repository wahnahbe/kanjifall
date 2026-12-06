// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card, EnginePlan } from '../../engine/types';

vi.mock('../../render/PixiStage', () => ({
  PixiStage: {
    create: vi.fn().mockResolvedValue({
      sync: vi.fn(), playKill: vi.fn(), playMiss: vi.fn(), playWaveClear: vi.fn(), playRunEnd: vi.fn(), warmRunCleared: vi.fn(), wordBoxes: vi.fn(() => []), destroy: vi.fn(),
    }),
  },
}));

import { useEngine } from '../useEngine';

const cards: Card[] = [
  { id: 'neko', kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'n', jlpt: 5, source: 'jlpt' },
  { id: 'inu', kanji: '犬', kana: ['いぬ'], gloss: 'dog', pos: 'n', jlpt: 5, source: 'jlpt' },
];

const FAST = {
  baseWaveSize: 1, waveSizeGrowth: 0, maxWaveSize: 1, maxAirborne: 2,
  baseFallSpeed: 0.01, baseSpawnIntervalMs: 50, minSpawnIntervalMs: 10,
  interWaveDelayMs: 50,
};

const PLAN: EnginePlan = { newCardIds: ['neko', 'inu'], seenCards: [], runBudget: 2, perWaveNewCap: 2 };

const pressKeys = (keys: string[]) => {
  for (const key of keys) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }
};

describe('useEngine lastWon', () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.restoreAllMocks());

  it('is null until a kill, holds the killed card, and clears at the next wave pause', async () => {
    const host = document.createElement('div');
    const { result } = renderHook(() => useEngine());
    (result.current.hostRef as { current: HTMLDivElement | null }).current = host;

    act(() => {
      result.current.start({ mode: 'reading', cards, seed: 1, config: FAST, plan: PLAN });
    });

    await waitFor(() => expect(result.current.snapshot.status).toBe('waveIntro'), { timeout: 3000 });
    expect(result.current.lastWon).toBeNull();
    const first = result.current.introCards[0];
    const romaji = first.kana[0] === 'ねこ' ? 'neko' : 'inu';

    act(() => { result.current.resume(); });
    await waitFor(() => expect(result.current.snapshot.status).toBe('playing'), { timeout: 3000 });

    // Kill and assert in the same callback: the wave pause that follows the
    // kill clears lastWon 50ms later, so a separate poll could miss it.
    await waitFor(() => {
      act(() => pressKeys([...romaji, 'Enter']));
      expect(result.current.lastWon?.id).toBe(first.id);
    }, { timeout: 4000 });

    // Wave 2's pause clears it.
    await waitFor(() => expect(result.current.snapshot.wave).toBe(2), { timeout: 3000 });
    await waitFor(() => expect(result.current.snapshot.status).toBe('waveIntro'), { timeout: 3000 });
    expect(result.current.lastWon).toBeNull();
  });

  it('a new run starts with nothing won (Review Focus 5)', async () => {
    const host = document.createElement('div');
    const { result } = renderHook(() => useEngine());
    (result.current.hostRef as { current: HTMLDivElement | null }).current = host;

    // Two-word waves keep the wave open after one kill, so nothing clears lastWon.
    const config = { ...FAST, baseWaveSize: 2, maxWaveSize: 2 };
    act(() => {
      result.current.start({ mode: 'reading', cards, seed: 1, config, plan: PLAN });
    });

    await waitFor(() => expect(result.current.snapshot.status).toBe('waveIntro'), { timeout: 3000 });
    act(() => { result.current.resume(); });
    await waitFor(() => expect(result.current.snapshot.status).toBe('playing'), { timeout: 3000 });

    // Either card may be the airborne one; try both readings until a kill lands.
    await waitFor(() => {
      act(() => pressKeys([...'neko', 'Enter']));
      act(() => pressKeys([...'inu', 'Enter']));
      expect(result.current.lastWon).not.toBeNull();
    }, { timeout: 4000 });

    act(() => { result.current.start({ mode: 'reading', cards, seed: 2, config: FAST, plan: PLAN }); });
    expect(result.current.lastWon).toBeNull();
  });

  it('a miss keeps the last word won; game over clears it', async () => {
    const host = document.createElement('div');
    const { result } = renderHook(() => useEngine());
    (result.current.hostRef as { current: HTMLDivElement | null }).current = host;

    // Three-word wave (two new cards plus one repeat) so the kill leaves the
    // wave open and waveStarting cannot clear lastWon. Words spawn 600ms apart
    // and land 1s after spawning: the first is killable for ~1s, the other two
    // are never typed, so they land at ~1.6s and ~2.2s and spend both hearts.
    const config = {
      ...FAST, baseWaveSize: 3, maxWaveSize: 3, lives: 2,
      baseFallSpeed: 1, maxFallSpeed: 1, // the default maxFallSpeed (0.28) would cap it
      baseSpawnIntervalMs: 600,
    };
    act(() => {
      result.current.start({ mode: 'reading', cards, seed: 1, config, plan: PLAN });
    });

    await waitFor(() => expect(result.current.snapshot.status).toBe('waveIntro'), { timeout: 3000 });
    const first = result.current.introCards[0];
    const romaji = first.kana[0] === 'ねこ' ? 'neko' : 'inu';
    act(() => { result.current.resume(); });
    await waitFor(() => expect(result.current.snapshot.status).toBe('playing'), { timeout: 3000 });
    expect(result.current.snapshot.lives).toBe(2);

    // Kill the first word before it lands.
    await waitFor(() => {
      act(() => pressKeys([...romaji, 'Enter']));
      expect(result.current.lastWon?.id).toBe(first.id);
    }, { timeout: 900 });

    // The second word lands: a heart is lost, lastWon survives the miss.
    await waitFor(() => expect(result.current.snapshot.lives).toBe(1), { timeout: 3000 });
    expect(result.current.snapshot.status).toBe('playing');
    expect(result.current.lastWon?.id).toBe(first.id);

    // The third lands: game over clears it.
    await waitFor(() => expect(result.current.snapshot.status).toBe('gameOver'), { timeout: 3000 });
    expect(result.current.lastWon).toBeNull();
  });
});
