# The Patterns Tab — Design Spec

**Date:** 2026-12-06
**Status:** Implemented on `ink-phase-5-analytics`. Phase 5 of `2026-12-05-ink-follow-through-prd.md`, R19 only. R18 landed in wahnahbe/kanjifall#18. R20 (pronunciation) is its own project and is not started. Two things were the owner's to decide and were decided before anything was built (§2).
**Scope:** Five views of data the game has recorded since its first build and never drew, on a second tab of the stats screen. One new read-only endpoint. No schema change, no engine change, no change to what falls, no new setting, no ink.
**Builds on:** `2026-07-22-kotoba-drop-design.md` §5.4 (the list of captured signals, amended in place), §5.3 and §6, and `2026-12-05-ink-learning-design.md` (the stats screen as R18 left it).

## 1. Purpose

The first spec recorded more than it showed. Every attempt carries its card, its direction and its time. Every wrong answer carries what was typed, what was falling, and whether it was the reading of another word in the pool. §5.4 of that spec lists seven views that data would support "later". None was built.

The stats screen answers *how far along am I*. It could not answer *where does it go wrong*:

- **Which kanji** keep being missed, across the words they appear in.
- **How long** a word survives being left alone.
- **What kind** of wrong answers are typed: slips of the finger, another word's reading, or neither.
- **When in a sitting** accuracy falls off.
- **What time of day** play goes best.

After this pass the stats screen has two tabs. *Progress* is everything it showed before, unchanged. *Patterns* holds those five views, each over the last 90 days.

### Non-goals

- **A scheduler.** The views display history. Nothing in the run plan reads them (PRD §3), and a test holds that the overview is unchanged (§7).
- **The other two signals of §5.4.** New-versus-review balance and the retrieval-versus-typing time split are not in R19 and are not built (§8).
- **A charting library for these views.** See §2.
- **Ink.** The stats screen is text and figures and gets no arcade chrome, by the first visual spec's own rule.
- **Advice.** The tab shows rates. It does not tell the player to study at 9 pm.

## 2. Decisions log

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| Where the views go | **A second tab on the stats screen,** *Patterns*, beside *Progress*. Owner, 2026-12-06. | Five more sections under the existing ones; a separate screen from the title | The stats screen already scrolls. Five more sections would bury the profile form and the level estimate, which are what the screen is opened for. A tab keeps the first screen as it was and costs nothing until it is opened. |
| How far back | **The last 90 days,** stated on the tab. Owner, 2026-12-06. | All time; a choice of window | The questions are about how the player does *now*. A kanji fixed four months ago should stop being listed. One window, said in words, needs no control. Older rows are still stored and still feed the Progress tab. |
| When the numbers are computed | **When the tab is first opened,** by its own endpoint, once per visit to the screen. | Adding five fields to `/api/stats/overview` | The overview is fetched every time the screen opens. The patterns read every attempt a second time and are wanted less often. |
| How the views are drawn | **Rows of plain bars,** the level bars the Progress tab already has, with every number written beside its bar. | Recharts line and bar charts, as the trend chart uses | Each view is a handful of buckets, not a series over time. A row per bucket can carry its own label and its own figure, which is R19's "labels its series directly" taken literally: there is no legend and no axis to read against. It also needs no chart code in the tab's bundle. |
| Colour | **Attempts cyan, cleared ink, misses and wrong answers vermillion.** | One colour throughout; vermillion for low accuracy | R19's order: coverage cyan, mastery ink, deficits vermillion. *How much was seen* is coverage; *how much of it was cleared* is mastery; *what went wrong* is a deficit. Vermillion is only ever a bar (visual identity §9.3). |
| What accuracy means | **Kills over attempts** (kills plus misses). | Discounting hinted kills; counting wrong answers against it | It is the trend chart's definition (`computeTrend`). Two definitions of accuracy on one screen would be worse than either. |
| Too little data | **A bucket with fewer than 5 attempts shows its count, the words `too few`, and an empty dashed outline** where its rate would be. | Showing the rate anyway; hiding the row | One miss out of two is not "50%". Hiding the row would hide that the player ever played at that hour. The row stays, so the buckets always read as the same fixed list. |
| Kanji weakness: which attempts | **Reading mode only.** | Both directions | In recall the gloss falls and the kanji is never on screen. A miss there is not a failure to read that kanji. |
| Kanji weakness: what is listed | **Kanji with at least 5 attempts and at least one miss,** by miss rate, 12 at most, with up to 3 of the words each was missed in. | Every kanji seen; ranking by raw misses | The view's question is what to look at. A kanji never missed is not weak, and raw counts would only list the kanji seen most. The words make the row actionable: 曜 alone says little, 日曜日 says which card. |
| Retention: the gap | **Time since the word's previous attempt, in either direction,** over the whole history; six buckets from "under 10 min" to "over 7 days". | Since the previous attempt in the same direction; since the previous kill | Seeing 学校 in recall is still seeing it. Using the whole history means an attempt early in the window still knows its real gap. |
| What a session is | **Play with no pause longer than 10 minutes between attempts,** across runs. | One run; one calendar day | R19 says "minute into a session", and the fatigue question is about a sitting. A run is two minutes long; "Play again" should not reset the clock. Ten minutes is long enough to read the results and start again, short enough that a tea break starts a new session. |
| Session buckets | **5 minutes each, up to an open "30 min on".** | One-minute buckets | A minute holds too few attempts to pass the 5-attempt rule except in the first few. |
| Time-of-day buckets | **Eight blocks of 3 hours,** local time. | 24 hours; four named parts of the day | Twenty-four rows would be mostly "none". Named parts ("evening") need the reader to know where they start. |
| Wrong answers: the three kinds | **Another word** (the recorder's `matchedOtherCardId`), **typo** (one character from a reading of a word that was falling), **other.** Another word is checked first. | Typo first; the first spec's "blank" as the third kind | The recorder already decided what a confusion is; R19 says to use it. A whole real word typed is not a slip even when it is one character from the right one. "Blank" cannot occur: the game does not submit an empty buffer. |
| A failed patterns fetch | **An error line and a Retry button inside the tab.** | The screen's own full error state | Progress loaded and is still valid. Losing it because a second request failed would be worse than the failure. |
| Switching tabs | **The Progress panel is hidden, not unmounted.** | Rendering only the selected tab | The profile form holds what the player has typed and not yet saved. Looking at Patterns must not throw that away. |

## 3. Shared rules

All in `server/statsConfig.ts` (`STATS`), read by `server/patterns.ts`.

| Constant | Value | Used for |
|---|---|---|
| `patternsWindowDays` | 90 | The window, ending at the server's now |
| `patternsMinSample` | 5 | Fewest attempts for a rate to be shown, and for a kanji to be ranked |
| `kanjiLimit`, `kanjiExamples` | 12, 3 | Kanji listed; words named per kanji |
| `retentionGapEdgesMs` | 10 min, 1 h, 1 day, 3 days, 7 days | The upper edges of the first five gap buckets |
| `sessionGapMs` | 10 min | A longer pause starts a new session |
| `sessionBucketMinutes`, `sessionLastBucketStartMinutes` | 5, 30 | Session buckets |
| `hourBlock` | 3 | Hours per time-of-day bucket |
| `typoMaxEdits` | 1 | How far a typo may be from a reading |
| `confusionLimit` | 5 | Confused-with words listed |

- **An attempt** is one row of `attempts`: a word cleared (`kill`) or landed (`miss`). **Accuracy** is kills over attempts.
- **The window** is `[now − 90 days, now]`. Like the overview, the patterns never look past the server's now and never count an attempt whose card no longer exists.
- **Both directions together** in every view except the kanji view (§4.1).
- **Nothing is written.** `computePatterns` reads `cards`, `attempts` and `wrong_submits`.

## 4. What the server reports

`GET /api/stats/patterns` returns `statsPatternsSchema` (`src/shared/api.ts`), computed by `computePatterns` in `server/patterns.ts`:

```ts
{
  windowDays: 90, minSample: 5,
  attempts: number;                       // attempts in the window
  kanji: { ranked: number; rows: Array<{ kanji, words, attempts, misses, examples: string[] }> };
  retention: Array<{ attempts, kills, maxGapMs: number | null }>;      // 6, null = open-ended
  wrong: { total, typo, confusion, other,
           confusions: Array<{ cardId, kanji, kana, gloss, count }> };
  minutes: Array<{ attempts, kills, fromMinute, toMinute: number | null }>;  // 7
  hours: Array<{ attempts, kills, fromHour, toHour }>;                 // 8
}
```

The bucket lists are always complete and in order, empty buckets included, so the client never has to invent a row.

### 4.1 Kanji weakness

Reading-mode attempts in the window, on cards that have a kanji form. Each attempt counts once for every *different* kanji in the word (`\p{Script=Han}`): 日曜日 counts once for 日 and once for 曜. Kana in the word are ignored.

A kanji is **ranked** when it has at least 5 attempts and at least one miss. Order: miss rate descending, then misses, then attempts, then the kanji itself. `ranked` is how many qualify; `rows` is the first 12. `words` is how many different words the kanji was met in; `examples` is up to 3 of the words it was *missed* in, most missed first.

### 4.2 Retention by gap

For each attempt, the gap is its time minus the time of the previous attempt on the same card, in either direction. A gap falls in the first bucket whose edge it is *under*, so exactly one hour is "1 h to 1 day". A card's first attempt ever has no gap and is in no bucket, so the six buckets sum to fewer than the window's attempts.

Gaps are measured over the whole history; only attempts inside the window are counted.

### 4.3 Wrong answers

One row of `wrong_submits` is one answer that matched nothing falling. Those in the window are sorted, in this order:

1. **Another word** — `matchedOtherCardId` is set. The recorder set it when the answer was exactly a reading of another word in the run's pool that was not falling at the time.
2. **Typo** — the answer, with katakana folded to hiragana as the matcher folds it, is within one character (insert, delete or replace) of a reading of a card in `airborneCardIds`.
3. **Other** — the rest: a wrong guess, or a real word from outside the pool.

`confusions` lists the words most often typed while they were not falling, 5 at most. A confusion with a card since deleted is still counted in `confusion` and cannot be listed.

### 4.4 Through a session

Attempts in time order, whole history. A new session starts at the first attempt and at any attempt more than 10 minutes after the one before it. An attempt's minute is whole minutes since its session's first attempt. Buckets: 0 to 5, 5 to 10, … 25 to 30, and 30 on. A session that straddles the start of the window keeps its real start.

### 4.5 Time of day

The attempt's local hour, in eight blocks of three. Local to the machine the server runs on, like every other date in the stats (`server/dates.ts`); for this game that is the player's own machine.

## 5. The stats screen

### 5.1 Two tabs

Under the heading: a tab list (`role="tablist"`) with *Progress* and *Patterns*. The screen opens on Progress. The selected tab is in full ink, bold, with its frame in the system cyan; `aria-selected` says the same. Left and right arrows move between the tabs and move focus with the selection; only the selected tab is in the tab order.

Progress is every section the screen had, in a panel that is `hidden` while Patterns is up. Back stays below both.

The first time Patterns is selected the screen requests `/api/stats/patterns` and shows "Loading patterns…". The answer is kept for as long as the screen is open: returning to the tab does not ask again. A failed request, or an answer that does not fit the schema, shows "Could not load the patterns. Is the server running?" and a Retry button, in the tab. Retry moves focus to the Patterns tab, because the button itself is about to be replaced.

### 5.2 The five views

`PatternsPanel` in `src/ui/hud/patterns.tsx`. First a line: "Last 90 days · 412 attempts. A row with fewer than 5 attempts shows its count and no rate." Then, each with a heading and one sentence saying what it counts:

- **Weakest kanji.** A row per kanji: the glyph, a vermillion bar as long as its miss rate, and "**3** of 8 · 2 words · 日曜日 毎日". Above the bars, the word *missed*. When more are ranked than listed: "and N more, each missed less often". When none is ranked: "No kanji has been missed often enough to rank yet."
- **Retention by gap.** Six rows, "under 10 min" to "over 7 days".
- **Wrong answers.** "**14** wrong answers", then three rows, *Typo*, *Another word*, *Other*: a vermillion bar as long as its share, then "**6** · 43% · one character off a falling word" (*Another word*: "the reading of a word not falling"; *Other*: "anything else"). Under them, when there are any, the words typed while they were not falling, with reading, meaning and `×N`. With no wrong answers: "No wrong answers."
- **Through a session.** Seven rows, "0 to 5 min" to "30 min on".
- **Time of day.** Eight rows, "00:00 to 03:00" to "21:00 to 24:00".

The three bucket views share one row: the label; a cyan bar, the row's attempts against the busiest row's; an ink bar, the share cleared; and "**83%** of 48". Above the bars, the words *attempts* and *cleared*. A row under 5 attempts reads "3 · too few" and has a dashed outline in place of the ink bar; a row with none reads "none".

Every bar repeats a number written beside it, so every bar is hidden from assistive technology. No text is vermillion.

With no attempts and no wrong answers in the window the tab is one line: "Nothing in the last 90 days yet. Play a run and it shows up here."

## 6. Effects matrix

| | `full` | `reduced` | `off` |
|---|---|---|---|
| The tabs | Text, frame | The same | The same |
| The five views | Text, bars | The same | The same |

There is nothing to scale: all of it is state, none of it decoration, and nothing moves. `crt` changes none of it (the stats screen is DOM, outside the stage filters). A first run under `prefers-reduced-motion` gets the same tab.

## 7. Testing

- **Unit.** `server/__tests__/patterns.test.ts`: kanji (reading only, once per different kanji, the two thresholds, the order, the examples, the limit); retention (each bucket, an exact edge, a first attempt, a gap that starts before the window); sessions (a pause over the limit, runs joined, the open last bucket, a session that straddles the window); hours; `foldKana` and `editDistance`; wrong answers (each kind, another word before typo, a typo judged against what was falling and not the whole pool, a deleted card).
- **Server.** The same file, through a real database: the window, a card that no longer exists, an attempt dated after now, the empty database's full shape, the route's answer against the schema, and the overview identical before and after the patterns are read.
- **Component.** `PatternsPanel.test.tsx`: each view's rows and words, `too few` and `none`, the kanji and wrong-answer empty states, the whole-tab empty state, bars hidden from assistive technology. `StatsScreen.test.tsx`: opens on Progress and does not fetch the patterns; Patterns fetches once and keeps its answer; an unsaved profile edit survives the round trip; a failed fetch stays in the tab, Retry refetches and leaves focus on the tab; a wrong-shaped answer is an error; the arrow keys.
- **In the running game.** `docs/qa/2026-12-05-ink-follow-through-phase-5-analytics-checklist.md`.

## 8. Amendments to earlier specs

Made in place, each marked **Amended 2026-12-06 (phase 5)**.

- **`2026-07-22-kotoba-drop-design.md`** §5.3 (the screen has two tabs), §5.4 (five of the seven are now drawn; what a typo, a session and "blank" turned out to mean) and §6 (the new endpoint).
- **`2026-12-05-ink-follow-through-prd.md`**: status and branch list, R19's wording where the build is more exact, and the two decisions of §2 recorded with phase 5's others.

## 9. What this leaves

- **New-versus-review balance and the retrieval-versus-typing split** (first spec §5.4) are recorded and still not drawn. R19 did not ask for them.
- **Per-direction splits.** Retention, sessions and hours count reading and recall together. The attempts carry the mode.
- **Hinted kills count as kills** here, as in the trend chart. The learned gate counts them at half weight; these views do not.
- **No trend within a view.** Each is one picture of the last 90 days. Whether a kanji is getting better is not shown.
- **Small samples stay small.** A player who always plays at 9 pm will see seven rows of "none". That is the answer the data has.
- **The window is fixed.** There is no control to change it; `STATS.patternsWindowDays` is the one place it lives.
