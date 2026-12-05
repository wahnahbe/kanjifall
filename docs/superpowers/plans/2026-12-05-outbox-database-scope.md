# Outbox Database Scope Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A queued run write is replayed only into the database it was queued for; any other database leaves it alone.

**Architecture:** The server writes a random id into each SQLite file and names it in a header on every `/api` response. The browser remembers the database it last heard from, each run stamps the entries it queues with its home database, and the boot drain claims unstamped entries for the answering database and then sends only that database's entries.

**Tech Stack:** TypeScript, Hono, better-sqlite3 with Drizzle (drizzle-kit migrations), React 19, Vitest (jsdom for client tests).

**Spec:** `docs/superpowers/specs/2026-12-05-outbox-database-scope-design.md`. Read it first; the plan argues from it.

## Global Constraints

- The branch already contains PR 9 (`c049f75`). Its rule stays for entries of the answering database: a 4xx other than 408 and 429 discards with one `console.warn`; a network error, 5xx, 408 or 429 stops the drain and keeps order.
- Exact values: header `X-Kotoba-Db`; storage key `kd.outbox.v2`; old key `kd.outbox.v1`; cap `50`; table `meta`, row key `database_id`.
- Exact log copy: `kotoba outbox: N entries still pending` (existing, `console.warn`) and `kotoba outbox: N entries held for another database` (new, `console.info`). The cap and discard warnings keep today's words.
- Finding out which database is there never throws and never delays a run.
- Unit tests only. Start no server. Never touch `data/kotoba.db`, port 5173 or port 8790.
- Windows: run `npm` from Git Bash. No `npx`, no `npm ci` (the worktree uses the main checkout's `node_modules`). The working copy is CRLF: edit tracked files with the Edit tool, never `sed -i`.
- Git: one plain command at a time (`git add <paths>`, then `git commit`). Never stage `.claude/settings.local.json`, `.claude/launch.json`, `.impeccable/`, `data/` or `.superpowers/`. End every commit message with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Run one test file with `npm run test -- <path>`; the whole gate is `npm run check`. Every task ends with `npm run check` green.

## Review Focus

Conditions the spec implies but does not spell out as tests. Each has its test in the task named.

1. A stored element that is not an object (hand-edited or half-written storage): it is ignored and the real entries still drain. Task 5. This fixes one item the spec listed under "Not fixed here"; Task 5 amends the spec to say so.
2. `kd.outbox.v1` holding `[]`, which is what the old code leaves after a full drain and so the usual state: nothing is moved, nothing is written, the key is left alone. Task 5.
3. The move from `v1` when the new key cannot be written (quota): `v1` keeps its entries. Task 5.
4. A response with no `headers` at all (the bare fakes most tests use, or a proxy that strips them): nothing is learned and nothing throws. Task 3.
5. Two drains at once (React StrictMode runs the boot effect twice in dev): the queue still ends empty and no entry is lost. Task 6.

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `server/db/schema.ts` | modify | the `meta` table |
| `drizzle/0005_*.sql`, `drizzle/meta/*` | generated | migration for `meta` |
| `server/db/connect.ts` | modify | write the id once, expose it on the handle |
| `src/shared/api.ts` | modify | the header name, shared by server and client |
| `server/app.ts` | modify | header on every `/api` answer, id in the health body |
| `src/data/databaseId.ts` | create | what the page knows about the database |
| `src/data/apiClient.ts` | modify | report every answer to that module |
| `src/data/recorder.ts` | modify | fix the run's stamp, pass it on every push |
| `src/data/outbox.ts` | modify | stamped queue, `v1` takeover, per-database cap, scoped drain |
| `src/App.tsx` | modify | ask at load, drain, two log lines |
| `server/__tests__/databaseId.test.ts` | create | Tasks 1 and 2 |
| `src/data/__tests__/databaseId.test.ts` | create | Task 3 |
| `src/ui/__tests__/App.outbox.test.tsx` | create | Task 6 |

---

### Task 1: A database has an id

**Files:**
- Modify: `server/db/schema.ts`, `server/db/connect.ts`
- Generated: `drizzle/0005_database_meta.sql`, `drizzle/meta/0005_snapshot.json`, `drizzle/meta/_journal.json`
- Test: `server/__tests__/databaseId.test.ts` (create)

**Interfaces:**
- Produces: `DbHandle = { db; sqlite; databaseId: string }`. Table `meta` (`key` text primary key, `value` text not null) with one row, key `database_id`.

- [ ] **Step 1: Write the failing tests** (`describe('database identity')`, using `makeTestDb` and `connect` the way `foundation.test.ts` does, closing a handle before reconnecting to the same file)

```ts
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const storedId = (sqlite: Database.Database) =>
  (sqlite.prepare("SELECT value FROM meta WHERE key = 'database_id'").get() as { value: string }).value;

it('connect() gives a new database a random id and stores it in meta');
//  expect(t.handle.databaseId).toMatch(UUID); expect(storedId(t.handle.sqlite)).toBe(t.handle.databaseId);
it('keeps the id across connections to the same file');
//  close, connect(t.dbPath) again -> same databaseId
it('gives two files different ids');
it('writes an id when the row is missing, and never rewrites one that is there');
//  DELETE FROM meta; close; reconnect -> matches UUID, differs from the first; reconnect again -> unchanged
```

- [ ] **Step 2: Run** `npm run test -- server/__tests__/databaseId.test.ts`. Expected: FAIL (`databaseId` undefined, `no such table: meta`).
- [ ] **Step 3: Add `meta` to `server/db/schema.ts`** as a `sqliteTable('meta', …)` with the two columns above.
- [ ] **Step 4: Generate the migration.** Run `npm run db:generate -- --name=database_meta`. Expected: `drizzle/0005_database_meta.sql` holding exactly one statement, ``CREATE TABLE `meta` …``, a new `drizzle/meta/0005_snapshot.json`, and a sixth entry in `_journal.json`. If the SQL holds anything else, stop: the schema and the snapshots have drifted.
- [ ] **Step 5: Implement `ensureDatabaseId(sqlite: Database.Database): string` in `server/db/connect.ts`.** `INSERT OR IGNORE` the `database_id` row with `randomUUID()` from `node:crypto`, then read it back. `connect()` calls it right after `migrate` and before seeding, and puts the result on the handle.
- [ ] **Step 6: Run** the test file, then `npm run check`. Expected: PASS, green.
- [ ] **Step 7: Commit** `feat(db): each database file carries a random id`.

### Task 2: Every /api answer names its database

**Files:**
- Modify: `src/shared/api.ts`, `server/app.ts`
- Test: `server/__tests__/databaseId.test.ts`

**Interfaces:**
- Consumes: `DbHandle.databaseId`.
- Produces: `export const DATABASE_ID_HEADER = 'X-Kotoba-Db'` in `src/shared/api.ts`. Every `/api/*` response from `buildApp(handle)` carries it. `GET /api/health` answers `{ ok, cards, databaseId }`.

- [ ] **Step 1: Write the failing tests** (`describe('the api names its database')`; build `app` and a valid run and batch body in `beforeEach`, as `runsRoutes.test.ts` does)

```ts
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
it('GET /api/health returns databaseId in its body');
it('the could-not-open app sends no id');
//  buildApp(new DbOpenError('x.db', new Error('locked'))).request('/api/health') -> 503, header null
```

- [ ] **Step 2: Run** the file. Expected: FAIL (header is `null`).
- [ ] **Step 3: Implement.** Export the constant. In `buildApp`, in the branch that has a database and before the routes, register `app.use('/api/*', …)` that awaits `next()` and then sets the header with `c.header`. Add `databaseId` to the health body.
- [ ] **Step 4: Run** the file, then `npm run check`. Expected: PASS, green.
- [ ] **Step 5: Commit** `feat(api): every answer names the database behind it`.

### Task 3: The page knows which database it last heard from

**Files:**
- Create: `src/data/databaseId.ts`, `src/data/__tests__/databaseId.test.ts`
- Modify: `src/data/apiClient.ts`, `src/data/__tests__/apiClient.test.ts`

**Interfaces:**
- Consumes: `DATABASE_ID_HEADER`.
- Produces, from `src/data/databaseId.ts`:

```ts
/** Remembers the database a response names. A response naming none changes nothing. Never throws. */
export function noteDatabaseId(response: Response): void;
/** The database this page last heard from, or null. In memory only. */
export function lastHeardDatabaseId(): string | null;
/** GET /api/health. The id that answer names (also remembered), else null. Never rejects. */
export function askDatabaseId(): Promise<string | null>;
/** Clears the memory. For tests. */
export function forgetDatabaseId(): void;
```

- [ ] **Step 1: Write the failing tests.** Two fakes, copied into each test file that needs them (Tasks 4 and 6 use `from`):

```ts
const from = (db: string, status = 200) => ({
  ok: status < 400, status, headers: new Headers({ 'X-Kotoba-Db': db }), json: () => Promise.resolve({}),
}) as Response;
const bare = () => ({ ok: true, status: 200, json: () => Promise.resolve({}) }) as Response; // no headers at all
```

`databaseId.test.ts` (`beforeEach`: `forgetDatabaseId()`, stub `fetch`):

```ts
it('starts out knowing no database');                       // lastHeardDatabaseId() === null
it('remembers the database a response names');              // note(from('db-a')) -> 'db-a'
it('the latest named database wins');                       // db-a then db-b -> 'db-b'
it('a response that names no database changes nothing');    // Review Focus 4
//  note(from('db-a')); note(new Response(null)); expect(() => note(bare())).not.toThrow(); -> still 'db-a'
describe('askDatabaseId', () => {
  it('GETs /api/health, resolves the id and remembers it'); // fetch called with '/api/health'
  it('resolves null when the request never reaches a server'); // fetch rejects; memory unchanged
  it('resolves null when the answer names no database');    // bare(), and a 503 with no header
});
```

`apiClient.test.ts`, one new test:

```ts
it('reports every answer to the database memory, whatever its status');
//  createRun answered by from('db-a') -> lastHeardDatabaseId() === 'db-a'
//  postEvents answered by from('db-b', 404) -> rejects with status 404, and lastHeardDatabaseId() === 'db-b'
```

- [ ] **Step 2: Run** both files. Expected: FAIL (module missing).
- [ ] **Step 3: Implement `src/data/databaseId.ts`** with the four functions, and call `noteDatabaseId(response)` in `apiClient`'s `request` before the `ok` check. The existing header-less fakes in `apiClient.test.ts` must keep passing untouched.
- [ ] **Step 4: Run** both files, then `npm run check`. Expected: PASS, green.
- [ ] **Step 5: Commit** `feat(data): the page remembers which database it last heard from`.

### Task 4: A run's entries carry its database

**Files:**
- Modify: `src/data/outbox.ts` (the interface only), `src/data/recorder.ts`
- Test: `src/data/__tests__/recorder.test.ts`; mechanical edit in `src/data/__tests__/outbox.test.ts`

**Interfaces:**
- Consumes: `lastHeardDatabaseId()`, `noteDatabaseId`, `forgetDatabaseId`.
- Produces: `OutboxEntry` gains the required field `databaseId: string | null`. Every `pushOutbox` call a recorder makes passes its run's stamp.

- [ ] **Step 1: Write the failing tests** in `recorder.test.ts` (`describe("the run's database stamp")`, `beforeEach(forgetDatabaseId)`, the `from` fake from Task 3; `entryOf(n)` reads the nth `pushOutbox` argument)

```ts
it('an accepted createRun stamps the run with the database that answered');
//  createRun -> from('db-a'); finalize -> fail(500); gameOver
//  entryOf(1) matches { kind: 'finalize', databaseId: 'db-a' }
it('an error answer that names a database stamps with it');
//  createRun -> from('db-b', 500); entryOf(1) matches { kind: 'createRun', databaseId: 'db-b' }
it.each([
  ['no answer', () => fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))],
  ['an answer with no id', () => fetchMock.mockResolvedValueOnce(fail(500))],
])('createRun with %s falls back to the database the page last heard from', …);
//  noteDatabaseId(from('db-a')) first -> entryOf(1).databaseId === 'db-a'
it.each([/* same two cases */])('createRun with %s and no database heard leaves the run unstamped', …);
//  entryOf(1).databaseId === null
it('every entry of a run keeps its stamp after the page hears from another database');
//  createRun -> from('db-a'); both events attempts and finalize -> from('db-b', 404)
//  the events entry and the finalize entry both have databaseId 'db-a'
it('an unstamped run stays unstamped for all three entries');
//  createRun rejects with nothing heard; then noteDatabaseId(from('db-a')); waveCleared with a kill; gameOver
//  all three entries have databaseId null
```

Also add `databaseId: null` to the exact `toHaveBeenCalledWith` in "is constructible synchronously…".

- [ ] **Step 2: Run** the file. Expected: FAIL (`databaseId` is `undefined`).
- [ ] **Step 3: Implement.** Add the field to `OutboxEntry`. In `RunRecorder`, add `private home: string | null = null`, set it from `lastHeardDatabaseId()` when the `createRun` attempt settles, in both outcomes and before the failure branch pushes, and pass `databaseId: this.home` in all five `pushOutbox` calls. In `outbox.test.ts`, introduce one helper `queued(kind, runId, payload, databaseId: string | null = null): OutboxEntry` and use it for every entry literal, so the types hold and later tasks change one default.
- [ ] **Step 4: Run** `recorder.test.ts` and `outbox.test.ts`, then `npm run check`. Expected: PASS, green.
- [ ] **Step 5: Commit** `feat(recorder): a run stamps its queued entries with its database`.

### Task 5: The queue is stamped, capped per database, and takes over v1

**Files:**
- Modify: `src/data/outbox.ts`, `docs/superpowers/specs/2026-12-05-outbox-database-scope-design.md`
- Test: `src/data/__tests__/outbox.test.ts`

**Interfaces:**
- Consumes: `OutboxEntry.databaseId`.
- Produces, inside `outbox.ts`: `readEntries(): OutboxEntry[]` (takes over `v1`, keeps only object elements, reads a missing `databaseId` as `null`) and `writeEntries(entries): boolean` (true when saved). The storage key is `kd.outbox.v2`. `drainOutbox()` keeps its old signature in this task.

- [ ] **Step 1: Write the failing tests.** Point `STORAGE_KEY` at `kd.outbox.v2` and add `LEGACY_KEY = 'kd.outbox.v1'`.

```ts
describe('the per-database cap', () => {
  it('counts only entries for the same database');
  //  seed 50 stamped 'db-b'; push 50 stamped 'db-a' -> no warning, 100 stored
  //  push one more 'db-a' -> warns 'dropped 1 oldest entry'; the 50 'db-b' are untouched and in order;
  //  50 'db-a' remain and the first 'db-a' pushed is gone
  it('unstamped entries are a group of their own');
  //  seed 50 unstamped + 1 'db-a'; push one unstamped -> the oldest unstamped is gone, the 'db-a' entry stays
});
describe('entries left under kd.outbox.v1', () => {
  it('are moved in unstamped, ahead of newer entries, and the old key is removed');
  //  v1 = [createRun run-old, events run-old] with no databaseId field; v2 = [queued(…, 'db-a')]
  //  after pushOutbox(new): v2 = [old createRun (null), old events (null), the db-a entry, new]; v1 key is gone
  it('an empty v1 array is left alone and nothing is written');          // Review Focus 2
  //  v1 = '[]'; spy on setItem; await drainOutbox(); no setItem call; v1 is still '[]'
  it('unreadable v1 content is ignored and left alone');                 // v1 = '{nope'; a push still works
  it('v1 keeps its entries when the new key cannot be written');         // Review Focus 3
  //  v1 = [one entry]; setItem throws; await drainOutbox() -> fetch not called; v1 unchanged
});
describe('reading what is stored', () => {
  it('a stored entry with no databaseId reads as unstamped');
  it('elements that are not objects are ignored');                       // Review Focus 1
  //  v2 = [null, 7, 'x', queued('events', 'run-1', eventsPayload)]; fetch ok
  //  await drainOutbox() -> drained 1; stored []
});
```

- [ ] **Step 2: Run** the file. Expected: the new tests FAIL; existing ones fail on the key.
- [ ] **Step 3: Implement in `src/data/outbox.ts`.**
  - `readEntries` reads `kd.outbox.v2`, keeps elements that are non-null objects, and normalises `databaseId` to a string or `null`. Then, if `kd.outbox.v1` parses to an array with at least one object element, it puts those in front with `databaseId: null`, writes the merged queue, and removes `v1` only if that write succeeded; if the write failed it returns the queue without them.
  - `writeEntries` returns whether the write succeeded and keeps today's warning.
  - `pushOutbox` counts the entries whose `databaseId` equals the pushed entry's; past 50 it drops that group's oldest and warns in today's words.
- [ ] **Step 4: Amend the spec.** In section 7 "The queue" add: "A stored element that is not an object is ignored." In section 9 remove the bullet about a `null` or non-object element.
- [ ] **Step 5: Run** the file, then `npm run check`. Expected: PASS, green.
- [ ] **Step 6: Commit** `feat(outbox): a stamped queue under kd.outbox.v2, capped per database`.

### Task 6: The drain sends only the answering database's entries

**Files:**
- Modify: `src/data/outbox.ts`, `src/App.tsx`
- Test: `src/data/__tests__/outbox.test.ts`; create `src/ui/__tests__/App.outbox.test.tsx`

**Interfaces:**
- Consumes: `askDatabaseId()`, `readEntries`, `writeEntries(): boolean`.
- Produces:

```ts
export interface DrainResult { drained: number; discarded: number; remaining: number; held: number }
/** `databaseId` is the answering database, or null when none is known. */
export function drainOutbox(databaseId: string | null): Promise<DrainResult>;
```

- [ ] **Step 1: Convert the existing drain tests.** Every entry they queue is stamped `'db-a'`, every call becomes `drainOutbox('db-a')`, and every expected result gains `held: 0`. Their meaning is unchanged: these are PR 9's cases for the answering database.
- [ ] **Step 2: Write the failing tests.** `a(…)` and `b(…)` are `queued(…)` stamped `'db-a'` and `'db-b'`.

```ts
describe('drainOutbox and other databases', () => {
  it('never sends an entry stamped for another database, and does not stop at it');
  //  queue [b events run-b, b finalize run-b, a createRun run-1, a events run-1, a finalize run-1]; fetch ok
  //  result { drained: 3, discarded: 0, remaining: 0, held: 2 }
  //  only the three run-1 requests were made; stored is the two run-b entries, unchanged and in order
  it('never discards an entry for another database, whatever the server would answer');
  //  every request -> fail(404); queue [b events run-b, a events run-1]
  //  result { drained: 0, discarded: 1, remaining: 0, held: 1 }; one request, for run-1; stored [b events run-b]
  it('entries that stay keep their order around a transient stop');
  //  queue [b1, a1, b2, a2, a3]; a1 ok, a2 503
  //  result { drained: 1, discarded: 0, remaining: 2, held: 2 }; stored [b1, b2, a2, a3]
});
describe('claiming unstamped entries', () => {
  it('stamps every unstamped entry with the answering database before sending anything');
  //  queue [createRun run-1 (null), events run-1 (null), b events run-b]
  //  the first request captures readStored() and answers 503
  //  captured = [createRun 'db-a', events 'db-a', b events run-b]
  //  result { drained: 0, discarded: 0, remaining: 2, held: 1 }
  it('a run claimed and half sent is held by the next database, not discarded');
  //  queue [createRun (null), events (null)]; drain 'db-a' with createRun ok, events 503
  //  then every request -> fail(404) and drain 'db-b'
  //  second result { drained: 0, discarded: 0, remaining: 0, held: 1 }; no request in the second drain
  //  stored [events run-1 'db-a']
  it('sends nothing when the claim cannot be saved');
  //  queue [createRun (null)]; setItem throws; drain 'db-a'
  //  no request; result { drained: 0, discarded: 0, remaining: 1, held: 0 }
});
describe('drainOutbox with no known database', () => {
  it('sends nothing and stamps nothing');
  //  queue [createRun (null), b events run-b]; drainOutbox(null)
  //  result { drained: 0, discarded: 0, remaining: 2, held: 0 }; no request; stored unchanged
});
it('two drains at once end with an empty queue');                        // Review Focus 5
//  three unstamped entries for run-1; fetch ok
//  await Promise.all([drainOutbox('db-a'), drainOutbox('db-a')]); stored []
```

`App.outbox.test.tsx` (mock `../useEngine` as `App.atmosphere.test.tsx` does; spy on `console.warn` and `console.info`; `from` fake from Task 3):

```ts
it('asks the server which database it has, then reports what is pending and what is held');
//  kd.outbox.v2 = [a events run-1, b events run-b]
//  fetch: '/api/health' -> from('db-a'); '/api/runs/run-1/events' -> fail(503); anything else rejects
//  render(<App />); waitFor:
//    console.warn called with 'kotoba outbox: 1 entries still pending'
//    console.info called with 'kotoba outbox: 1 entries held for another database'
it('still asks when nothing is queued, and says nothing');
//  fetch: '/api/health' -> from('db-a'); waitFor fetch called with '/api/health'
//  after the drain settles, no console call starts with 'kotoba outbox'
```

- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement `drainOutbox(databaseId)`** as spec section 7 "Draining" describes:
  - `null`: return every entry as `remaining`, `held: 0`, and send nothing.
  - Otherwise stamp the unstamped entries and save; if that save fails, send nothing.
  - Walk in order: skip entries stamped for another database; replay the rest under PR 9's rules; save after each removal; stop at a transient failure.
  - `held` counts entries stamped for another database; `remaining` counts every other entry still queued.
- [ ] **Step 5: Wire `App.tsx`.** The boot effect becomes `askDatabaseId().then(drainOutbox)`, keeps the "still pending" warning for `remaining`, adds the `console.info` line for `held`, and keeps the existing `.catch`. Update the comment above it.
- [ ] **Step 6: Run** both files, then `npm run check`. Expected: PASS, green.
- [ ] **Step 7: Commit** `feat(outbox): the drain sends only the answering database's entries`.

---

After Task 6, finish with superpowers:finishing-a-development-branch: a pull request against `main`, marked as stacked on PR 9 while that one is open. Do not merge either.
