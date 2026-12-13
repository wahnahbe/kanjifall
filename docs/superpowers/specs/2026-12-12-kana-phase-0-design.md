# Kana, Phase 0: Data, Typing, Clips and Time on the Word — Design Spec

**Date:** 2026-12-12
**Status:** Implemented on `kana-phase-0`. Both things in §10 were settled before building. Where the build departed from this text, the text was changed to match and says so (§5.2, §7).
**Branch:** `kana-phase-0` (not cut).
**Scope:** The ground the kana mode stands on, with nothing a player can see: the 220 kana cards and their tiers (PRD R1), proof that every way of typing a kana reaches it (R3), one voice clip per kana sound (R5), and a new measure on every attempt, the time spent on the word (the column R17 needs). No new mode, pool, screen or setting.
**Builds on:** `2026-12-12-kana-prd.md` (R1, R3, R5, R17), `2026-12-05-ink-voice-design.md` (the voice, the build, the manifest), `2026-07-27-tiered-vocabulary-design.md` (tiers and the gate), and `src/slowestClears.ts` (the time-on-the-word measure, which this phase moves into the engine). §8 lists what it amends.

## 1. Purpose

Phase 1 will add a kana mode. It needs four things to already exist and to be right, because getting any of them wrong later means re-recording data or clips:

- **The kana themselves,** as cards the server knows, with stable ids and tiers in teaching order.
- **Proof that typing works** for every kana, every common romanisation and every same-sound kana, before a player ever meets one.
- **A voice for each sound,** made the way the word clips were made.
- **The time spent on each word,** recorded with every attempt, so the speed bar (R17) has data to read. Recording it now, in every mode, means phase 1 starts with weeks of it.

### Non-goals

- **Anything visible.** No mode, pool, ceremony, setting or stats change. A player on this branch sees the game as it was. The one outside change is `/api/health` counting 220 more cards.
- **Changing the matcher.** The one fold kana need that the matcher lacks for written words (を = お) already exists in listening's by-ear tier (§3.2). Phase 0 proves it with a test; phase 1 turns it on for the mode.
- **Small kana and marks as cards.** っ, ゃ, ゅ, ょ, the small ァ row and ー are never typed alone, so they are taught through words (R8, phase 2), not as cards.
- **Obsolete and rare kana.** ゐ, ゑ, ヰ, ヱ, ヴ and the extended katakana no JLPT word uses (§2.4).

## 2. The kana cards (R1)

### 2.1 One table in code, not a built file

The kana are a hand-written table in `src/shared/kana.ts`. The client, the server seed and the voice build all import it. There is no `public/data/kana-*.json` and no build step.

The JLPT files are built because they are derived from two large dictionaries that are not committed (`scripts/build-data.ts` reads `data/raw/`). The kana are 220 rows that a person can read whole and check against a chart. A built file would add a step and a second copy that could drift, and would not make anything safer. The table carries a version, `KANA_LIST_VERSION = 'kana-v1'`, which the seed writes to `cards.list_version` the way the JLPT files' `listVersion` is written.

### 2.2 The card

Each kana is an ordinary `Card`:

| Field | Value | Example (か) | Example (ティ) |
|---|---|---|---|
| `id` | `kana-h-` or `kana-k-` plus the spelling that types it (§2.3) | `kana-h-ka` | `kana-k-thi` |
| `kanji` | `null` | `null` | `null` |
| `kana` | One entry: the kana as written | `['か']` | `['ティ']` |
| `gloss` | The kana's sound in Hepburn, plus how to type it where Hepburn does not (§2.3) | `ka` | `ti (type thi)` |
| `pos` | `'kana'` | | |
| `jlpt` | `null` | | |
| `tier` | Its teaching group, 1-based (§2.4) | `2` | `23` |
| `source` | `'kana'` (new) | | |

`Card.source` and `cardSchema.source` gain `'kana'`. No `sentence` and no `kanjiParts`: the ceremony's example word (R4) is chosen at play time in phase 1, from words the player has met.

### 2.3 Ids, glosses and sounds

**The id's suffix is the spelling that types the kana in this game.** This is Hepburn wherever Hepburn types it (`shi`, `chi`, `tsu`, `fu`, `ja`), and otherwise the spelling the input buffer turns into that kana. That rule keeps ids unique (two kana cannot be typed the same way) and makes them testable: typing an id's suffix must produce its card's kana (§7).

Where Hepburn does not type the kana:

| Kana | Hepburn | Hepburn types | Id suffix | Gloss |
|---|---|---|---|---|
| ぢ / ヂ | ji | じ | `di` | `ji` |
| づ / ヅ | zu | ず | `du` | `zu` |
| を / ヲ | o (or wo) | お for o | `wo` | `wo` |
| ティ | ti | ち | `thi` | `ti (type thi)` |
| ディ | di | ぢ | `dhi` | `di (type dhi)` |
| ウォ | wo | を | `who` | `wo (type who)` |

ぢ, づ and を keep a plain gloss because typing their Hepburn still clears them, by sound (§3.2). Typing the Hepburn for ティ, ディ and ウォ produces a different kana, so their gloss says what to type. **Decided by the owner, 2026-12-12:** `ti (type thi)`, `di (type dhi)` and `wo (type who)`, everywhere the gloss appears, flanks included. A plain `ti` was rejected: `ti` types チ, so a player would have no way to clear ティ until the ceremony explained it in phase 2.

These three are not the other script's version of a basic kana; that is the case only for pairs like ち and チ, which share a spelling (`chi`), a gloss and a clip. ティ, ディ and ウォ are katakana-only sounds for loanwords (パーティー), written with a small kana, and their Hepburn spelling is already taken by ち, ぢ and を.

**A sound** is what a clip says, named by the Hepburn of the sound: `ka`, `ji`, `o`, `ti`. Kana that sound alike share one: ぢ and じ are both `ji`, づ and ず are both `zu`, を and お are both `o`, and か and カ are both `ka`. `kanaSound(card)` in `src/shared/kana.ts` gives it.

### 2.4 The tiers

Tiers follow the gojūon, a row at a time, so a tier is a row and not the JLPT pools' fixed ten. Both scripts use tiers 1 to 21 in the same order; katakana adds 22 to 24.

| Tier | Kana | Count |
|---|---|---|
| 1 | あ い う え お | 5 |
| 2 | か き く け こ | 5 |
| 3 | さ し す せ そ | 5 |
| 4 | た ち つ て と | 5 |
| 5 | な に ぬ ね の | 5 |
| 6 | は ひ ふ へ ほ | 5 |
| 7 | ま み む め も | 5 |
| 8 | や ゆ よ | 3 |
| 9 | ら り る れ ろ | 5 |
| 10 | わ を ん | 3 |
| 11 | が ぎ ぐ げ ご | 5 |
| 12 | ざ じ ず ぜ ぞ | 5 |
| 13 | だ ぢ づ で ど | 5 |
| 14 | ば び ぶ べ ぼ | 5 |
| 15 | ぱ ぴ ぷ ぺ ぽ | 5 |
| 16 | きゃ きゅ きょ しゃ しゅ しょ | 6 |
| 17 | ちゃ ちゅ ちょ にゃ にゅ にょ | 6 |
| 18 | ひゃ ひゅ ひょ みゃ みゅ みょ | 6 |
| 19 | りゃ りゅ りょ ぎゃ ぎゅ ぎょ | 6 |
| 20 | じゃ じゅ じょ びゃ びゅ びょ | 6 |
| 21 | ぴゃ ぴゅ ぴょ | 3 |
| 22 | ファ フィ フェ フォ (katakana only) | 4 |
| 23 | ティ ディ シェ ジェ チェ (katakana only) | 5 |
| 24 | ウィ ウェ ウォ (katakana only) | 3 |

That makes 104 hiragana and 116 katakana: 220 cards.

**Why these extended kana.** The PRD listed ヴ, トゥ and デュ too. In the JLPT data, the extended katakana that appear at all are ファ (3 words), フィ (2), and ティ, フォ, チェ, ジェ, ウェ and ディ (1 each). The set keeps those, completes the rows they belong to (フェ, シェ, ウィ, ウォ), and leaves out the ones no word uses.

**One thing the gate means for small tiers.** The gate passes at solid / size ≥ 0.8 (`planConfig.ts`). For a row of 5, that is 4 solid. For a row of 3 (tiers 8, 10, 21 and 24), 2 of 3 is 0.67, so all three must be solid. That is intended: わ, を and ん are each worth knowing. Amnesty still keeps anyone from being stuck on one of them (PRD R17).

### 2.5 Seeding

`seedCards` (`server/db/connect.ts`) upserts the 220 kana cards after the JLPT cards, with `list_version = 'kana-v1'`. The purge of superseded rows widens from `source = 'jlpt'` to `source IN ('jlpt', 'kana')`, so a later `kana-v2` that drops an id leaves no ghost row in a tier gate's count.

Every reader of the `cards` table was checked for what 220 rows of a new source would do to it:

| Reader | Reads | With kana cards |
|---|---|---|
| `server/plan.ts:218` | `source = 'jlpt'` | Unchanged |
| `server/userVoice.ts:45` | `source = 'jlpt'` | Unchanged |
| `server/daily.ts:40` | `source = 'jlpt'` | Unchanged |
| `server/statsHelpers.ts:69` | `source === 'jlpt'` | Unchanged |
| `server/stats.ts:41` | Every card, keyed by attempts | Unchanged until a kana is played. A kana attempt would then show up in the word list. **Phase 1 must exclude them** (§9). |
| `server/routes/lists.ts:30`, the import index | Every card | **Changes.** A pasted list line `か` would resolve to the kana card, and `statusOf` would call it a JLPT word. The index filters out `source = 'kana'`. |
| `server/app.ts:43`, `/api/health` | `COUNT(*)` | Counts 4,872 instead of 4,652. Nothing checks the number. |
| `src/audio/speech.ts:50`, `voiceUrl` | `source === 'jlpt'` | A kana card would get no clip. It gains a `'kana'` branch (§4.4). |

## 3. Typing (R3)

### 3.1 What the input buffer already does

Every spelling below was run through `InputBuffer` (wanakana in IME mode, plus the game's `tch` rewrite):

| Typed | Becomes | Typed | Becomes |
|---|---|---|---|
| `shi`, `si` | し | `sha`, `sya` | しゃ |
| `chi`, `ti` | ち | `cha`, `tya`, `cya` | ちゃ |
| `tsu`, `tu` | つ | `ja`, `zya`, `jya` | じゃ |
| `fu`, `hu` | ふ | `fa` `fi` `fe` `fo` | ふぁ ふぃ ふぇ ふぉ |
| `ji`, `zi` | じ | `thi` / `dhi` | てぃ / でぃ |
| `di` / `du` | ぢ / づ | `she` `je` `che` | しぇ じぇ ちぇ |
| `wo` | を | `wi` `we` | うぃ うぇ |
| `o` | お | `who` | うぉ |
| `n` then Enter, `nn` | ん | | |

So Hepburn and Kunrei both work with no change. Katakana come out as hiragana, which the matcher already folds (`normalizeReading`). Three kana are reached only through a spelling a learner might not guess (ティ, ディ, ウォ); their glosses say it (§2.3).

### 3.2 Same-sound kana: listening's by-ear tier, unchanged

The matcher's `canonical` already treats ぢ as じ and づ as ず for every mode (`matcher.ts:17`). を and お are folded only by `heardForm`, which `findExactMatches` consults when called with `byEar = true`, and only after an exact match has failed (`matcher.ts:121`).

That ordering is exactly what kana need: with お and を both falling, `o` clears お (exact) and `wo` clears を (exact). With only を falling, `o` clears it by sound. So **kana mode will pass `byEar = true`**, as listening does, and the matcher gains no code. That wiring is phase 1's (the mode does not exist yet). Phase 0 proves it works (§7).

The other folds in `heardForm` (おう as おお, えい as ええ) never apply to a single kana. They would apply to kana-written words in phase 2 (R8), where the spelling is on screen and とうり for とおり arguably should not pass. Phase 2 decides that, and §9 records it.

### 3.3 Two things that follow, both acceptable

- **Same-sound kana falling together.** With じ and ぢ both in the air, `ji` matches both, and the existing homophone rule clears the lower one (`selectTarget`). The other stays and takes the next `ji`. Either answer is right, so it is not a bug.
- **A kana locks on only when it is complete.** The prefix highlight compares kana, and `k` is not yet a kana, so か lights only at `ka`. For words this was invisible; for one-mora targets it means the highlight and the kill nearly coincide, and `msToFirstKey` (time to the first lock-on key) is close to the whole clear. That is why R17 reads time on the word (§5) and not `msToFirstKey`.

## 4. Clips (R5)

### 4.1 One clip per sound

Hiragana has 104 kana. Taking out を, ぢ and づ, which share a sound with お, じ and ず, leaves 101 sounds. Katakana adds the 12 extended sounds. That makes **113 clips**, as `public/voice/kana-<sound>.opus` (`kana-ka.opus`, `kana-ji.opus`, `kana-ti.opus`). A kana card finds its clip through `kanaSound` (§2.3), so か and カ play the same file.

The JLPT clips average 2.7 KB. One mora is shorter, so 113 clips should come to about 0.2 MB.

### 4.2 Made like the word clips

`scripts/build-voice.ts` gains the kana: same engine (VOICEVOX 0.26.2), same voice (玄野武宏, ノーマル), same shaping, loudness and Opus settings. The text sent for each sound is its katakana (カ, ジ, ティ), and the existing `saidAs` check must pass, so the build fails if the engine says a sound other than the one asked for. `soundsOf` already folds ヲ to オ, ヂ to ジ and ヅ to ズ.

- **A normal `npm run build:voice` makes kana clips as well as word clips.** A kana-only run is `npm run build:voice -- --kana`, and `--only kana-ka,kana-n` works as it does for card ids.
- **The prune step must know them.** A whole build deletes every `.opus` in `public/voice` that is not a known card id (`build-voice.ts`, "A clip whose card is gone goes too"). Kana clip names join that known set. Without this, the next word build would silently delete all 113 kana clips.
- **The manifest gets a `kana` section** beside `cards`, in the same shape, and its totals count both.

### 4.3 The risk: one mora alone

Every committed clip is a word. A single mora said alone may come out clipped, swallowed or oddly pitched: ん, the vowels, and any sound that starts with a stop (k, t, p). Shaping keeps 20 ms before the sound and levels its loudest 200 ms, and a single mora may be shorter than that window.

So before the full build, **a sample was made outside the repo and listened to**.

**Result (2026-12-12): the owner listened and they sound fine. Shaping stays as it is for kana; nothing in `SHAPE` changes.**

The sample was made before `build-voice.ts` knew about kana, so the `--only kana-…` form above did not exist yet. A throwaway script ran the same steps instead: the same engine (the Dec 6 image, digest `sha256:5bab72a7…`, version 0.26.2), 玄野武宏 (ノーマル) looked up by name, `LEAD_S`, `TRAIL_S`, `SHAPE`, `shapeClip` and the same `opusenc` settings. Each sound was sent as its katakana, and all six passed `saidAs`. It was played beside a committed word clip, あの (`jm-1000420.opus`).

| Sound | Sent as | Length | Loudest 200 ms RMS (target 0.16) | Peak |
|---|---|---|---|---|
| a | ア | 251 ms | 0.117 | 0.75 |
| ka | カ | 331 ms | 0.140 | 0.75 |
| n | ン | 213 ms | 0.097 | 0.68 |
| pa | パ | 328 ms | 0.147 | 0.75 |
| kya | キャ | 348 ms | 0.136 | 0.75 |
| ti | ティ | 305 ms | 0.143 | 0.75 |

By the meter, a single mora is 1 to 4 dB under a word: the 200 ms levelling window is longer than the sound, so the silence around it is averaged in. ン, the shortest, is the furthest under. Next to あの the difference was not heard, so it is left alone. If it is heard in play later, the first thing to try is a shorter `loudnessMs` for kana clips only. Kana clips are about 0.21 to 0.35 s, against 0.41 s for あの; none sounded cut off.

Once the script change in §4.2 lands, the same check is:

```bash
npm run build:voice -- --only kana-a,kana-ka,kana-n,kana-pa,kana-kya,kana-ti --out /tmp/kana-sample
```

### 4.4 Finding the clip

`voiceUrl` (`src/audio/speech.ts:49`) gains a branch: a card with `source === 'kana'` plays `/voice/kana-<sound>.opus`. Nothing plays a kana card until phase 1, but the mapping lands with the clips so it has one home and one test.

## 5. Time on the word (migration 0008)

### 5.1 What it is

The time from the later of the word's spawn and the moment the player was last done with another word (a kill, or a word landing), to this word's kill. `src/slowestClears.ts` defines it and explains why: `msToKill` runs from the spawn, so it blames a word known at once for the wait behind the two cleared before it. A wrong answer does not reset the clock, because it is most often an attempt at the word cleared next.

Today the measure is computed in `App`, through the slowest-clears reducer, for the results screen, and then thrown away.

### 5.2 The engine owns it

The one place that knows every kill and landing in order is the engine. `GameEngine` keeps `freeAtMs`, the engine-clock time the player was last done with a word: 0 at the start of a run, set at each kill and each landing. `wordKilled` gains `msOnWord: number`, which is `killedAt - max(spawnedAt, freeAtMs)` and never below 0.

**As built, one rule kept by two clocks.** This spec first had `updateSlowestClears` read `event.msOnWord` and drop its own `freeAtMs`. That would have moved the reducer's carefully cased tests (a landing, a wrong answer, three words in turn) onto the engine for no gain to a player. Instead, the rule itself lives in one function, `timeOnWord` (`src/engine/timeOnWord.ts`), with the reasoning for what restarts the clock. The engine and the reducer both call it. A test (`src/engine/__tests__/timeOnWord.test.ts`) runs a real engine through a long run with kills, landings and wrong answers, feeds the same events to the reducer, and holds the two to the same number on every clear. One definition, one guard against drift, and the reducer's tests unchanged. In kanji mode the measure is the same, per kanji.

This is a measurement, not a rule. Nothing the engine decides reads it.

### 5.3 Recorded with every attempt

- `attempts` gains `ms_on_word integer` (nullable), by `npm run db:generate` as `drizzle/0008_*.sql`.
- `attemptSchema` (`src/shared/api.ts`) gains `msOnWord: z.number().int().nonnegative().nullable().optional()`. It is **optional**, not just nullable, because the outbox (`src/data/outbox.ts`) may hold attempts queued in localStorage by an older build, and they must still replay. A missing value is stored as null.
- The recorder writes it for kills, rounded like `msToKill`, and null for misses.
- The runs route writes it.
- Older rows stay null. R17 reads the last three kills of a kana, and every kana kill is newer than this column, so no backfill is needed.

It is recorded in every mode, not only kana: Patterns and slowest clears can use it later, and it costs one integer per attempt.

## 6. Effects matrix

Nothing in this phase draws, moves or sounds during play. The clips are made but not yet played.

## 7. Testing

**Unit tests**
- `src/data/__tests__/kanaTable.test.ts` (as built: under `src/data`, because the server's TypeScript project covers `src/shared` and the test needs the input buffer and matcher):
  - Every card passes `cardSchema`.
  - Ids are unique and match `/^kana-[hk]-[a-z]+$/`.
  - There are 104 hiragana and 116 katakana, and tiers run 1 to 21 and 1 to 24 with no gaps.
  - The two scripts have the same kana in the same tiers for 1 to 21.
  - There are 113 distinct sounds.
  - **Typing each id's suffix into `InputBuffer` and committing produces the card's kana,** after `normalizeReading`.
- `src/engine/__tests__/matcher.kana.test.ts`: for every kana card, each accepted spelling clears it through `findExactMatches(buffer, [word], true)`:
  - its id suffix
  - its Kunrei spelling where that differs (`si`, `ti`, `tu`, `hu`, `zi`, `sya`, `tya`, `zya`…)
  - by sound: `ji` for ぢ, `zu` for づ, `o` for を

  Also, with お and を both airborne, `o` clears お and `wo` clears を. ず and づ are different (corrected as built): `canonical` already folds づ into ず for every mode, so `zu` and `du` each match both, and the lower one clears (§3.3). No spelling of a kana clears a kana of a different sound.
- `server/__tests__/foundation.test.ts` (or a new seed test): connect seeds 220 kana cards with `source = 'kana'`. A `kana-v0` row is purged on the next connect. JLPT and custom rows are untouched.
- `server/__tests__/listImport.test.ts`: a pasted line `か` does not resolve to `kana-h-ka`.
- `src/audio/__tests__/speech.test.ts`: `voiceUrl` of `kana-h-ka` and of `kana-k-ka` is `/voice/kana-ka.opus`, and of `kana-h-di` is `/voice/kana-ji.opus`.
- Engine: `msOnWord` with one word, with two words cleared in order (the second is timed from the first's kill), after a landing, and after a wrong answer (no reset).
- `src/__tests__/slowestClears.test.ts`: its existing cases pass unchanged, now fed by `msOnWord`.
- Recorder and outbox: a queued attempt without `msOnWord` still validates and replays. A kill row carries it; a miss row has null.

**Whole suite**
- `npm run check` passes.
- All end-to-end flows pass (`npm run e2e`). Attempt recording changed, so every flow that records attempts is a regression check.
- A build of the voice (`npm run build:voice`) is run twice. The second run changes no bytes, and no kana clip is pruned.

**By ear**
- The §4.3 sample: done 2026-12-12, sounds fine. After the full build, a spot check of ん and the vowels, the shortest clips.

## 8. What this amends

- **PRD R1:** the data is a table in `src/shared/kana.ts`, not `public/data/kana.json` (§2.1). The extended katakana are the 12 the data supports, not the PRD's longer list (§2.4).
- **PRD R5:** 113 clips (§4.1), not "about 110".
- **PRD R17:** the time-on-the-word column lands in phase 0, not phase 1, and the engine computes it rather than the client reducer (§5.2). R17's rule itself is unchanged.
- **`src/slowestClears.ts`:** keeps its own clock, but the rule it applies is now `timeOnWord`, shared with the engine and held to it by a test (§5.2).

## 9. Handed to phase 1

- `GameMode` gains `'kana'`, and every route that validates it learns it (runs, best, owed; daily refuses it; stats filters it).
- The engine passes `byEar = true` for kana mode (§3.2).
- The Hiragana and Katakana pools: `PoolId`, the loader (from `src/shared/kana.ts`, no fetch) and the planner (`POOL_LEVELS` only knows JLPT levels; a kana pool's tiers are its own).
- Kana attempts are kept out of the word list, words learned, the JLPT gate and the level estimate. `isKnowledgeEvidence` and `server/stats.ts:41` are where that happens (§2.5).
- R17's speed bar reads `ms_on_word`.
- For phase 2 (R8): whether kana-written words are matched by ear, with listening's long-vowel folds, or by spelling (§3.2).

## 10. Before building

1. ~~**Listen to the sample** (§4.3).~~ **Done 2026-12-12:** the owner listened to six sounds beside a word clip, and they sound fine. Shaping is unchanged.
2. ~~**Confirm the extended katakana glosses** (§2.3).~~ **Decided 2026-12-12:** `ti (type thi)`, `di (type dhi)`, `wo (type who)`. Plain `ti` was rejected because `ti` types チ.
