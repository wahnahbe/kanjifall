// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { CreateRun, EventsBatch, FinalizeRun } from '../../shared/api';
import { drainOutbox, pushOutbox, type OutboxEntry } from '../outbox';

const STORAGE_KEY = 'kd.outbox.v1';

function readStored(): OutboxEntry[] {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw === null ? [] : (JSON.parse(raw) as OutboxEntry[]);
}

const ok = () => ({ ok: true, status: 200, json: () => Promise.resolve({}) }) as Response;
const fail = (status: number) =>
  ({ ok: false, status, json: () => Promise.reject(new Error('no body')) }) as Response;

const createRunPayload: CreateRun = {
  id: 'run-1', startedAt: 1, mode: 'reading', pool: 'n5', appVersion: '1.0.0', listVersion: 'v1',
};
const eventsPayload: EventsBatch = { batchId: 'b1', attempts: [], wrongSubmits: [], introductions: [] };
const finalizePayload: FinalizeRun = {
  endedAt: 2, score: 1, wavesCleared: 1, durationMs: 1, pausedMs: 0, maxCombo: 1, accuracy: 1,
};

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.clear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('pushOutbox', () => {
  it('appends entries to localStorage in FIFO order', () => {
    pushOutbox({ kind: 'createRun', runId: 'run-1', payload: createRunPayload });
    pushOutbox({ kind: 'events', runId: 'run-1', payload: eventsPayload });

    expect(readStored()).toEqual([
      { kind: 'createRun', runId: 'run-1', payload: createRunPayload },
      { kind: 'events', runId: 'run-1', payload: eventsPayload },
    ]);
  });

  it('treats corrupt localStorage content as an empty outbox rather than throwing', () => {
    localStorage.setItem(STORAGE_KEY, 'not valid json{{{');

    expect(() => pushOutbox({ kind: 'events', runId: 'run-1', payload: eventsPayload })).not.toThrow();
    expect(readStored()).toEqual([{ kind: 'events', runId: 'run-1', payload: eventsPayload }]);
  });

  it('treats non-array (but validly-parsed) localStorage content as an empty outbox', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ not: 'an array' }));

    pushOutbox({ kind: 'events', runId: 'run-1', payload: eventsPayload });

    expect(readStored()).toEqual([{ kind: 'events', runId: 'run-1', payload: eventsPayload }]);
  });

  it('caps the queue at 50 via repeated pushes, each dropping exactly one oldest entry (singular wording)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (let i = 0; i < 55; i += 1) {
      pushOutbox({ kind: 'events', runId: `run-${i}`, payload: { i } });
    }

    const stored = readStored();
    expect(stored).toHaveLength(50);
    // the oldest 5 (run-0..run-4) were dropped one at a time; run-5 is now the head
    expect(stored[0].runId).toBe('run-5');
    expect(stored[49].runId).toBe('run-54');
    // each of the last 5 pushes overflows the cap by exactly one entry
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('dropped 1 oldest entry'));
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('oldest entries'));
    warn.mockRestore();
  });

  it('warns with the plural "entries" wording when a single push overflows the cap by more than one', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // Directly seed an already-oversized queue (as if the cap were lowered, or
    // storage was written by another tab) so ONE push overflows by 3, not 1.
    const seeded = Array.from({ length: 52 }, (_, i) => (
      { kind: 'events' as const, runId: `seed-${i}`, payload: {} }
    ));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));

    pushOutbox({ kind: 'events', runId: 'run-new', payload: {} });

    expect(readStored()).toHaveLength(50);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('dropped 3 oldest entries'));
    warn.mockRestore();
  });

  it('does not throw when localStorage.setItem throws; warns and drops the entry', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    expect(() => pushOutbox({ kind: 'events', runId: 'run-1', payload: eventsPayload })).not.toThrow();

    expect(warn).toHaveBeenCalledWith(
      '[outbox] write failed; entry dropped',
      expect.any(Error),
    );
    expect(readStored()).toHaveLength(0); // entry was not persisted
    setItemSpy.mockRestore();
    warn.mockRestore();
  });
});

describe('drainOutbox', () => {
  it('is a no-op on an empty outbox', async () => {
    const result = await drainOutbox();
    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('replays every entry via the api in FIFO order and empties the outbox on full success', async () => {
    pushOutbox({ kind: 'createRun', runId: 'run-1', payload: createRunPayload });
    pushOutbox({ kind: 'events', runId: 'run-1', payload: eventsPayload });
    pushOutbox({ kind: 'finalize', runId: 'run-1', payload: finalizePayload });
    fetchMock.mockResolvedValue(ok());

    const result = await drainOutbox();

    expect(result).toEqual({ drained: 3, discarded: 0, remaining: 0 });
    expect(readStored()).toEqual([]);
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/runs', expect.objectContaining({ method: 'POST' }));
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/runs/run-1/events',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      '/api/runs/run-1',
      expect.objectContaining({ method: 'PATCH' }),
    );
  });

  it('stops at the first failure, leaving the remaining entries queued in order', async () => {
    pushOutbox({ kind: 'createRun', runId: 'run-1', payload: createRunPayload });
    pushOutbox({ kind: 'events', runId: 'run-1', payload: eventsPayload });
    pushOutbox({ kind: 'finalize', runId: 'run-1', payload: finalizePayload });
    fetchMock
      .mockResolvedValueOnce(ok()) // createRun succeeds
      .mockResolvedValueOnce(fail(500)); // events fails -> drain stops here

    const result = await drainOutbox();

    expect(result).toEqual({ drained: 1, discarded: 0, remaining: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2); // finalize never attempted
    expect(readStored()).toEqual([
      { kind: 'events', runId: 'run-1', payload: eventsPayload },
      { kind: 'finalize', runId: 'run-1', payload: finalizePayload },
    ]);
  });

  it('a later drain resumes from where the previous one stopped', async () => {
    pushOutbox({ kind: 'events', runId: 'run-1', payload: eventsPayload });
    pushOutbox({ kind: 'finalize', runId: 'run-1', payload: finalizePayload });
    fetchMock.mockResolvedValueOnce(fail(500));
    const first = await drainOutbox();
    expect(first).toEqual({ drained: 0, discarded: 0, remaining: 2 });

    fetchMock.mockResolvedValue(ok());
    const second = await drainOutbox();
    expect(second).toEqual({ drained: 2, discarded: 0, remaining: 0 });
    expect(readStored()).toEqual([]);
  });

  it('returns cleanly when localStorage.getItem throws; warns once on first read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('StorageAccessDenied');
    });

    const result = await drainOutbox();

    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 0 });
    expect(warn).toHaveBeenCalledWith(
      '[outbox] localStorage unavailable on read; treating as empty',
      expect.any(Error),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    getItemSpy.mockRestore();
    warn.mockRestore();
  });

  it('returns cleanly and does not throw when localStorage has corrupt JSON', async () => {
    localStorage.setItem(STORAGE_KEY, '{nope}');

    expect(async () => {
      await drainOutbox();
    }).not.toThrow();

    const result = await drainOutbox();
    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('drainOutbox with a permanently rejected entry', () => {
  // A run this server has never heard of: its events and finalize 404 on
  // every replay, however often the drain is retried.
  const staleEvents: OutboxEntry = { kind: 'events', runId: 'stale-run', payload: eventsPayload };
  const staleFinalize: OutboxEntry = { kind: 'finalize', runId: 'stale-run', payload: finalizePayload };

  let warn: MockInstance<typeof console.warn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it('discards a 404 head and drains the entries queued behind it', async () => {
    pushOutbox(staleEvents);
    pushOutbox(staleFinalize);
    pushOutbox({ kind: 'createRun', runId: 'run-1', payload: createRunPayload });
    pushOutbox({ kind: 'events', runId: 'run-1', payload: eventsPayload });
    pushOutbox({ kind: 'finalize', runId: 'run-1', payload: finalizePayload });
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(url.includes('stale-run') ? fail(404) : ok()),
    );

    const result = await drainOutbox();

    expect(result).toEqual({ drained: 3, discarded: 2, remaining: 0 });
    expect(readStored()).toEqual([]);
    expect(fetchMock.mock.calls.map(([url, init]) => `${(init as RequestInit).method} ${url}`)).toEqual([
      'POST /api/runs/stale-run/events',
      'PATCH /api/runs/stale-run',
      'POST /api/runs',
      'POST /api/runs/run-1/events',
      'PATCH /api/runs/run-1',
    ]);
  });

  it('warns once per discarded entry, naming its kind and run id, and not for entries that drain', async () => {
    pushOutbox(staleEvents);
    pushOutbox(staleFinalize);
    pushOutbox({ kind: 'createRun', runId: 'run-1', payload: createRunPayload });
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(url.includes('stale-run') ? fail(404) : ok()),
    );

    await drainOutbox();

    const messages = warn.mock.calls.map(([message]) => String(message));
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('events');
    expect(messages[0]).toContain('stale-run');
    expect(messages[1]).toContain('finalize');
    expect(messages[1]).toContain('stale-run');
  });

  // 408 (timeout) and 429 (rate limit) are 4xx in number only: the same
  // request can succeed later, so they block like a 5xx instead of discarding.
  it.each([408, 429])('keeps a %i head queued and attempts nothing behind it', async (status) => {
    pushOutbox({ kind: 'events', runId: 'run-1', payload: eventsPayload });
    pushOutbox({ kind: 'finalize', runId: 'run-1', payload: finalizePayload });
    fetchMock.mockResolvedValue(fail(status));

    const result = await drainOutbox();

    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readStored()).toEqual([
      { kind: 'events', runId: 'run-1', payload: eventsPayload },
      { kind: 'finalize', runId: 'run-1', payload: finalizePayload },
    ]);
  });

  it('keeps a head queued when the request never reaches the server, and attempts nothing behind it', async () => {
    pushOutbox({ kind: 'events', runId: 'run-1', payload: eventsPayload });
    pushOutbox({ kind: 'finalize', runId: 'run-1', payload: finalizePayload });
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const result = await drainOutbox();

    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readStored()).toEqual([
      { kind: 'events', runId: 'run-1', payload: eventsPayload },
      { kind: 'finalize', runId: 'run-1', payload: finalizePayload },
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a discard mid-queue is persisted and the entries after a later transient failure keep their order', async () => {
    pushOutbox({ kind: 'createRun', runId: 'run-1', payload: createRunPayload });
    pushOutbox(staleEvents);
    pushOutbox({ kind: 'events', runId: 'run-1', payload: eventsPayload });
    pushOutbox({ kind: 'finalize', runId: 'run-1', payload: finalizePayload });
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('stale-run')) return Promise.resolve(fail(404));
      if (url === '/api/runs/run-1/events') return Promise.resolve(fail(503));
      return Promise.resolve(ok());
    });

    const result = await drainOutbox();

    expect(result).toEqual({ drained: 1, discarded: 1, remaining: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(3); // finalize never attempted
    // the stale entry does not come back, and events still precedes finalize
    expect(readStored()).toEqual([
      { kind: 'events', runId: 'run-1', payload: eventsPayload },
      { kind: 'finalize', runId: 'run-1', payload: finalizePayload },
    ]);
  });

  // Today's server answers 200 for a run it already has. Were it ever to
  // answer 409, the run exists, so its events and finalize are still valid.
  it('drops a createRun the server answers 409 for, and still drains that run\'s events and finalize', async () => {
    pushOutbox({ kind: 'createRun', runId: 'run-1', payload: createRunPayload });
    pushOutbox({ kind: 'events', runId: 'run-1', payload: eventsPayload });
    pushOutbox({ kind: 'finalize', runId: 'run-1', payload: finalizePayload });
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(url === '/api/runs' ? fail(409) : ok()),
    );

    const result = await drainOutbox();

    expect(result).toEqual({ drained: 2, discarded: 1, remaining: 0 });
    expect(readStored()).toEqual([]);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/runs',
      '/api/runs/run-1/events',
      '/api/runs/run-1',
    ]);
  });
});
