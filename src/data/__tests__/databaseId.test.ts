import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  askDatabaseId, forgetDatabaseId, lastHeardDatabaseId, noteDatabaseId,
} from '../databaseId';

/** An answer from a server whose database is `db`. */
const from = (db: string, status = 200) => ({
  ok: status < 400, status, headers: new Headers({ 'X-Kotoba-Db': db }), json: () => Promise.resolve({}),
}) as Response;
/** The shape most tests in this repo fake a response with: no headers at all. */
const bare = () => ({ ok: true, status: 200, json: () => Promise.resolve({}) }) as Response;

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  forgetDatabaseId();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('the database this page last heard from', () => {
  it('starts out knowing no database', () => {
    expect(lastHeardDatabaseId()).toBeNull();
  });

  it('remembers the database a response names', () => {
    noteDatabaseId(from('db-a'));
    expect(lastHeardDatabaseId()).toBe('db-a');
  });

  it('the latest named database wins', () => {
    noteDatabaseId(from('db-a'));
    noteDatabaseId(from('db-b'));
    expect(lastHeardDatabaseId()).toBe('db-b');
  });

  // An answer with no id comes from something that is not a database: Vite's
  // proxy when the API is down, the could-not-open app, an older server. It
  // must not erase what the page knows, and a response object with no
  // headers at all must not throw into the recording path.
  it('a response that names no database changes nothing', () => {
    noteDatabaseId(from('db-a'));

    noteDatabaseId(new Response(null));
    expect(() => noteDatabaseId(bare())).not.toThrow();

    expect(lastHeardDatabaseId()).toBe('db-a');
  });
});

describe('askDatabaseId', () => {
  it('GETs /api/health, resolves the id and remembers it', async () => {
    fetchMock.mockResolvedValueOnce(from('db-a'));

    await expect(askDatabaseId()).resolves.toBe('db-a');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/health');
    expect(lastHeardDatabaseId()).toBe('db-a');
  });

  it('resolves null when the request never reaches a server', async () => {
    noteDatabaseId(from('db-a'));
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await expect(askDatabaseId()).resolves.toBeNull();

    expect(lastHeardDatabaseId()).toBe('db-a'); // not asked-and-answered, so nothing changes
  });

  it.each([
    ['a response with no headers', bare()],
    ['a 503 that names none', new Response(null, { status: 503 })],
  ])('resolves null when the answer is %s', async (_name, response) => {
    noteDatabaseId(from('db-a'));
    fetchMock.mockResolvedValueOnce(response);

    await expect(askDatabaseId()).resolves.toBeNull();

    // The page still remembers who it heard from before, but this answer
    // came from no database, so the caller is told there is none to drain to.
    expect(lastHeardDatabaseId()).toBe('db-a');
  });
});
