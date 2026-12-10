// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAILY_CONFIG, DAILY_NOTICE, DAILY_OFFLINE, dailyPlan } from '../../daily';
import { clearDataCache } from '../../data/loader';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import type { Card, EngineSnapshot } from '../../engine/types';
import { DAILY, dailySeed, type Daily } from '../../shared/daily';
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

const card = (id: string, jlpt: Card['jlpt'] = 5): Card => ({
  id, kanji: `字${id}`, kana: ['かな'], gloss: id, pos: 'n', jlpt, source: 'jlpt', tier: 1,
});
// The level file holds more than the day's words, in another order.
const N5 = Array.from({ length: 30 }, (_, i) => card(`w${i}`));
const TODAYS = N5.slice(5, 5 + DAILY.wordCount).reverse();

const daily = (over: Partial<Daily> = {}): Daily => ({
  date: '2026-12-09', pool: 'daily:2026-12-09', mode: 'recall', seed: dailySeed('2026-12-09'),
  available: true, wordCount: DAILY.wordCount, eligible: 30,
  cards: TODAYS.map((c, i) => ({ id: c.id, owned: i % 2 === 0 })),
  tries: 0, best: null, completed: false, ...over,
});

const snap = (over: Partial<EngineSnapshot>): EngineSnapshot => ({
  status: 'playing', mode: 'recall', score: 0, lives: 3, wave: 1, combo: 0,
  kills: 0, wrongSubmits: 0, maxCombo: 0, bufferKana: '', bufferRomaji: '',
  lockedIds: [], missed: [], timeMs: 0, maxWaves: 5, cleared: false, ...over,
});

/** What /api/daily answers next: a challenge, or null for a server that is gone. */
let serverDaily: Daily | null;

function stubFetch() {
  const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
    const u = String(url);
    const json = (body: unknown) =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);
    if (u === '/api/daily' && serverDaily !== null) return json(serverDaily);
    if (u.includes('/data/jlpt-n5')) return json({ listVersion: 'v1', level: 5, cards: N5 });
    const level = /\/data\/jlpt-n(\d)/.exec(u);
    if (level !== null) {
      const n = Number(level[1]) as 4 | 3 | 2;
      return json({ listVersion: 'v1', level: n, cards: [card(`other-n${n}`, n)] });
    }
    if (u.includes('/api/plan')) return json({ newCardIds: [], seenCards: N5.map((c) => ({ id: c.id, weight: 1 })), tiers: [], runBudget: 0 });
    if (u.includes('/api/runs/best')) return json({ best: null });
    if (u.includes('/api/stats/owed')) return json([]);
    return Promise.reject(new Error(`unhandled fetch in test: ${u}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const urls = (fetchMock: ReturnType<typeof stubFetch>) => fetchMock.mock.calls.map(([u]) => String(u));
const options = (startCall: number) => start.mock.calls[startCall]?.[0] as RunOptions;

function endRun(startCall: number, score: number, rerender: (ui: ReactElement) => void, cleared = false): void {
  mockSnapshot = snap({ status: 'gameOver', score, cleared, wave: cleared ? 5 : 2 });
  options(startCall).onEvent?.(
    { type: 'gameOver', score, wave: mockSnapshot.wave, ownedIds: [] },
    { words: [], snapshot: mockSnapshot },
  );
  rerender(<App />);
}

async function pressDaily(startCalls: number): Promise<void> {
  mockSnapshot = snap({ status: 'playing' });
  const button = await screen.findByTestId('daily-button');
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  await waitFor(() => expect(start).toHaveBeenCalledTimes(startCalls));
}

async function tryAgain(startCalls: number): Promise<void> {
  mockSnapshot = snap({ status: 'playing' });
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(start).toHaveBeenCalledTimes(startCalls));
}

beforeEach(() => {
  start.mockClear();
  localStorage.clear();
  resetSettingsCache();
  clearDataCache();
  serverDaily = daily();
  mockSnapshot = snap({ status: 'idle' });
  window.history.pushState({}, '', '/');
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetSettingsCache();
});

describe("App starts the day's challenge from the title", () => {
  it("plays the server's words in the server's order, with the day's seed, mode, plan and cap", async () => {
    const fetchMock = stubFetch();
    render(<App />);
    await pressDaily(1);
    const run = options(0);
    expect(run.mode).toBe('recall');
    expect(run.seed).toBe(dailySeed('2026-12-09'));
    expect(run.cards.map((c) => c.id)).toEqual(TODAYS.map((c) => c.id));
    expect(run.plan).toEqual(dailyPlan(daily()));
    expect(run.config).toEqual(DAILY_CONFIG);
    expect(screen.getByTestId('plan-notice')).toHaveTextContent(DAILY_NOTICE);
    // Nothing of a normal run's planning is asked for: no plan, no pool best.
    expect(urls(fetchMock).some((u) => u.includes('/api/plan') || u.includes('/api/runs/best'))).toBe(false);
  });

  it('is recorded as a run of the day\'s own pool, at the normal pace', async () => {
    const fetchMock = stubFetch();
    render(<App />);
    await pressDaily(1);
    await waitFor(() => expect(urls(fetchMock)).toContain('/api/runs'));
    const [, init] = fetchMock.mock.calls.find(([u]) => String(u) === '/api/runs')!;
    expect(JSON.parse(String(init?.body))).toMatchObject({ pool: 'daily:2026-12-09', mode: 'recall', paceWaveOffset: 0 });
  });

  it('ignores the starting-pace setting: the config carries no offset and the run is recorded at pace 0', async () => {
    updateSettings({ startPace: 'faster' });
    const fetchMock = stubFetch();
    render(<App />);
    await pressDaily(1);
    expect(options(0).config).toEqual(DAILY_CONFIG);
    expect(options(0).config?.paceWaveOffset).toBeUndefined();
    await waitFor(() => expect(urls(fetchMock)).toContain('/api/runs'));
    const [, init] = fetchMock.mock.calls.find(([u]) => String(u) === '/api/runs')!;
    expect(JSON.parse(String(init?.body)).paceWaveOffset).toBe(0);
  });

  it('starts nothing, and says why on the title, when the server is gone by the time the entry is pressed', async () => {
    stubFetch();
    render(<App />);
    const button = await screen.findByTestId('daily-button');
    await waitFor(() => expect(button).toBeEnabled());
    serverDaily = null;
    await userEvent.click(button);
    await waitFor(() => expect(screen.getByTestId('title-daily')).toHaveTextContent(DAILY_OFFLINE));
    expect(start).not.toHaveBeenCalled();
    expect(screen.getByTestId('title')).toBeInTheDocument();
  });

  it('starts nothing when the page\'s word data lacks one of the day\'s words', async () => {
    stubFetch();
    serverDaily = daily({ cards: [...daily().cards.slice(1), { id: 'not-in-the-files', owned: false }] });
    render(<App />);
    const button = await screen.findByTestId('daily-button');
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    await waitFor(() => expect(screen.getByTestId('title-daily')).toHaveTextContent(/could not be loaded/));
    expect(start).not.toHaveBeenCalled();
  });
});

describe("App's results for a daily, and Try again", () => {
  it("counts the tries and keeps today's best across them, ahead of a server that has not heard yet", async () => {
    stubFetch();
    const { rerender } = render(<App />);
    await pressDaily(1);
    endRun(0, 800, rerender);
    expect(screen.getByTestId('daily-heading')).toHaveTextContent('Daily challenge over');
    expect(screen.getByTestId('daily-result')).toHaveTextContent('First try today');
    expect(screen.queryByTestId('revenge-button')).toBeNull();

    // The server has the first try by now.
    serverDaily = daily({ tries: 1, best: 800 });
    await tryAgain(2);
    // The same run again: same words, same order, same seed.
    expect(options(1).seed).toBe(options(0).seed);
    expect(options(1).cards).toEqual(options(0).cards);
    expect(options(1).plan).toEqual(options(0).plan);
    endRun(1, 900, rerender, true);
    expect(screen.getByTestId('daily-heading')).toHaveTextContent('Daily challenge complete');
    expect(screen.getByTestId('daily-result')).toHaveTextContent('Try 2 today · new best today, was 800');

    // The server still says one try and 800: the page knows better.
    await tryAgain(3);
    endRun(2, 850, rerender);
    expect(screen.getByTestId('daily-result')).toHaveTextContent("Try 3 today · today's best 900");
  });

  it("takes up the server's tries and best when the day was already played before this page", async () => {
    stubFetch();
    serverDaily = daily({ tries: 4, best: 2000 });
    const { rerender } = render(<App />);
    await pressDaily(1);
    endRun(0, 1500, rerender);
    expect(screen.getByTestId('daily-result')).toHaveTextContent("Try 5 today · today's best 2000");
  });

  it('Try again after midnight is the new day\'s challenge, on its first try', async () => {
    stubFetch();
    const { rerender } = render(<App />);
    await pressDaily(1);
    endRun(0, 800, rerender);

    serverDaily = daily({
      date: '2026-12-10', pool: 'daily:2026-12-10', mode: 'reading', seed: dailySeed('2026-12-10'),
      cards: N5.slice(0, DAILY.wordCount).map((c) => ({ id: c.id, owned: false })),
    });
    await tryAgain(2);
    expect(options(1).seed).toBe(dailySeed('2026-12-10'));
    expect(options(1).seed).not.toBe(options(0).seed);
    expect(options(1).mode).toBe('reading');
    expect(options(1).cards.map((c) => c.id)).toEqual(N5.slice(0, DAILY.wordCount).map((c) => c.id));
    endRun(1, 100, rerender);
    // Yesterday's 800 is not today's best.
    expect(screen.getByTestId('daily-result')).toHaveTextContent('First try today');
  });

  it('Try again with the server gone replays the run the page still holds', async () => {
    stubFetch();
    const { rerender } = render(<App />);
    await pressDaily(1);
    endRun(0, 800, rerender);
    serverDaily = null;
    await tryAgain(2);
    expect(options(1).seed).toBe(options(0).seed);
    expect(options(1).cards).toEqual(options(0).cards);
    expect(options(1).plan).toEqual(options(0).plan);
    expect(options(1).config).toEqual(DAILY_CONFIG);
    endRun(1, 700, rerender);
    expect(screen.getByTestId('daily-result')).toHaveTextContent("Try 2 today · today's best 800");
  });

  it('a second press while the challenge is being fetched starts one run, not two', async () => {
    stubFetch();
    const { rerender } = render(<App />);
    await pressDaily(1);
    endRun(0, 800, rerender);
    mockSnapshot = snap({ status: 'playing' });
    const again = screen.getByRole('button', { name: 'Try again' });
    again.click();
    again.click();
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(start).toHaveBeenCalledTimes(2);
  });
});

describe('a daily and the normal runs keep apart', () => {
  it("a daily's score is not a normal pool's best, and a normal run after it is a normal run", async () => {
    updateSettings({ startPace: 'fast' });
    const fetchMock = stubFetch();
    const { rerender } = render(<App />);
    await pressDaily(1);
    endRun(0, 99_999, rerender);

    mockSnapshot = snap({ status: 'playing', maxWaves: 0 });
    await userEvent.click(screen.getByRole('button', { name: 'Title' }));
    await userEvent.click(await screen.findByTestId('start-button'));
    await userEvent.click(await screen.findByTestId('mode-recall'));
    await userEvent.click(await screen.findByTestId('begin-button'));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
    const normal = options(1);
    // Endless, unseeded, at the pace the setting asks for: nothing of the daily's.
    expect(normal.seed).toBeUndefined();
    expect(normal.config).toEqual({ paceWaveOffset: 4 });
    expect(urls(fetchMock)).toContain('/api/runs/best?pool=n5&mode=recall&pace=4');

    endRun(1, 10, rerender);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Run over');
    expect(screen.queryByTestId('daily-result')).toBeNull();
    // The server knows no n5 best, and 99,999 was not one.
    expect(screen.queryByTestId('best-score')).toBeNull();
    expect(screen.getByTestId('revenge-button')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play again' })).toBeInTheDocument();
  });
});
