import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchBestScore } from '../bestClient';

const ok = (body: unknown) =>
  ({ ok: true, status: 200, json: () => Promise.resolve(body) }) as Response;

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('fetchBestScore', () => {
  it('asks for the mode and the pool, encoded, and returns the best', async () => {
    fetchMock.mockResolvedValueOnce(ok({ best: 1200 }));
    expect(await fetchBestScore('list:3', 'recall')).toBe(1200);
    expect(fetchMock).toHaveBeenCalledWith('/api/runs/best?pool=list%3A3&mode=recall');
  });

  it('is null when there is no earlier run', async () => {
    fetchMock.mockResolvedValueOnce(ok({ best: null }));
    expect(await fetchBestScore('n5', 'reading')).toBeNull();
  });

  it('is null, and never throws, when the server fails or answers nonsense', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 } as Response);
    expect(await fetchBestScore('n5', 'reading')).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchBestScore('n5', 'reading')).toBeNull();
    fetchMock.mockResolvedValueOnce(ok({ best: 'lots' }));
    expect(await fetchBestScore('n5', 'reading')).toBeNull();
  });
});
