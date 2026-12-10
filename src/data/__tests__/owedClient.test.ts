import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchOwed } from '../owedClient';

const ok = (body: unknown) =>
  ({ ok: true, status: 200, json: () => Promise.resolve(body) }) as Response;

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('fetchOwed', () => {
  it('asks for the mode and returns the owed words as the server ordered them', async () => {
    const owed = [
      { cardId: 'b', drops: 2, forgot: true, lastDroppedAt: 200 },
      { cardId: 'a', drops: 1, forgot: false, lastDroppedAt: 100 },
    ];
    fetchMock.mockResolvedValueOnce(ok(owed));
    expect(await fetchOwed('recall')).toEqual(owed);
    expect(fetchMock).toHaveBeenCalledWith('/api/stats/owed?mode=recall');
  });

  it('an empty list is an answer, not a failure', async () => {
    fetchMock.mockResolvedValueOnce(ok([]));
    expect(await fetchOwed('reading')).toEqual([]);
  });

  it('is null, and never throws, when the server fails or answers nonsense', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 } as Response);
    expect(await fetchOwed('reading')).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchOwed('reading')).toBeNull();
    fetchMock.mockResolvedValueOnce(ok([{ cardId: 'a', drops: 'many' }]));
    expect(await fetchOwed('reading')).toBeNull();
  });
});
