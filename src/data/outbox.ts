import type { CreateRun, EventsBatch, FinalizeRun } from '../shared/api';
import { api, ApiError } from './apiClient';

const STORAGE_KEY = 'kd.outbox.v2';
/**
 * Where the queue lived before entries carried a database stamp. Entries
 * found here are moved into the queue unstamped, see readEntries.
 */
const LEGACY_KEY = 'kd.outbox.v1';
/** Per database: entries with the same stamp share one allowance. */
const CAP = 50;

export interface OutboxEntry {
  kind: 'createRun' | 'events' | 'finalize';
  runId: string;
  payload: unknown;
  /**
   * The database this entry is for (its stamp): the id of the database that
   * holds, or is to hold, the run. null until a database claims the entry.
   * The recorder decides it once per run, see RunRecorder.
   */
  databaseId: string | null;
}

let readEntriesWarnedOnce = false;

/**
 * The entries in one stored value. Anything that is not a JSON array reads as
 * empty, and so does corrupt content: bad storage must not crash the app.
 * Within an array only objects are entries; any other element is ignored, so
 * one bad element cannot stop the real entries around it from being sent. A
 * missing or malformed databaseId reads as unstamped.
 */
function parseEntries(raw: string | null): OutboxEntry[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (element): element is Record<string, unknown> =>
        typeof element === 'object' && element !== null && !Array.isArray(element),
    )
    .map(
      (element) =>
        ({
          ...element,
          databaseId: typeof element.databaseId === 'string' ? element.databaseId : null,
        }) as OutboxEntry,
    );
}

/**
 * The queue, oldest first. Also takes over entries left under the old key:
 * they were queued first, so they go in front, unstamped, for the next
 * database that answers to claim. The move is copy, then delete: the old key
 * is removed only once the merged queue is saved, and if it cannot be saved
 * the old entries stay where they are and are left out of this read. An old
 * key holding no entries is left alone (it is what older code leaves behind
 * after a full drain, and nothing is lost by it staying).
 */
function readEntries(): OutboxEntry[] {
  try {
    const entries = parseEntries(localStorage.getItem(STORAGE_KEY));
    const legacy = parseEntries(localStorage.getItem(LEGACY_KEY)).map(
      (entry): OutboxEntry => ({ ...entry, databaseId: null }),
    );
    if (legacy.length === 0) return entries;
    const merged = [...legacy, ...entries];
    if (!writeEntries(merged)) return entries;
    localStorage.removeItem(LEGACY_KEY);
    return merged;
  } catch (error) {
    // localStorage unavailable/throws: treat as empty and warn once
    if (!readEntriesWarnedOnce) {
      console.warn('[outbox] localStorage unavailable on read; treating as empty', error);
      readEntriesWarnedOnce = true;
    }
    return [];
  }
}

/** Saves the queue. False when it could not be saved (storage full or unavailable). */
function writeEntries(entries: OutboxEntry[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    return true;
  } catch (error) {
    console.warn('[outbox] write failed; entry dropped', error);
    return false;
  }
}

/**
 * FIFO append. The cap is per database: past it, the oldest entries with the
 * same stamp as the new one are dropped, with a warning, so the queue never
 * grows unbounded for any one database, and entries held for a database that
 * is away never push out entries for the one being played against. Unstamped
 * entries are a group of their own.
 */
export function pushOutbox(entry: OutboxEntry): void {
  const entries = [...readEntries(), entry];
  const sameDatabase = (other: OutboxEntry): boolean => other.databaseId === entry.databaseId;
  const overflow = entries.filter(sameDatabase).length - CAP;
  let dropped = 0;
  const kept = entries.filter((other) => {
    if (dropped >= overflow || !sameDatabase(other)) return true;
    dropped += 1;
    return false;
  });
  if (overflow > 0) {
    console.warn(
      `kotoba outbox exceeded ${CAP} entries; dropped ${overflow} oldest entr${overflow === 1 ? 'y' : 'ies'}`,
    );
  }
  writeEntries(kept);
}

function replay(entry: OutboxEntry): Promise<void> {
  if (entry.kind === 'createRun') return api.createRun(entry.payload as CreateRun);
  if (entry.kind === 'events') return api.postEvents(entry.runId, entry.payload as EventsBatch);
  return api.finalizeRun(entry.runId, entry.payload as FinalizeRun);
}

/**
 * True when the server answered and will give the same answer however often
 * the entry is replayed: any 4xx except 408 (timeout) and 429 (rate limit),
 * which can succeed later. A network error or a 5xx is not a rejection.
 */
function isPermanentRejection(error: unknown): error is ApiError {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 408 || error.status === 429) return false;
  return error.status >= 400 && error.status < 500;
}

/**
 * Replays queued entries via the api, in order. A transient failure (network
 * error, 5xx, 408, 429) stops the drain and leaves that entry at the head, so
 * later entries stay queued in order for the next drain rather than being
 * attempted out of turn. An entry the server permanently rejects is discarded
 * with a warning instead: it would fail the same way on every drain and pin
 * every entry behind it. `remaining` counts what is still queued; `discarded`
 * entries are gone and are not part of it.
 */
export async function drainOutbox(): Promise<{ drained: number; discarded: number; remaining: number }> {
  const entries = readEntries();
  let drained = 0;
  let discarded = 0;
  while (entries.length > 0) {
    const entry = entries[0];
    try {
      await replay(entry);
      drained += 1;
    } catch (error) {
      if (!isPermanentRejection(error)) break;
      discarded += 1;
      console.warn(
        `kotoba outbox: discarded ${entry.kind} for run ${entry.runId}; the server rejected it with ${error.status}`,
      );
    }
    entries.shift();
    writeEntries(entries); // persist progress after each entry leaves the queue
  }
  return { drained, discarded, remaining: entries.length };
}
