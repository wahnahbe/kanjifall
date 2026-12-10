// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDataCache } from '../../data/loader';
import { resetSettingsCache } from '../../data/settings';
import type { Card, EngineSnapshot } from '../../engine/types';
import { BACKDROPS } from '../../render/inkBackdrop';

const start = vi.fn();
let mockSnapshot: EngineSnapshot;

vi.mock('../useEngine', () => ({
  useEngine: () => ({ snapshot: mockSnapshot, hostRef: { current: null }, start, resume: vi.fn(), introCards: [] }),
  isGameKey: () => false,
}));
// The results arrive at once (see App.replayPlan.test.tsx).
vi.mock('../runEndBeat', () => ({ useRunEndBeat: () => false }));

import App from '../../App';

const CARD: Card = {
  id: 'a', kanji: '字', kana: ['かな'], gloss: 'a', pos: 'n', jlpt: 4, source: 'jlpt', tier: 1,
};
const playing: EngineSnapshot = {
  status: 'playing', mode: 'reading', score: 0, lives: 3, wave: 1, combo: 0,
  kills: 0, wrongSubmits: 0, maxCombo: 0, bufferKana: '', bufferRomaji: '',
  lockedIds: [], missed: [], timeMs: 0, maxWaves: 0, cleared: false,
};

/** jsdom never loads an image; every one made here loads on the next turn. */
class LoadedImage {
  static requested: string[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(value: string) {
    LoadedImage.requested.push(value);
    queueMicrotask(() => this.onload?.());
  }
}

describe('App plays a run in front of its pool\'s backdrop', () => {
  beforeEach(() => {
    start.mockClear();
    localStorage.clear();
    resetSettingsCache();
    clearDataCache();
    LoadedImage.requested = [];
    mockSnapshot = playing;
    vi.stubGlobal('Image', LoadedImage);
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      const u = String(url);
      const json = (body: unknown) =>
        Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);
      if (u.includes('/api/runs/best')) return json({ best: null });
      if (u.includes('/api/plan')) return json({ newCardIds: [], seenCards: [{ id: 'a', weight: 1 }], tiers: [], runBudget: 0 });
      if (u.includes('/data/jlpt-')) return json({ listVersion: 'v1', level: 4, cards: [CARD] });
      if (u.includes('/api/stats/owed')) return json([]);
      return Promise.reject(new Error(`unhandled fetch in test: ${u}`));
    }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    resetSettingsCache();
  });

  it('fetches the level\'s picture when its run begins, and takes it down on leaving', async () => {
    window.history.pushState({}, '', '/?mode=reading&pool=n4');
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    const backdrop = await screen.findByTestId('ink-backdrop');
    expect(backdrop.dataset.backdrop).toBe('n4');
    // (The HUD warms an ink sheet of its own through `Image` too.)
    expect(LoadedImage.requested.filter((src) => src.startsWith('/fx/backdrop/'))).toEqual([BACKDROPS.n4.image]);
    expect(screen.getByTestId('atmosphere').contains(backdrop)).toBe(true);

    // Out of the run: the title has the atmosphere and no place.
    mockSnapshot = { ...playing, status: 'gameOver' };
    await act(async () => {
      (start.mock.calls[0][0] as { onEvent?: (e: unknown, s: unknown) => void }).onEvent?.(
        { type: 'gameOver', score: 0, wave: 1, ownedIds: [] }, { words: [], snapshot: mockSnapshot },
      );
      await Promise.resolve();
    });
    rerender(<App />);
    await userEvent.click(screen.getByRole('button', { name: /^title$/i }));
    expect(screen.getByTestId('atmosphere').dataset.scene).toBe('title');
    expect(screen.queryByTestId('ink-backdrop')).toBeNull();
  });
});
