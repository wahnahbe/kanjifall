import { afterEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { buildApp, RECOVERY } from '../app';
import { DbOpenError, connect } from '../db/connect';
import { makeTestDb } from '../testDb';
import { KANA_LIST_VERSION } from '../../src/shared/kana';

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

describe('server foundation', () => {
  it('connect() migrates and seeds all committed cards, idempotently across connections', () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const count = (h: typeof t.handle) =>
      h.db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM cards`)?.n ?? 0;
    const first = count(t.handle);
    expect(first).toBeGreaterThan(4000);
    // Re-connect to the SAME file: seeding runs again and must not duplicate.
    // On Windows, close the first handle to avoid WAL file locking issues.
    t.handle.sqlite.close();
    const second = connect(t.dbPath);
    try {
      expect(count(second)).toBe(first);
    } finally {
      second.sqlite.close();
    }
  });

  it('seeds the 220 kana cards, and purges kana rows of a superseded table version', () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const kanaRows = (h: typeof t.handle) =>
      h.sqlite.prepare(`SELECT id, list_version AS v FROM cards WHERE source = 'kana' ORDER BY id`).all() as { id: string; v: string }[];
    const rows = kanaRows(t.handle);
    expect(rows).toHaveLength(220);
    expect(new Set(rows.map((r) => r.v))).toEqual(new Set([KANA_LIST_VERSION]));
    const ka = t.handle.sqlite.prepare(`SELECT * FROM cards WHERE id = 'kana-h-ka'`).get();
    expect(ka).toMatchObject({ kanji: null, kana: '["か"]', gloss: 'ka', pos: 'kana', jlpt: null, tier: 2, source: 'kana' });

    // A row left by an older table, and a custom card: only the stale kana row goes.
    t.handle.sqlite.prepare(
      `INSERT INTO cards (id, kanji, kana, gloss, pos, jlpt, tier, source, list_version)
       VALUES ('kana-h-gone', NULL, '["ゐ"]', 'wi', 'kana', NULL, 10, 'kana', 'kana-v0'),
              ('custom-keep', NULL, '["ゐ"]', 'wi', 'n', NULL, NULL, 'custom', 'list')`,
    ).run();
    const jlptBefore = (t.handle.sqlite.prepare(`SELECT COUNT(*) AS n FROM cards WHERE source = 'jlpt'`).get() as { n: number }).n;
    t.handle.sqlite.close();
    const second = connect(t.dbPath);
    try {
      expect(kanaRows(second).map((r) => r.id)).not.toContain('kana-h-gone');
      expect(kanaRows(second)).toHaveLength(220);
      expect(second.sqlite.prepare(`SELECT id FROM cards WHERE id = 'custom-keep'`).get()).toBeDefined();
      expect((second.sqlite.prepare(`SELECT COUNT(*) AS n FROM cards WHERE source = 'jlpt'`).get() as { n: number }).n).toBe(jlptBefore);
    } finally {
      second.sqlite.close();
    }
  });

  it('creates the default profile row (N2, 2026-12-06, 20/day)', () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const row = t.handle.sqlite.prepare('SELECT * FROM profile WHERE id = 1').get() as {
      target_level: number; exam_date: string; daily_word_goal: number;
    };
    expect(row.target_level).toBe(2);
    expect(row.exam_date).toBe('2026-12-06');
    expect(row.daily_word_goal).toBe(20);
  });

  it('GET /api/health reports card count', async () => {
    const t = makeTestDb();
    cleanup = t.cleanup;
    const res = await buildApp(t.handle).request('/api/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; cards: number };
    expect(body.ok).toBe(true);
    expect(body.cards).toBeGreaterThan(4000);
  });

  it('a DbOpenError app answers every /api route with 503 + path + recovery', async () => {
    const app = buildApp(new DbOpenError('C:/somewhere/kotoba.db', new Error('locked')));
    const res = await app.request('/api/health');
    expect(res.status).toBe(503);
    const body = (await res.json()) as { dbError: { path: string; recovery: string } };
    expect(body.dbError.path).toBe('C:/somewhere/kotoba.db');
    expect(body.dbError.recovery).toBe(RECOVERY);
  });
});
