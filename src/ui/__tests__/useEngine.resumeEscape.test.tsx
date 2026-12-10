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

import { RESUME_ESCAPE_GRACE_MS, useEngine } from '../useEngine';

const cards: Card[] = [
  { id: 'neko', kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'n', jlpt: 5, source: 'jlpt' },
];
// One new card, so wave 1 opens behind its intro pause and resume() ends it.
const PLAN: EnginePlan = { newCardIds: ['neko'], seenCards: [], runBudget: 1, perWaveNewCap: 1 };

/** Returns whether the hook consumed the key (preventDefault). */
const press = (key: string): boolean => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => { window.dispatchEvent(event); });
  return event.defaultPrevented;
};

/** The hook's clock (performance.now), frozen and moved by hand. The engine
 *  is not on it: its ticks take their time from requestAnimationFrame. */
let now = 0;

/** A run sitting in wave 1's intro pause, resumed at `now`. */
async function resumedRun() {
  const hook = renderHook(() => useEngine());
  act(() => { hook.result.current.hostRef(document.createElement('div')); });
  act(() => {
    hook.result.current.start({ mode: 'reading', cards, seed: 1, plan: PLAN });
  });
  await waitFor(() => expect(hook.result.current.snapshot.status).toBe('waveIntro'), { timeout: 3000 });
  now = 10_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  act(() => { hook.result.current.resume(); });
  expect(hook.result.current.snapshot.status).toBe('playing');
  return hook;
}

describe('useEngine: an Escape left over from the ceremony does not pause the wave', () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.restoreAllMocks());

  it('ignores Escape with nothing typed just after the wave resumes', async () => {
    const { result } = await resumedRun();
    now += RESUME_ESCAPE_GRACE_MS - 1;
    // Swallowed, not passed through: the browser must not act on it either.
    expect(press('Escape')).toBe(true);
    expect(result.current.snapshot.status).toBe('playing');
  });

  it('pauses on Escape once the grace window is over', async () => {
    const { result } = await resumedRun();
    now += RESUME_ESCAPE_GRACE_MS;
    press('Escape');
    expect(result.current.snapshot.status).toBe('paused');
  });

  it('still clears a typed buffer inside the window, and the next Escape there does not pause', async () => {
    const { result } = await resumedRun();
    now += 50;
    press('n');
    expect(result.current.snapshot.bufferRomaji).toBe('n');
    press('Escape');
    expect(result.current.snapshot.bufferRomaji).toBe('');
    expect(result.current.snapshot.status).toBe('playing');
    press('Escape');
    expect(result.current.snapshot.status).toBe('playing');
  });

  it('leaves the focus-loss pause alone inside the window', async () => {
    const { result } = await resumedRun();
    act(() => { window.dispatchEvent(new Event('blur')); });
    expect(result.current.snapshot.status).toBe('paused');
  });

  it('applies to the resume from a wave intro only: Escape pauses again right after an unpause', async () => {
    const { result } = await resumedRun();
    now += RESUME_ESCAPE_GRACE_MS;
    press('Escape');
    expect(result.current.snapshot.status).toBe('paused');
    press('Escape');
    expect(result.current.snapshot.status).toBe('playing');
    press('Escape');
    expect(result.current.snapshot.status).toBe('paused');
  });
});
