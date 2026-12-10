import type Database from 'better-sqlite3';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildClipIndex, isCustomCardId, type ClipIndex, type SpokenWord } from '../src/shared/listVoice.ts';

/**
 * The clips the player rendered for their own lists: where they are kept and
 * what the database says they are for. Read by the server and by
 * scripts/build-voice.ts, which is why the import above carries its
 * extension. Nothing in this file writes: the server only ever reads the
 * folder, and the build opens the database read-only.
 */

/** Beside the database, with the rest of the player's data: `data/voice` for
 *  the default `data/kotoba.db`. public/voice is the game's, committed and
 *  licensed as shipped; these are the player's and are in no commit. A clip
 *  is named by its card's id and that id is made from the word alone, so
 *  the folder is good for any database beside it. */
export function userVoiceDir(dbPath: string): string {
  return process.env.KOTOBA_VOICE ?? join(dirname(dbPath), 'voice');
}

/** The custom card ids that have a rendered clip in `dir`. A folder that is
 *  not there, or was never given, is a folder with no clips. */
export function userClips(dir: string | undefined): Set<string> {
  if (dir === undefined) return new Set();
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch {
    return new Set();
  }
  const ids = files.filter((file) => file.endsWith('.opus')).map((file) => file.slice(0, -'.opus'.length));
  return new Set(ids.filter(isCustomCardId));
}

interface WordRow {
  id: string;
  kanji: string | null;
  kana: string;
}

/** Every JLPT card, by the reading its clip says. */
export function jlptClipIndex(sqlite: Database.Database): ClipIndex {
  const rows = sqlite.prepare(`SELECT id, kanji, kana FROM cards WHERE source = 'jlpt'`).all() as WordRow[];
  return buildClipIndex(rows.map((row) => ({ ...row, kana: JSON.parse(row.kana) as string[] })));
}

export interface ListedWord extends SpokenWord {
  listId: number;
}

/** The custom cards that are in a list, once for each list they are in.
 *  A custom card in no list is not here: nothing can play it. */
export function listedCustomWords(sqlite: Database.Database): ListedWord[] {
  const rows = sqlite
    .prepare(
      `SELECT lc.list_id AS listId, c.id, c.kanji, c.kana
       FROM list_cards lc JOIN cards c ON c.id = lc.card_id
       WHERE c.source = 'custom'
       ORDER BY lc.list_id, lc.position`,
    )
    .all() as (WordRow & { listId: number })[];
  return rows.map((row) => ({ ...row, kana: JSON.parse(row.kana) as string[] }));
}
