import type { CreateRun, EventsBatch, FinalizeRun } from '../shared/api';
import { api, ApiError } from './apiClient';

const STORAGE_KEY = 'kd.outbox.v1';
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

function readEntries(): OutboxEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as OutboxEntry[]) : [];
    } catch {
      return []; // corrupt storage must not crash the app; treat as empty
    }
  } catch (error) {
    // localStorage unavailable/throws: treat as empty and warn once
    if (!readEntriesWarnedOnce) {
      console.warn('[outbox] localStorage unavailable on read; treating as empty', error);
      readEntriesWarnedOnce = true;
    }
    return [];
  }
}

function writeEntries(entries: OutboxEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch (error) {
    console.warn('[outbox] write failed; entry dropped', error);
  }
}

/** FIFO append. Past the cap, drops the oldest entries and warns (never grows unbounded). */
export function pushOutbox(entry: OutboxEntry): void {
  const entries = [...readEntries(), entry];
  const overflow = entries.length - CAP;
  if (overflow > 0) {
    entries.splice(0, overflow);
    console.warn(
      `kotoba outbox exceeded ${CAP} entries; dropped ${overflow} oldest entr${overflow === 1 ? 'y' : 'ies'}`,
    );
  }
  writeEntries(entries);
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
