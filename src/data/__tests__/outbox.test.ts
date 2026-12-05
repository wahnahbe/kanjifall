// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { CreateRun, EventsBatch, FinalizeRun } from '../../shared/api';
import { drainOutbox, pushOutbox, type OutboxEntry } from '../outbox';

const STORAGE_KEY = 'kd.outbox.v2';
/** Where the queue lived before entries carried a database stamp. */
const LEGACY_KEY = 'kd.outbox.v1';

function readStored(): OutboxEntry[] {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw === null ? [] : (JSON.parse(raw) as OutboxEntry[]);
}

/** A queued entry, as the recorder builds one. Unstamped unless a database is given. */
function queued(
  kind: OutboxEntry['kind'],
  runId: string,
  payload: unknown,
  databaseId: string | null = null,
): OutboxEntry {
  return { kind, runId, payload, databaseId };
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
    pushOutbox(queued('createRun', 'run-1', createRunPayload));
    pushOutbox(queued('events', 'run-1', eventsPayload));

    expect(readStored()).toEqual([
      queued('createRun', 'run-1', createRunPayload),
      queued('events', 'run-1', eventsPayload),
    ]);
  });

  it('treats corrupt localStorage content as an empty outbox rather than throwing', () => {
    localStorage.setItem(STORAGE_KEY, 'not valid json{{{');

    expect(() => pushOutbox(queued('events', 'run-1', eventsPayload))).not.toThrow();
    expect(readStored()).toEqual([queued('events', 'run-1', eventsPayload)]);
  });

  it('treats non-array (but validly-parsed) localStorage content as an empty outbox', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ not: 'an array' }));

    pushOutbox(queued('events', 'run-1', eventsPayload));

    expect(readStored()).toEqual([queued('events', 'run-1', eventsPayload)]);
  });

  it('caps the queue at 50 via repeated pushes, each dropping exactly one oldest entry (singular wording)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (let i = 0; i < 55; i += 1) {
      pushOutbox(queued('events', `run-${i}`, { i }));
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
      queued('events', `seed-${i}`, {})
    ));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));

    pushOutbox(queued('events', 'run-new', {}));

    expect(readStored()).toHaveLength(50);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('dropped 3 oldest entries'));
    warn.mockRestore();
  });

  it('does not throw when localStorage.setItem throws; warns and drops the entry', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    expect(() => pushOutbox(queued('events', 'run-1', eventsPayload))).not.toThrow();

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
    const result = await drainOutbox('db-a');
    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 0, held: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('replays every entry via the api in FIFO order and empties the outbox on full success', async () => {
    pushOutbox(queued('createRun', 'run-1', createRunPayload, 'db-a'));
    pushOutbox(queued('events', 'run-1', eventsPayload, 'db-a'));
    pushOutbox(queued('finalize', 'run-1', finalizePayload, 'db-a'));
    fetchMock.mockResolvedValue(ok());

    const result = await drainOutbox('db-a');

    expect(result).toEqual({ drained: 3, discarded: 0, remaining: 0, held: 0 });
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
    pushOutbox(queued('createRun', 'run-1', createRunPayload, 'db-a'));
    pushOutbox(queued('events', 'run-1', eventsPayload, 'db-a'));
    pushOutbox(queued('finalize', 'run-1', finalizePayload, 'db-a'));
    fetchMock
      .mockResolvedValueOnce(ok()) // createRun succeeds
      .mockResolvedValueOnce(fail(500)); // events fails -> drain stops here

    const result = await drainOutbox('db-a');

    expect(result).toEqual({ drained: 1, discarded: 0, remaining: 2, held: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(2); // finalize never attempted
    expect(readStored()).toEqual([
      queued('events', 'run-1', eventsPayload, 'db-a'),
      queued('finalize', 'run-1', finalizePayload, 'db-a'),
    ]);
  });

  it('a later drain resumes from where the previous one stopped', async () => {
    pushOutbox(queued('events', 'run-1', eventsPayload, 'db-a'));
    pushOutbox(queued('finalize', 'run-1', finalizePayload, 'db-a'));
    fetchMock.mockResolvedValueOnce(fail(500));
    const first = await drainOutbox('db-a');
    expect(first).toEqual({ drained: 0, discarded: 0, remaining: 2, held: 0 });

    fetchMock.mockResolvedValue(ok());
    const second = await drainOutbox('db-a');
    expect(second).toEqual({ drained: 2, discarded: 0, remaining: 0, held: 0 });
    expect(readStored()).toEqual([]);
  });

  it('returns cleanly when localStorage.getItem throws; warns once on first read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('StorageAccessDenied');
    });

    const result = await drainOutbox('db-a');

    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 0, held: 0 });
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
      await drainOutbox('db-a');
    }).not.toThrow();

    const result = await drainOutbox('db-a');
    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 0, held: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('drainOutbox with a permanently rejected entry', () => {
  // A run this server has never heard of: its events and finalize 404 on
  // every replay, however often the drain is retried.
  const staleEvents: OutboxEntry = queued('events', 'stale-run', eventsPayload, 'db-a');
  const staleFinalize: OutboxEntry = queued('finalize', 'stale-run', finalizePayload, 'db-a');

  let warn: MockInstance<typeof console.warn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it('discards a 404 head and drains the entries queued behind it', async () => {
    pushOutbox(staleEvents);
    pushOutbox(staleFinalize);
    pushOutbox(queued('createRun', 'run-1', createRunPayload, 'db-a'));
    pushOutbox(queued('events', 'run-1', eventsPayload, 'db-a'));
    pushOutbox(queued('finalize', 'run-1', finalizePayload, 'db-a'));
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(url.includes('stale-run') ? fail(404) : ok()),
    );

    const result = await drainOutbox('db-a');

    expect(result).toEqual({ drained: 3, discarded: 2, remaining: 0, held: 0 });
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
    pushOutbox(queued('createRun', 'run-1', createRunPayload, 'db-a'));
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(url.includes('stale-run') ? fail(404) : ok()),
    );

    await drainOutbox('db-a');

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
    pushOutbox(queued('events', 'run-1', eventsPayload, 'db-a'));
    pushOutbox(queued('finalize', 'run-1', finalizePayload, 'db-a'));
    fetchMock.mockResolvedValue(fail(status));

    const result = await drainOutbox('db-a');

    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 2, held: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readStored()).toEqual([
      queued('events', 'run-1', eventsPayload, 'db-a'),
      queued('finalize', 'run-1', finalizePayload, 'db-a'),
    ]);
  });

  it('keeps a head queued when the request never reaches the server, and attempts nothing behind it', async () => {
    pushOutbox(queued('events', 'run-1', eventsPayload, 'db-a'));
    pushOutbox(queued('finalize', 'run-1', finalizePayload, 'db-a'));
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const result = await drainOutbox('db-a');

    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 2, held: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readStored()).toEqual([
      queued('events', 'run-1', eventsPayload, 'db-a'),
      queued('finalize', 'run-1', finalizePayload, 'db-a'),
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a discard mid-queue is persisted and the entries after a later transient failure keep their order', async () => {
    pushOutbox(queued('createRun', 'run-1', createRunPayload, 'db-a'));
    pushOutbox(staleEvents);
    pushOutbox(queued('events', 'run-1', eventsPayload, 'db-a'));
    pushOutbox(queued('finalize', 'run-1', finalizePayload, 'db-a'));
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('stale-run')) return Promise.resolve(fail(404));
      if (url === '/api/runs/run-1/events') return Promise.resolve(fail(503));
      return Promise.resolve(ok());
    });

    const result = await drainOutbox('db-a');

    expect(result).toEqual({ drained: 1, discarded: 1, remaining: 2, held: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(3); // finalize never attempted
    // the stale entry does not come back, and events still precedes finalize
    expect(readStored()).toEqual([
      queued('events', 'run-1', eventsPayload, 'db-a'),
      queued('finalize', 'run-1', finalizePayload, 'db-a'),
    ]);
  });

  // Today's server answers 200 for a run it already has. Were it ever to
  // answer 409, the run exists, so its events and finalize are still valid.
  it('drops a createRun the server answers 409 for, and still drains that run\'s events and finalize', async () => {
    pushOutbox(queued('createRun', 'run-1', createRunPayload, 'db-a'));
    pushOutbox(queued('events', 'run-1', eventsPayload, 'db-a'));
    pushOutbox(queued('finalize', 'run-1', finalizePayload, 'db-a'));
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(url === '/api/runs' ? fail(409) : ok()),
    );

    const result = await drainOutbox('db-a');

    expect(result).toEqual({ drained: 2, discarded: 1, remaining: 0, held: 0 });
    expect(readStored()).toEqual([]);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/runs',
      '/api/runs/run-1/events',
      '/api/runs/run-1',
    ]);
  });
});

describe('the per-database cap', () => {
  let warn: MockInstance<typeof console.warn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  // Leftovers for a database that is away (a deleted test database, say)
  // must never push out entries for the one being played against.
  it('counts only entries for the same database', () => {
    const theirs = Array.from({ length: 50 }, (_, i) => queued('events', `b-${i}`, {}, 'db-b'));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(theirs));
    for (let i = 0; i < 50; i += 1) pushOutbox(queued('events', `a-${i}`, {}, 'db-a'));

    expect(warn).not.toHaveBeenCalled();
    expect(readStored()).toHaveLength(100);

    pushOutbox(queued('events', 'a-50', {}, 'db-a'));

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('dropped 1 oldest entry'));
    const stored = readStored();
    expect(stored.filter((e) => e.databaseId === 'db-b')).toEqual(theirs);
    const mine = stored.filter((e) => e.databaseId === 'db-a').map((e) => e.runId);
    expect(mine).toHaveLength(50);
    expect(mine[0]).toBe('a-1'); // a-0, the oldest of its own group, made room
    expect(mine[49]).toBe('a-50');
  });

  it('unstamped entries are a group of their own', () => {
    const seeded = [
      ...Array.from({ length: 50 }, (_, i) => queued('events', `u-${i}`, {})),
      queued('events', 'a-0', {}, 'db-a'),
    ];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));

    pushOutbox(queued('events', 'u-50', {}));

    const runIds = readStored().map((e) => e.runId);
    expect(runIds).toHaveLength(51);
    expect(runIds).not.toContain('u-0');
    expect(runIds).toContain('u-1');
    expect(runIds).toContain('u-50');
    expect(runIds).toContain('a-0');
  });
});

describe('entries left under kd.outbox.v1', () => {
  // The old shape: no databaseId at all.
  const oldCreateRun = { kind: 'createRun', runId: 'run-old', payload: createRunPayload };
  const oldEvents = { kind: 'events', runId: 'run-old', payload: eventsPayload };

  it('are moved in unstamped, ahead of newer entries, and the old key is removed', () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify([oldCreateRun, oldEvents]));
    const newer = queued('events', 'run-1', eventsPayload, 'db-a');
    localStorage.setItem(STORAGE_KEY, JSON.stringify([newer]));

    pushOutbox(queued('finalize', 'run-1', finalizePayload, 'db-a'));

    expect(readStored()).toEqual([
      queued('createRun', 'run-old', createRunPayload),
      queued('events', 'run-old', eventsPayload),
      newer,
      queued('finalize', 'run-1', finalizePayload, 'db-a'),
    ]);
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  // '[]' is what the old code leaves behind after a full drain, so it is the
  // usual state of the old key. Older code may still be using it.
  it('an empty v1 array is left alone and nothing is written', async () => {
    localStorage.setItem(LEGACY_KEY, '[]');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem');

    await drainOutbox('db-a');

    const writes = setItem.mock.calls.length + removeItem.mock.calls.length;
    setItem.mockRestore();
    removeItem.mockRestore();
    expect(writes).toBe(0);
    expect(localStorage.getItem(LEGACY_KEY)).toBe('[]');
  });

  it('unreadable v1 content is ignored and left alone', () => {
    localStorage.setItem(LEGACY_KEY, '{nope');

    pushOutbox(queued('events', 'run-1', eventsPayload, 'db-a'));

    expect(readStored()).toEqual([queued('events', 'run-1', eventsPayload, 'db-a')]);
    expect(localStorage.getItem(LEGACY_KEY)).toBe('{nope');
  });

  // Moving is copy-then-delete. If the copy cannot be saved (storage full),
  // the originals must stay exactly where they were.
  it('v1 keeps its entries when the new key cannot be written', async () => {
    const legacy = JSON.stringify([oldEvents]);
    localStorage.setItem(LEGACY_KEY, legacy);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    fetchMock.mockResolvedValue(ok());

    await drainOutbox('db-a');

    setItem.mockRestore();
    warn.mockRestore();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(localStorage.getItem(LEGACY_KEY)).toBe(legacy);
  });
});

describe('reading what is stored', () => {
  it('a stored entry with no databaseId reads as unstamped', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([{ kind: 'events', runId: 'run-0', payload: eventsPayload }]),
    );

    pushOutbox(queued('finalize', 'run-1', finalizePayload, 'db-a'));

    expect(readStored()[0]).toEqual(queued('events', 'run-0', eventsPayload));
  });

  // Hand-edited or half-written storage. One bad element must not stop the
  // real entries around it from being sent.
  it('elements that are not objects are ignored', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([null, 7, 'x', [], queued('events', 'run-1', eventsPayload)]),
    );
    fetchMock.mockResolvedValue(ok());

    const result = await drainOutbox('db-a');

    expect(result.drained).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readStored()).toEqual([]);
  });
});

/** Entries stamped for the database that answers in these tests, and for another one. */
const a = (kind: OutboxEntry['kind'], runId: string, payload: unknown) => queued(kind, runId, payload, 'db-a');
const b = (kind: OutboxEntry['kind'], runId: string, payload: unknown) => queued(kind, runId, payload, 'db-b');
const seed = (entries: OutboxEntry[]) => localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${(init as RequestInit).method} ${String(url)}`);

describe('drainOutbox and other databases', () => {
  let warn: MockInstance<typeof console.warn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it('never sends an entry stamped for another database, and does not stop at it', async () => {
    const theirs = [b('events', 'run-b', eventsPayload), b('finalize', 'run-b', finalizePayload)];
    seed([
      ...theirs,
      a('createRun', 'run-1', createRunPayload),
      a('events', 'run-1', eventsPayload),
      a('finalize', 'run-1', finalizePayload),
    ]);
    fetchMock.mockResolvedValue(ok());

    const result = await drainOutbox('db-a');

    expect(result).toEqual({ drained: 3, discarded: 0, remaining: 0, held: 2 });
    expect(requests()).toEqual([
      'POST /api/runs',
      'POST /api/runs/run-1/events',
      'PATCH /api/runs/run-1',
    ]);
    expect(readStored()).toEqual(theirs);
  });

  // The reverse hazard: this server has never heard of run-b and would answer
  // 404 for it, which under the discard rule would delete a real run's data.
  it('never discards an entry for another database, whatever the server would answer', async () => {
    seed([b('events', 'run-b', eventsPayload), a('events', 'run-1', eventsPayload)]);
    fetchMock.mockResolvedValue(fail(404));

    const result = await drainOutbox('db-a');

    expect(result).toEqual({ drained: 0, discarded: 1, remaining: 0, held: 1 });
    expect(requests()).toEqual(['POST /api/runs/run-1/events']);
    expect(readStored()).toEqual([b('events', 'run-b', eventsPayload)]);
  });

  it('entries that stay keep their order around a transient stop', async () => {
    const b1 = b('events', 'run-b1', eventsPayload);
    const a1 = a('events', 'run-a1', eventsPayload);
    const b2 = b('events', 'run-b2', eventsPayload);
    const a2 = a('events', 'run-a2', eventsPayload);
    const a3 = a('finalize', 'run-a2', finalizePayload);
    seed([b1, a1, b2, a2, a3]);
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(url.includes('run-a2') ? fail(503) : ok()),
    );

    const result = await drainOutbox('db-a');

    expect(result).toEqual({ drained: 1, discarded: 0, remaining: 2, held: 2 });
    expect(requests()).toEqual(['POST /api/runs/run-a1/events', 'POST /api/runs/run-a2/events']);
    expect(readStored()).toEqual([b1, b2, a2, a3]);
  });
});

describe('claiming unstamped entries', () => {
  // A run queued before any server had answered the page belongs to whichever
  // database answers next. The claim is saved first, so a drain that then
  // fails has still settled whose run it is.
  it('stamps every unstamped entry with the answering database before sending anything', async () => {
    seed([
      queued('createRun', 'run-1', createRunPayload),
      queued('events', 'run-1', eventsPayload),
      b('events', 'run-b', eventsPayload),
    ]);
    let storedAtFirstRequest: OutboxEntry[] | null = null;
    fetchMock.mockImplementation(() => {
      storedAtFirstRequest ??= readStored();
      return Promise.resolve(fail(503));
    });

    const result = await drainOutbox('db-a');

    expect(storedAtFirstRequest).toEqual([
      a('createRun', 'run-1', createRunPayload),
      a('events', 'run-1', eventsPayload),
      b('events', 'run-b', eventsPayload),
    ]);
    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 2, held: 1 });
  });

  it('a run claimed and half sent is held by the next database, not discarded', async () => {
    seed([queued('createRun', 'run-1', createRunPayload), queued('events', 'run-1', eventsPayload)]);
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(url === '/api/runs' ? ok() : fail(503)),
    );
    const first = await drainOutbox('db-a');
    expect(first).toEqual({ drained: 1, discarded: 0, remaining: 1, held: 0 });

    // Another database now answers on the same origin. It has no run-1.
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(fail(404));
    const second = await drainOutbox('db-b');

    expect(second).toEqual({ drained: 0, discarded: 0, remaining: 0, held: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(readStored()).toEqual([a('events', 'run-1', eventsPayload)]);
  });

  // Sending before the claim is on disk could put half a run in one database
  // and leave the rest free for another to claim.
  it('sends nothing when the claim cannot be saved', async () => {
    const unclaimed = [queued('createRun', 'run-1', createRunPayload)];
    seed(unclaimed);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    fetchMock.mockResolvedValue(ok());

    const result = await drainOutbox('db-a');

    setItem.mockRestore();
    warn.mockRestore();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 1, held: 0 });
    expect(readStored()).toEqual(unclaimed);
  });
});

describe('drainOutbox with no known database', () => {
  it('sends nothing and stamps nothing', async () => {
    const stored = [queued('createRun', 'run-1', createRunPayload), b('events', 'run-b', eventsPayload)];
    seed(stored);
    fetchMock.mockResolvedValue(ok());

    const result = await drainOutbox(null);

    expect(result).toEqual({ drained: 0, discarded: 0, remaining: 2, held: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(readStored()).toEqual(stored);
  });
});

// React StrictMode runs the boot drain twice at once in dev. Each entry is
// then sent twice (the server takes that), and nothing must be left behind.
it('two drains at once end with an empty queue', async () => {
  seed([
    queued('createRun', 'run-1', createRunPayload),
    queued('events', 'run-1', eventsPayload),
    queued('finalize', 'run-1', finalizePayload),
  ]);
  fetchMock.mockResolvedValue(ok());

  await Promise.all([drainOutbox('db-a'), drainOutbox('db-a')]);

  expect(readStored()).toEqual([]);
});

// A failed save means different things in different places, and only one of
// them loses anything. The console must not say "dropped" for the others.
describe('what the console says when the queue cannot be saved', () => {
  let warn: MockInstance<typeof console.warn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  const failWrites = () =>
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
  const saveWarnings = () =>
    warn.mock.calls.map(([message]) => String(message)).filter((message) => message.startsWith('[outbox] write failed'));

  it('a failed takeover of kd.outbox.v1 says the old entries were left in place', async () => {
    localStorage.setItem(
      LEGACY_KEY,
      JSON.stringify([{ kind: 'events', runId: 'run-old', payload: eventsPayload }]),
    );
    const setItem = failWrites();

    await drainOutbox('db-a');

    setItem.mockRestore();
    expect(saveWarnings()).toEqual(['[outbox] write failed; entries under kd.outbox.v1 left in place']);
  });

  it('a failed claim says nothing was sent', async () => {
    seed([queued('createRun', 'run-1', createRunPayload)]);
    const setItem = failWrites();

    await drainOutbox('db-a');

    setItem.mockRestore();
    expect(saveWarnings()).toEqual(['[outbox] write failed; nothing sent']);
  });

  it('a failed save after a send says the entry stays queued and will be sent again', async () => {
    seed([a('events', 'run-1', eventsPayload)]);
    fetchMock.mockResolvedValue(ok());
    const setItem = failWrites();

    const result = await drainOutbox('db-a');

    setItem.mockRestore();
    expect(result.drained).toBe(1);
    expect(saveWarnings()).toEqual([
      '[outbox] write failed; an entry already sent stays queued and will be sent again',
    ]);
    expect(readStored()).toEqual([a('events', 'run-1', eventsPayload)]);
  });
});
