import { DATABASE_ID_HEADER } from '../shared/api';

/**
 * What this page knows about which database it is talking to.
 *
 * One address (http://localhost:5173) is served by more than one database
 * over time: the real one, and the throwaway ones of worktree QA. Every /api
 * answer from a server with a database open names that database in a header
 * (server/app.ts), and the offline outbox uses the name to replay a queued
 * write only into the database it was queued for (src/data/outbox.ts).
 *
 * The memory is this module's one variable. It is never written to
 * localStorage: storage is shared by every database at the address, so a
 * remembered id there would be a guess about a different server. A reload
 * forgets it, and App asks again at boot.
 */
let lastHeard: string | null = null;

/**
 * The database a response names, or null when it names none. An answer with
 * no id did not come from a database: Vite's proxy answering for an API that
 * is down, the could-not-open app, an older server. Never throws, so a
 * response object without usable headers cannot break run recording.
 */
function databaseIdOf(response: Response): string | null {
  try {
    const id = response.headers.get(DATABASE_ID_HEADER);
    return id === null || id === '' ? null : id;
  } catch {
    return null;
  }
}

/** Remembers the database a response names. A response naming none changes nothing. Never throws. */
export function noteDatabaseId(response: Response): void {
  const id = databaseIdOf(response);
  if (id !== null) lastHeard = id;
}

/** The database this page last heard from, or null if it has heard from none. */
export function lastHeardDatabaseId(): string | null {
  return lastHeard;
}

/**
 * Asks the server which database it has open. Resolves that database's id
 * (and remembers it), or null when there is no database to name: the server
 * cannot be reached, or whatever answered named none. Never rejects.
 */
export async function askDatabaseId(): Promise<string | null> {
  try {
    const response = await fetch('/api/health');
    noteDatabaseId(response);
    return databaseIdOf(response);
  } catch {
    return null;
  }
}

/** Clears the memory, as a page reload would. For tests. */
export function forgetDatabaseId(): void {
  lastHeard = null;
}
