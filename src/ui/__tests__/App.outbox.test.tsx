// @vitest-environment jsdom
import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { forgetDatabaseId } from '../../data/databaseId';
import type { OutboxEntry } from '../../data/outbox';
import type { EngineSnapshot } from '../../engine/types';

const idle: EngineSnapshot = {
  status: 'idle', mode: 'reading', score: 0, lives: 0, wave: 0, combo: 0, maxCombo: 0,
  kills: 0, wrongSubmits: 0, bufferKana: '', bufferRomaji: '', lockedIds: [], missed: [], timeMs: 0,
  maxWaves: 0, cleared: false,
};
vi.mock('../useEngine', () => ({
  useEngine: () => ({ snapshot: idle, hostRef: { current: null }, start: vi.fn(), resume: vi.fn(), introCards: [] }),
  isGameKey: () => false,
}));

import App from '../../App';

const STORAGE_KEY = 'kd.outbox.v2';
const eventsPayload = { batchId: 'b1', attempts: [], wrongSubmits: [], introductions: [] };
const entry = (runId: string, databaseId: string): OutboxEntry => ({
  kind: 'events', runId, payload: eventsPayload, databaseId,
});

/** An answer from the server whose database is `db`. */
const from = (db: string, status = 200) =>
  ({
    ok: status < 400,
    status,
    headers: new Headers({ 'X-Kotoba-Db': db }),
    json: () => Promise.resolve({}),
  }) as Response;

describe('App replays the offline outbox at boot', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let warn: MockInstance<typeof console.warn>;
  let info: MockInstance<typeof console.info>;

  const outboxLines = () =>
    [...warn.mock.calls, ...info.mock.calls]
      .map(([message]) => String(message))
      .filter((message) => message.startsWith('kotoba outbox'));

  beforeEach(() => {
    window.history.pushState({}, '', '/');
    localStorage.clear();
    forgetDatabaseId();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    info.mockRestore();
    vi.unstubAllGlobals();
  });

  it('asks the server which database it has, then reports what is pending and what is held', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([entry('run-1', 'db-a'), entry('run-b', 'db-b')]));
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/health') return Promise.resolve(from('db-a'));
      if (url === '/api/runs/run-1/events') return Promise.resolve(from('db-a', 503));
      return Promise.reject(new TypeError(`unexpected request: ${url}`));
    });

    render(<App />);

    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith('kotoba outbox: 1 entries still pending');
      expect(info).toHaveBeenCalledWith('kotoba outbox: 1 entries held for another database');
    });
    // The entry held for db-b was never sent to db-a's server.
    // (The title screen's own reads, of today's numbers, the daily challenge
    // and the solid kana, are not the outbox's.)
    const titleReads = ['/api/stats/today', '/api/daily', '/api/kana/solid'];
    const outboxRequests = fetchMock.mock.calls.map(([url]) => url).filter((url) => !titleReads.includes(url));
    expect(outboxRequests).toEqual(['/api/health', '/api/runs/run-1/events']);
  });

  it('still asks when nothing is queued, and says nothing', async () => {
    fetchMock.mockImplementation((url: string) =>
      url === '/api/health'
        ? Promise.resolve(from('db-a'))
        : Promise.reject(new TypeError(`unexpected request: ${url}`)),
    );

    render(<App />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/health'));
    // Let the drain behind the answer settle before looking at the console.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(outboxLines()).toEqual([]);
  });
});
