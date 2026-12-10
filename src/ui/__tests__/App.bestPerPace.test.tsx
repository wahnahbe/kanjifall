// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDataCache } from '../../data/loader';
import { updateSettings } from '../../data/settings';
import type { Card, EngineSnapshot } from '../../engine/types';
import type { RunOptions } from '../useEngine';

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
  id: 'a', kanji: '字', kana: ['かな'], gloss: 'a', pos: 'n', jlpt: 5, source: 'jlpt', tier: 1,
};

const snap = (over: Partial<EngineSnapshot>): EngineSnapshot => ({
  status: 'playing', mode: 'reading', score: 0, lives: 3, wave: 1, combo: 0,
  kills: 0, wrongSubmits: 0, maxCombo: 0, bufferKana: '', bufferRomaji: '',
  lockedIds: [], missed: [], timeMs: 0, maxWaves: 0, cleared: false, ...over,
});

/** The server's best per pace (as the `pace` query names it); `onBest` runs
 *  while that request is in flight. */
function stubFetch(bestByPace: Record<string, number | null>, onBest?: () => void) {
  const fetchMock = vi.fn((url: string) => {
    const u = String(url);
    const json = (body: unknown) =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);
    if (u.includes('/api/runs/best')) {
      onBest?.();
      const pace = new URL(u, 'http://localhost').searchParams.get('pace') ?? 'none';
      return json({ best: bestByPace[pace] ?? null });
    }
    if (u.includes('/api/plan')) {
      return json({ newCardIds: [], seenCards: [{ id: 'a', weight: 1 }], tiers: [], runBudget: 0 });
    }
    if (u.includes('/data/jlpt-')) return json({ listVersion: 'v1', level: 5, cards: [CARD] });
    if (u.includes('/api/stats/owed')) return json([]);
    return Promise.reject(new Error(`unhandled fetch in test: ${u}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const bestUrls = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('/api/runs/best'));
const options = (startCall: number) => start.mock.calls[startCall]?.[0] as RunOptions;

function endRun(startCall: number, score: number, rerender: (ui: ReactElement) => void): void {
  mockSnapshot = snap({ status: 'gameOver', score });
  options(startCall).onEvent?.(
    { type: 'gameOver', score, wave: 1, ownedIds: [] },
    { words: [], snapshot: mockSnapshot },
  );
  rerender(<App />);
}

async function freshRunFromTitle(startCalls: number): Promise<void> {
  mockSnapshot = snap({ status: 'playing' });
  await userEvent.click(screen.getByRole('button', { name: /^title$/i }));
  await userEvent.click(await screen.findByTestId('start-button'));
  await userEvent.click(await screen.findByTestId('begin-button'));
  await waitFor(() => expect(start).toHaveBeenCalledTimes(startCalls));
}

beforeEach(() => {
  start.mockClear();
  localStorage.clear();
  updateSettings({ startPace: 'normal' });
  clearDataCache();
  window.history.pushState({}, '', '/?mode=reading&pool=n5');
});
afterEach(() => {
  vi.unstubAllGlobals();
  updateSettings({ startPace: 'normal' });
});

describe('App keeps the best score per starting pace', () => {
  it('a normal-pace run asks for and shows the normal-pace best', async () => {
    const fetchMock = stubFetch({ 0: 500, 8: 9000 });
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(bestUrls(fetchMock)).toEqual(['/api/runs/best?pool=n5&mode=reading&pace=0']);
    expect(options(0).config?.paceWaveOffset).toBeUndefined();

    endRun(0, 300, rerender);
    expect(screen.getByTestId('best-score')).toHaveTextContent('Best 500');
  });

  it('a faster run asks for the faster best, and a score that beats only the normal one is no new best', async () => {
    updateSettings({ startPace: 'faster' });
    const fetchMock = stubFetch({ 0: 500, 8: 9000 });
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(bestUrls(fetchMock)).toEqual(['/api/runs/best?pool=n5&mode=reading&pace=8']);
    expect(options(0).config?.paceWaveOffset).toBe(8);

    endRun(0, 4000, rerender);
    expect(screen.getByTestId('best-score')).toHaveTextContent('Best 9000');
  });

  it('a best set at one pace is not the score to beat at another, and comes back with its own pace', async () => {
    updateSettings({ startPace: 'faster' });
    stubFetch({}); // the server knows of no run at any pace
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    endRun(0, 4000, rerender);
    expect(screen.queryByTestId('best-score')).toBeNull(); // the first faster run: nothing to beat

    // Play again at the same pace: the page remembers 4000 without asking.
    mockSnapshot = snap({ status: 'playing' });
    await userEvent.click(screen.getByRole('button', { name: /play again/i }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    endRun(1, 100, rerender);
    expect(screen.getByTestId('best-score')).toHaveTextContent('Best 4000');

    // Back at the normal pace, 4000 is another game's score.
    updateSettings({ startPace: 'normal' });
    await freshRunFromTitle(3);
    expect(options(2).config?.paceWaveOffset).toBeUndefined();
    endRun(2, 200, rerender);
    expect(screen.queryByTestId('best-score')).toBeNull();

    // And the faster best is still there when the pace returns.
    updateSettings({ startPace: 'faster' });
    await freshRunFromTitle(4);
    endRun(3, 5000, rerender);
    expect(screen.getByTestId('best-score')).toHaveTextContent('New best · was 4000');
  });

  it('the pace is read once per fresh run: changed while the pool loads, the run and its best still agree', async () => {
    updateSettings({ startPace: 'fast' });
    // The setting flips while the best is being fetched.
    const fetchMock = stubFetch({ 0: 500, 4: 2000, 8: 9000 }, () => updateSettings({ startPace: 'faster' }));
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(bestUrls(fetchMock)).toEqual(['/api/runs/best?pool=n5&mode=reading&pace=4']);
    expect(options(0).config?.paceWaveOffset).toBe(4);

    endRun(0, 100, rerender);
    expect(screen.getByTestId('best-score')).toHaveTextContent('Best 2000');
  });
});
