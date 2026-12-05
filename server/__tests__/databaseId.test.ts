import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { connect } from '../db/connect';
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
