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
];
const SEEN: EnginePlan = { newCardIds: [], seenCards: [{ id: 'neko', weight: 1 }], runBudget: 0, perWaveNewCap: 0 };

/** jsdom's document.hidden is a read-only false; shadow it on the instance. */
function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
}

async function startRun() {
  const hook = renderHook(() => useEngine());
  (hook.result.current.hostRef as { current: HTMLDivElement | null }).current = document.createElement('div');
  act(() => {
    hook.result.current.start({ mode: 'reading', cards, seed: 1, plan: SEEN, introduceWords: false });
  });
  await waitFor(() => expect(hook.result.current.snapshot.status).toBe('playing'), { timeout: 3000 });
  return hook;
}

describe('useEngine: looking away pauses the run', () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => {
    delete (document as { hidden?: boolean }).hidden;
    vi.restoreAllMocks();
  });

  it('pauses when the window loses focus, and stays paused until unpaused', async () => {
    const { result } = await startRun();
    act(() => { window.dispatchEvent(new Event('blur')); });
    expect(result.current.snapshot.status).toBe('paused');
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(result.current.snapshot.status).toBe('paused');
    act(() => { result.current.unpause(); });
    expect(result.current.snapshot.status).toBe('playing');
  });

  it('pauses when the tab is hidden, but not on a visibility change that leaves it showing', async () => {
    const { result } = await startRun();
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(result.current.snapshot.status).toBe('playing');
    setHidden(true);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(result.current.snapshot.status).toBe('paused');
  });

  it('stops listening once the run is torn down', async () => {
    const { result, unmount } = await startRun();
    unmount();
    window.dispatchEvent(new Event('blur'));
    expect(result.current.snapshot.status).toBe('playing');
  });
});
