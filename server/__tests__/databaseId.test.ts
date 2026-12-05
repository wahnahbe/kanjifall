import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CreateRun, EventsBatch } from '../../src/shared/api';
import { buildApp } from '../app';
import { DbOpenError, connect, type DbHandle } from '../db/connect';
import { makeTestDb } from '../testDb';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const storedId = (sqlite: Database.Database): string =>
  (sqlite.prepare("SELECT value FROM meta WHERE key = 'database_id'").get() as { value: string }).value;

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

function testDb() {
  const t = makeTestDb();
  cleanups.push(t.cleanup);
  return t;
}

/**
 * Closes the handle on a file and opens it again, the way a server restart
 * does. On Windows the first handle must be closed before the second opens
 * (WAL locking). The reopened handle is closed by the test's cleanup.
 */
function reopen(t: ReturnType<typeof makeTestDb>, current: { sqlite: Database.Database }) {
  current.sqlite.close();
  const next = connect(t.dbPath);
  cleanups.push(() => next.sqlite.close());
  return next;
}

describe('database identity', () => {
  it('connect() gives a new database a random id and stores it in meta', () => {
    const t = testDb();
    expect(t.handle.databaseId).toMatch(UUID);
    expect(storedId(t.handle.sqlite)).toBe(t.handle.databaseId);
  });

  it('keeps the id across connections to the same file', () => {
    const t = testDb();
    const first = t.handle.databaseId;
    expect(first).toMatch(UUID);
    expect(reopen(t, t.handle).databaseId).toBe(first);
  });

  it('gives two files different ids', () => {
    expect(testDb().handle.databaseId).not.toBe(testDb().handle.databaseId);
  });

  it('writes an id when the row is missing, and never rewrites one that is there', () => {
    const t = testDb();
    const first = t.handle.databaseId;
    t.handle.sqlite.prepare('DELETE FROM meta').run();

    const second = reopen(t, t.handle);
    expect(second.databaseId).toMatch(UUID);
    expect(second.databaseId).not.toBe(first);

    expect(reopen(t, second).databaseId).toBe(second.databaseId);
  });
});

describe('the api names its database', () => {
  let handle: DbHandle;
  let app: Hono;
  let run: CreateRun;
  let batch: EventsBatch;

  const jsonRequest = (body: unknown) => ({
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });

  beforeEach(() => {
    handle = testDb().handle;
    app = buildApp(handle);
    run = {
      id: randomUUID(), startedAt: 1_700_000_000_000, mode: 'reading', pool: 'n5',
      appVersion: '1.0.0', listVersion: 'v1',
    };
    batch = { batchId: randomUUID(), attempts: [], wrongSubmits: [], introductions: [] };
  });

  it.each([
    ['a 200', () => app.request('/api/health'), 200],
    ['a 201', () => app.request('/api/runs', jsonRequest(run)), 201],
    ['a 400', () => app.request('/api/runs', jsonRequest({})), 400],
    ['a 404 from a route', () => app.request(`/api/runs/${randomUUID()}/events`, jsonRequest(batch)), 404],
    ['a 404 for an unknown path', () => app.request('/api/nope'), 404],
  ])('%s carries X-Kotoba-Db', async (_name, send, status) => {
    const res = await send();
    expect(res.status).toBe(status);
    expect(res.headers.get('X-Kotoba-Db')).toBe(handle.databaseId);
  });

  it('GET /api/health returns databaseId in its body', async () => {
    const res = await app.request('/api/health');
    const body = (await res.json()) as { databaseId: string };
    expect(body.databaseId).toBe(handle.databaseId);
  });

  // No database could be opened, so there is no identity to give: a client
  // must read this answer as "no database here", not as some database.
  it('the could-not-open app sends no id', async () => {
    const res = await buildApp(new DbOpenError('x.db', new Error('locked'))).request('/api/health');
    expect(res.status).toBe(503);
    expect(res.headers.get('X-Kotoba-Db')).toBeNull();
  });
});
