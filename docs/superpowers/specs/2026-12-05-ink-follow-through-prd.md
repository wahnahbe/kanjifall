# Ink Follow-Through — Product Requirements

**Date:** 2026-12-05
**Status:** Done. Every requirement has landed and every question is decided; the last, Q4, is recorded on `ink-q4-lapse-ink`. Phase 0 (R1 to R4) landed in wahnahbe/kanjifall#13. Phase 1 (R7 to R10, R22) landed in wahnahbe/kanjifall#14; its design is `2026-12-05-ink-kill-design.md`. Phase 2 (R11, R12, R21) landed in wahnahbe/kanjifall#15; its design is `2026-12-05-ink-miss-design.md`. Phase 3 (R13) landed in wahnahbe/kanjifall#16; its design is `2026-12-05-ink-sound-design.md`. Phase 4 (R14 to R17) landed in wahnahbe/kanjifall#17; its design is `2026-12-05-ink-moments-design.md`. Phase 5's R18 landed in wahnahbe/kanjifall#18; its design is `2026-12-05-ink-learning-design.md`. R19 landed in wahnahbe/kanjifall#19; its design is `2026-12-05-ink-patterns-design.md`. R20 landed in wahnahbe/kanjifall#20; its design is `2026-12-05-ink-voice-design.md`. R5 landed in wahnahbe/kanjifall#21. R6 landed in wahnahbe/kanjifall#22: the owner chose to reset the study database and keep the old one. R23 landed in wahnahbe/kanjifall#23: the fluid caches are in the trash and the eight branches are deleted. Q1 to Q11 are decided (§9.1); the owner confirmed Q4 as built, dead ink
**Branch:** One per phase: `ink-follow-through` (phase 0, merged), `ink-phase-1-kill` (phase 1, merged), `ink-phase-2-miss` (phase 2, merged), `ink-phase-3-sound` (phase 3, merged), `ink-phase-4-moments` (phase 4, merged), `ink-phase-5-learning` (phase 5, R18, merged), `ink-phase-5-analytics` (phase 5, R19, merged), `ink-phase-5-voice` (phase 5, R20, merged), `ink-r5-screenshots` (R5, merged), `ink-r6-study-db` (R6, merged), `ink-r23-housekeeping` (R23, merged), `ink-q4-lapse-ink` (Q4)
**Scope:** Everything the brushed-ink flipbooks left unfinished, in 23 requirements: conformance gaps in what shipped, a second pass on the kill and the miss, sound for the new moments, the larger moments still drawn in dots, and the learning data the game records and never shows.
**Builds on:** `2026-08-15-visual-identity-design.md` (tokens, colour order, legibility), `2026-10-07-visual-identity-second-pass-design.md` (motion grammar §4.1, effects contract §6, flicker rule §7.7, deferred list §11), `2026-08-08-juice-pass-design.md` (SFX, settings), `2026-10-24-the-lapse-design.md` (lesson, lapse, comeback, deferred list §12), and the ink flipbooks merged in wahnahbe/kanjifall#11 and wahnahbe/kanjifall#12.

This is a requirements document, not a design. Each phase in §10 gets its own design spec and plan in `docs/superpowers/`, the way every earlier feature did.

## 1. Problem

The kill slash, the floor impact and the ceremony ensō are now brushed ink that glitches apart, drawn in Blender. They landed in two quick pull requests, and reading the specs afterwards shows three kinds of debt.

- **What shipped breaks rules the game set for itself.** The ink still glitches at `effects: 'reduced'`, the default for anyone with reduced motion set. The end-to-end tests have not run against it. The 60fps gate was not re-measured. The specs still say "everything is procedural" and cap decoration at three flashes per event, and neither is true any more.
- **The ink stops at three moments.** A kill stacks the new slash on top of the old one. A relit kill, a lapse and a wrong answer look like their plainer neighbours or like nothing. The slash, the splash and the wave beat are silent. Wave clear, the tier banner and game over are still dots or nothing at all.
- **The game records more than it shows.** `attempts.comeback` is written and never read. Five analytics views were captured "for later" in the first spec and never drawn.

The cost of leaving it: a reduced-motion player gets motion they opted out of, a regression could be sitting in a flow nobody re-ran, and the game's most frequent moment risks reading as noise, which the second-pass spec named as its own risk with three layers, not five.

## 2. Goals

1. **The ink obeys the effects contract at every level.** Nothing glitches or flickers at `reduced`; nothing decorative draws at `off`.
2. **What shipped is verified to the repo's own bar:** unit tests, all three end-to-end flows, and 60fps in a late wave at `full`.
3. **Every moment of play is told apart by shape, not only by label:** kill, combo step, relit kill, lesson, lapse, wrong answer.
4. **Each new moment has a sound,** with no audio files added.
5. **The specs describe the game that exists.**
6. **A lapse and a comeback are visible after the run,** not only during it.

## 3. Non-goals

- **Engine rule changes.** Scoring, lives, wave pacing, the planner and the comeback queue stay as they are. Pixi, the HUD and audio remain passive consumers of engine events. R21 is the one place a design may argue otherwise, and it must say so.
- **New colours or fonts.** Colour comes only from the tokens, in the existing order. Ink is `--color-ink`, light is `--color-system`, danger is `--color-danger`.
- **Recorded audio.** The juice pass ruled out audio assets. R13 stays synthesized. R20 is the only requirement that may reopen this, and it is P2. **Amended 2026-12-06 (phase 5).** R20 reopened it, for the spoken words alone: 4,652 clips made ahead of time by a speech engine and committed (`2026-12-05-ink-voice-design.md`). Every effect is still synthesized as it plays.
- **A scheduler.** No due dates or intervals. R18 and R19 display history; they do not change what falls.
- **Responsive or mobile layout.** Out of scope, as before.
- **Reopening rejected ideas.** See §4.3.

## 4. Constraints carried forward

### 4.1 Rules every requirement inherits

- **State renders at every effects level. Only decoration scales.** A requirement must say which of its parts is which.
- **Words stay the brightest thing on screen.** Ink alphas stay below 1; nothing behind the words lifts the ground by more than about 8% luminance.
- **Ink is the body, neon is the light.** A new moment must be describable as forms moving like ink and light moving like neon.
- **Never signal with colour alone,** and never with sound alone.
- **Vermillion is lines, pips and underlines,** never small text, and never on a returning (dark) word in flight.
- **Yellow is accent only,** never a surface.
- **No letterforms in the depth layer** that could be mistaken for a live card.
- **A kill is never deferred.** Effects play at the moment of the event, in step with the HUD.
- **A missing asset costs the effect, never the moment.** Ink that has not loaded is skipped silently, as today.

### 4.2 Facts about the ink pipeline

- Clips are authored in `scripts/blender/ink_brush.py`, rendered and packed by `ink_flipbooks.py` into `public/fx/ink/` as a WebP sheet plus Pixi spritesheet JSON.
- The glitch tears along **horizontal** bands. A sprite may be mirrored or half-turned; any other rotation makes the bands lie.
- The neon fringe is a second copy in `--color-system`, additive, offset sideways and one frame ahead.
- Current weight: slash 299 KB, floor 254 KB, ensō 672 KB. The slash glitches from its third frame, so a calm version cannot be cut from the existing sheet.

### 4.3 Already rejected, not to be reopened

| Idea | Rejected in | Why |
|---|---|---|
| Ink wipe between screens | Second pass §2 | The bleed crossfade was chosen from comps |
| Wave header drawn by a moving pen | Second pass §2 | Same |
| Ghost kanji rain behind the words | Second pass §2 | Letterforms behind live words are semantic noise |
| A per-word kill tally on screen | Lapse §1 | Clutter |
| Red or ember glow on returning words | Lapse §1 | Confusable with a word near the floor |
| Different life cost for lessons and lapses | Lapse §1 | Every word was taught first |
| Lingering ink stains on the backdrop | This document | Conflicts with the brightness ceiling |
| A boss word | This document | Needs an engine rule; long words already touch at small sizes |

## 5. Who this is for

- **The learner:** the owner, studying JLPT vocabulary, playing with a keyboard on a desktop browser, usually at `full`.
- **The reduced-motion player:** anyone whose system asks for reduced motion and so starts at `reduced`, or who picked `reduced` or `off` for clarity.
- **The muted player:** anyone playing with sound off.
- **The builder:** whoever implements the next phase, human or agent, working from the specs.

## 6. User stories

**The learner**
- As a learner, I want each kill to look a little different so that forty kills in a row do not read as one stamp.
- As a learner, I want a combo milestone to hit harder than an ordinary kill so that the streak feels like it is building.
- As a learner, I want relighting a word I dropped to look like its own event so that the comeback pays off.
- As a learner, I want dropping a word I owned to look different on the floor from dropping a new one so that I know in half a second which it was.
- As a learner, I want to see that an answer was wrong so that I am not left wondering whether the key registered.
- As a learner, I want the slash and the splash to sound like what they look like.
- As a learner, I want the end of a run, a cleared wave and a cleared tier to feel like the ink I have been playing in.
- As a learner, I want the results to tell me which words I forgot, as opposed to never knew, so that I know what to worry about.

**The reduced-motion player**
- As a reduced-motion player, I want the ink to arrive and fade without tearing so that the game respects the setting I chose.
- As a player at `off`, I want every piece of game state to still be there so that turning decoration off costs me nothing I need.

**The muted player**
- As a muted player, I want every event that has a sound to also have something to see.

**The builder**
- As a builder, I want the specs to match the code so that I am not designing against rules the game already broke.
- As a builder, I want the end-to-end suite to run on this machine so that I can trust a green check.

## 7. Requirements

Numbered R1 to R23, matching the list this document came from. Priority: **P0** blocks calling the ink finished; **P1** is the body of the work; **P2** is designed for, not built now.

### A. Gaps in what shipped

#### R1 · The ink is calm at `reduced` — P0

The three ink clips glitch at `reduced`; today that level only halves their opacity (`src/design/visualParams.ts`). The second-pass spec's rule is that every flicker is gone at `reduced`.

- [ ] At `reduced`, the ink is present, not absent (decided, Q1): each clip shows the stroke being drawn and then fading, with no band displacement, no pixel snap and no neon fringe.
- [ ] The calm version is authored by the same Blender script (glitch and snap at zero), not approximated by skipping frames.
- [ ] `visualParams` carries the distinction as a named field, and the per-level table test covers it.
- [ ] At `off`, no ink draws, as today. At `full`, nothing changes.
- [ ] The ceremony ensō follows the same rule in the DOM canvas.
- [ ] Added asset weight is stated in the design and stays under the budget in §8.

#### R2 · The end-to-end suite runs here, and ran — P0

Playwright's browser is not installed on this machine, so the three keystone flows have not run against the ink.

- [ ] `npm run e2e` passes 3 of 3 on this machine, or the same suite passes against a system browser through a temporary config, as the second-pass QA did.
- [ ] Browser verification uses the `kanjifall-e2e` preview (port 5183, `data/e2e.db`), never the dev server, which writes to the study database. The second-pass checklist already states this rule; the ink work did not follow it.
- [ ] Installing a browser is a download and needs the owner's go-ahead.

#### R3 · The frame-rate gate is re-measured — P0

Each kill now adds two sprites, each miss two more.

- [ ] At `full`, wave 10 or later, with kills landing back to back: 95% of frames at or under 16.7 ms, measured the way the second-pass QA measured it.
- [ ] The worst case is forced, not waited for: six kills and two misses played on the stage in one frame, repeated, under the same gate. **Amended 2026-12-05.** This line first asked for six words airborne at wave 10 or later; at those waves a word falls faster than six spawn intervals, so play never has more than three.
- [ ] The result is recorded in a QA checklist under `docs/qa/`.
- [ ] If it fails, the fallbacks are tried in this order: drop the fringe copy, cap concurrent ink sprites, then R9.

#### R4 · The specs match the ink — P0

- [ ] A design spec exists for the ink flipbooks: what each clip is, how it is authored, its place in the effects table, its alphas and why.
- [ ] The second-pass spec's non-goal "everything is procedural except fonts" is amended.
- [ ] The second-pass spec's flash rule (§4.1, §7.7) is amended (decided, Q2): it says how a glitching form differs from a brightness flicker and allows the glitch at `full` only. `reduced` and `off` stay strict. The clips are not toned down.
- [ ] The effects table (§6) gains rows for the slash ink, the floor ink and the ensō.

#### R5 · README screenshots are current — P1

- [ ] `docs/screenshots/gameplay.png` and `ceremony.png` show the ink. Taken last, after the visual requirements land. **Amended 2026-12-06 (R5).** Both retaken from the running game at `full`, after R20, the last requirement that draws or sounds anything. Gameplay is a kill on a combo step, 190 ms in: the cross-cut, with a word locked and two more falling. The ceremony is its first word inside the ensō while the ring is whole. `title.png` is not used by the README and nothing it shows has changed, so it stays. How each was taken is in `docs/qa/2026-12-05-ink-follow-through-r5-screenshots-checklist.md`.

#### R6 · The local study database starts clean — P1

`data/kotoba.db` on this machine was created on 2026-12-05 and holds only test plays made while building the ink.

- [ ] The owner decides whether to keep or reset it (Q11). The app never deletes this file itself, and neither does a builder without that answer. **Amended 2026-12-06 (R6).** Reset, with the old one kept (the owner's, 2026-12-06). Nothing was deleted: `data/kotoba.db` and its `-wal` and `-shm` files were moved to `data/backup-2026-12-06/`, which is gitignored, and a new database was made by the server's own `connect()`. It has no runs. The old one held 12 runs, all from one hour of 2026-12-05, 35 attempts on 8 words and the default profile. An earlier design note says one run was played by hand that day, so "only test plays" above may be one run short of true; that is why it was kept. Moving the three files back restores it. See `docs/qa/2026-12-05-ink-follow-through-r6-study-database-checklist.md`.

### B. The kill

#### R7 · Slash variants — P0

- [ ] At least four distinct slash strokes exist, from different seeds of the same clip. **Amended 2026-12-05.** Each also has its own hand (angle, length, bow, pressure, ink load): seeds alone gave four streak patterns on one silhouette.
- [ ] A kill never plays the same variant twice in a row.
- [ ] The choice uses presentation randomness only; the engine's seeded determinism is untouched.
- [ ] The existing mirror and half-turn still apply on top.

#### R8 · Combo escalation — P0

Combo today only widens the same stroke, capped at four tiers.

- [ ] On every fifth combo step, where the `×N!` flash already fires, the kill is a cross-cut: two strokes.
- [ ] The second stroke is an honest transform of a real clip (mirror or half-turn), or a clip authored for it.
- [ ] The cross-cut stays inside the word's lane neighbourhood and never covers another live word's glyph at full alpha.
- [ ] At `reduced` the cross-cut uses the calm clips from R1. At `off` nothing draws.

#### R9 · Retire the hairline slash — P0

A kill now plays a flare, the ink slash, its fringe, the old brush-stroke slash and droplets.

- [ ] The old brush-stroke slash is removed at every level, with its texture, constants and tests (decided, Q3). At `reduced` the kill is R1's calm stroke.
- [ ] The flare and the droplets stay; droplet count remains the tuning knob.
- [ ] A burst of four kills frozen mid-effect reads as four separate clusters, judged from a capture as the second-pass QA did.

#### R10 · A relit kill has its own stroke — P1

- [ ] Clearing a dark word plays a stroke that is distinguishable from an ordinary kill in a side-by-side capture, by shape or direction and not by colour alone.
- [ ] It plays at the moment of the kill; nothing is deferred.
- [ ] The existing glyph relight, the `relit` flash and the `×N!` precedence rule are unchanged.

### C. The miss and the wrong answer

#### R11 · A lapse does not look like a lesson on the floor — P1

All three kinds of miss get the same red burst today.

- [ ] A lesson (a plain word dropped) is unchanged.
- [ ] A lapse (a lit word dropped) and a second drop (a dark word dropped) get floor ink that reads as a light going out, not a splash. Colour depends on Q4. **Amended 2026-12-06 (Q4).** Dead ink, `--color-ink-faint`, as built. The owner confirmed it from a capture of both colours beside a lesson.
- [ ] The reveal text, the pip and the voice are state and are untouched.

#### R12 · A wrong answer can be seen — P1

A wrong submit resets the combo, clears the buffer and plays a sound. With sound off there is nothing to see.

- [ ] **State, at every effects level:** the buffer's frame shows the rejection for one short step. The ceremony's buffer already marks a rejected reading; the in-game cue is a line, not coloured text.
- [ ] **Decoration, at `full`:** a short scratched ink strike at the buffer. **Amended 2026-12-05 (phase 2).** At `reduced` the strike is its calm stroke at half alpha, not absent: R1 and Q1 settled that every ink is calm at `reduced`. At `off` there is none. See `2026-12-05-ink-miss-design.md` §4.
- [ ] Neither moves the buffer (unlike the ceremony's shake) or delays the next keystroke.
- [ ] The cue is quieter than a miss: a wrong answer costs a combo, not a life.

### D. Sound

#### R13 · The slash, the splash and the wave beat have sounds — P1

Deferred in second-pass §11. The player has oscillator voices only.

- [ ] The player gains a noise source, with the same guarantees as the oscillators: lazy context, silent no-op when audio is missing, mute short-circuits before any node is built.
- [ ] Kill: a brush swish with a short digital tear under the existing pitch blip. The semitone-per-combo ramp is feedback and stays audible.
- [ ] Miss: a low impact under the existing thunk. The lapse's Power-down voice is unchanged.
- [ ] Wave beat: one voice for the light rising, distinct from the wave-clear arpeggio. **Amended 2026-12-05 (phase 3).** At effects `off` there is no wave beat, so no voice for it either: a sound with no picture is the reverse this requirement rules out.
- [ ] Wrong answer (R12), cross-cut (R8) and relit stroke (R10) reuse or extend existing voices; no moment is left with a visual and no sound, or the reverse.
- [ ] No audio files. Each voice is at most about 700 ms.

### E. Bigger moments

#### R14 · The tier celebration is ink — P1

Deferred in second-pass §11. The banner and confetti are the juice pass's CSS dots.

- [ ] When a tier clears, the results screen marks it with a brushed mark, in a DOM canvas like the ensō, since no Pixi stage is mounted there.
- [ ] The fanfare still plays exactly once.
- [ ] `reduced`: the calm version, no confetti. `off`: the plain line, as today. **Amended 2026-12-06 (phase 4).** The mark is an ink seal (Q7). There is no confetti at any level now, and the line itself is the plain line at every level: the seal is the celebration. See `2026-12-05-ink-moments-design.md` §3.2.

#### R15 · Wave clear is ink — P1

- [ ] The confetti sweep is replaced or joined by a brushed mark across the top of the playfield, clear of the lanes before the next wave's first word. **Amended 2026-12-06 (phase 4).** Replaced, not joined: the confetti is deleted. **Amended 2026-12-06 (the wash).** At the owner's request the mark is no longer a stroke across the top: it is a wash down the whole field (`2026-12-05-ink-moments-design.md` §3.3). It is still clear of the lanes 900 ms before the next wave's first word.
- [ ] It does not lengthen the pause between waves.

#### R16 · Game over is a moment — P1

The results overlay simply appears.

- [ ] When the last life goes, the playfield gets one ink beat before the results arrive.
- [ ] The beat's length is set by Q8. Whatever it is, a key pressed during it is not lost, and Play again is reachable the moment the results appear. **Amended 2026-12-06 (phase 4).** 1200 ms. A key or a click ends the beat early, but not before 260 ms, so that a key aimed at the last word does not skip a beat nobody has seen yet; the floor is the design's and the owner's to overrule (`2026-12-05-ink-moments-design.md` §5.2). At `off` there is no ink, so no beat: the results arrive at once.
- [ ] A cleared revenge run gets a different beat from a lost run.

#### R17 · A perfect wave earns an ensō — P1

- [ ] A wave with no misses closes with an ensō at the wave header. **Amended 2026-12-06 (phase 4).** Beside the header, not around it: the header is 16 px from the top of the screen. The word `perfect` is shown with it, as text, at every level; the ensō is the decoration.
- [ ] "Perfect" is derived from the events the HUD already receives; no engine change.
- [ ] Whether wrong answers disqualify a wave, and whether wave 1 counts, are set by Q10.

### F. Learning and stats

#### R18 · Lapses and comebacks are shown — P1

Deferred in lapse §12. `attempts.comeback` is recorded and never read.

- [ ] The results screen's missed list marks a word that was a lapse, in words, not colour alone. **Amended 2026-12-06 (phase 5).** The word is `forgot`, in dead ink; a row without it is a lesson. It stays on the row until the word is cleared.
- [ ] The stats screen shows how many comebacks were relit and how many were dropped again. **Amended 2026-12-06 (phase 5).** It also shows how many words were forgotten and how often, and lists them, the ones not cleared since first. For that the lapse is now recorded: `attempts.lapse`, one additive column, where this requirement assumed `comeback` was enough. See `2026-12-05-ink-learning-design.md` §3.
- [ ] The learned gate and the review weights are unchanged.

#### R19 · The captured analytics are drawn — P2

The first spec (§5.4) recorded raw signals for views it did not build.

**Amended 2026-12-06 (phase 5).** The five views are a second tab on the stats screen, *Patterns*, beside *Progress* (everything the screen had). Each counts the last 90 days and says so. A bucket with fewer than 5 attempts shows its count and no rate. See `2026-12-05-ink-patterns-design.md`.

- [ ] Per-kanji weakness. **Amended 2026-12-06 (phase 5).** From reading-mode attempts only (in recall the kanji is never on screen), ranked by miss rate, with the words each kanji was missed in.
- [ ] Retention by gap since last seen. **Amended 2026-12-06 (phase 5).** Last seen in either direction; six gaps from under 10 minutes to over 7 days.
- [ ] Wrong answers split into typo, confusion with another word in the pool (already recorded as `matchedOtherCardId`), and other. **Amended 2026-12-06 (phase 5).** A typo is an answer one character from a reading of a word that was falling. A confusion is checked first.
- [ ] Accuracy by minute into a session. **Amended 2026-12-06 (phase 5).** A session is play with no pause longer than 10 minutes, across runs; in 5-minute steps up to "30 min on".
- [ ] Accuracy by time of day. **Amended 2026-12-06 (phase 5).** Local time, in eight 3-hour blocks.
- [ ] Each chart labels its series directly and uses the colour order: coverage cyan, mastery ink, deficits vermillion. **Amended 2026-12-06 (phase 5).** Every view is rows of bars with each row's label and figure written on the row and each bar's column named above it, so there is no legend. Attempts are cyan, the share cleared is ink, misses and wrong answers are vermillion bars.

#### R20 · The word can be heard — P2

Audio pronunciation was "considered, not chosen" for the ceremony; a listening mode is listed as a possible future mode.

- [ ] A design decides the source first (Q9). Nothing is built until it does. **Amended 2026-12-06 (phase 5).** Decided by the owner before anything was built: clips made ahead of time with Open JTalk, one per JLPT card, in `public/voice/` (11.3 MB). The owner heard a sample of twelve words before all 4,652 were made. A word is said when the ceremony shows it, when it is cleared and when it lands; never while it falls, and one voice at a time. A word a player has imported that the JLPT data does not have is not said. *Speak words* in the settings turns it off. See `2026-12-05-ink-voice-design.md`. **Amended 2026-12-06 (the second voice).** After playing, the owner found that voice too robotic and too abruptly cut. It was replaced by a neural one the owner chose by ear from seven: VOICEVOX, the voice 玄野武宏, with the credit its terms ask for (`2026-12-05-ink-voice-design.md` §11). Still clips made ahead of time, one per card, played at the same three moments.
- [ ] Whatever is chosen works offline and sends nothing off the machine. **Amended 2026-12-06 (phase 5).** The clips are served by the game's own server like its fonts, and nothing in the browser synthesizes speech. A clip that is missing or will not decode is silence, and play goes on.

### G. Small fixes and housekeeping

#### R21 · Centre-lane words do not spawn under the wave header — P1

Second-pass QA finding F7, still open.

- [ ] A word in the centre lane is never drawn over `第N波` during its first second.
- [ ] Solved in presentation if possible (the header ducks or dims). A change to spawn position is an engine change and must be argued in the design.

#### R22 · No renderer path branches on `effects` directly — P1

Second-pass QA finding F8, still open: the `×N!` flash in `PixiStage.playKill` and the particle counts in `Particles`.

- [ ] Both read from `visualParams`. The per-level table test covers them.
- [ ] Behaviour at each level is unchanged.

#### R23 · Housekeeping — P1

- [ ] `.cache/ink/` holds about 1.3 GB of fluid-simulation caches from the abandoned first approach. They are gitignored and nothing reads them. **Amended 2026-12-06 (R23).** Not all of it was that. 1,310 MB in eight places was fluid caches (`bloom-*`, `splat-*`, `floor-mid`, and `floor-final/cache`). The other 15 MB is the per-cell renders of the clips in use, which `scripts/blender/ink_flipbooks.py` writes there. The owner chose to move the fluid caches to the system trash and keep the renders (2026-12-06). The space comes back when the trash is emptied, which is the owner's to do.
- [ ] Eight merged branches remain on GitHub. **Amended 2026-12-06 (R23).** All eight deleted on the owner's word (2026-12-06). Seven were entirely in `main`. The eighth, `worktree-visual-identity-second-pass`, had one commit that is not: a merge commit whose parents are both in `main` and whose tree is exactly their clean merge, so nothing was lost with it. Their last commits are listed in `docs/qa/2026-12-05-ink-follow-through-r23-housekeeping-checklist.md`.
- [ ] Both are deletions and need the owner's go-ahead (Q11). **Amended 2026-12-06 (R23).** Each was put to the owner with what was found and a recommendation, and both recommendations were taken.

## 8. Success measures

This is a local, single-player game with no telemetry, so the measures are gates and judgements, not adoption curves.

**Gates, checked when each phase lands**
- `npm run check` passes; `npm run e2e` passes 3 of 3.
- 95% of frames at or under 16.7 ms in the R3 scenario.
- The effects matrix in the phase's QA checklist passes at `full`, `reduced` and `off`, with `crt` on and off, plus a `prefers-reduced-motion` first run.
- Ink assets under `public/fx/ink/` total no more than **4 MB**, from 1.2 MB today.
- No hex literal outside the tokens; the token parity test passes.

**Judgements, made by the owner from captures**
- A lapse and a lesson are told apart from the floor ink alone.
- A relit kill is told apart from a kill with the `relit` label covered.
- Four kills in a burst read as four.
- With sound off, a wrong answer is noticed.

**Over time**
- The stats screen answers "which words did I forget?" without opening the database.

## 9. Open questions

### 9.1 Decided

| # | Question | Decision | Decided | Settles |
|---|---|---|---|---|
| Q1 | At `reduced`, is the ink a calm stroke that fades, or absent? | **A calm stroke that fades.** | Owner, 2026-12-05 | R1 |
| Q2 | Amend the flash rule to allow the glitch at `full`, or tone the glitch down to fit it? | **Amend the rule; keep `reduced` strict.** | Owner, 2026-12-05 | R4 |
| Q3 | Retire the old hairline slash everywhere, or keep it as the `reduced` kill? | **Retire it everywhere;** R1's calm stroke takes its place at `reduced`. | Owner, 2026-12-05 | R9 |
| Q4 | Lapse floor ink: dead ink (`--color-ink-faint`) or danger red in a different shape? | **Dead ink,** as built in phase 2 on the builder's recommendation (`2026-12-05-ink-miss-design.md` §3.3). No code changed. | Owner, 2026-12-06 | R11 |
| Q5 | Wrong-answer strike: on the buffer in the DOM, or on the stage above it? | **On the buffer, in the DOM.** The stage ends at the kill line, and a strike there would read as a miss. | Design, 2026-12-05 (`2026-12-05-ink-miss-design.md` §2) | R12 |
| Q6 | Is a synthesized swish good enough, judged by ear from a mockup? | **Yes.** The voices are accepted as built (`2026-12-05-ink-sound-design.md`). The mockup was the listening page at `/scripts/audio/sfx-preview.html` and a before-and-after recording. | Owner, 2026-12-05 | R13 |
| Q7 | What is the tier mark? A seal is the obvious form, but seals are vermillion and vermillion is reserved for danger. | **An ink seal:** a square seal impression beside the tier line, in the cream ink colour with the cyan fringe. Seal shape, not seal colour. | Owner, 2026-12-06 | R14 |
| Q8 | How long may the game-over beat hold before the results? | **1200 ms,** one beat, the wave-start beat's length. A key pressed during it skips to the results. | Owner, 2026-12-06 | R16 |
| Q9 | Pronunciation source: the browser's speech synthesis or recorded audio? | **Neither as asked: clips made ahead of time by an offline speech engine** (Open JTalk, the NIT ATR503 voice, CC BY 3.0) and committed. The browser's synthesis had no Japanese voice on this machine and can send text to a server; recorded audio for 4,652 words had no source with a licence that fits. Accepted with it: a synthetic voice, about 11 MB more in the repository, and silence for imported words the data does not have. | Owner, 2026-12-06 | R20 **Amended 2026-12-06 (the second voice).** The engine is now VOICEVOX and the voice 玄野武宏 (credit "VOICEVOX:玄野武宏"), run offline in Docker when the clips are built. The answer to Q9 itself stands. |
| Q10 | Does "perfect" include wrong answers, and does wave 1 count? | **Wrong answers disqualify a wave. Wave 1 does not count:** the ensō is first earnable on wave 2. | Owner, 2026-12-06 | R17 |

Two decisions of phase 5 were not numbered questions here and are recorded with it (`2026-12-05-ink-learning-design.md` §2). Both were put to the owner on 2026-12-06 with a recommendation, and both recommendations were taken: the lapse is **recorded in a new `attempts.lapse` column** (old rows count as not a lapse), and a lapse is called **`forgot`** on the missed list, with an unmarked row meaning a lesson.

Two more, for R19 (`2026-12-05-ink-patterns-design.md` §2), put to the owner on 2026-12-06 the same way, and both recommendations taken: the five views go on **a second tab of the stats screen**, and each counts **the last 90 days**.

Q11 is three questions. The first, for R6, was put to the owner on 2026-12-06 with what the database held and a recommendation, which was taken: **reset `data/kotoba.db`, keeping the old one** in `data/backup-2026-12-06/`. The other two, for R23, were put to the owner the same day with what each deletion would remove: **the fluid caches under `.cache/ink/` go to the trash and the current clips' renders stay**, and **all eight old branches are deleted**.

One more, for R20 (`2026-12-05-ink-voice-design.md` §2), put to the owner on 2026-12-06 with Q9: a word is said **at the ceremony, when it is cleared and when it lands**, not on the results list's rows, and never while it falls.

Q1 to Q3 were the builder's recommendation, accepted as offered. Q5 was the design's to answer. Q6 was built first and put to the owner with the phase 3 proof. Q7, Q8 and Q10 were put to the owner before phase 4 was drawn, each with a recommendation, and each recommendation was taken. Q4 was built first, as recommended, and put to the owner last, with a new capture of a lesson, the lapse as built and the same lapse in danger red side by side at `full` and `reduced`; the owner kept dead ink. Q9 was put to the owner before R20 was drawn, with what each source would cost; the owner then heard a sample before the whole set was made.

### 9.2 Still open

Nothing. Every question is decided (§9.1).

## 10. Phasing

No deadline is attached to this work. The order is by dependency and by how often the player sees the result.

| Phase | Requirements | Leaves the game |
|---|---|---|
| 0 · Verify and conform | R1, R2, R3, R4 | Honest about `reduced`, tested, measured, documented |
| 1 · The kill | R7, R8, R9, R10, R22 | With a kill that varies, escalates and is not five layers deep |
| 2 · The miss and the wrong answer | R11, R12, R21 | With every failure told apart |
| 3 · Sound | R13 | With a voice for each moment built so far |
| 4 · Bigger moments | R14, R15, R16, R17 | With ink at every beat of a run |
| 5 · Learning | R18, then R19 and R20 as their own projects | Showing what it records |
| Any time | R5 last; R6 and R23 on the owner's word | Tidy |

Each phase is shippable on its own and ends with a QA checklist in `docs/qa/`. R22 rides with phase 1 because that phase already touches `playKill`.

## 11. Traceability

| # | Requirement | Priority | Phase |
|---|---|---|---|
| R1 | Ink is calm at `reduced` | P0 | 0 |
| R2 | End-to-end suite runs | P0 | 0 |
| R3 | Frame-rate gate re-measured | P0 | 0 |
| R4 | Specs match the ink | P0 | 0 |
| R5 | README screenshots | P1 | last |
| R6 | Study database starts clean | P1 | any |
| R7 | Slash variants | P0 | 1 |
| R8 | Combo escalation | P0 | 1 |
| R9 | Retire the hairline slash | P0 | 1 |
| R10 | Relit kill stroke | P1 | 1 |
| R11 | Lapse floor ink | P1 | 2 |
| R12 | Wrong answer is visible | P1 | 2 |
| R13 | Sound for slash, splash, wave beat | P1 | 3 |
| R14 | Tier celebration in ink | P1 | 4 |
| R15 | Wave clear in ink | P1 | 4 |
| R16 | Game-over moment | P1 | 4 |
| R17 | Perfect-wave ensō | P1 | 4 |
| R18 | Lapses and comebacks shown | P1 | 5 |
| R19 | Captured analytics drawn | P2 | 5 |
| R20 | The word can be heard | P2 | 5 |
| R21 | Centre-lane spawn under the header | P1 | 2 |
| R22 | No direct `effects` branches | P1 | 1 |
| R23 | Housekeeping | P1 | any |
