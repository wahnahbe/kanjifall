# Lapses and Comebacks, Shown — Design Spec

**Date:** 2026-12-06
**Status:** Implemented on `ink-phase-5-learning`. Phase 5 of `2026-12-05-ink-follow-through-prd.md`, R18 only. R19 (the captured analytics) and R20 (pronunciation) are their own projects, as PRD §10 says, and are not started. Two things were the owner's to decide and were decided before anything was built (§2).
**Scope:** What the game says after a run about the words the player had and dropped: one word on the results screen's missed list, and one panel on the stats screen. One additive column on `attempts`. No engine change, no change to what falls, no new setting, no ink.
**Builds on:** `2026-10-24-the-lapse-design.md` (lesson, lapse, comeback; §8 recording, §12 its deferred list, both amended in place) and `2026-07-22-kotoba-drop-design.md` §5.3 (the stats screen's views, amended in place).

## 1. Purpose

During a run the game tells a lesson from a lapse: a word the player had falls lit, and when it is dropped the field says *you had this* and the word comes back once, dark. After the run none of that was visible.

- **The missed list did not say which words were forgotten.** A word dropped for the first time and a word dropped after thirty clean kills were the same red row.
- **The comeback was recorded and never read.** `attempts.comeback` has been written since the lapse shipped. Nothing showed whether the words that came back were taken back.
- **The lapse itself was not recorded at all.** The lapse spec called it derivable (§3.1 says why that is not quite true).

After this pass a missed-list row for a word the player had says `forgot`; a row without the word is a lesson. The stats screen has a *Forgotten* panel: how many words were forgotten and how often, what became of their comebacks (relit, or dropped again), and which words, the ones not cleared since listed first.

### Non-goals

- **A scheduler.** No due dates, no intervals. This shows history. It does not change what falls (PRD §3).
- **The learned gate and the review weights.** R18 forbids touching them. Nothing in `cardScoring.ts` or `plan.ts` reads the two flags, and a test holds that (§9).
- **R19's five charts and R20's pronunciation.** Separate projects.
- **Ink.** The results list and the stats screen are text and figures. The stats screen gets no arcade chrome by the first visual spec's own rule, and a forgotten word is not a moment.
- **Rebuilding old lapses.** See §3.3 and §10.

## 2. Decisions log

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| Where the lapse comes from | **A new column, `attempts.lapse`,** written by the recorder from the engine's own `wordMissed.lapse`. Owner, 2026-12-06. | Deriving it on every stats read from attempt history; showing only what `comeback` already implies | The engine knows exactly, at the moment it happens. A derivation has to replay each run and still gets some cases wrong (§3.1). `comeback` alone misses every lapse whose comeback never fell. |
| What a lapse is called after the run | **`forgot`.** Owner, 2026-12-06. | `you had this` (the in-run tag), `lapse`, an icon | The player's own question is "which words did I forget". The in-run tag is a sentence said to the player as the word lands; a row label wants one word. |
| What an unmarked row means | **A lesson.** Only lapses are marked. | Marking both (`new` / `forgot`) | One mark on a list is read; two are a legend. The absence is unambiguous once the mark exists. |
| How long `forgot` stays on a row | **Until the word is cleared.** | Only on the run where it lapsed | The pool is the sitting's, not the run's. The comeback dropped again is not itself a lapse (the word fell dark), and the row is still a forgotten word. |
| The label's colour | **Dead ink** (`--color-ink-faint`), mono caps. | Vermillion like the row; the accent | It is small text, and vermillion is never small text (visual identity §9.3). Dead ink is the colour a lapsed word falls in. The accent is taken by the `×N` count beside it. |
| Counting comebacks | **Attempts with `comeback` set, by outcome:** kill is relit, miss is dropped again. | Counting `wordKilled.relit` events | The engine's `relit` is true for any kill of a dark word, including one long after its comeback. The comeback is the one return a lapse is owed, and it is what the column marks. |
| Rows from before the column | **A comeback with no lapse row before it in its run stands for one lapse.** | Ignoring old rows; estimating old lapses from kill history | It is exact for what it counts and needs nothing but the two flags. An estimate would be a second, weaker definition of a lapse living in the stats code (§10). |
| Order of the forgotten list | **Not cleared since first, then most often forgotten, then most recent.** | Most forgotten first; most recent first | The screen's question is which words to worry about. A word forgotten once and never taken back is more urgent than one forgotten three times and cleared ten times since. |
| How the comebacks are drawn | **Two numbers with their words, and one split bar** (relit in ink, dropped again in vermillion). | A chart; numbers alone | R19 sets the stats colour order: mastery ink, deficit vermillion. The bar is a mark, so vermillion is allowed; the numbers and words beside it carry the meaning, so it is not colour alone. |
| List length | **15 words** (`STATS.forgottenLimit`), with a line saying how many more there are. | Everything; a paged table | The leech list is 15. The words left off are, by the sort, the ones least worth worrying about, and the totals above the list still count them. |

## 3. The lapse is recorded

### 3.1 Why a column

The lapse spec (§8) left the lapse unrecorded: "an attempt is a lapse iff the card had a kill before it". That is close and not exact. A lapse is the miss of a word that *fell lit*, and a word's light is frozen when it spawns:

- A second miss of the same word in the same run is not a lapse (it fell dark), though the card had a kill before it.
- The same miss in the next run is a lapse again (the plan lights every owned card at the start of a run), though nothing happened in between.
- Two copies of one word can be in the air together. Both were lit at spawn, so both are lapses if both land.

A reader of the attempts table would have to replay every run to get the first two right and cannot get the third. The engine already computes the answer and puts it on the event. The recorder now writes it down.

### 3.2 What changed

- **Schema.** `attempts.lapse`, integer boolean, not null, default false (`server/db/schema.ts`), migration `drizzle/0006_attempt_lapse.sql`: one `ALTER TABLE ... ADD`. `connect()` runs pending migrations on start, as it does for every schema change, so `data/kotoba.db` and `data/e2e.db` gain the column the next time the server opens them. Nothing is rewritten: existing rows take the default.
- **Wire.** `attemptSchema.lapse`, a boolean defaulting to false (`src/shared/api.ts`), like `comeback`. An outbox batch queued by a build from before the column has no such field and is accepted; its misses count as lessons.
- **Recorder.** `RunRecorder` passes `event.lapse` for a miss and `false` for a kill (`src/data/recorder.ts`). The route stores what it is given.

So `lapse` is true for the miss of a lit word and for nothing else: not for a kill, not for a lesson, not for the comeback dropped again.

### 3.3 Rows from before 2026-12-06

Every row written before the column is `lapse = false`. A lapse from that time left one mark, if its comeback fell: an attempt with `comeback` set. §4 counts that. A lapse from before the column whose comeback never fell (the run ended first) is not in the data and is not counted.

## 4. What the server reports

`GET /api/stats/overview` gains `lapses` (`statsOverviewSchema`), computed by `computeLapses` in `server/statsHelpers.ts` from the attempts, ascending in time:

```ts
lapses: {
  forgot: number;      // lapses, every word, all time
  words: number;       // different words forgotten at least once
  comebacks: { relit: number; droppedAgain: number };
  forgotten: Array<{   // at most STATS.forgottenLimit (15)
    cardId, kanji, kana, gloss,
    forgot: number;        // lapses of this word
    clearedSince: number;  // kills since its last lapse, the comeback included
    lastForgotAt: number;
  }>;
}
```

- **A lapse** is an attempt with `lapse` set. A comeback with no lapse counted before it for the same card in the same run stands for one more (§3.3), dated at the comeback. A recorded lapse always precedes its own comeback, so a lapse is never counted twice.
- **Relit / dropped again** are the attempts with `comeback` set, by outcome.
- **Cleared since** counts kills of the card after its most recent lapse, in either direction. A new lapse starts it over. Kills before the first lapse do not count.
- **Order:** words with `clearedSince` 0 first, then by `forgot` descending, then by `lastForgotAt` descending, then by card id.
- **Scope:** all time, both directions together. Attempts whose card no longer exists are skipped, as everywhere in the overview. The query now breaks ties in `createdAt` by row id, so two attempts in the same millisecond are read in the order they were stored.

`forgot` can exceed `relit + droppedAgain`: a word gets one comeback per run however often it lapses, and a run can end before the comeback falls.

Nothing else in the overview changes, and nothing in the plan reads either flag.

## 5. The results screen

`RevengePoolEntry` gains `forgot: boolean` (`src/revengePool.ts`). A miss sets it to what it already was, or to `event.lapse`. A kill removes the entry, as before, and the mark with it.

`ResultsScreen` renders a cell after the gloss: the word `forgot` (`FORGOT_LABEL`) when the entry is marked, empty when it is not, so the columns stay aligned. The `×N` drop count keeps its own cell after it. A word that lapsed and whose comeback was dropped again reads `forgot ×2`.

The label is `--font-mono`, `--text-xs`, uppercase with the label tracking, in `--color-ink-faint`: measured 12 px, `rgb(115, 125, 151)`, about 4.9:1 on the overlay's ground (`--color-ground-deep`). The row itself is unchanged: vermillion at the page's 16 px.

The revenge round is unchanged. It takes the same pool in the same order.

## 6. The stats screen

A *Forgotten* panel sits after the leech list (`LapsePanel` in `src/ui/hud/charts.tsx`).

- **Nothing forgotten:** the heading and one line, "Nothing forgotten yet. A word you had and then dropped is listed here." No bar, no table.
- **Otherwise:**
  - A sentence: "**8** words you had, dropped **10** times" (singular forms for 1).
  - *Comebacks*: a split bar, then "**1** relit · **2** dropped again". The bar is omitted when both are 0; the sentence is not. The bar is hidden from assistive technology: it repeats the two numbers.
  - A table with a header row (Word, Reading, Meaning, Forgot, Cleared since). `×N` under Forgot. Under Cleared since, `×N`, or `not yet` in full-brightness ink for a word not cleared since it was forgotten; those rows also carry a vermillion line down their left edge.
  - When more words were forgotten than are listed: "and N more, each cleared since or forgotten less often".

Vermillion appears twice, both times as a mark with its words beside it: the bar's second part and the line on an owed row. No text is vermillion.

## 7. Effects matrix

| | `full` | `reduced` | `off` |
|---|---|---|---|
| `forgot` on the missed list | Text | Text | Text |
| The Forgotten panel | Text, bar, table | The same | The same |

There is nothing to scale: both are state, and neither has decoration. `crt` changes neither (both are DOM, outside the stage filters). A first run under `prefers-reduced-motion` gets the same list.

## 8. Amendments to earlier specs

Made in place, each marked **Amended 2026-12-06 (phase 5)**.

- **`2026-10-24-the-lapse-design.md`** §8 (the lapse is now recorded, and `comeback` is now read) and §12 (the first deferred item is done).
- **`2026-07-22-kotoba-drop-design.md`** §5.3 (a sixth rendered view).
- **`2026-12-05-ink-follow-through-prd.md`**: status and branch list, R18's wording, and the two decisions of §2 recorded beside Q1 to Q10.

## 9. Testing

- **Unit.** `statsHelpers.test.ts`, `computeLapses`: zeros with no lapses; a lapse with no comeback; relit and dropped again without double counting; a comeback standing for a lapse in rows from before the column; two lapses in one run and one in the next; cleared-since counted from the last lapse; missing cards skipped; the sort; the limit with full totals. `revengePool.test.ts`: a lapse marks, a lesson does not, the mark outlives the comeback dropped again, a lesson that later lapses becomes marked, a kill clears it. `recorder.test.ts`: the flag is written on the lapse's miss and on nothing else. `api.lapse.test.ts`: the default, and a true value kept.
- **Server.** `stats.test.ts`: the golden fixture and the empty database report no lapses; a two-run fixture through a real database reports the exact panel data; and the same attempts stored with and without the flags give an identical overview apart from `lapses`, identical word stats, and an identical run plan in both directions. That last test is R18's third criterion. `runsRoutes.test.ts`: the route stores the flag and defaults it for a client that omits it.
- **Component.** `ResultsScreen.test.tsx`: the word on a lapse's row and not on a lesson's, equal cell counts, both marks together. `StatsScreen.test.tsx`: the numbers, the owed and cleared rows, the "more" line, the empty state, and a lapse with no comeback yet.
- **In the running game.** `docs/qa/2026-12-05-ink-follow-through-phase-5-checklist.md`.

## 10. What this leaves

- **Lapses from before the column whose comeback never fell** are not shown. They could be estimated from kill history (a miss of a card with an earlier kill, first in its run), which is what the lapse spec's §8 had in mind. It was not built: it would be a second definition of a lapse, inexact in the ways §3.1 lists, kept alive for a database that at the time of writing holds 35 attempts and no comebacks.
- **Per-direction counts.** A word forgotten in recall and one forgotten in reading are counted together. The attempts carry the mode, so R19 can split them without a schema change.
- **When.** `lastForgotAt` is in the response and orders the list, but no date is shown. R19's retention view is the place for time.
- **The learned gate still treats a comeback kill like any other kill.** Discounting it stays deferred (lapse spec §12, second item).
