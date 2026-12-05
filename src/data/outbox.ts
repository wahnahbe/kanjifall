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
    if (!writeEntries(merged, `entries under ${LEGACY_KEY} left in place`)) return entries;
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

/**
 * Saves the queue. False when it could not be saved (storage full or
 * unavailable), with a warning. `onFailure` finishes that warning with what
 * the failed save means for the caller: only a failed push loses an entry, so
 * the warning must not say "dropped" for the others.
 */
function writeEntries(entries: OutboxEntry[], onFailure: string): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    return true;
  } catch (error) {
    console.warn(`[outbox] write failed; ${onFailure}`, error);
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
  writeEntries(kept, 'entry dropped');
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

export interface DrainResult {
  /** Entries the server accepted. */
  drained: number;
  /** Entries the server permanently rejected; gone, with a warning each. */
  discarded: number;
  /** Entries for the answering database that are still queued. */
  remaining: number;
  /** Entries stamped for another database: left exactly where they were. */
  held: number;
}

/**
 * Replays the queued entries that belong to the database that is answering,
 * in order. `databaseId` is that database's id, or null when none is known.
 *
 * Entries stamped for another database are never sent here: this server
 * would answer "unknown run" for them, and under the discard rule below that
 * would delete another database's data. They are stepped over where they sit,
 * so they do not block the entries behind them either, and wait for their own
 * database to answer.
 *
 * Unstamped entries (queued before any database had answered the page) are
 * claimed first: stamped for this database, and saved before anything is
 * sent, so a drain that then stops half way has still settled whose they are.
 * If the claim cannot be saved, nothing is sent.
 *
 * For this database's own entries: a transient failure (network error, 5xx,
 * 408, 429) stops the drain and leaves that entry and everything behind it
 * queued in order, rather than attempting later entries out of turn. An entry
 * the server permanently rejects is discarded with a warning instead: it
 * would fail the same way on every drain and pin every entry behind it.
 *
 * With no known database nothing is claimed and nothing is sent; every entry
 * counts as `remaining`.
 */
export async function drainOutbox(databaseId: string | null): Promise<DrainResult> {
  let queue = readEntries();
  let drained = 0;
  let discarded = 0;
  if (databaseId === null) return { drained, discarded, remaining: queue.length, held: 0 };

  const isHeld = (entry: OutboxEntry): boolean =>
    entry.databaseId !== null && entry.databaseId !== databaseId;
  const result = (): DrainResult => {
    const held = queue.filter(isHeld).length;
    return { drained, discarded, remaining: queue.length - held, held };
  };

  if (queue.some((entry) => entry.databaseId === null)) {
    const claimed = queue.map((entry) => (entry.databaseId === null ? { ...entry, databaseId } : entry));
    if (!writeEntries(claimed, 'nothing sent')) return result();
    queue = claimed;
  }

  let index = 0;
  while (index < queue.length) {
    const entry = queue[index];
    if (isHeld(entry)) {
      index += 1;
      continue;
    }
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
    queue.splice(index, 1);
    // Persist progress after each entry leaves the queue. If that cannot be
    // saved the drain carries on: the next load sends the entry again, and the
    // server takes a repeat of any of the three kinds.
    writeEntries(queue, 'an entry already sent stays queued and will be sent again');
  }
  return result();
}
