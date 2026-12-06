# Ink follow-through, phase 5 — QA checklist

Phase 5 of `docs/superpowers/specs/2026-12-05-ink-follow-through-prd.md`,
R18 only. Verifies `docs/superpowers/specs/2026-12-05-ink-learning-design.md`
against the running app: a missed-list row for a word the player had says
`forgot`, and the stats screen has a *Forgotten* panel that counts lapses and
what became of their comebacks.

Browser: `kanjifall-e2e` (port 5183, `data/e2e.db`) only, never the dev
config, which writes to the real study database.

**How this was walked (2026-12-06).**

- **Real runs on a stepped clock.** A temporary Playwright script on system
  Brave, headless, at 1280×800, opened `?seed=42&mode=reading&pool=n5`,
  paused the page's clock and stepped it. `data/e2e.db` was deleted first,
  the way the e2e suite's own global setup deletes it, so the first numbers
  are from an empty database. A bot decided once per falling word whether to
  type its reading or leave it to land, reading each word's light from the
  stage: a lit word left to land is a lapse, a plain one is a lesson, a dark
  comeback left to land is dropped again. Nothing was written to the
  database except by the game.
- **Six runs:** run 1 at `full` (a lesson dropped twice, then a lapse); run
  2 in the same sitting by Play again (a lapse and its comeback cleared, then
  two more lapses); one at `reduced`, as a first run with nothing stored and
  `prefers-reduced-motion` emulated; one at `off` with `crt` on; runs 3 and 4
  at `full` (a lapse, its comeback dropped again; in run 4 the word is then
  never cleared).
- **Three readings of the same facts** after each run: the screen (DOM text
  and computed styles), `GET /api/stats/overview`, and the rows in
  `data/e2e.db` read directly. They were compared.
- **The clock.** The server ignores attempts dated after its own "now". A
  stepped clock can run ahead of the wall clock, and on the first attempt at
  this walk it did: the stats screen showed nothing for a lapse that was in
  the database. That was the script's clock, not the game. The runs were
  replayed with the page's clock set two hours back.
- **The study database** was not opened. The migration was applied to a copy
  of it in a temporary directory (§1).

No page errors in any run.

## 1. The column and its migration

| Check | Expected | Observed | Result |
|---|---|---|---|
| A new database gets the column | `attempts.lapse`, not null, default false | Fresh `data/e2e.db`, created by the server on start: 7 migrations applied; `lapse INTEGER default false notnull=1` beside `comeback INTEGER default false notnull=1`. | PASS |
| An existing database is upgraded in place | One column added, nothing lost | A copy of `data/kotoba.db` opened with `connect()`: migrations 6 → 7; `lapse` added after `comeback`; 35 attempts and 12 runs before and after; 0 rows with `lapse` set. The overview computed from it reports no lapses (the file holds no comeback rows either). | PASS |
| The real study database | Untouched by this walk | Modification times of `data/kotoba.db` and its `-wal`/`-shm` unchanged (5 December). It gains the column the next time the app is started against it. | PASS |
| Only a lit word's miss is flagged | Lessons and comeback misses are `lapse = 0` | After all six runs: 137 attempts; 10 rows with `lapse = 1`, every one a miss; 6 plain misses (lessons) with neither flag; 3 comeback rows, all `lapse = 0`. | PASS |

## 2. The results screen

| Check | Expected | Observed | Result |
|---|---|---|---|
| A lapse says so, in words | `forgot` on the row | Run 1: `人 ひと person FORGOT`. The bot left 人 to land in wave 2 after clearing it in wave 1; the database row is a miss with `lapse = 1`. | PASS |
| A lesson is not marked | No word on the row | Run 1, same screen: `今 いま now ×2` with an empty `forgot` cell. 今 was never cleared; its two rows are misses with neither flag. | PASS |
| Lesson and lapse side by side | Told apart without colour | Both rows are the same vermillion. The lapse has the word; the lesson has only its count. | PASS |
| Not colour alone, not vermillion | Small text in dead ink | Computed: `rgb(115, 125, 151)` (`--color-ink-faint`), 12 px, uppercase, IBM Plex Mono. The row: `rgb(255, 42, 60)` at 16 px, as before. | PASS |
| Both marks on one row | `forgot` and `×N` | Run 4: `車 くるま car FORGOT ×2` (the lapse, then its comeback dropped again), above `手 て hand FORGOT`. | PASS |
| Cleared means gone | A word taken back leaves the list | Run 3: 私 lapsed, its comeback was dropped again, and the bot then cleared it in wave 4. The results list has 何 only. Reduced run: 女 dropped twice, then cleared; the list has 私 only. | PASS |
| The pool is the sitting's | Earlier runs' debts carry over, with their mark | Run 2 (Play again after run 1): the list is this run's `今 FORGOT` and `私 FORGOT`. 人 and 今 from run 1 were cleared during run 2 and are gone; 今 then lapsed and is back, now marked. | PASS |
| Revenge round | Same pool, same count | The button reads `Revenge round (2)` with two rows, `(1)` with one. | PASS |

## 3. The stats screen

| Check | Expected | Observed | Result |
|---|---|---|---|
| Nothing forgotten | An empty state, no table, no bar | Empty database: "Nothing forgotten yet. A word you had and then dropped is listed here." API: `forgot 0, words 0`. | PASS |
| One lapse, no comeback yet | Counted; comebacks both 0; no bar | After run 1: "1 word you had, dropped 1 time"; "0 relit · 0 dropped again"; no bar; one row, `人 ×1 not yet`, with the line. Database: 1 lapse row. | PASS |
| Relit is counted | A comeback cleared | After run 2: "4 words you had, dropped 4 times"; "1 relit · 0 dropped again". Database: 一 has a miss with `lapse = 1` and then a kill with `comeback = 1`. | PASS |
| Dropped again is counted | A comeback missed | After run 3: "1 relit · 1 dropped again". After run 4: "1 relit · 2 dropped again". Database: 私 and 車 each have a miss with `comeback = 1`, `lapse = 0`. | PASS |
| The lapse is not counted twice | One lapse per lapse | After run 4: screen 10, API 10, database 10 rows with `lapse = 1`. The three comebacks added nothing. | PASS |
| The bar | Ink and vermillion, in proportion | After run 3: two parts of 319 px each. After run 4: 213 px `rgb(246, 241, 230)` and 425 px `rgb(255, 42, 60)`, one to two. | PASS |
| Owed words first | `not yet` rows lead | After run 4: 手 and 車 (`not yet`, with the line), then 私 `×3` cleared `×4`, 何, 本, 今, 一, 人. | PASS |
| Cleared since | Kills after the last lapse | 人: forgotten once in run 1, cleared 18 times since. 私: forgotten three times, cleared 4 times since the last. | PASS |
| Screen, API and database agree | The same numbers | Compared after each of runs 1 to 4 and after the `off` run: words, lapses, relit, dropped again and every row match. | PASS |
| No vermillion text | Marks only | The only vermillion in the panel is the bar's second part and the 2 px line on owed rows (`rgb(255, 42, 60)`). `not yet` is `--color-ink`. | PASS |

## 4. Effects levels

| Check | Expected | Observed | Result |
|---|---|---|---|
| `full` | The word | Runs 1 to 4. | PASS |
| `reduced`, first run, reduced motion | The word | Nothing stored, `prefers-reduced-motion: reduce`: `私 わたし I FORGOT`, same computed style. | PASS |
| `off`, `crt` on | The word | `本 ほん book FORGOT` above `好き すき liking ×2`, same computed style. The stats panel at `off` is the same panel. | PASS |

## 5. The gates (PRD §8)

| Gate | Observed | Result |
|---|---|---|
| `npm run check` | 93 files, 1013 tests, lint and types clean. | PASS |
| End-to-end | 3 of 3 (system Brave through a temporary config, since removed). | PASS |
| The learned gate and the review weights are unchanged | `stats.test.ts`: the same attempts with and without the two flags give an identical overview apart from `lapses`, identical word stats and an identical run plan in both directions. No file under `src/engine/` changed; `server/cardScoring.ts` and `server/plan.ts` are untouched. | PASS |
| Frame timing | Not re-measured. Nothing that runs per frame changed: no file under `src/render/` or `src/engine/` is touched, and the two additions to a run are one boolean on a row the recorder already builds and one on a pool entry, both on an event. | Not run |
| Ink assets | Unchanged, 3,589,506 bytes. | PASS |
| No hex literal outside the tokens | The token tests are part of `npm run check`. The new CSS uses tokens only. | PASS |

## 6. Not covered

- **A real browser with a GPU.** These screens are DOM text; the headless
  captures are what a user sees, but nobody has looked at them in the app
  window.
- **Narrow windows.** At 1280 px the longest row (`FORGOT ×2`) fits with
  room. The list was not tried under about 500 px, where the gloss column
  would wrap first.
- **Recall mode.** Every run was in reading mode. The flag is written by
  the same code in both, and the unit tests cover a recall kill in
  "cleared since".
- **A list longer than 15.** Eight words were forgotten here. The "and N
  more" line is covered by the component and helper tests only.
- **Rows from before the column.** The e2e database is new. The rule for
  old comeback rows is covered by the helper tests only; the copy of the
  study database had none.
