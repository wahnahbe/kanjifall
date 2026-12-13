// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSettingsCache, updateSettings } from '../../data/settings';
import type { Card, EngineSnapshot } from '../../engine/types';

const start = vi.fn();
let mockSnapshot: EngineSnapshot;

vi.mock('../useEngine', () => ({
  useEngine: () => ({ snapshot: mockSnapshot, hostRef: { current: null }, start, resume: vi.fn(), introCards: [] }),
  isGameKey: () => false,
}));

import App from '../../App';

const jlpt = (id: string): Card => ({ id, kanji: '字', kana: ['じ'], gloss: id, pos: 'n', jlpt: 5, source: 'jlpt' });
const custom: Card = { id: 'custom-abcdefabcdef', kanji: null, kana: ['ぺけ'], gloss: 'x', pos: 'unclassified', jlpt: null, source: 'custom' };

/** A server with list 3 (`customCards` and `jlptCardIds` as given), level
 *  files holding jlpt-a and jlpt-b, and nothing owed or planned. */
function stubServer(list: { customCards: Card[]; jlptCardIds: string[] }) {
  const fetchMock = vi.fn((url: string) => {
    const u = String(url);
    const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);
    if (u === '/api/lists/3/cards') return ok({ list: { id: 3, name: 'mine', updatedAt: 5 }, ...list });
    if (u === '/api/lists') return ok([]);
    if (u.includes('/api/plan')) return ok({ newCardIds: [], seenCards: [], runBudget: 0, tiers: [] });
    if (u.includes('/api/runs/best')) return ok({ best: null });
    if (u.includes('/api/stats/owed')) return ok([]);
    // One payload for all four level files, as App.listPool.test.tsx does.
    if (u.includes('/data/jlpt-')) return ok({ listVersion: 'v1', level: 5, cards: [{ ...jlpt('jlpt-a'), tier: 1 }, { ...jlpt('jlpt-b'), tier: 1 }] });
    return Promise.reject(new Error(`unhandled fetch: ${u}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  localStorage.clear();
  resetSettingsCache();
  start.mockClear();
  mockSnapshot = {
    status: 'playing', mode: 'listening', score: 0, lives: 3, wave: 1, combo: 0, kills: 0, wrongSubmits: 0,
    maxCombo: 0, bufferKana: '', bufferRomaji: '', lockedIds: [], missed: [], timeMs: 0, maxWaves: 0, cleared: false,
  };
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.pushState({}, '', '/');
  localStorage.clear();
  resetSettingsCache();
});

describe('App starts a listening run', () => {
  it('?mode=listening is a mode like the others: it asks the server in that mode and starts the run', async () => {
    window.history.pushState({}, '', '/?mode=listening&pool=list:3');
    const fetchMock = stubServer({ customCards: [], jlptCardIds: ['jlpt-a', 'jlpt-b'] });
    render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(start.mock.calls[0][0]).toMatchObject({ mode: 'listening' });
    const asked = fetchMock.mock.calls.map(([url]) => String(url));
    expect(asked.some((u) => u.includes('/api/plan') && u.includes('mode=listening'))).toBe(true);
    expect(asked.some((u) => u.includes('/api/runs/best') && u.includes('mode=listening'))).toBe(true);
    expect(asked).toContain('/api/stats/owed?mode=listening');
  });

  it('plays only the words that have a voice', async () => {
    window.history.pushState({}, '', '/?mode=listening&pool=list:3');
    stubServer({ customCards: [custom], jlptCardIds: ['jlpt-a'] });
    render(<App />);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    const { cards } = start.mock.calls[0][0] as { cards: Card[] };
    // Which cards have a voice is speech's rule; a JLPT card always has one.
    expect(cards.map((c) => c.id)).toContain('jlpt-a');
    const { voiceUrl } = await import('../../audio/speech');
    expect(cards.every((c) => voiceUrl(c) !== null)).toBe(true);
  });

  it('refuses a run asked for by URL while the sound is off, and opens the chooser on listening to say why', async () => {
    updateSettings({ sound: false });
    window.history.pushState({}, '', '/?mode=listening&pool=n5');
    const fetchMock = stubServer({ customCards: [], jlptCardIds: [] });
    render(<App />);
    expect(await screen.findByTestId('listening-unavailable')).toHaveTextContent(/Sound is off/);
    expect(screen.getByTestId('begin-button')).toBeDisabled();
    expect(start).not.toHaveBeenCalled();
    // Nothing of the run was fetched: the pool, the best and the owed words are the run's.
    expect(fetchMock.mock.calls.map(([url]) => String(url)).some((u) => u.includes('/data/') || u.includes('/api/runs'))).toBe(false);

    await userEvent.click(screen.getByTestId('listening-enable'));
    await userEvent.click(screen.getByTestId('begin-button'));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(start.mock.calls[0][0]).toMatchObject({ mode: 'listening' });
  });
});
