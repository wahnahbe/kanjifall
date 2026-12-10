import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bestKey, fetchBestScore } from '../bestClient';

const ok = (body: unknown) =>
  ({ ok: true, status: 200, json: () => Promise.resolve(body) }) as Response;

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('fetchBestScore', () => {
  it('asks for the mode, the pool (encoded) and the pace, and returns the best', async () => {
    fetchMock.mockResolvedValueOnce(ok({ best: 1200 }));
    expect(await fetchBestScore('list:3', 'recall', 0)).toBe(1200);
    expect(fetchMock).toHaveBeenCalledWith('/api/runs/best?pool=list%3A3&mode=recall&pace=0');
    fetchMock.mockResolvedValueOnce(ok({ best: 4100 }));
    expect(await fetchBestScore('n5', 'reading', 8)).toBe(4100);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/runs/best?pool=n5&mode=reading&pace=8');
  });

  it('is null when there is no earlier run', async () => {
    fetchMock.mockResolvedValueOnce(ok({ best: null }));
    expect(await fetchBestScore('n5', 'reading', 0)).toBeNull();
  });

  it('is null, and never throws, when the server fails or answers nonsense', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 } as Response);
    expect(await fetchBestScore('n5', 'reading', 0)).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchBestScore('n5', 'reading', 0)).toBeNull();
    fetchMock.mockResolvedValueOnce(ok({ best: 'lots' }));
    expect(await fetchBestScore('n5', 'reading', 0)).toBeNull();
  });
});

describe('bestKey', () => {
  it('tells apart the mode, the pool and the pace, whatever the pool is called', () => {
    const keys = [
      bestKey('reading', 'n5', 0), bestKey('recall', 'n5', 0), bestKey('reading', 'n4', 0),
      bestKey('reading', 'n5', 4), bestKey('reading', 'n5', 8),
      bestKey('reading', 'list:4', 0), bestKey('reading', '4|list:4', 0), bestKey('reading', 'list:4', 4),
    ];
    expect(new Set(keys).size).toBe(keys.length);
    expect(bestKey('recall', 'n4', 4)).toBe(bestKey('recall', 'n4', 4));
  });
});
