# Kana, Phase 1: Kana Mode, Hiragana, Romaji Help and the First-Run Question — Design Spec

**Date:** 2026-12-12
**Status:** Implemented on `kana-phase-1`. Both questions in §11 were settled on 2026-12-12 before building. Where the build departed from this text, the text was changed to match (§2.3, §3.3, §5, §10).
**Branch:** `kana-phase-1`, cut from `kana-phase-0` (PR #36).
**Scope:** The first phase a player can see. A new player is asked whether they read hiragana; one who does not is taught it in a new kana mode, a row at a time, and plays Reading from day one with romaji under the words whose kana they have not learned yet. PRD R2, R4 (hiragana only), R6, R16 and R17.
**Builds on:** `2026-12-12-kana-prd.md`, `2026-12-12-kana-phase-0-design.md` (the cards, the typing, the clips, `msOnWord`; its §9 is this phase's starting list), `2026-07-27-tiered-vocabulary-design.md` (tiers, the gate, amnesty), and the word-intro and answer-flank specs (the ceremony, the flanks). §9 lists what it amends.

## 1. Purpose

Phase 0 made the kana exist. Phase 1 makes them teachable:

- **Kana mode** (R2): one kana falls, the player types its romaji. The Hiragana pool only; Katakana is phase 2.
- **The kana ceremony** (R4): a new kana is introduced like a new word, with an example word that contains it.
- **Solid means accurate and fast** (R17): the row gate, and everything else that asks whether a kana is known, adds a speed bar to the accuracy rule.
- **Romaji help** (R6): in the other modes, romaji under a word's reading while the player still has kana in it to learn. Auto, Always, Off.
- **The first-run question** (R16): an empty database asks once, "Can you read hiragana?"

### Non-goals

- The Katakana pool, kana-written words falling in kana mode (R8), and the loanword flank (R10). Phase 2. The katakana cards stay seeded and unplayable.
- Placement (R7) and look-alike pairs (R9). Phase 3. "A little" behaves as "No" until placement exists.
- Romaji under single kana rather than the whole reading (Q4). Phase 3; this phase shows it under the whole reading.
- A kana chart (R11) or kana confusions in Patterns (R12). Phase 4.
- Any change for a database with history. The owner's database never sees the question, and its *Romaji help* starts at Off (§6.3).

## 2. Kana mode (R2)

### 2.1 The mode

`GameMode` gains `'kana'` (`src/engine/types.ts`, `gameModeSchema` in `src/shared/api.ts`). Every table keyed by mode (`Record<GameMode, …>`) gets an entry, which the type checker enforces:

| Where | Kana mode |
|---|---|
| `src/render/fieldText.ts` | The kana itself: `card.kana[0]`. Drawn at word size. |
| `server/cardScoring.ts` `GAME_MODES`, `CardAttemptGroup` | A `kana` bucket. Kana attempts are evidence of knowing the kana (§4), so `isKnowledgeEvidence` keeps them. |
| `src/App.tsx` `VALID_MODES`, cleared-ids-by-mode | Listed. |

The engine changes in one place: kana mode matches **by ear**, like listening (`findExactMatches` and `findPrefixMatches` get `mode === 'listening' || mode === 'kana'`). That is what makes `o` clear を and `ji` clear ぢ (phase 0 §3.2), with the exact spelling still winning when both are falling. The spawn pool is the whole pool (no kanji filter); there is no recall hint and no kanji parts.

Everything else is Reading's: waves, lives, pace, scoring, combo, perfect waves, the heart back, revenge rounds and owed words, slowest clears, the best score (keyed by mode and pool, so kana mode has its own). A kana is spoken when it is introduced, cleared and dropped, never while falling, as words are (`voiceUrl` already finds a kana's clip).

The flanks need nothing new: the reading flank shows the kana, and the gloss flank shows its gloss, which is its romaji (`ka`, `ti (type thi)`).

### 2.2 The routes

| Route | Kana mode |
|---|---|
| `POST /api/runs`, best score | Accepted through `gameModeSchema`. |
| `GET /api/stats/owed?mode=kana` | Accepted: a dropped kana is owed in kana mode like a word in Reading. `owedClient` asks for it. |
| Daily challenge | Not in the rotation (`dailyMode` names the day's mode, and kana is never one). Nothing to refuse. |
| `GET /api/plan?pool=hiragana` | §3. |

### 2.3 The run chooser

Kana is a fifth mode button: **Kana**, "A kana falls — type how it sounds". Choosing it swaps the pool row for the kana pools: **Hiragana** alone in this phase (Katakana joins in phase 2). Choosing any other mode swaps back. A kana pool is never offered with another mode, and a JLPT pool or a list never with kana mode, so neither mismatch can be started. A URL that names one anyway (`?mode=reading&pool=hiragana`) is sent to the chooser, as kanji mode's are.

The chooser's tier line for a kana pool reads **Hiragana · Row 3 of 21 — 2/5 solid** (§3.3), in the JLPT line's format.

### 2.4 The pool

`PoolId` gains `'hiragana'` and `'katakana'` (`src/data/loader.ts`); `POOL_LABELS` names them. `loadPool` returns `KANA_CARDS[script]` from `src/shared/kana.ts` with no fetch, and the run's `listVersion` is `KANA_LIST_VERSION`.

## 3. The plan for a kana pool

### 3.1 Tiers are rows

`server/plan.ts` learns the kana pools beside `POOL_LEVELS`: the cards are `source = 'kana'` rows whose id starts `kana-h-` (or `kana-k-`), and their tiers are phase 0's rows (21 for hiragana). The same `resolveActiveTier` runs over them, with one difference: a kana's *solid* is R17's (§4), not `evaluateDirection` alone. Amnesty is unchanged (8 encounters), and an amnestied kana leaves the denominator without being solid, as words do. No kana is mode-unreachable.

So the first plan for a new player is the あ row: five new kana, and ceremonies arrive under the existing caps (2 a wave, 6 a run). The か row opens when 4 of the 5 are solid.

### 3.2 The daily budget

Introductions are global, and so is the daily budget: a kana introduced today counts against the day's goal like a new word, and the title's "new words today" counts it. Decided by the owner (§11, Q-A).

### 3.3 TierProgress names its pool

`tierProgressSchema.level` is `5 | 4 | 3 | 2` today, and the chooser, `planNotice.ts` and `tierAdvanceLine` print it as `N5`. It becomes `5 | 4 | 3 | 2 | 'hiragana' | 'katakana'`, with helpers in `src/shared/api.ts` that every printer and sorter uses:

- `tierPoolLabel(level)`: `N5`, or `Hiragana`.
- `tierUnit(level)`: `tier`, or `row` (and `capitaliseTierUnit` to start a sentence).
- `compareTierLevels(a, b)`: N5 before N2, a kana pool first.

A kana pool's plan has one entry in `tiers`. The notices and the results line use the JLPT branches with these words: **Row 4 isn't solid yet — this run is review**, **You've cleared every Hiragana row — this run is review**, **Hiragana row 2 cleared — row 3 is next**. Every JLPT line reads as before.

## 4. Solid, for a kana (R17)

### 4.1 The rule

One function in `server/cardScoring.ts`, used everywhere a kana's solidity is asked:

```ts
export function isKanaSolid(group: CardAttemptGroup): boolean
```

A kana is solid when `evaluateDirection(group.all).learned` is true **and** its last `PLAN.kanaSolidClears` (3) clears each have `msOnWord` under `PLAN.kanaSolidMs` (1,500). A clear with `msOnWord` null (none should exist, since every kana attempt is newer than phase 0, but an outbox could replay one) counts as slow. Fewer than three clears is not solid. Both numbers live in `server/planConfig.ts` beside `tierMasteryThreshold`.

The rule reads the last three *clears*, not the last three attempts: a miss is already held against the kana by the accuracy half.

### 4.2 Where it is used

- The row gate (§3.1).
- Romaji help on Auto (§6), through `GET /api/kana/solid`.
- Not the review weight: `cardWeight` keeps `cardStrength`, so a slow kana is not drawn more often than an accurate one in this phase. Raising slow kana in review is a tuning question for after real play.

Words are untouched: `classifyCard` calls `isKanaSolid` only for `source = 'kana'` cards.

### 4.3 The 1.5 s bar is a starting point

PRD R17 asks for the bar to be checked against real play and recorded here. There is no kana play to check against yet. After the owner (or a test player) has played five kana-mode runs, the median `ms_on_word` of hiragana clears is read from the database and written into this section, and the bar is moved if most solid-looking kana miss it. Until then 1.5 s ships as the PRD set it.

## 5. The kana ceremony (R4)

`AcquisitionCeremony` gets a kana layout, chosen by `card.source === 'kana'`:

- The label **New kana**, where a word's says **New word**.
- The kana, large, where a word's kanji goes.
- Its romaji (the gloss), under it, where the reading goes. There is no separate gloss line: for a kana, the reading *is* the meaning.
- Its sound, said as it is shown (already, through `speech.speak`).
- **One example word**, below: the word in kana, its romaji under it, its English gloss. For example か: **かさ** / kasa / umbrella.
- Typed once, Enter on a correct answer, Esc skips, as now. `matchesReading` already accepts the gloss's spelling for every kana, including ぢ (`ji`), づ (`zu`) and を (`wo`).

### 5.1 Choosing the example

From the N5 cards (loaded once, from the cache the loader keeps), a word qualifies when its reading contains the kana, is all hiragana, and has no kanji form or a kanji form the player is not asked to read (only the kana is shown). Among those, the first by:

1. Every kana of the word is met: introduced before, or in this ceremony.
2. Fewest kana not met.
3. Shortest reading.
4. Card id, so the same kana always gets the same example on the same history.

Small っ, ゃ, ゅ, ょ and ー are judged as parts of their neighbours (§6.2). Few N5 words are written in kana alone (お, き, せ, つ and others have none), so a word with a kanji form qualifies, shown in kana: the ceremony is about the kana, not the word.

A one-kana word wins when there is one, so え's example is **え** / e / picture: the kana is a word by itself. Checked against `jlpt-n5.json`: every base kana but one has at least four candidates (ぬ, へ and ほ have four; い has 143). The exception is **を**, which is only ever a particle and is in no N5 reading. It gets a fixed example in `src/shared/kana.ts`: **ほんを よむ** / hon o yomu / read a book. Dakuten and yōon kana with no candidate show no example; the test lists all 19 (ぢ, づ, ぺ and 16 yōon, among them きゃ).

## 6. Romaji help (R6)

### 6.1 The setting

`settingsSchema` gains `romajiHelp: 'auto' | 'always' | 'off'`, optional. Settings are device-local, but the right default depends on the database:

- Unset, and the server says the database has **50 or more Reading runs**: set to **Off**, once. The owner sees no change.
- Unset otherwise: set to **Auto**, once.
- Unset, with the server down: treated as **Always** for now and left unset, so the next start with the server up decides.
- The first-run question sets it too (§7).

The Settings screen gets a row: **Romaji help — Auto / Always / Off**, with a line saying what Auto does: "Shown under a reading until you've learned its kana in Kana mode."

### 6.2 What it shows, and where

Romaji of the whole reading, small, under:

- the reading in a **word** ceremony (any mode but kana, whose ceremony already shows it);
- the **reading flank** after a kill, in Reading, Recall, Listening and Kanji mode.

It is a separate element (`ceremony-romaji`, `flank-romaji`), so the reading's own text is unchanged. It is never on a falling word: it would give the answer away. Romaji comes from `wanakana.toRomaji`, so it reads `kasa`, `gakkou`, `toukyou`.

**Always** shows it every time; **Off** never. **Auto** shows it when any kana of the reading is not solid. A reading is split into units: a kana with a following small ゃ, ゅ, ょ (or, in katakana, a small ァ–ォ) is one unit when the table has it; っ, ッ and ー are not units and are skipped; anything not in the table is skipped. Katakana units are never solid in this phase, so a loanword keeps its romaji on Auto until phase 2 teaches katakana (Q9).

### 6.3 The data

`GET /api/kana/solid` returns `{ solid: string[] }`: the glyph of every solid kana (§4.1), both scripts. The client fetches it when the title screen opens and after each run, and keeps it in memory. With the server down, Auto shows romaji under everything, as Always.

## 7. The first-run question (R16)

### 7.1 When

When the title screen opens and **all** of these hold:

- the settings have no `kanaAnswer` (the question has never been answered on this device);
- the server answered, and says the database has **no runs at all**.

`GET /api/stats/today` gains `runs` (every run, finished or not) and `readingRuns`, so one request serves the question and §6.1's default. With the server down it is not asked.

### 7.2 What it looks like

An overlay on the title, keyboard only, like the ceremony:

> **Can you read hiragana?**
> ひらがな
>
> **[N]** No　 **[L]** A little　 **[Y]** Yes
>
> Esc: skip

| Answer | Then |
|---|---|
| **N** No | `kanaAnswer: 'no'`, `romajiHelp: 'auto'`, and a Hiragana run in kana mode starts. |
| **L** A little | The same as No until placement exists (phase 3). Stored as `'little'`, so phase 3 can offer placement. |
| **Y** Yes, or Esc | `kanaAnswer: 'yes'`, `romajiHelp: 'off'`. The title as today. |

It is never asked again on that device, whatever the database later holds. The answer blocks nothing: every mode and pool stays open in the chooser, and *Romaji help* can be changed in Settings.

## 8. Kana out of the word numbers (R2)

Kana cards are not words. `server/stats.ts` drops `source = 'kana'` cards from what it counts as words: the per-card stats behind **words learned**, the word list, leeches and lapses. The level rows and the estimate already count JLPT cards only, and the JLPT tier gate never sees kana. Kana attempts still count as play: the trend, the streak, "played today" and the Patterns by minute and hour. A kana chart is phase 4 (R11).

## 9. What this amends

- **PRD R2** names the Hiragana and Katakana pools; this phase ships Hiragana only, by the PRD's own phasing.
- **Phase 0 §9**: every item is done here except R8's matching question, which stays with phase 2.
- **Tiered vocabulary §4.3**: `TierProgress.level` is no longer only a JLPT level (§3.3).
- **Word-intro spec §3.1**: the ceremony has a second layout, for a kana (§5).
- **Answer-flanks spec**: the reading flank may carry a romaji line under it (§6.2).

## 10. Testing

**Unit (vitest)**

- `cardScoring`: `isKanaSolid` — accurate and fast is solid; three clears at 1.6 s with none missed is not (R17's own example); two fast clears is not; a slow fourth-to-last clear does not count against it; a later slow clear takes it out; a null `msOnWord` counts as slow.
- `plan`: a new database's hiragana plan is the あ row, five new; four solid opens the か row; four accurate but slow does not; an amnestied kana leaves the denominator and is not solid; kana introductions spend the daily budget.
- `stats`: a database with kana attempts has the same words learned, word list, leeches and lapses as without them, and the same streak and trend with them.
- The engine: kana mode clears か on `ka`, を on `o` and `wo`, ぢ on `ji` and `di`, and an exact spelling beats a by-ear one.
- The kana example: か's example is all hiragana and contains か; with nothing met, the word with fewest unmet kana wins; the choice is stable; every base kana has an example, を by its fixed phrase.
- Romaji help: the units of きょう, がっこう, コーヒー, パーティー; Auto with all solid shows nothing; with one not solid shows the whole reading; katakana keeps it; Off and Always; never on the field.
- Settings: an older stored settings object loads with `romajiHelp` and `kanaAnswer` unset; the default resolves to Off at 50 Reading runs and Auto below; server down leaves it unset.
- The title question: asked on zero runs and no answer; not asked with one run, with an answer, or with the server down; N, L, Y and Esc store what §7.2 says; N starts a Hiragana run in kana mode.
- Routes: `/runs` and the best score accept `kana`; `/stats/owed?mode=kana` answers; `/kana/solid` lists exactly the solid kana; `/stats/today` reports `runs` and `readingRuns`.

**End to end (Playwright)**

- The e2e database starts empty, so every spec would meet the question. A committed storage state, `e2e/kana-answered.storage.json`, holds the default settings plus `kanaAnswer: 'yes'`, and the specs project loads it (`use.storageState`), which keeps every existing spec as it is. A spec that stores its own settings (`listening.spec.ts`) includes the answer too.
- A new `kana.spec.ts`, with an empty storage state. The question needs a database with no runs, and the other specs make runs in whatever order they run, so the test answers the title's request for today with `runs: 0` and changes nothing else. The question appears; N starts a Hiragana run; the ceremony shows a kana of the あ row, its romaji and an example; typing the romaji clears each; a falling kana clears on its romaji, with no romaji line under the flank; the run ends and the answer is stored.
- A Reading run with *Romaji help* on Always shows `flank-romaji` after a kill, and never romaji on the field.

## 11. Before building

The owner settles these; everything else above is a design choice made here and open to review.

1. ~~**Q-A. Do kana spend the daily new-word goal?**~~ **Decided 2026-12-12: yes, one shared goal.** A kana introduced today is a new thing learned today. Rejected: a kana allowance of its own, which needs a second counter and a second line on the title.
2. ~~**Q-B. The question's wording and keys** (§7.2).~~ **Decided 2026-12-12: as written.** **Can you read hiragana?** with N / L / Y, and Esc as Yes.
