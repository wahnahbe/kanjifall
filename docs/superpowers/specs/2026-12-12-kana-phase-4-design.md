# Kana, Phase 4: The Kana Chart and Kana Mix-ups — Design Spec

**Date:** 2026-12-12
**Status:** Implemented on `kana-phase-4`. Both questions in §8 were settled on 2026-12-12.
**Branch:** `kana-phase-4`, cut from `kana-phase-3` (PR #39).
**Scope:** Progress made visible:
- the kana chart, a third tab on the stats screen (R11);
- the kana mixed up most often, in Patterns (R12);
- the owner's answer to PRD Q5.

**Builds on:** `2026-12-12-kana-prd.md` and the phase 0–3 designs. §7 lists what it amends.

## 1. Purpose

A player learning kana sees no record of it. The stats screen counts words, and phase 1 leaves kana out of every word count. Phase 4 adds:

- **The chart:** each kana in its place in the table, marked new, learning or solid, with how fast it is cleared.
- **The mix-ups:** which kana the player reads as another, so they can see what to watch for.

### Non-goals

- Listening for kana, stroke pictures, memory hooks and mixed-script review (R13–R15, R18). Later.
- Changing what solid means. The chart shows the row gate's own rule, placement included.

## 2. The kana chart (R11)

### 2.1 Where

The stats screen gets a third tab, **Kana**, after Progress and Patterns. Its data is fetched the first time the tab is opened and kept while the screen is up, as Patterns' is. A failed fetch stays inside the tab, with a Retry button. The tab is always there (§8, Q-B, decided).

### 2.2 The data: `GET /api/stats/kana`

For each script, every kana card in table order:

- **`id`, `glyph`, `sound`:** for example `kana-h-ka`, か, `ka`.
- **`state`:**
  - `new`: not met (not introduced, not placed).
  - `learning`: met, not solid.
  - `solid`: `isSolidWithPlacement` (phase 3 §2.3), the rule the row gate and romaji help use, so the three never disagree.
- **`medianMs`:** the median time on the kana (`ms_on_word`) over its last `STATS.kanaMedianClears` (10) kana-mode clears, or null with none. Placement clears count: they are real clears.
- **`clears`:** how many clears that median is drawn from (0 to 10).

The response also carries `speedBarMs` (1500), so the client can mark a median above the bar without repeating the number.

### 2.3 The layout

Each script is drawn as the table it is taught from, in sections:

| Section | Rows | Hiragana | Katakana |
|---|---|---|---|
| Basic | 1–10 | 46 | 46 |
| Dakuten | 11–15 | 25 | 25 |
| Yōon | 16–21 | 33 | 33 |
| Loanword kana | 22–24 | — | 12 |

**Columns** are the vowels a, i, u, e, o, or ya, yu, yo for yōon. Each kana goes in the column of the last vowel typed for it: か (ka) under a, ティ (typed thi) under i. Going by what is typed, not by the sound, keeps じ and ぢ (both ji) in cells of their own.

**Rows:**
- In the basic and dakuten sections, the rows are the teaching rows, and ん has a row of its own.
- In the yōon and loanword sections, each consonant has its own row, because one teaching row there holds two consonants (きゃ and しゃ).
- Gaps stay blank: や has no yi or ye.

**Each cell** shows:
- the glyph, large;
- its romaji, small;
- a **state mark**: ● solid, ◐ learning, ○ new;
- the median time, such as **0.9 s**, set apart when it is above the speed bar.

The state is told by its mark as well as by the cell's shade, never by colour alone (R11). The cell's accessible name says it all: "か, ka, solid, median 0.9 seconds".

**Above the chart** is a summary line for each script: **Hiragana: 38 of 104 solid · 12 learning · 54 new**. One script's chart shows at a time, Hiragana first. Two buttons switch between them, so the tab stays one screen long rather than 220 cells.

**A legend** under the tab heading explains the marks and the speed bar:

> ● solid · ◐ learning · ○ not met yet. Times are the median of the last 10 clears; solid needs each of the last 3 under 1.5 s.

## 3. Kana mixed up (R12)

### 3.1 What counts

A wrong answer counts as a kana mix-up when all of these hold:
- it came in a kana-mode run;
- the recorder matched it to another card in the run's pool (`matchedOtherCardId`, already recorded), and that card is a kana: the kana the player typed;
- a kana was falling: the kana the player saw.

A kana run's pool is its whole script, so any kana of the script typed by mistake is caught. A kana that was falling would have been cleared instead, so it can't be what was typed.

### 3.2 Which falling kana was misread

A wrong answer doesn't record which falling word the player meant. Of the kana falling at the time:
- **A look-alike of the typed kana** (phase 3 §4) is taken first: typed ツ while シ was falling counts as シ read as ツ.
- **Otherwise, the first falling kana.** `airborneCardIds` is in spawn order, so this is the oldest, and in one wave the oldest is the lowest: the one most likely being answered.

This is a best guess. Where it guesses wrong, the miscounted pair is spread across many answers, while a real mix-up repeats.

### 3.3 Patterns

- **The view:** a new view, **Kana mixed up**, shows the top `STATS.confusionLimit` (5) directed pairs over the Patterns window (90 days). For example: **シ shi → read as ツ tsu · ×7**.
  - Pairs are directed because シ read as ツ and ツ read as シ are different habits.
  - With no mix-ups it says **No kana mixed up.**, and it is hidden for a player with no kana-mode play at all.
- **Kana runs leave the word views.** Their wrong answers are left out of the word wrong-answer kinds (typo, confusion, other), as kanji runs' already are. A kana typed by mistake is a kana mix-up, not a word confusion, and kana are not words (phase 1 §6.4).

## 4. Q5: kana-mode clears of a word

PRD Q5 asked whether a kana-only JLPT word cleared in kana mode should count toward words learned. Phase 2 (§3.3) said no until phase 4. Decided: **it stays no** (§8, Q-A):
- Kana mode shows the word in kana and asks for its sound. The meaning is shown only after the clear, so clearing it says nothing about knowing it.
- The same word read in Recall, Reading or Listening counts as it always has.

## 5. What changes elsewhere

- `server/patterns.ts`:
  - `computePatterns` leaves kana-mode runs out of `computeWrongAnswers`.
  - New `computeKanaMixups`.
  - `StatsPatterns` gains `kanaMixups`.
- New `server/kanaChart.ts` and the route `/api/stats/kana`.
- `src/ui/hud/kanaChart.tsx` holds the layout, `src/ui/hud/patterns.tsx` the new view, and `StatsScreen.tsx` the third tab.

## 6. Testing

**Unit (vitest)**

- **Chart data:**
  - States: new / learning / solid.
  - A placed kana counts as solid.
  - The median is over the last 10 kana-mode clears; with no clears it is null.
  - Order follows the table.
  - Both scripts have the right counts (104, 116).
- **Layout:**
  - Every kana card has exactly one cell.
  - Columns go by the sound's last vowel: ティ under i, ゆ under u, ん in its own row.
  - Sections hold the counts above.
- **The tab:** fetched on first open; mark plus accessible name per cell; summary line; legend; error with Retry.
- **Mix-ups:**
  - A look-alike is taken over the oldest falling kana; otherwise the oldest is taken.
  - Answers that don't count: from a non-kana run, matched to a word, or with no kana falling.
  - Pairs are directed and capped at 5.
  - Kana runs' wrong answers are left out of the word wrong-answer kinds.
- **Patterns view:** the pairs, the empty line, and hidden with no kana play.

**End to end:** open Stats, then the Kana tab. A kana the e2e database has cleared shows its mark and a median; a kana never met shows ○.

## 7. What this amends

- **PRD R11, R12:** the chart's states and median are defined here (§2.2), and so is what counts as a mix-up (§3.1, §3.2).
- **PRD Q5:** answered (§4, per Q-A).
- **The Patterns spec:** kana runs' wrong answers leave the word kinds, as kanji runs' do.

## 8. Before building

- ~~**Q-A. PRD Q5: do kana-mode clears of a kana-only word count toward words learned?**~~
  - **Decided 2026-12-12: no** (§4).
  - The alternative counts them, so a player who learns loanwords only in kana mode sees them in words learned. But a clear made before seeing the meaning would then count as knowing the meaning.
- ~~**Q-B. Is the Kana tab always there?**~~
  - **Decided 2026-12-12: always.** A player with no kana play sees the chart all ○, with one line: **No kana met yet — Kana mode teaches them, and placement checks the ones you already know.** It is the one place on the stats screen that points at kana mode.
  - The alternative shows the tab only once a kana has been met or placed, which keeps the owner's stats screen exactly as it is today.
