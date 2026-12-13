// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDataCache } from '../../data/loader';
import { kanjiAnswer } from '../../engine/matcher';
import type { AirborneWord, Card, EngineSnapshot } from '../../engine/types';
import { KANJI_NO_SERVER_NOTICE } from '../../kanjiMode';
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

/** Eight words of one kanji each, plus 学校, which has two. */
const single = (i: number): Card => ({
  id: `w${i}`, kanji: String.fromCodePoint(0x4e00 + i), kana: ['かな'], gloss: `w${i}`, pos: 'n', jlpt: 5, source: 'jlpt', tier: 1,
});
const gakkou: Card = { id: 'gakkou', kanji: '学校', kana: ['がっこう'], gloss: 'school', pos: 'n', jlpt: 5, source: 'jlpt', tier: 1 };
const pool: Card[] = [...Array.from({ length: 8 }, (_, i) => single(i)), gakkou];

const snap = (over: Partial<EngineSnapshot>): EngineSnapshot => ({
  status: 'playing', mode: 'kanji', score: 0, lives: 3, wave: 1, combo: 0,
  kills: 0, wrongSubmits: 0, maxCombo: 0, bufferKana: '', bufferRomaji: '',
  lockedIds: [], missed: [], timeMs: 0, maxWaves: 0, cleared: false, ...over,
});

/** The pool file and the plan (null: the server is not answering). */
function stubFetch(plan: { newCardIds: string[]; seenCards: { id: string; weight: number }[]; tiers?: unknown[] } | null) {
  const fetchMock = vi.fn((url: string) => {
    const u = String(url);
    const json = (body: unknown) =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);
    if (u.includes('/data/jlpt-')) return json({ listVersion: 'v1', level: 5, cards: pool });
    if (u.includes('/api/plan') && plan !== null) return json({ tiers: [], runBudget: 0, ...plan });
    return Promise.reject(new Error(`unhandled fetch in test: ${u}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const seenAll = { newCardIds: [], seenCards: pool.map((c) => ({ id: c.id, weight: 1 })) };

const falling = (char: string, source: Card): AirborneWord => ({
  instanceId: 1, card: source, lane: 0, x: 0.5, y: 1, speed: 0.1, spawnedAt: 0, firstKeyAt: null,
  backspaceCount: 0, hintShown: false, wasTargeted: false, light: 'plain', comeback: false,
  kanji: { char, meaning: null }, answers: [kanjiAnswer(source)],
});
const options = (startCall: number) => start.mock.calls[startCall]?.[0] as RunOptions;
function land(startCall: number, char: string, source: Card): void {
  options(startCall).onEvent?.(
    { type: 'wordMissed', word: falling(char, source), lapse: false, light: 'plain' },
    { words: [], snapshot: mockSnapshot },
  );
}

beforeEach(() => {
  start.mockClear();
  localStorage.clear();
  clearDataCache();
  window.history.pushState({}, '', '/?mode=kanji&pool=n5');
});
afterEach(() => vi.unstubAllGlobals());

describe('App starts a kanji-mode run', () => {
  it('?mode=kanji is a mode: the run starts in it, over the pool, with the pool as its answers', async () => {
    const fetchMock = stubFetch(seenAll);
    mockSnapshot = snap({});
    render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    const run = options(0);
    expect(run.mode).toBe('kanji');
    expect(run.cards).toEqual(pool);
    expect(run.answerCards).toEqual(pool);
    expect(run.kanjiOnly).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith('/api/plan?pool=n5&mode=kanji');
    // Its best is its own: asked for by mode.
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/api/runs/best') && String(u).includes('mode=kanji'))).toBe(true);
  });

  it('does not ask the server what is owed: a kanji debt is the sitting’s', async () => {
    const fetchMock = stubFetch(seenAll);
    mockSnapshot = snap({});
    render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/api/stats/owed'))).toBe(false);
  });

  it('shows no new-word notice: the plan’s news about introductions is not this mode’s', async () => {
    // A gated plan with nothing new reads "Tier 1 isn't solid yet" in Reading.
    stubFetch({ ...seenAll, tiers: [{ level: 5, index: 1, totalTiers: 3, size: 10, solid: 2, amnestied: 0, unreachable: 0 }] });
    mockSnapshot = snap({});
    render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('plan-notice')).toBeNull();
  });

  it('refuses a run with too few met kanji, and sends the player to the chooser to read why', async () => {
    stubFetch({ newCardIds: ['w3'], seenCards: [{ id: 'w0', weight: 1 }, { id: 'w1', weight: 1 }] });
    mockSnapshot = snap({ status: 'idle' });
    render(<App />);
    const error = await screen.findByTestId('load-error');
    expect(error).toHaveTextContent('you have 2 so far');
    expect(error).toHaveTextContent('play Reading first');
    expect(screen.getByTestId('setup')).toBeInTheDocument();
    expect(start).not.toHaveBeenCalled();
  });

  it('without the server plays the whole pool and says so', async () => {
    stubFetch(null);
    mockSnapshot = snap({});
    render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(options(0).plan).toBeUndefined();
    expect(screen.getByTestId('plan-notice')).toHaveTextContent(KANJI_NO_SERVER_NOTICE);
  });
});

describe('App: a kanji-mode results screen and its revenge round', () => {
  it('lists the dropped kanji, and the revenge round drops exactly those out of their words, any pool word answering', async () => {
    stubFetch(seenAll);
    mockSnapshot = snap({});
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));

    // Both kanji of 学校 land, and one other.
    land(0, '学', gakkou);
    land(0, '校', gakkou);
    land(0, single(2).kanji!, single(2));
    mockSnapshot = snap({ status: 'gameOver', missed: [gakkou, gakkou, single(2)] });
    rerender(<App />);

    const rows = within(screen.getByTestId('results-lists')).getAllByRole('row');
    expect(rows.map((r) => within(r).getByTestId('missed-kanji').textContent)).toEqual([single(2).kanji, '校', '学']);
    expect(rows[1]).toHaveTextContent('学校');
    expect(screen.getByTestId('revenge-button')).toHaveTextContent('Revenge round (3)');

    await userEvent.click(screen.getByTestId('revenge-button'));
    expect(start).toHaveBeenCalledTimes(2);
    const revenge = options(1);
    expect(revenge.mode).toBe('kanji');
    // Three kanji from two words: each word is in the round once.
    expect(revenge.cards.map((c) => c.id)).toEqual(['w2', 'gakkou']);
    expect(revenge.kanjiOnly).toEqual([single(2).kanji, '校', '学']);
    // Any word of the pool just played may answer, not only the two that fall.
    expect(revenge.answerCards!.map((c) => c.id).sort()).toEqual(pool.map((c) => c.id).sort());
    // Both words can spawn: the plan holds them as seen.
    expect(revenge.plan!.seenCards.map((s) => s.id)).toEqual(expect.arrayContaining(['w2', 'gakkou']));
    expect(revenge.config).toMatchObject({ maxWaves: 5 });
  });

  it('playing the revenge round again keeps its kanji and its answers', async () => {
    stubFetch(seenAll);
    mockSnapshot = snap({});
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    land(0, '学', gakkou);
    mockSnapshot = snap({ status: 'gameOver', missed: [gakkou] });
    rerender(<App />);
    await userEvent.click(screen.getByTestId('revenge-button'));
    await userEvent.click(screen.getByRole('button', { name: 'Play again' }));
    expect(start).toHaveBeenCalledTimes(3);
    expect(options(2).kanjiOnly).toEqual(['学']);
    expect(options(2).cards.map((c) => c.id)).toEqual(['gakkou']);
    expect(options(2).answerCards).toHaveLength(pool.length);
  });

  it('a kanji cleared later in the sitting is no longer listed', async () => {
    stubFetch(seenAll);
    mockSnapshot = snap({});
    const { rerender } = render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    land(0, '学', gakkou);
    land(0, '校', gakkou);
    // 学 comes down again from another word and is cleared with 学校.
    options(0).onEvent?.(
      { type: 'wordKilled', word: falling('学', single(0)), msToKill: 500, msOnWord: 500, points: 100, speedBonus: 0, combo: 1, relit: false, answer: gakkou },
      { words: [], snapshot: mockSnapshot },
    );
    mockSnapshot = snap({ status: 'gameOver', missed: [gakkou, gakkou] });
    rerender(<App />);
    expect(screen.getAllByTestId('missed-kanji').map((el) => el.textContent)).toEqual(['校']);
  });
});
