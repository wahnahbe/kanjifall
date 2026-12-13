// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDataCache } from '../../data/loader';
import { DEFAULT_CONFIG, REVENGE_CONFIG } from '../../engine/constants';
import { mulberry32 } from '../../engine/rng';
import { Spawner } from '../../engine/Spawner';
import type { AirborneWord, Card, EngineSnapshot } from '../../engine/types';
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

const card = (id: string): Card => ({
  id, kanji: `字${id}`, kana: ['かな'], gloss: id, pos: 'n', jlpt: 5, source: 'jlpt', tier: 1,
});

const snap = (over: Partial<EngineSnapshot>): EngineSnapshot => ({
  status: 'playing', mode: 'reading', score: 0, lives: 3, wave: 1, combo: 0,
  kills: 0, wrongSubmits: 0, maxCombo: 0, bufferKana: '', bufferRomaji: '',
  lockedIds: [], missed: [], timeMs: 0, maxWaves: 0, cleared: false, ...over,
});

interface Owed { cardId: string; drops: number; forgot: boolean; lastDroppedAt: number }

/** The pool file, the plan, and the owed list (null: that endpoint is down). */
function stubFetch(
  pool: Card[],
  plan: { newCardIds: string[]; seenCards: { id: string; weight: number }[] },
  owed: Owed[] | null,
) {
  const fetchMock = vi.fn((url: string) => {
    const u = String(url);
    const json = (body: unknown) =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);
    if (u.includes('/api/plan')) return json({ ...plan, tiers: [], runBudget: 0 });
    if (u.includes('/data/jlpt-')) return json({ listVersion: 'v1', level: 5, cards: pool });
    if (u.includes('/api/stats/owed') && owed !== null) return json(owed);
    return Promise.reject(new Error(`unhandled fetch in test: ${u}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const airborne = (c: Card): AirborneWord => ({
  instanceId: 1, card: c, lane: 0, x: 0.5, y: 1, speed: 0.1, spawnedAt: 0, firstKeyAt: null,
  backspaceCount: 0, hintShown: false, wasTargeted: false, light: 'plain', comeback: false,
});
const options = (startCall: number) => start.mock.calls[startCall]?.[0] as RunOptions;
function dropWord(startCall: number, c: Card): void {
  options(startCall).onEvent?.(
    { type: 'wordMissed', word: airborne(c), lapse: false, light: 'plain' },
    { words: [], snapshot: mockSnapshot },
  );
}
function clearWord(startCall: number, c: Card): void {
  options(startCall).onEvent?.(
    { type: 'wordKilled', word: airborne(c), msToKill: 500, msOnWord: 500, points: 100, speedBonus: 0, combo: 1, relit: false },
    { words: [], snapshot: mockSnapshot },
  );
}

beforeEach(() => {
  start.mockClear();
  localStorage.clear();
  // Each test serves its own cards; the loader would keep the first test's.
  clearDataCache();
  window.history.pushState({}, '', '/?mode=reading&pool=n5');
});
afterEach(() => vi.unstubAllGlobals());

/**
 * A reload empties the page's revenge pool; the server still knows which
 * words were dropped and not cleared. A fresh run asks for them and puts them
 * back, so the first results screen after a reload still offers them.
 */
describe('App restores the revenge pool from the server when a fresh run begins', () => {
  it('owed words are back on the first results screen, and every one of them can fall in the revenge round', async () => {
    const seen = card('seen');
    const locked = card('locked'); // in neither plan list: locked until revenge unlocks it
    const parked = card('parked'); // the plan still holds it as new
    const other = card('other');
    const fetchMock = stubFetch(
      [seen, locked, parked, other],
      { newCardIds: ['parked'], seenCards: [{ id: 'seen', weight: 1 }, { id: 'other', weight: 1 }] },
      [
        { cardId: 'locked', drops: 2, forgot: true, lastDroppedAt: 400 },
        { cardId: 'parked', drops: 1, forgot: false, lastDroppedAt: 300 },
        { cardId: 'not-in-this-pool', drops: 1, forgot: false, lastDroppedAt: 200 },
        { cardId: 'seen', drops: 1, forgot: false, lastDroppedAt: 100 },
      ],
    );
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith('/api/stats/owed?mode=reading');

    // The run drops nothing itself: whatever is owed came from the server.
    mockSnapshot = snap({ status: 'gameOver', missed: [] });
    rerender(<App />);
    expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (2)');
    const rows = within(screen.getByTestId('results')).getAllByRole('row');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('locked'),
      expect.stringContaining('seen'),
    ]);
    expect(within(rows[0]).getByTestId('drops')).toHaveTextContent('×2');
    expect(within(rows[0]).getByTestId('forgot')).toBeInTheDocument();
    expect(within(rows[1]).queryByTestId('drops')).toBeNull();
    expect(within(rows[1]).queryByTestId('forgot')).toBeNull();

    await userEvent.click(screen.getByTestId('revenge-button'));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    const revenge = options(1);
    expect(revenge.cards.map((c) => c.id)).toEqual(['locked', 'seen']);
    expect(revenge.plan?.newCardIds).toEqual(['parked']);
    // Not just listed: the real Spawner, given this plan, drops both.
    const wave = new Spawner(revenge.cards, mulberry32(1), { ...DEFAULT_CONFIG, ...REVENGE_CONFIG }, revenge.plan!).planWave(1);
    expect(new Set(wave.cards.map((c) => c.id))).toEqual(new Set(['locked', 'seen']));
  });

  it('with the owed endpoint down the run starts all the same, and nothing is owed', async () => {
    const a = card('a');
    stubFetch([a], { newCardIds: [], seenCards: [{ id: 'a', weight: 1 }] }, null);
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    mockSnapshot = snap({ status: 'gameOver', missed: [] });
    rerender(<App />);
    expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (0)');
  });

  it('the page knows better than a server that is behind: its own drops lead, and a word it saw cleared stays cleared', async () => {
    const a = card('a');
    const b = card('b');
    const c = card('c');
    const pool = [a, b, c];
    const plan = { newCardIds: [], seenCards: pool.map((x) => ({ id: x.id, weight: 1 })) };
    // Nothing owed when the page loads.
    stubFetch(pool, plan, []);
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // Run 1 drops a once and clears b.
    dropWord(0, a);
    clearWord(0, b);
    mockSnapshot = snap({ status: 'gameOver', missed: [a] });
    rerender(<App />);
    expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (1)');

    // The server has not heard of b's kill, counts a differently, and owes c
    // from before the page loaded.
    stubFetch(pool, plan, [
      { cardId: 'b', drops: 1, forgot: false, lastDroppedAt: 300 },
      { cardId: 'a', drops: 5, forgot: true, lastDroppedAt: 200 },
      { cardId: 'c', drops: 1, forgot: false, lastDroppedAt: 100 },
    ]);
    await userEvent.click(screen.getByRole('button', { name: /^title$/i }));
    await userEvent.click(await screen.findByTestId('start-button'));
    await userEvent.click(await screen.findByTestId('begin-button'));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));

    await waitFor(() => expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (2)'));
    const rows = within(screen.getByTestId('results')).getAllByRole('row');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('a'),
      expect.stringContaining('c'),
    ]);
    expect(within(rows[0]).queryByTestId('drops')).toBeNull();
    expect(within(rows[0]).queryByTestId('forgot')).toBeNull();
  });
});

/**
 * A debt belongs to a mode, on the page as on the server: reading a word is
 * not recalling it. The page keeps one pool for the sitting, each entry in
 * the mode it was dropped in, and a results screen lists and replays only its
 * own run's mode.
 */
describe('App keeps the revenge pool per mode', () => {
  /** Like stubFetch, with a separate owed list for each mode. */
  function stubFetchByMode(pool: Card[], owed: { reading: Owed[]; recall: Owed[] }) {
    const fetchMock = vi.fn((url: string) => {
      const u = String(url);
      const json = (body: unknown) =>
        Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);
      if (u.includes('/api/plan')) {
        return json({ newCardIds: [], seenCards: pool.map((x) => ({ id: x.id, weight: 1 })), tiers: [], runBudget: 0 });
      }
      if (u.includes('/data/jlpt-')) return json({ listVersion: 'v1', level: 5, cards: pool });
      if (u.includes('/api/stats/owed?mode=recall')) return json(owed.recall);
      if (u.includes('/api/stats/owed?mode=reading')) return json(owed.reading);
      return Promise.reject(new Error(`unhandled fetch in test: ${u}`));
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }
  /** From a results screen: back to the title and into a fresh run of `mode`. */
  async function freshRun(mode: 'reading' | 'recall', startCalls: number): Promise<void> {
    await userEvent.click(screen.getByRole('button', { name: /^title$/i }));
    await userEvent.click(await screen.findByTestId('start-button'));
    await userEvent.click(await screen.findByTestId(`mode-${mode}`));
    await userEvent.click(await screen.findByTestId('begin-button'));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(startCalls));
    expect(options(startCalls - 1).mode).toBe(mode);
  }
  const rowTexts = () =>
    within(screen.getByTestId('results')).queryAllByRole('row').map((r) => r.textContent);

  it('a word dropped in reading is not shown or replayed in recall, and a recall kill does not settle it', async () => {
    const a = card('a');
    const b = card('b');
    const c = card('c');
    const pool = [a, b, c];
    stubFetchByMode(pool, { reading: [], recall: [] });
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // Reading run: a and b fall.
    dropWord(0, a);
    dropWord(0, b);
    mockSnapshot = snap({ status: 'gameOver', missed: [a, b] });
    rerender(<App />);
    expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (2)');

    // Recall run: a is cleared there, c falls. The run is still on screen
    // (the mocked snapshot stays at gameOver), so its results show at once.
    mockSnapshot = snap({ status: 'gameOver', mode: 'recall', missed: [c] });
    await freshRun('recall', 2);
    clearWord(1, a);
    dropWord(1, c);
    await waitFor(() => expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (1)'));
    expect(rowTexts()).toEqual([expect.stringContaining('c')]);

    // The revenge round is recall's: recall's one word, in recall.
    await userEvent.click(screen.getByTestId('revenge-button'));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(3));
    expect(options(2).mode).toBe('recall');
    expect(options(2).cards.map((x) => x.id)).toEqual(['c']);
    // Its kill settles recall's debt and leaves reading's alone.
    clearWord(2, c);
    await waitFor(() => expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (0)'));
    expect(rowTexts()).toEqual([]);

    // Back in reading, both words are still owed: the recall kill of a did
    // not settle it, and the reading drops kept their order.
    mockSnapshot = snap({ status: 'gameOver', mode: 'reading', missed: [] });
    await freshRun('reading', 4);
    await waitFor(() => expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (2)'));
    expect(rowTexts()).toEqual([expect.stringContaining('b'), expect.stringContaining('a')]);
    await userEvent.click(screen.getByTestId('revenge-button'));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(5));
    expect(options(4).mode).toBe('reading');
    expect(options(4).cards.map((x) => x.id)).toEqual(['b', 'a']);
  });

  it('the same word can be owed in both modes; each mode restores its own list, and "seen cleared" is per mode', async () => {
    const a = card('a');
    const b = card('b');
    const pool = [a, b];
    // The server owes a in recall (twice, forgotten) and, being a moment
    // behind, still lists b as owed in both modes.
    const fetchMock = stubFetchByMode(pool, {
      reading: [{ cardId: 'b', drops: 1, forgot: false, lastDroppedAt: 100 }],
      recall: [
        { cardId: 'a', drops: 2, forgot: true, lastDroppedAt: 200 },
        { cardId: 'b', drops: 1, forgot: false, lastDroppedAt: 100 },
      ],
    });
    mockSnapshot = snap({ status: 'playing' });
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // Reading run: b (restored from the server) is cleared, a falls once.
    clearWord(0, b);
    dropWord(0, a);
    mockSnapshot = snap({ status: 'gameOver', missed: [a] });
    rerender(<App />);
    expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (1)');
    expect(within(screen.getByTestId('results')).queryByTestId('drops')).toBeNull();

    // Recall: a is restored there too, with recall's own count and mark, next
    // to its reading entry; and b, cleared in reading only, is still owed.
    mockSnapshot = snap({ status: 'gameOver', mode: 'recall', missed: [] });
    await freshRun('recall', 2);
    expect(fetchMock).toHaveBeenCalledWith('/api/stats/owed?mode=recall');
    await waitFor(() => expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (2)'));
    const rows = within(screen.getByTestId('results')).getAllByRole('row');
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('a'), expect.stringContaining('b')]);
    expect(within(rows[0]).getByTestId('drops')).toHaveTextContent('×2');
    expect(within(rows[0]).getByTestId('forgot')).toBeInTheDocument();

    // Reading again: the server still lists b, but this page saw it cleared
    // in reading, so only a is owed, as the page counted it.
    mockSnapshot = snap({ status: 'gameOver', mode: 'reading', missed: [] });
    await freshRun('reading', 3);
    await waitFor(() => expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (1)'));
    expect(rowTexts()).toEqual([expect.stringContaining('a')]);
    expect(within(screen.getByTestId('results')).queryByTestId('drops')).toBeNull();
    expect(within(screen.getByTestId('results')).queryByTestId('forgot')).toBeNull();
  });
});
