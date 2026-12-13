# Kana, Phase 2: Katakana, Kana Words and Loanwords — Design Spec

**Date:** 2026-12-12
**Status:** Implemented on `kana-phase-2`. Both questions in §9 were settled on 2026-12-12 before building. Where the build went further than this text, the text was changed to match (§2, §3.1, §3.4).
**Branch:** `kana-phase-2`, cut from `kana-phase-1` (PR #37).
**Scope:** Both scripts, and real words as the payoff. The Katakana pool is opened in kana mode; once a script's base rows are solid, kana mode starts to drop in the JLPT words written in that script alone (R8); a loanword is shown as written wherever it clears (R10); and a player who reads hiragana but not katakana is helped with katakana only (Q9).
**Builds on:** `2026-12-12-kana-prd.md` (R8, R10, Q8, Q9), `2026-12-12-kana-phase-1-design.md` (kana mode, the kana plan, solid, the ceremony, romaji help, the question). §8 lists what it amends.

## 1. Purpose

Phase 1 teaches hiragana as a chart. Phase 2 makes the chart read something:

- **Katakana** (Q8): the second pool, the same mode and rules.
- **Kana words** (R8): after a script's 46 base kana are solid, kana mode mixes in the JLPT words written in that script alone: 222 in hiragana, 334 in katakana. A word appears only once every kana in it has been met.
- **Loanwords as written** (R10): already true, and kept true by a test (§5).
- **Katakana help for a hiragana reader** (Q9): §6.

### Non-goals

- Placement (R7) and look-alike pairs (R9). Phase 3.
- Kana words in Reading (Q6). Reading stays "a word in kanji".
- Kana-mode clears counting as words learned (Q5). Phase 4; until then they count for nothing outside kana mode (§3.3).
- Per-kana romaji spans (Q4). Phase 3.

## 2. The Katakana pool

- The run chooser's kana pools become **Hiragana** and **Katakana** (`KANA_POOLS` in `SetupScreen.tsx`); `App`'s `VALID_POOLS` gains `'katakana'`. Hiragana stays first and is the pool kana mode opens on. Katakana is open from the start (§9, Q-A, decided).
- The planner, loader, tier line, notices and speed bar already handle it (phase 1 §3): 24 rows, the last three the extended loanword kana (ファ, ティ, ウィ…).
- **The ceremony's example** (phase 1 §5.1) becomes script-aware: a katakana's example is a word written in katakana alone. N5 has too few (12 of the 46 base katakana have none), so the search is **N5 first, then N4 to N2**, ranked as before with the easier level first after "fewest unmet". ヌ is in no JLPT katakana word and gets a written example, **カヌー** / kanuu / canoe. ヲ is in none and is never written in a loanword; it shows no example. The same N5-then-the-rest rule applies to hiragana. Every base hiragana already has an N5 example, so those are unchanged, but the dakuten and yōon hiragana with no example drop from 19 to 7 (にゃ ひゅ みゅ びゃ びゅ ぴゃ ぴゅ).

## 3. Kana words (R8)

### 3.1 When they appear

For a kana pool, after its **base rows** (rows 1–10: the 46 base kana) all pass the gate:

- **Eligible words:** JLPT cards with no kanji form whose reading is written in that script alone (`ー` allowed), and whose every kana (phase 1 §6.2's units) has been **introduced**. Hiragana's start with words like これ, ここ, あの and いいえ (30 N5 words use base kana only); katakana's with words like カメラ once カ, メ and ラ are met.
- **New:** eligible words not yet introduced go into `newCardIds` beside the active row's kana, at most `PLAN.kanaWordsOffered` (4) at a time: the easiest level first, then card id. The spawner shuffles new cards, so four keeps the row's kana from being crowded out while a word or two arrives each run. A word is introduced by the normal word ceremony, with romaji help.
- **Seen:** every introduced eligible word, wherever it was introduced (a word met in Recall is seen here too), with a review weight.

A word whose kana are not all met is locked in kana mode, even when it was introduced elsewhere: kana mode never asks for a kana the player has not been taught. So is a word with a character the table does not teach (ゔ, a lone small kana: `isTaughtKana`). っ, ッ and ー are not kana of their own (phase 1 §6.2) and do not lock a word: they are typed by doubling a consonant and with `-`, and romaji help shows how.

The base-row condition reads the tier progress the plan already computes: the active row is past 10, or the pool is complete.

### 3.2 Playing them

A kana word falls written as it is (fieldText already draws `card.kana[0]` in kana mode), is typed in romaji and matched like any kana: exactly first, then by ear (`ou`/`oo`, `ei`/`ee`, を/お). By ear changes little for words: a long-vowel mark must still be typed `-` (`ko-hi-` for コーヒー), because the by-ear tier does not fold `ー`. That is the IME's own spelling, so it is taught rather than forgiven. The flank shows the word as written and its English gloss. Its clip is the word's own.

### 3.3 What the attempts count for

A kana word cleared in kana mode is recorded against its JLPT card, in mode `'kana'` (PRD R8). Reading a word written in kana says nothing about knowing its meaning once the kana are known, so these attempts are **not evidence of knowing the word** (`isKnowledgeEvidence`): they stay out of the JLPT tier gate, words learned, the level estimate and the word's strength in the other modes, as kanji-mode attempts do. Q5 may revisit this in phase 4.

Kana mode still needs them for its own review: the kana plan weighs a seen word, and decides whether it is owned, from that word's **kana-mode attempts only**. Owed words work by mode already, so a dropped kana word is owed in kana mode.

### 3.4 The client's pool

`loadPool('hiragana')` returns the script's kana cards, then its kana-only JLPT words: 104 kana and 222 words for Hiragana, 116 and 334 for Katakana. The words come from the four level files, through the loader's cache, so a kana pool now fetches them once where phase 1 fetched nothing. The plan decides which of them fall; a word that is neither new nor seen is locked, as everywhere (tiered-vocab §5.3).

## 4. Solid and romaji help

Nothing changes in R17's rule. Katakana kana become solid in kana mode like hiragana, so romaji help on Auto drops romaji from a loanword once every katakana in it is solid. A word's attempts never make a kana solid: solid is about the kana's own cards.

## 5. Loanwords as written (R10)

Words are stored as written (`カメラ`, not `かめら`), and the flank prints `card.kana[0]` as stored; the matcher folds katakana only to compare. So a loanword cleared in Recall or Listening already shows in katakana. A test holds it there, for the flank, the ceremony and the results' slowest clears.

## 6. A hiragana reader who does not read katakana (Q9)

Decided (§9, Q-B): **Yes** to "Can you read hiragana?" asks one more question, on the same overlay: **And katakana?** with Y / N, Esc as Yes.

- **Yes, Yes:** romaji help **Off**, as today.
- **Yes, No:** romaji help **Auto**, and Auto counts every hiragana as read: romaji is shown only under readings with a katakana that is not solid. The answer is stored as `katakanaAnswer: 'no'`, and Auto's rule becomes "a kana counts when it is solid, or its script is one the player said they read".
- **No / A little** to the first question: as phase 1. Katakana is learned after hiragana.

A device that answered Yes in phase 1, before this question existed, keeps Off and is not asked again.

## 7. Testing

**Unit (vitest)**

- Plan: no words before the base rows are solid; after them, eligible words are only the script's kana-only words whose kana are all introduced; at most four new; easiest level first; a word introduced in Recall is seen; a word with an unmet kana is locked; review weights read kana-mode attempts only.
- Card scoring: a kana-mode attempt on a JLPT card is not evidence; on a kana card it is.
- Stats: kana-mode clears of a word change neither words learned nor the JLPT gate.
- The loader: the Hiragana pool holds its 104 kana and its 222 words; Katakana its 116 and 334.
- The example: katakana examples are katakana; ヌ's is カヌー; ヲ has none; hiragana examples unchanged.
- The chooser: Katakana offered from the start, after Hiragana.
- The question: Yes then N stores what §6 says; Auto shows romaji under カメラ and not under ねこ.
- R10: a loanword cleared in Recall shows カメラ in the flank and the slowest clears.

**End to end:** a Katakana kana run clears a falling katakana.

## 8. What this amends

- **Phase 1 §2.3, §2.4:** Katakana is offered.
- **Phase 1 §5.1:** examples by script, N5 first, then the other levels.
- **Phase 1 §6.2:** Auto counts a script the player said they read.
- **Phase 1 §7.2:** Yes is followed by "And katakana?".
- **Phase 0 §9:** the matching question for kana words is answered: by ear, as kana mode already matches (§3.2).
- **PRD R8:** "base tiers" means rows 1–10 of the script.

## 9. Before building

1. ~~**Q-A. Is Katakana open from the start?**~~ **Decided 2026-12-12: open**, with Hiragana first and the default. The PRD's Q8 says a starter should not meet katakana before hiragana is solid, and nothing in the game sends a starter there: the question's No starts Hiragana. Locking it until hiragana is solid would also lock out a player who reads hiragana already, since their hiragana is not solid in kana mode.
2. ~~**Q-B. A hiragana reader who does not read katakana (PRD Q9).**~~ **Decided 2026-12-12: ask "And katakana?" after Yes** (§6). The alternatives are romaji under loanwords for every Yes player, which a reader of both would have to switch off, or Off for everything, as phase 1 does now, which leaves a hiragana-only reader with no help on loanwords.
