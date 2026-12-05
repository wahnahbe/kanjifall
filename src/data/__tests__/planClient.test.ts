import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetDatabaseId, lastHeardDatabaseId } from '../databaseId';
import { fetchRunPlan, toEnginePlan } from '../planClient';

const ok = (body: unknown) =>
  ({ ok: true, status: 200, json: () => Promise.resolve(body) }) as Response;
const fail = (status: number) =>
  ({ ok: false, status, json: () => Promise.reject(new Error('no body')) }) as Response;

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('fetchRunPlan', () => {
  it('maps a valid plan onto the engine shape', async () => {
    fetchMock.mockResolvedValueOnce(
      ok({
        newCardIds: ['a', 'b'],
        seenCards: [{ id: 'c', weight: 1 }],
        tiers: [{ level: 5, index: 1, totalTiers: 64, size: 10, solid: 0, amnestied: 0, unreachable: 0 }],
        runBudget: 4,
      }),
    );
    const plan = await fetchRunPlan('n5', 'reading');
    expect(plan).not.toBeNull();
    expect(plan!.newCardIds).toEqual(['a', 'b']);
    expect(plan!.runBudget).toBe(4);
    expect(plan!.perWaveNewCap).toBeGreaterThan(0);
    // Passed straight through so both the UI (starved-pool detection, spec
    // §3.2, §7) and the engine (Spawner's seen pool, spec §5.3) see the
    // weighted list untouched.
    expect(plan!.seenCards).toEqual([{ id: 'c', weight: 1, owned: false }]);
    // The fetched URL must carry the caller's mode (final-review Fix 1) —
    // otherwise the server can't exclude reading-mode kana-only cards.
    expect(fetchMock).toHaveBeenCalledWith('/api/plan?pool=n5&mode=reading');
  });

  it('carries recall mode in the URL too', async () => {
    fetchMock.mockResolvedValueOnce(
      ok({
        newCardIds: [], seenCards: [], runBudget: 0,
        tiers: [{ level: 5, index: 1, totalTiers: 64, size: 10, solid: 0, amnestied: 0, unreachable: 0 }],
      }),
    );
    await fetchRunPlan('n5', 'recall');
    expect(fetchMock).toHaveBeenCalledWith('/api/plan?pool=n5&mode=recall');
  });

  it('toEnginePlan narrows away tiers', () => {
    const engine = toEnginePlan({
      newCardIds: ['a'],
      seenCards: [{ id: 'b', weight: 0.5 }],
      tiers: [{ level: 5, index: 1, totalTiers: 64, size: 10, solid: 0, amnestied: 0, unreachable: 0 }],
      runBudget: 1,
      perWaveNewCap: 2,
    });
    expect(engine).toEqual({
      newCardIds: ['a'], seenCards: [{ id: 'b', weight: 0.5 }], runBudget: 1, perWaveNewCap: 2,
    });
    expect(engine).not.toHaveProperty('tiers');
  });

  it('returns null when the server is unreachable', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await expect(fetchRunPlan('n5', 'reading')).resolves.toBeNull();
  });

  it('returns null on an error status or an invalid payload', async () => {
    fetchMock.mockResolvedValueOnce(fail(503));
    await expect(fetchRunPlan('n5', 'reading')).resolves.toBeNull();
    fetchMock.mockResolvedValueOnce(ok({ nope: true }));
    await expect(fetchRunPlan('n5', 'reading')).resolves.toBeNull();
  });
});

// The plan is the last thing a run hears from the server before its
// createRun. If that createRun then gets no answer, the run is stamped for
// the database the page last heard from, and that has to be the one that
// planned it, not one that answered this page before a server swap.
describe('fetchRunPlan and the database the page last heard from', () => {
  beforeEach(() => forgetDatabaseId());

  /** An answer from the server whose database is `db`. */
  const from = (db: string, status: number, body: unknown) =>
    ({
      ok: status < 400,
      status,
      headers: new Headers({ 'X-Kotoba-Db': db }),
      json: () => Promise.resolve(body),
    }) as Response;
  const plan = {
    newCardIds: [], seenCards: [], runBudget: 0,
    tiers: [{ level: 5, index: 1, totalTiers: 64, size: 10, solid: 0, amnestied: 0, unreachable: 0 }],
  };

  it('reports the database that answered with the plan', async () => {
    fetchMock.mockResolvedValueOnce(from('db-b', 200, plan));

    expect(await fetchRunPlan('n5', 'reading')).not.toBeNull();

    expect(lastHeardDatabaseId()).toBe('db-b');
  });

  it('reports it for an error answer too, where there is no plan', async () => {
    fetchMock.mockResolvedValueOnce(from('db-b', 500, {}));

    expect(await fetchRunPlan('n5', 'reading')).toBeNull();

    expect(lastHeardDatabaseId()).toBe('db-b');
  });
});
