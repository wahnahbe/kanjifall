# Ink follow-through, R6, the study database — QA checklist

R6 of `docs/superpowers/specs/2026-12-05-ink-follow-through-prd.md`: the
local study database starts clean. The decision was the owner's (Q11): reset
it, keeping the old one. No code changed, and nothing this did is in the
repository: `data/` is gitignored. This records what was on this machine
before and after.

**How it was done (2026-12-06).**

- **Looked at first, on a copy.** `data/kotoba.db` and its `-wal` and `-shm`
  files were copied to a scratch folder and the copy was opened. The
  originals were hashed before and compared after: unchanged.
- **Put to the owner** with what the copy held and three choices: reset and
  keep the old one, reset and delete it, or keep it. The owner chose the
  first.
- **Moved, not deleted.** With no server running and no process holding the
  file, the three files were moved into `data/backup-2026-12-06/`.
- **A new one made the way the server makes it.** A four-line script called
  `connect('data/kotoba.db')` from `server/db/connect.ts`, which is what
  `server/index.ts` does at start, and closed it. No server was started and
  no browser was opened on it.

## 1. What was there

| | The old database |
|---|---|
| Runs | 12, all on 2026-12-05 between 15:18 and 16:19 local time. 5 never finished. Reading mode; pools `n5` (9), `n4` (2), `revenge` (1) |
| Attempts | 35 on 8 words: 14 cleared, 21 landed |
| Introductions | 8 |
| Wrong answers | 5 |
| Imported lists | None |
| Profile | The seeded default: N2, exam date 2026-12-06, 20 words a day |
| Migrations applied | 6 of 7 (it had not been opened since `attempts.lapse` was added) |

The PRD says it "holds only test plays". `2026-12-05-outbox-database-scope-design.md`
§1 says a run was played by hand that day. Which of the 12 that was, if it
is among them, cannot be told from the rows. That is the reason it was kept.

## 2. Checks

| Check | Expected | Observed | Result |
|---|---|---|---|
| The owner decides (R6, Q11) | Asked before anything is moved | Asked with the figures above; answer: reset, keep a backup. | PASS |
| Nothing is deleted | The old files exist, unchanged | The three files in `data/backup-2026-12-06/` have the SHA-256 hashes the originals had before anything was touched, and their modification times (5 December). 968 kB. | PASS |
| The backup opens | Every row is there | A fresh copy of the backup, opened: 12 runs, 35 attempts, 8 introductions, 5 wrong answers, integrity `ok`, the same database id as before. | PASS |
| The backup is not in the repository | Gitignored | `.gitignore` line 19, `data/backup-*/`. `git status` is clean of it. | PASS |
| The database starts clean (R6) | No runs, no attempts | New `data/kotoba.db`: 0 runs, 0 attempts, 0 introductions, 0 wrong answers, 0 lists; 4,652 cards seeded; integrity `ok`. | PASS |
| It is a current database | All migrations, the lapse column | 7 of 7 migrations; `attempts.lapse` present. | PASS |
| It is a different database | A new id | The old id ended `…f70146179`, the new one `…ef12af9c396`. The browser's offline outbox stamps what it queues with this id, so anything still queued for the old database is not replayed into the new one. | PASS |
| The app never deletes this file itself (R6) | No code path removes it | The only code that removes a database file is `e2e/global-setup.ts`, which names `data/e2e.db` and nothing else, and `server/testDb.ts`, which removes temporary folders it made. The server deletes rows only from imported lists (on request) and from retired JLPT list versions. | PASS |

## 3. To put it back

Stop the server. Move `data/kotoba.db`, `data/kotoba.db-wal` and
`data/kotoba.db-shm` away, and move the three files in
`data/backup-2026-12-06/` back into `data/`. The next start adds the one
missing column and loses nothing: phase 5's walk did exactly that on a copy
(`2026-12-05-ink-follow-through-phase-5-checklist.md` §1).

## 4. What this leaves

- **The backup stays until the owner deletes it.** Nothing reads it.
- **What the player will see.** The stats screen starts empty, and the
  eight words that had been introduced get their ceremonies again.
- **The browser was not touched.** Settings live in the browser and are as
  they were.
- **The new database's exam date is today.** The seeded profile's exam date
  is fixed at 2026-12-06 (`ensureProfileRow`), which is the date this was
  done. From tomorrow a new database starts with an exam date in the past
  until the player changes it. Not R6's to change; noted for the owner.
- **Not run in the app.** The new database was checked by reading it, not
  by playing on it: a play would be the first thing in a database that was
  just emptied of test plays.

## 5. Gates

| Gate | Result |
|---|---|
| `npm run check` | 99 files, 1,105 tests pass. No code changed. |
| End-to-end, frame timing, effects matrix | Not re-run: nothing that runs changed. One README paragraph, the PRD and this document. |
