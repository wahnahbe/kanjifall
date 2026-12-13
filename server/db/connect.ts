import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { levelFileSchema } from '../../src/data/schema';
import { ALL_KANA_CARDS, KANA_LIST_VERSION } from '../../src/shared/kana';
import * as schema from './schema';

export type DbHandle = {
  db: BetterSQLite3Database<typeof schema>;
  sqlite: Database.Database;
  /** This file's identity: a random UUID written once, see ensureDatabaseId. */
  databaseId: string;
};

export class DbOpenError extends Error {
  readonly dbPath: string;

  constructor(dbPath: string, cause: unknown) {
    super(`could not open or migrate the database at ${dbPath}`, { cause });
    this.name = 'DbOpenError';
    this.dbPath = dbPath;
  }
}

const LEVELS = [5, 4, 3, 2] as const;

/**
 * Idempotent: INSERT OR REPLACE all committed cards (4,652 JLPT rows and
 * the 220 kana of src/shared/kana.ts, one transaction), then purge
 * source='jlpt' and source='kana' rows from superseded list versions.
 * Without the purge, a data regeneration that REMOVES ids (e.g. the v3
 * homograph merge) leaves ghost rows: never spawnable (the static pool no
 * longer has them) yet counted by every tier-gate denominator and stats
 * total — a permanent, silent stall. Custom cards are never touched.
 */
function seedCards(handle: DbHandle): void {
  const upsert = handle.sqlite.prepare(
    `INSERT OR REPLACE INTO cards (id, kanji, kana, gloss, pos, jlpt, tier, source, list_version)
     VALUES (@id, @kanji, @kana, @gloss, @pos, @jlpt, @tier, @source, @listVersion)`,
  );
  const tx = handle.sqlite.transaction((rows: Record<string, unknown>[]) => {
    for (const row of rows) upsert.run(row);
  });
  const rows: Record<string, unknown>[] = [];
  const liveVersions = new Set<string>();
  for (const level of LEVELS) {
    const file = levelFileSchema.parse(
      JSON.parse(readFileSync(`public/data/jlpt-n${level}.json`, 'utf8')),
    );
    liveVersions.add(file.listVersion);
    for (const card of file.cards) {
      rows.push({
        id: card.id,
        kanji: card.kanji,
        kana: JSON.stringify(card.kana),
        gloss: card.gloss,
        pos: card.pos,
        jlpt: card.jlpt,
        tier: card.tier ?? null,
        source: card.source,
        listVersion: file.listVersion,
      });
    }
  }
  // The kana are a table in code, not a data file (kana phase 0 design §2.1).
  liveVersions.add(KANA_LIST_VERSION);
  for (const card of ALL_KANA_CARDS) {
    rows.push({
      id: card.id,
      kanji: null,
      kana: JSON.stringify(card.kana),
      gloss: card.gloss,
      pos: card.pos,
      jlpt: null,
      tier: card.tier ?? null,
      source: card.source,
      listVersion: KANA_LIST_VERSION,
    });
  }
  tx(rows);
  const versions = [...liveVersions];
  const placeholders = versions.map(() => '?').join(',');
  handle.sqlite
    .prepare(`DELETE FROM cards WHERE source IN ('jlpt', 'kana') AND list_version NOT IN (${placeholders})`)
    .run(...versions);
}

function ensureProfileRow(handle: DbHandle): void {
  handle.sqlite
    .prepare(
      `INSERT OR IGNORE INTO profile (id, target_level, exam_date, daily_word_goal)
       VALUES (1, 2, '2026-12-06', 20)`,
    )
    .run();
}

/**
 * The id that tells this database file from every other one. Written once,
 * the first time a server opens the file, and never changed: the browser's
 * offline outbox stamps queued writes with it so they are only ever replayed
 * into the database they were queued for. A deleted file's successor gets a
 * new id; a copied file keeps the original's.
 */
function ensureDatabaseId(sqlite: Database.Database): string {
  sqlite
    .prepare(`INSERT OR IGNORE INTO meta (key, value) VALUES ('database_id', ?)`)
    .run(randomUUID());
  const row = sqlite.prepare(`SELECT value FROM meta WHERE key = 'database_id'`).get() as {
    value: string;
  };
  return row.value;
}

// NOTE: PRAGMA foreign_keys stays OFF by design: routes guard run existence on one
// synchronous connection, there are no delete endpoints, and drizzle-kit's SQLite
// rebuild migrations can fail spuriously with it enabled. Orphans are filtered in stats.
/** Opens + migrates + seeds. Never deletes user data (runs, attempts,
 *  custom cards); only superseded jlpt seed rows are purged — see seedCards.
 *  A failed migration throws DbOpenError. */
export function connect(dbPath: string): DbHandle {
  try {
    mkdirSync(dirname(dbPath), { recursive: true });
    const sqlite = new Database(dbPath);
    sqlite.pragma('journal_mode = WAL');
    const db = drizzle(sqlite, { schema });
    migrate(db, { migrationsFolder: 'drizzle' });
    const handle = { db, sqlite, databaseId: ensureDatabaseId(sqlite) };
    seedCards(handle);
    ensureProfileRow(handle);
    return handle;
  } catch (error: unknown) {
    throw new DbOpenError(dbPath, error);
  }
}
