# Outbox entries belong to one database: design

Date: 2026-12-05. Size: small in code (about eight files), written up in full
because it guards saved runs. Stacked on PR 9
(`claude/affectionate-bhaskara-92e0eb`), which must merge first.

## 1. Intent

The browser keeps run writes it could not send in localStorage and replays
them at the next page load. That storage belongs to the address
(`http://localhost:5173`), not to a database, and more than one database gets
served at that address: Josh's real `data/kotoba.db`, and the throwaway
databases of worktree QA.

Today a queued write is replayed into whichever database answers. Three
things go wrong:

- Before PR 9, an entry for a run the answering database has never heard of
  got a 404 on every load and blocked everything behind it. This is what hid
  a hand-played run on 2026-12-05.
- Since PR 9, that entry is discarded instead. A test database can now throw
  away the real database's queued `events` and `finalize` entries.
- A queued `createRun` succeeds anywhere, so a real run can be written into a
  test database and leave the queue.

So: a queued write is replayed only into the database it was queued for. Any
other database leaves it alone.

## 2. Goals, non-goals, anti-goals

Goals:

- Each database has an identity the browser can read.
- Each queued entry records which database it is for (its **stamp**).
- A drain sends only the entries for the database that is answering, and
  leaves every other entry queued, in order, without being held up by them.
- Entries that belong to the answering database keep PR 9's rules exactly.

Non-goals:

- The server refusing a write stamped for another database (approach 2
  below). The stamp makes it possible later.
- Expiring or purging held entries, and any screen for looking at the outbox.
- Telling a copied database file from its original. A copy keeps the id.
- The problems the PR 9 session noticed in passing (section 9).

Anti-goals, any one of which makes this a failure even if the tests pass:

- An entry stamped for one database is sent to another.
- An entry is discarded because of what a different database answered.
- Entries for a database that is away hold up entries for the one that is
  present.
- Play is delayed or broken by any of this. Finding out which database is
  there never throws and never holds up the start of a run.

## 3. Constraints

- PR 9's rule stays for entries that belong to the answering database: a 4xx
  other than 408 and 429 discards the entry with one `console.warn`; a network
  error, 5xx, 408 or 429 stops the drain and keeps order.
- Recording stays fire-and-forget. `RunRecorder` never waits on anything new.
- Almost every existing test fakes `fetch` with a bare `{ ok, status, json }`
  object that has no `headers`. Reading the id from a response must cope with
  that: a response without the header teaches nothing and breaks nothing.
- Schema changes go through a generated Drizzle migration (`npm run
  db:generate`), like the five before it.
- Unit tests only. No server on 5173 or 8790, and nothing touches
  `data/kotoba.db`.

## 4. Decided with Josh (2026-12-05)

- **A run with no stamp is claimed by the first database that answers.** This
  is the run played while no API had ever answered the page. Josh chose this
  (option A) over stamping it with the last database the browser had talked
  to (option B). The accepted gap: if a test database answers first, it takes
  the run.
- **Approach 1** of section 6: one queue, stamped entries, the browser checks.

## 5. My calls (correct any of these)

Josh saw the first six in the approaches message and did not object. The rest
are mine alone.

- **Where the id lives:** a new `meta` table (`key` text primary key, `value`
  text), one row, `database_id`, holding a random UUID. `connect()` writes it
  if it is missing, right after migrating, and never changes it. Deleting the
  file gives the next one a new id.
- **How the browser reads it:** every `/api` answer carries the header
  `X-Kotoba-Db`, whatever its status. `GET /api/health` also returns it as
  `databaseId`, for a person with curl. The "database could not be opened"
  app (503) sends no id.
- **A run's stamp when its `createRun` got no answer that named a database:**
  the database this page last heard from, kept in memory only and never in
  localStorage. If the page has heard from none, no stamp.
- **New storage key `kd.outbox.v2`.** Older code still running from another
  checkout at the same address reads only `kd.outbox.v1`, so it can never
  block on or discard a stamped entry.
- **The cap of 50 counts per database.** Unstamped entries are one group of
  their own.
- **Held entries never expire.** They wait until their database answers or
  storage is cleared by hand.
- **Entries in `kd.outbox.v1`** are moved into the new queue with no stamp,
  so they follow the rule Josh chose: the first database to answer claims
  them, then PR 9's rules apply. An old entry for a run that database does not
  know is therefore discarded with a warning, as PR 9 does now. The move
  happens on every read, not once, so entries an older checkout writes to
  `v1` later are picked up the same way.
- **Claiming is recorded before anything is sent.** When a database answers,
  every unstamped entry is stamped with its id and saved first. Otherwise a
  run whose `createRun` landed and whose `events` then hit a 503 would still
  look unclaimed, and a different database could discard the rest of it. If
  the claim cannot be saved, that drain sends nothing.
- **A drain with no known database sends nothing.** If the server cannot be
  reached, answers 503, or is an older server that sends no id, every entry
  stays queued.
- **The page always asks at load**, even when the queue is empty, because the
  answer is also what a later offline run falls back on.
- **One accepted race:** the drain trusts the id it was given for the length
  of that drain. A different server taking over the port in those few
  milliseconds is not guarded against.

## 6. Approaches

1. **One queue, stamped entries, the browser checks (chosen).** At load the
   page asks the server which database it has, then walks the queue. Smallest
   change, one storage key to inspect. It trusts that the server is still the
   same one a moment after it was asked.
2. **The server refuses.** The page sends each entry's stamp with the replay
   and a server with a different database answers "not mine" without touching
   anything. Airtight, but every load re-sends every held entry to be
   refused, the API gains a new kind of answer, and the page still needs the
   claiming step. It can be added on top of 1 later without changing stored
   entries.
3. **One queue per database.** A storage key per id. Skipping and the
   per-database cap come free, but there are several keys to inspect and the
   order between queues is lost when unstamped entries are merged in.

Josh picked 1.

## 7. How it works

### Server

- `server/db/schema.ts` gains the `meta` table; a generated migration creates
  it. `connect()` ensures the `database_id` row and returns the id on the
  handle (`DbHandle.databaseId`).
- `buildApp` adds the `X-Kotoba-Db` header to every `/api` response when it
  has a database, and `databaseId` to the health body.

### Browser: knowing the database

One small module holds what the page knows:

- It remembers the id from the most recent response that carried one ("the
  database this page last heard from"). Memory only; a reload forgets it.
- It can ask: `GET /api/health`, returning the id or `null`. It never throws.
- `apiClient` reports every response it gets, whatever the status, so the
  three run calls keep that memory current.
- The plan fetch (`fetchRunPlan`) reports its response too. It is the last
  answer a run hears before its `createRun`, so a run whose `createRun` then
  gets no answer is stamped for the database that planned it, even if only
  the API server was swapped under a page that stayed open. Added after the
  branch review, with Josh's go-ahead (2026-12-05). The other `/api` readers
  (lists, the card loader, the stats screen) do not report.

### Stamping

- A recorder fixes its run's stamp once, when its `createRun` attempt
  settles:
  - the answer carried an id (a success, or an error status from a server
    with a database): that database;
  - anything else: the database the page last heard from, or none. That
    covers a network error and also an answer with no id. In dev an
    unreachable API is still answered, by Vite's proxy, with a 5xx and no id;
    the 503 "could not be opened" app and an older server look the same.
- Every entry that recorder queues carries that stamp, including entries
  queued much later, even if the page has since heard from a different
  database. A run has one home.

### The queue

- Key `kd.outbox.v2`. An entry is `{ kind, runId, payload, databaseId }`,
  where `databaseId` is a string or `null`. A stored entry with the field
  missing reads as `null`.
- On every read, entries found under `kd.outbox.v1` are moved in with
  `databaseId: null`, keeping their own order, and the old key is removed
  once the new one is safely written. Unreadable `v1` content is ignored and
  left alone, and so is a `v1` that holds no entries.
- A stored element that is not an object is ignored.
- Corrupt or unavailable storage behaves as it does today.
- A save that fails warns `[outbox] write failed; …`, ending with what the
  failure means where it happened, because only a failed push loses anything:
  `entry dropped` for a push (today's words), `entries under kd.outbox.v1
  left in place` for the takeover, `nothing sent` for a claim, and `an entry
  already sent stays queued and will be sent again` for the save after a
  send.

### Draining

Given the answering database's id `C`:

1. Stamp every unstamped entry with `C` and save. If the save fails, stop:
   nothing is sent in this drain.
2. Walk the queue in order.
   - Stamped for another database: leave it exactly where it is. Nothing is
     sent.
   - Stamped `C`: replay it. Success removes it. A permanent rejection
     removes it with PR 9's warning. A transient failure stops the drain; that
     entry and everything after it stay.
3. Save after each removal, as today. Entries that stay keep their relative
   order.

With no id, nothing is stamped and nothing is sent.

The result is `{ drained, discarded, remaining, held }`:

- `remaining`: entries for `C` still queued, which is non-zero only after a
  transient stop. With no id it is every entry.
- `held`: entries stamped for other databases. With no id it is 0.

`App` keeps its "still pending" line for `remaining` and adds one line when
`held` is above zero: `kotoba outbox: N entries held for another database`.

### The cap

`pushOutbox` counts only entries with the same `databaseId` as the one being
pushed. Past 50 it drops that group's oldest and warns in today's words. One
database's leftovers can never push out another's. Claiming can lift a group
above 50; it is trimmed at the next push for that database, not at the claim.

## 8. Left to the builder

- File and function names for the new module, and whether `drainOutbox` asks
  for the id itself or `App` asks and passes it in.
- How the recorder gets "the database that answered my `createRun`": a return
  value, a field on `ApiError`, or reading the module straight after. The
  behaviour in section 7 is what is fixed.
- How reading the header copes with the bare test fakes (section 3).
- Where the moved `v1` entries sit relative to entries already in `v2`. Runs
  are independent, so only the order inside each run matters.
- Whether the "held" line is `console.warn` or `console.info`.
- The tests. At least:
  - Server: the id is written once, survives a reconnect to the same file,
    and differs between two files; the header is on a 200, a 400 and a 404;
    the health body has it; the 503 app has none.
  - Recorder: accepted `createRun` stamps with the answering database; one
    with no answer, or an answer with no id, stamps with the last database
    heard, or `null`; a run's later entries keep its stamp after the page
    hears from another database.
  - Outbox: `v1` entries are moved and the old key removed; an entry for
    another database is never sent, never discarded, and does not stop the
    entries behind it; unstamped entries are claimed and the claim survives a
    transient failure; a claim that cannot be saved sends nothing; with no id
    nothing is sent; PR 9's cases still pass for the answering database; the
    cap counts per database; the four counts.
  - `App`: the two log lines.

## 9. Not fixed here

Noticed by the PR 9 session, still true, and outside this change:

- A drain reads the queue once and writes back its own copy, so an entry the
  recorder pushes while a drain is in flight is overwritten.
- Under React StrictMode in dev the boot drain runs twice at once.
- The "getItem throws" test in `outbox.test.ts` leaks its spy when it fails.
