import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATABASE_ID_HEADER } from '../../shared/api';
import { forgetDatabaseId, lastHeardDatabaseId } from '../databaseId';
import { fetchDaily } from '../dailyClient';

const BODY = {
  date: '2026-12-09', pool: 'daily:2026-12-09', mode: 'reading', seed: 7, available: true,
  wordCount: 15, eligible: 20, cards: [{ id: 'a', owned: true }], tries: 2, best: 900, completed: false,
};

const answer = (body: unknown, ok = true, databaseId?: string) => ({
  ok,
  status: ok ? 200 : 503,
  headers: new Headers(databaseId === undefined ? {} : { [DATABASE_ID_HEADER]: databaseId }),
  json: () => Promise.resolve(body),
}) as Response;

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  forgetDatabaseId();
});
afterEach(() => vi.unstubAllGlobals());

describe('fetchDaily', () => {
  it('asks /api/daily with no parameters and returns the parsed challenge', async () => {
    fetchMock.mockResolvedValueOnce(answer(BODY));
    expect(await fetchDaily()).toEqual(BODY);
    expect(fetchMock).toHaveBeenCalledWith('/api/daily');
  });

  it('is null, and never throws, when the server fails, is unreachable or answers nonsense', async () => {
    fetchMock.mockResolvedValueOnce(answer(BODY, false));
    expect(await fetchDaily()).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchDaily()).toBeNull();
    fetchMock.mockResolvedValueOnce(answer({ ...BODY, cards: 'fifteen' }));
    expect(await fetchDaily()).toBeNull();
    fetchMock.mockResolvedValueOnce(answer({ newWords: 3, dailyWordGoal: 6 }));
    expect(await fetchDaily()).toBeNull();
  });

  it('counts as the database last heard from: a daily run is stamped for it', async () => {
    fetchMock.mockResolvedValueOnce(answer(BODY, true, 'db-1'));
    await fetchDaily();
    expect(lastHeardDatabaseId()).toBe('db-1');
  });
});
