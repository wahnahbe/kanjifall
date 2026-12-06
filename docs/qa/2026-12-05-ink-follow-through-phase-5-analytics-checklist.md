# Ink follow-through, phase 5, analytics — QA checklist

Phase 5 of `docs/superpowers/specs/2026-12-05-ink-follow-through-prd.md`,
R19 only. Verifies `docs/superpowers/specs/2026-12-05-ink-patterns-design.md`
against the running app: the stats screen has two tabs, and *Patterns* shows
five views of the last 90 days.

Browser: `kanjifall-e2e` (port 5183, `data/e2e.db`) only, never the dev
config, which writes to the real study database.

**How this was walked (2026-12-06).**

- **Real runs on a stepped clock, set to past days.** A temporary Playwright
  script on system Brave, headless, at 1280×800, opened
  `?seed=N&mode=…&pool=n5` with the page's clock installed at a chosen past
  day and hour, paused it and stepped it. The game stamps its own attempts
  with the page's time, so the database holds play spread over days, hours
  and sessions without anything being written to it except by the game.
  `data/e2e.db` was deleted first, the way the e2e suite's own global setup
  deletes it.
- **Twelve runs on eight days:** 100 days ago (outside the window), then 25,
  12, 9, 8 (two runs, 30 minutes apart), 6 and 1 day ago. Yesterday's was one
  sitting of five runs, started 0, 7, 14, 21 and 29.5 minutes in; the time
  between runs was a clock jump, not stepped play. One run was in recall, the
  rest in reading. One started 20 seconds before 06:00.
- **A bot** typed each falling word's reading, left a few words per run to
  land, and typed 19 wrong answers on purpose, of three kinds: a falling
  word's reading with its last character changed, the reading of a word seen
  earlier in the run and not falling, and `ぬぬぬぬ`.
- **Three readings of the same facts:** the screen (DOM text and computed
  styles), `GET /api/stats/patterns`, and the rows of `data/e2e.db` read
  directly and counted again by code in the script that shares nothing with
  `server/patterns.ts`. They were compared.
- **The clock.** Every run's clock was in the past (the server ignores
  attempts dated after its own now).
- **The study database** was not opened. Its modification time is unchanged
  (5 December).

No page errors in any capture.

Two things about the walk itself. The script's first start failed before any
word fell, and left one run row with no attempts in the database; the
patterns read attempts, so it changes no number here. And the bot's runs are
short and fast, so the rates below are a bot's, not a learner's: they prove
the counting, not the usefulness.

## 1. The two tabs

| Check | Expected | Observed | Result |
|---|---|---|---|
| Opens on Progress | Progress selected, Patterns not | `Progress` has `aria-selected="true"`. The selected tab is weight 700 in `rgb(246, 241, 230)` with its frame in `rgb(0, 229, 255)`; the other is weight 500 in `rgb(168, 176, 196)` with the frame at 32%. Weight and brightness, not colour alone. | PASS |
| Progress is what the screen was | Nothing moved but down | Measured against `main`'s code on the same database: all six sections have the same left edge, width, height, text and distance from the first section. The first section is 60 px lower (the tab row). Back is at the same distance below them. | PASS |
| The patterns are not fetched until asked for | No request before the tab is opened | Requests to `/api/stats/` before the click: `overview` only (twice, React's development double mount, as before this change). After the click: one `patterns`. | PASS |
| Not fetched again | One request per visit to the screen | To Progress and back to Patterns: still one request. | PASS |
| Progress is hidden, not removed | Its content survives | With Patterns up, `#stats-panel-progress` is `hidden` and still holds its 978 characters. A daily goal changed from 20 to 17 and not saved was 17 after going to Patterns and back, and after a failed load and a retry. | PASS |
| Keyboard | Arrows switch tabs and carry focus | From Progress, Right selects and focuses Patterns; Left goes back. The selected tab has `tabindex="0"`, the other `-1`. | PASS |
| Empty database | One line, no views | "Nothing in the last 90 days yet. Play a run and it shows up here." The API answers the full shape: 6, 7 and 8 empty buckets. | PASS |
| A failed request | An error in the tab, Progress intact | With the request blocked: "Could not load the patterns. Is the server running?" and Retry, under the tabs. Progress still selectable and complete. | PASS |
| Reopening after a failure asks again | A new request | Second request on returning to the tab. | PASS |
| Retry | Loads, and focus is not lost | With the block lifted, Retry (pressed with Enter) showed the five views. Focus was on the Patterns tab. The first walk found it on the page body: the button is replaced when loading starts. Fixed, with a test. | PASS |

## 2. The five views

After all twelve runs: 322 attempts in the database, 292 in the window (263
reading, 29 recall; 33 misses), 19 wrong answers, 18 in the window.

| Check | Expected | Observed | Result |
|---|---|---|---|
| The window is said | Days and attempts | "Last 90 days · 292 attempts. A row with fewer than 5 attempts shows its count and no rate." The 30 attempts and 1 wrong answer from 100 days ago are in none of the views. | PASS |
| Weakest kanji | Reading only, by miss rate, with the words | 12 rows: 分 and 自 `2 of 7 · 1 word · 自分`, then 後 `3 of 12`, 女 and 物 `3 of 13`, … 事 and 仕 `1 of 7 · 仕事`. "and 7 more, each missed less often". The script's own count from the rows: 19 kanji with 5 attempts and a miss, the same misses and attempts for each. | PASS |
| Recall is left out of the kanji view | 29 recall attempts not counted | The script's count used reading rows only and matches every row. | PASS |
| Retention by gap | Six rows, every gap populated | `under 10 min 88% of 189`, `10 min to 1 h 100% of 12`, `1 h to 1 day 60% of 5`, `1 day to 3 days 82% of 11`, `3 days to 7 days 92% of 25`, `over 7 days 92% of 36`. API and rows: 189/166, 12/12, 5/3, 11/9, 25/23, 36/33. | PASS |
| A first attempt has no gap | The rows sum to less than the window | 278 of 292. | PASS |
| Exactly 5 attempts is enough | A rate, not "too few" | `1 h to 1 day`: 60% of 5. `03:00 to 06:00`: 100% of 5. | PASS |
| Wrong answers | Three kinds that add up | "18 wrong answers": Typo `5 · 28%`, Another word `8 · 44%`, Other `5 · 28%`. Each of the 18 rows was classified again by the script from what was typed and what was falling: 5, 8, 5. | PASS |
| Another word is checked before typo | A real word one character off is a confusion | The bot meant 7 typos and 6 confusions. Twice its typo was `いぬ` typed while `いち` was falling, and `いぬ` is 犬, in the pool and not falling. The game recorded `matchedOtherCardId` for both, and both count as another word. | PASS |
| The confused-with list | Words, most typed first | 犬 `×2`, 何 `×2`, 雨, 後, 人 `×1`, with reading and meaning. Eight in total, the count above. | PASS |
| Through a session | Runs joined across short breaks | Yesterday's five runs are one session: `0 to 5 min 90% of 205`, `5 to 10 91% of 33`, `10 to 15 86% of 14`, `15 to 20 91% of 11`, `20 to 25 83% of 18`, `25 to 30 86% of 7`, `30 min on` 4. Every other day's run starts at minute 0. The two runs 30 minutes apart are two sessions. | PASS |
| Too few | The count, the words, no rate | `30 min on`: "4 · too few", a dashed outline with nothing in it where the ink bar would be, and its cyan bar. | PASS |
| Time of day | Eight rows, local hours | `00:00 to 03:00 none`, `03:00 to 06:00 100% of 5`, `06:00 to 09:00 82% of 17`, `09:00 to 12:00 91% of 34`, `12:00 to 15:00 90% of 63`, `15:00 to 18:00 none`, `18:00 to 21:00 88% of 120`, `21:00 to 24:00 89% of 53`. The run started at 05:59:40 is split across two rows. | PASS |
| None | An empty row stays | Two rows read "none", with an empty track and a dashed outline. | PASS |
| Screen, API and rows agree | The same numbers | Every figure in every view. | PASS |

## 3. Labels and colour (R19's sixth criterion, PRD §4.1)

| Check | Expected | Observed | Result |
|---|---|---|---|
| Series are labelled directly | No legend | Each row carries its label and its figure. Above the bars, in words: `MISSED` in the kanji view, `ATTEMPTS` and `CLEARED` in the three bucket views. There is no legend element. | PASS |
| Colour order | Cyan, ink, vermillion | Attempts bars `rgb(0, 229, 255)`. Cleared bars `rgb(246, 241, 230)`. Miss and wrong-answer bars `rgb(255, 42, 60)`. | PASS |
| Vermillion is never text | Bars only | Of 159 elements with text in the panel, none has the `--color-danger` colour. 15 elements have it as a background: the 12 kanji bars and the 3 wrong-answer bars. | PASS |
| Not colour alone | Every bar's number is written | Labels and figures are 12 px IBM Plex Mono in `rgb(168, 176, 196)`; the figure's number is weight 700 in `rgb(246, 241, 230)`. Column names are the screen's own 11 px label style. All 57 bar tracks are `aria-hidden`: each repeats a number beside it. | PASS |
| Yellow | Not used | No element in the panel has `--color-accent` as text, background or border. | PASS |

## 4. Effects levels

| Check | Expected | Observed | Result |
|---|---|---|---|
| `full` | The tab | The captures above. | PASS |
| `reduced`, first run, reduced motion | The same tab | Nothing stored, `prefers-reduced-motion: reduce`: the same text in every view; the full-page capture is byte-identical to `full`. | PASS |
| `off`, `crt` on | The same tab | The same text; the capture is byte-identical to `full`. | PASS |
| 520 px wide | Readable, no sideways scroll | The same rows. Nothing overflows. The three wrong-answer descriptions wrap to two or three lines. | PASS |

## 5. The gates (PRD §8)

| Gate | Observed | Result |
|---|---|---|
| `npm run check` | 95 files, 1052 tests, lint and types clean. | PASS |
| End-to-end | 3 of 3 (system Brave through a temporary config, since removed). | PASS |
| Nothing that falls changed | No file under `src/engine/` or `src/render/` is touched; `server/plan.ts` and `server/cardScoring.ts` are untouched. `patterns.test.ts` holds the overview identical before and after the patterns are read. | PASS |
| Frame timing | Not re-measured. Nothing that runs per frame changed, and the tab is not on screen during a run. | Not run |
| Ink assets | Unchanged, 3,589,506 bytes. | PASS |
| No hex literal outside the tokens | The token tests are part of `npm run check`. The new CSS uses tokens only. | PASS |

## 6. Not covered

- **A kanji in more than one word.** Every kanji the bot met was in one
  word of its pool (自分 and 仕事 show two kanji sharing a word, not one
  kanji across two). Counting across words is covered by the helper tests
  only.
- **A real learner's data.** Twelve bot runs. The study database holds 35
  attempts; on it most rows will read "too few" until there is more play.
- **Real time.** The 31-minute sitting and the 100 days were clock
  settings. Nobody sat for half an hour.
- **A real browser with a GPU, and the app window.** The tab is DOM text
  and bars; the headless captures are what a user sees, but nobody has
  looked at it in the app.
- **A screen reader.** Roles, `aria-selected`, `aria-hidden` and focus were
  read from the DOM. No screen reader was run.
- **Katakana answers, a confusion with a deleted card, more than five
  confused words, more than one reading per card.** Helper tests only.
- **Daylight saving.** The window crossed the change on 1 November. The
  one run before it is outside the window, so no row here depends on it.
  Hours are whatever the local clock said when the word fell.
- **The loading line.** On this machine the answer arrives before it can be
  captured. Covered by the component test's states only.
