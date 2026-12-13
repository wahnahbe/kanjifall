# Kana, Phase 3: Placement and Look-alike Kana — Design Spec

**Date:** 2026-12-12
**Status:** Implemented on `kana-phase-3`. Both questions in §8 were settled on 2026-12-12 before building. Where the build went further than this text, the text was changed to match (§2.4, §2.5, §3, §6).
**Branch:** `kana-phase-3`, cut from `kana-phase-2` (PR #38).
**Scope:** PRD R7 and R9, and the design answer to Q4.
- **Placement:** a player who already reads a script proves it in one wave, and skips the rows they know.
- **Look-alike kana:** kana that are easy to mix up are drilled in the same wave.
- **Q4:** romaji help stays under the whole reading.

**Builds on:** `2026-12-12-kana-prd.md` and the phase 0–2 designs. §7 lists what it amends.

## 1. Purpose

Phases 1 and 2 teach kana from nothing. A player who already reads hiragana is still walked through every row: five ceremonies at a time, three fast clears for each kana before its row opens. Placement lets them skip what they know in about two minutes. Look-alike kana are the main source of mistakes once the shapes are learned, so the game puts them side by side.

### Non-goals

- The kana chart and kana confusions in Patterns (R11, R12). Phase 4.
- Mixed-script review (R18). Later.
- Per-kana romaji spans. Decided against (§5).

## 2. The placement wave (R7)

### 2.1 What it is

A run in kana mode, one wave long, over every kana of the script in the pool: 104 for Hiragana, 116 for Katakana.

- **Each kana falls once.** They fall in random order, from the run's seed.
- **There are no hearts.** A kana that lands is simply not placed, and the wave goes on until every kana has fallen. A player who knows half the script still gets to show which half.
- **Pace:**
  - A new kana appears every 0.9 s.
  - At most five are in the air at once.
  - Each one falls for about 14 seconds, a normal run's wave-1 speed (`DEFAULT_CONFIG.baseFallSpeed`). It was seven at first, which felt rushed; the speed bar, not the fall, decides what is placed.
  - A fluent reader finishes in about 100 seconds, inside the PRD's two minutes.
- **No ceremonies and no new words.** Nothing is taught during placement.
- **Esc pauses as usual.** Ending the run keeps what was placed so far.
- **Matching is kana mode's,** by ear (phase 1 §2.2).

### 2.2 Which kana are placed

A kana is **placed** when it is cleared in a placement run within R17's speed bar: under `PLAN.kanaSolidMs` (1.5 s) of time on the kana (`ms_on_word`, phase 0 §5). Each kana falls once, so its only clear is its first try. Time on the kana starts when the player is free, not when the kana appears (`timeOnWord`), so having several kana in the air does not count against them.

### 2.3 What placed means

- **Introduced:** a placed kana is met. The planner treats it as introduced, so it gets no ceremony, appears in seen cards, and counts toward kana words (phase 2 §3.1).
  - It is **not** written to `introductions`, so it does not spend the day's new-word goal and does not count as a new word met on the title. A fluent reader could otherwise place 104 kana and use up a month of the goal in a day.
- **Solid:** a placed kana is solid until it is shown not to be. It stays solid while every kana-mode attempt on it since placement is a clear under 1.5 s. After its first miss, drop or slow clear, R17's own rule decides, as for any kana.
  - This keeps the PRD's "never demotes": taking placement again can place more kana but never un-place one. Only play itself can show a placed kana isn't known.

### 2.4 How it is recorded

A placement run is an ordinary run whose pool is `placement:hiragana` or `placement:katakana`, the same way a daily challenge records under its own pool key.

- **Its attempts are real attempts.** They are recorded as usual, in mode `'kana'`, and count wherever kana attempts count.
- **Placement is derived from them**, never stored separately. The placed kana are the kana cards with a placement-run clear under 1.5 s.
  - So retaking needs nothing extra, the derivation can run again on replay, and attempts that arrive late through the outbox are still counted.
- **One function, `placedKana(handle, nowMs)`, gives each placed kana and the time of its fastest placement clear.** Three places use it:
  - the kana plan (§2.3),
  - kana words' met glyphs,
  - `GET /api/kana/solid`, so romaji help on Auto knows placed kana are solid.
- **A kana that lands in placement costs nothing.** It was never taught, and placement is a test:
  - It is **not owed.** `computeOwed` leaves placement runs' drops out, so the next revenge round doesn't drop kana the player hasn't learned, and the page never adds them to its revenge pool.
  - It is **not a miss against learning it.** The plan and the solid route drop placement runs' misses before grouping (`withoutPlacementMisses`), so a kana that landed in placement starts its rows as if it had never fallen. Its clears stay: they are real fast clears.

### 2.5 The client

- The run is built like a daily (`src/daily.ts`):
  - **Plan:** every kana of the script as a seen card at weight 1. No new cards, no budget.
  - **Config overrides:** `maxWaves: 1`, a wave the size of the script, `maxRepeatsPerWave: 1`, the pace in §2.1, and no hearts.
  - **"No hearts" is a new engine option,** `lives: 0`: nothing is lost when a kana lands, and the HUD shows no pips.
- **Results:** the normal results screen, with a plain line of its own (`placement-line`), never the tier celebration: placing nothing is no occasion for a seal and a fanfare.
  - **Placed 38 of 104 hiragana — rows 1 to 7 are solid.** Also: *row 1 is solid*, *every row is solid*.
  - When nothing was placed: **Nothing placed this time — the rows start from あ.**
  - The rows come from the kana pool's plan, asked for once the recorder has sent the run's attempts (`RunRecorder.settled()`), so they include this run. With no answer, the line stops after the count.
  - The count is the page's own: clears under the speed bar, rounded as the recorder rounds them, so it agrees with the server. The speed bar is one shared number, `KANA_SPEED_BAR_MS`, tied to `PLAN.kanaSolidMs` by a test.
- **No best score is kept for a placement run.** The results screen shows none, and a placement run's score never becomes a Hiragana run's best, because the two pool keys differ.

## 3. Where placement is offered

Decided (§8, Q-A):
- **The first-run question's A little** starts a Hiragana placement run. Phase 1 kept A little the same as No until placement existed.
- **The run chooser,** in kana mode, gets a **Placement** button under the pools, for the selected kana pool: **Already read Hiragana? Prove it in one wave.** It can be taken any time.
- **The URL** `?mode=kana&pool=placement:hiragana` starts one too, as other runs start from the URL, for the end-to-end test.

## 4. Look-alike kana in one wave (R9)

### 4.1 The pairs are data

`src/shared/kanaLookalikes.ts` lists the PRD's groups:
- シ/ツ, ソ/ン, ノ/メ, ク/ケ/タ, ウ/ワ/フ
- ぬ/め, ね/れ/わ, る/ろ, さ/ち, き/さ, は/ほ

A test checks that every glyph in the list is a kana card. Editing the list changes the game.

### 4.2 Drawing them together

- **When:** in kana mode, after a wave's review draw (`Spawner.drawSeen`).
- **Rule:** for each drawn kana that has a met look-alike missing from the wave, then with probability `lookalikeOdds` (0.5) that look-alike replaces one of the wave's other review draws.
- **What is never replaced:**
  - a comeback (owed word),
  - a card introduced this wave,
  - a card that is itself part of a look-alike pair already in the wave.
- **Unchanged:** the wave's size.
- **Met** means in the plan's seen cards, so a kana the player hasn't been taught is never pulled in.

The draw uses the engine's seeded rng, so a seed still makes the same run.

Nothing changes outside kana mode: the engine gives the spawner look-alikes only in kana mode, and only kana cards have any (a word's kana are not drawn as look-alikes). A wave with no look-alike to pull draws exactly as before: the rng is not touched.

## 5. Q4: romaji under the whole reading

The PRD left a design choice: show romaji under the whole reading, or only under the kana that aren't solid yet. **Romaji stays under the whole reading**, as phases 1 and 2 show it:

- **Romaji doesn't split cleanly by kana.** っ and ー belong to their neighbours (コーヒー is ko-hi-), and so does ん before a vowel. Romaji for only part of a word would be wrong in exactly those places.
- **It would fill fast.** The flank band is one line tall. Spans placed under single kana in a short reading would crowd it, while one line under the word reads at a glance.
- **Auto already does the useful part.** It drops all the romaji once every kana in the word is solid, which is the point a learner stops needing it.

## 6. Testing

**Unit (vitest)**
- **Placement derivation:** a placement-run clear under 1.5 s places a kana. These do not: a slow clear, a clear in an ordinary kana run, or a miss. Retaking adds to the placed kana and never takes one away.
- **The plan:** placed kana are seen, not new, and spend no budget. A row of placed kana passes the gate, so a fluent reader's next run opens at the first row they did not place. Kana words see placed kana as met.
- **Solid:** a placed kana is solid. Fast clears keep it solid. After a miss or a slow clear, R17 decides.
- **Kana solid route:** includes placed kana.
- **The client plan and config:** every kana once, one wave, no hearts.
- **The engine:** with `lives: 0`, a landed kana costs nothing and the run goes on. The HUD shows no pips.
- **Results:** the placement line, plain, with no celebration; no best score.
- **Placement landings:** not owed, and not a miss against learning the kana.
- **Look-alikes:** every glyph in the list is a kana card. A drawn kana pulls in a met look-alike at the set odds (checked over many seeds). An unmet look-alike is never pulled in. The wave keeps its size and its comeback. A pool with no look-alikes draws exactly as before.
- **The question:** A little starts a Hiragana placement run.
- **The chooser:** the Placement button begins a placement run for the selected pool.

**End to end:** a Hiragana placement run, with no ceremony and no hearts, in which the test clears four kana fast and ends the run. The results say how many were placed, with no best score, and `GET /api/kana/solid` lists the four. The test places none of the あ row, so the new-player test in the same file still opens on the あ row whichever runs first; skipping placed rows is covered by the plan's unit tests.

## 7. What this amends

- **Phase 1 §7.2:** A little starts a placement run, not a kana run.
- **Phase 1 §4 (R17):** a placed kana is solid until shown otherwise (§2.3).
- **Phase 2 §3.1:** "met" includes placed.
- **PRD Q4:** answered: romaji stays under the whole reading (§5).

## 8. Before building

- ~~**Q-A. Where placement is offered.**~~ **Decided 2026-12-12: A little starts Hiragana placement, and the chooser has a Placement button for each kana pool.**
  - The alternative is the PRD's literal text: an offer only before a pool's first run. That hides it from a player who chose No and later finds they know more than they thought.
- ~~**Q-B. How much placement covers.**~~ **Decided 2026-12-12: every kana of the script** (104 or 116), as the PRD says, in about 100 s.
  - The alternative is the 46 base kana only (about 45 s), with dakuten and yōon taught normally. It is shorter, but a fluent reader would then sit through 12 rows of ceremonies for kana they already read.
