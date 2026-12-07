# The Ink Moments — Design Spec

**Date:** 2026-12-06
**Status:** Implemented on `ink-phase-4-moments`. Phase 4 of `2026-12-05-ink-follow-through-prd.md`: R14 (the tier celebration is ink), R15 (wave clear is ink), R16 (game over is a moment) and R17 (a perfect wave earns an ensō). Q7, Q8 and Q10 were the owner's and were answered before anything was drawn (§2). One of the answers is built narrower than its wording; §5.2 says how and why, and it is the owner's to overrule. **Amended 2026-12-06 (the wash).** The stroke that closed a wave and ended a lost run is replaced, at the owner's request, by a wash over the whole field: §3.3, on `ink-wash-round-end`.
**Scope:** What a run looks like when a wave closes, when a wave closes without a mistake, when the run ends, and when the results name a cleared tier. Presentation only. No engine, data or server changes, no new settings, no new sounds.
**Builds on:** `2026-12-05-ink-flipbooks-design.md` (the clips, the two styles, the DOM player), `2026-08-08-juice-pass-design.md` (§5.1 the wave-clear confetti, §6 the tier celebration) and `2026-10-07-visual-identity-second-pass-design.md` (§4.3 wave clear, §11 the deferred results celebration), all amended in place (§8).

## 1. Purpose

Every moment inside a wave is ink now: the kill, the miss, the wrong answer, the ceremony. The moments between and after the waves were still the juice pass's.

- **Wave clear was dots.** A row of coloured particles fell from the top of the field. Nothing else in the game is a dot any more.
- **The tier celebration was dots and a pop.** Twenty-four CSS circles fell down the results screen and the tier line scaled in.
- **Game over was a cut.** The last word hit the floor and the results were on screen in the same frame, over a field nobody had seen settle.
- **A clean wave was not marked at all.** The game knew, from events it already had, and said nothing.

After this pass a cleared wave is closed with one long stroke across the top of the field; a wave with no mistake in it also gets a small ensō and the word *perfect* beside its number; the run's last second belongs to the field, struck through in vermillion if it was lost and circled if it was cleared; and a cleared tier is stamped with a seal.

### Non-goals

- **New sounds.** The wave-clear arpeggio, the game-over voice and the tier fanfare are the voices of these moments and are unchanged. The perfect wave and the seal are silent.
- **A score or streak for perfect waves.** It is a mark, not a mechanic. Nothing is added to the score and nothing is stored.
- **An ink wipe between screens**, a wave header drawn by a moving pen, a boss word: rejected in PRD §4.3 and not reopened.
- **A new results layout.** The seal sits beside the line that was already there.
- **Engine changes.** R17 forbids them and none of the four needed one.

## 2. Decisions log

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| The tier mark (Q7) | **An ink seal:** a square frame with 上 inside it, pressed beside the tier line, in the cream ink colour with the cyan fringe | A vermillion seal; a second ensō; a brushed underline | Owner, 2026-12-06. Seals are vermillion and vermillion is the danger colour, so the seal keeps its shape and gives up its colour |
| What the seal says | 上, "up" | The tier's number; the level's name; an empty frame | One glyph that is true of every tier and every level, so it is one clip. It is inside a frame on the results screen, where no card is live (PRD §4.1's letterform rule is about the playfield) |
| Whether the seal fades | **It stays.** It is the one clip whose last cell is the whole stroke, untorn | Fading like every other stroke | A seal is a mark left on a document. The results screen stays until the player leaves it, and the mark stays with it |
| The length of the game-over beat (Q8) | **1200 ms**, `MOTION.beatMs`, the wave-start beat's length | 600 ms; 2200 ms; none | Owner, 2026-12-06 |
| A key during the beat (Q8) | Ends it early, but never before 260 ms (`MOTION.bleedMs`); the key itself goes nowhere | Ending the beat the instant a key lands; ignoring keys | Owner's answer was "skips straight to the results". The floor is this design's: see §5.2 |
| Wrong answers (Q10a) | **Disqualify the wave** | Counting only misses | Owner, 2026-12-06 |
| Wave 1 (Q10b) | **Does not count.** The mark is first earnable on wave 2 | Counting it | Owner, 2026-12-06. Wave 1 is three slow words; a mark for it would be worth nothing by wave 3 |
| Confetti | Gone, from both places. `confettiSweep` and the results screen's dots are deleted | Keeping the dots under the ink (R15 allowed "replaced or joined") | Dots and brushed ink are two languages. Nothing else in a run is a dot |
| The tier banner's pop | Gone. The line is the plain line at every level; the seal is the celebration | Keeping the scale-in | The line is state, and state does not animate differently by level. At `off` it already was the plain line |
| Wave clear and run lost | **One clip, `sweep`,** played twice: left to right in ink near the top, and mirrored in vermillion through the middle | A clip each | The lost run is the wave clear undone, and reads as that. One sheet, 364 kB, not two. **Amended 2026-12-06 (the wash).** The clip is now `wash`, which covers the field: down from the top in ink, up from the floor in vermillion (§3.3). Still one clip for both |
| Run cleared | The existing `enso`, large, on the stage | A new clip | A revenge round cleared is a circle closed. The sheet exists; it is loaded on the stage only for a capped run |
| Where the perfect ensō goes | **Beside** the wave number, with the label | Around the header, as the PRD's wording first suggested | The header is 16 px from the top of the screen. A ring around a 68×54 px header would be cut off by the screen's edge |
| What says "perfect" | The word, as text, at every level | The ensō alone | PRD §4.1: state renders at every level and is never colour or decoration alone. At `off` there is no ensō; the word is still there |
| Where "perfect" is decided | In presentation, from the events the HUD's hook already receives (`src/ui/perfectWave.ts`) | A flag on the engine's `waveCleared` event | R17 |
| The clips | Two new: `sweep` (24 cells of 1024×128) and `seal` (14 cells of 192×192), each with its calm sheet | Reusing a slash for the sweep | A slash is as wide as a word. Stretched across a field it is a blur of bristles; the sweep is drawn at the width it plays. **Amended 2026-12-06 (the wash).** `sweep` is replaced by `wash` (24 cells of 512×320); see §3.3 |
| Sound | None added | A voice for the perfect wave; a stamp for the seal | The wave-clear arpeggio and the fanfare already sound at exactly those two moments. A second voice on top of either would be heard as one muddier voice |

## 3. The new ink, and the tier seal

### 3.1 The clips

Two clips, drawn in `scripts/blender/ink_brush.py` and packed by `ink_flipbooks.py` like the rest.

| | `sweep` | `seal` |
|---|---|---|
| What it is | One long, nearly level stroke: pressed at the heel, running dry from past the middle, a few droplets thrown ahead of it | A square frame and 上: seven short, blunt strokes with no taper, as if cut, not brushed |
| Cell | 1024×128 | 192×192 |
| Glitch sheet | 24 cells, 2048×1536, 364,052 bytes | 14 cells, 768×768, 169,768 bytes |
| Calm sheet | 6 cells, 83,642 bytes | 2 cells, 16,220 bytes |
| Played over | 600 ms (`slowMs`) at wave clear; 1200 ms at a lost run | 480 ms (`burstMs`), then it holds |
| Ends | Empty, like every stroke | **Whole.** Its last cell is the finished seal with no tear in it |
| Seed | 59 | 53 |

Three things in the pipeline are new, all for the seal.

- **Blunt strokes.** A stroke spec may say `blunt`: no press-in ramp and no rounded heel, so the ends are square. `fray` scales how dry the tip runs and `dry_base` sets the dryness of the whole stroke. A seal is carved; its lines should not look brushed, only inked.
- **A clip that stays.** A clip may say `stays`. Its erosion is zero in every cell, and any cell with no glitch and no snap in it is rendered as one band, where every other glitch cell is cut into bands even when nothing has moved them. Without that the resting seal had hairline seams across it.
- **`INK_STAYS`** in `src/render/inkFlipbook.ts` names the clips that stay (the seal alone). The DOM player holds the last cell of such a clip at full alpha in both styles and stops its frame loop there.

The sweep is drawn at a 2.2° slope, so a mirrored sweep falls where the first one rises. Glitch tears run along horizontal bands, so a sprite may only be mirrored or half-turned (flipbooks spec §4.1); the lost run mirrors it.

**Amended 2026-12-06 (the wash).** The sweep is gone; §3.3 describes the clip that replaced it.

### 3.2 The seal on the results screen (R14)

On the results screen, when a tier was cleared:

- the line is the plain `tier-advance` line it was at `off`, at every level;
- at `full` and `reduced` it sits in a row with the seal to its left: a 3.5rem DOM canvas playing `seal` in the ink colour, at alpha 0.9, with the cyan fringe at `full`;
- at `full` the seal is pressed: it arrives 28% large and settles in 120 ms while its strokes tear in, then holds whole. At `reduced` it bleeds in over 260 ms with nothing torn. Under `prefers-reduced-motion` the CSS movement is dropped;
- at `off` there is the line and nothing else, as before.

The fanfare is untouched: once per results screen, guarded as it was.

| | |
|---|---|
| **State** | The tier line and the fanfare |
| **Decoration** | The seal and its press |

### 3.3 The wash

**Added 2026-12-06 (the wash).** The owner played the build and said of the stroke at the end of a round that it "just doesnt fit the scene", and asked for "something that covers the screen and is different from a slash". Asked which moment and what in its place, the answers were both moments (wave clear and run lost) and an ink wash. `sweep` and its calm sheet are deleted; `wash` takes both places.

| | `wash` |
|---|---|
| What it is | One pull of a wide, loaded flat brush straight down the whole field: 380 bristles side by side, square at both ends, wet all the way, running a little dry in its last third. No taper, no heel, no droplets |
| Cell | 512×320, drawn 4.0 by 2.5 units, anchored at its top centre |
| Glitch sheet | 24 cells, 2048×1920, 672,996 bytes |
| Calm sheet | 7 cells, 1536×960, 88,508 bytes |
| Played over | 600 ms (`slowMs`) at wave clear; 1200 ms at a lost run |
| Ends | Empty. The glitch sheet tears into level bands, thins to streaks and then to dashes on a grid; the calm sheet fades |
| Seed | 71 |

It is the one clip that is not played at the size it was drawn. Every other stroke is sized to a word or a mark; this one is stretched to the field, 1.09 of its width and 1.05 of its height, so the 4% edge guard that fades every sheet's border falls outside the field on the three sides the clip has one (a test holds this). A field that is not 8 by 5 stretches the bristles one way or the other, which a field of straight vertical bristles can take; a slash could not.

Three stroke options in `ink_brush.py` are new, all for this clip, all defaulting to what the other clips had: `streaks` (how fine the dry and wet bands are across the brush), `wander` (how far a bristle strays sideways) and `swell` (how much the brush's width breathes). At their defaults a brush this wide drew as loose hair with gaps and a slow S down the field.

Two packing options in `ink_flipbooks.py` are new, again for this clip only: `alpha_levels` (10) and `quality` (75). A clip that fills its cells does not compress like one that is mostly empty: packed like the others it was 2.0 MB, and the folder has a 4 MB ceiling. It is shown at well under half opacity, where ten steps of alpha cannot be told from 256. `public/fx/ink/` is 3,903,609 bytes with it.

**It is a veil, not a flash.** A change that covers the whole field must not be a flash. Ink at alpha 0.3 over the ground, and vermillion at 0.45, each change the field's relative luminance by less than 0.1, which is the size of change WCAG 2.3.1 counts as a flash; a test computes both. That is also why the wash has no cyan fringe at any level: the fringe is additive, and fringe and ink together at these alphas would cross 0.1.

**What it costs.** The old stroke was placed to miss the run's notice line. The wash passes behind everything on the field, that line and the words of a lost run included, for its 600 or 1200 ms. Words and HUD are drawn in front of it at full strength, as with all stage ink.

## 4. Wave clear (R15)

When `waveCleared` fires, the stage plays `sweep` once:

- centred across the field, its cell 0.82 of the field's width;
- its centre 0.27 of the way down the field, which at 1280×800 is 186 px: under the HUD's top row (70 px) and under the run's notice line, which sits 6.5rem down in the faint ink colour and would be washed out by a stroke behind it. The first build had it at 0.2, across that line; the capture showed it and it was moved;
- in `PALETTE.ink` at alpha 0.8, with the cyan fringe, at `full`; the calm sheet at alpha 0.4 with no fringe at `reduced`; nothing at `off`.

**Amended 2026-12-06 (the wash).** The stage plays `wash` instead: over the whole field, from the top down, in `PALETTE.ink` at alpha 0.3 with no fringe at `full`; the calm sheet at 0.15 at `reduced`; nothing at `off`. The placing above no longer applies.

It lasts 600 ms. The pause between waves is 1500 ms and is unchanged: the stroke is started by the event and nothing waits for it. It is gone 900 ms before the next wave's ceremony or beat can begin, so it is never on the field with a word of the next wave.

| | |
|---|---|
| **State** | The wave number in the HUD, which the next wave's header changes, and the wave-clear voice. Both unchanged, both at every level |
| **Decoration** | The stroke |

The confetti particles are deleted from `Particles.ts`. `particleScale` no longer has a wave-clear meaning.

## 5. Game over (R16)

### 5.1 The beat

When the run ends, `GameScreen` does not render the results at once. For 1200 ms the playfield is what the player sees, and the stage plays one of two things on it.

| | A lost run | A cleared run (a revenge round played to its cap) |
|---|---|---|
| Ink | `sweep`, mirrored so it runs right to left, across 0.96 of the field's width, through the middle (0.46 of the way down) | `enso`, its cell 0.62 of the field's height, centred at the same point |
| Colour | Vermillion (`PALETTE.danger`), alpha 0.9, with the cyan fringe | Ink (`PALETTE.ink`), alpha 0.8, with the cyan fringe |
| On the field with it | The words that were still falling, frozen where they were | Nothing: a capped run ends 1500 ms after its last wave cleared |
| Voice | The game-over voice, as before | None, as before |
| Results heading, after | "Run over" | "Revenge complete" |

So the two endings differ in shape, in colour, in what is on the field and in sound. Vermillion here is a line, which is what the palette order allows it to be; it is drawn behind the words, like all stage ink, never laid on them, and no word in flight is recoloured.

**Amended 2026-12-06 (the wash).** A lost run plays `wash` in place of the mirrored sweep: turned half round and anchored at the floor, so it rises over the whole field, in vermillion at alpha 0.45 with no fringe. Vermillion here is now a veil across the field, not a line; it is still behind the words, and thin enough that it is not a flash (§3.3). The cleared run's ensō is unchanged.

At `reduced` both are the calm sheet at half alpha with no fringe. At `off` there is no ink, so there is no beat: whether to hold is decided while rendering, and the results are in the same frame as the game over, as they always were.

| | |
|---|---|
| **State** | That the run is over: the results screen, at every level. At `full` and `reduced` it arrives 1200 ms later, or sooner on a key; the engine has already stopped and nothing can be lost in the meantime |
| **Decoration** | The beat and its ink |

A sheet that has not loaded costs the ink and not the beat's timing. The ensō's stage texture is loaded when a capped run starts (`warmRunCleared`), so an ordinary run never pays for it.

### 5.2 A key during the beat

`useRunEndBeat` (`src/ui/runEndBeat.ts`) listens on the window while it holds.

- A **keydown** or a **pointerdown** ends the beat early.
- **Never before 260 ms.** A key pressed sooner is remembered and ends the beat at 260 ms.
- A **held key repeating** is not a new press. A **modifier alone** (Shift, Control, Alt, Meta, CapsLock) is not a press.
- The key **does nothing else.** The results' buttons do not exist while the beat holds, so the key cannot reach them. When the results mount, Play again is focused, as before, and the next Enter or Space is the player's first act on that screen.

The owner's answer to Q8 was that a key "skips straight to the results". The 260 ms floor narrows that, and it is this design's call. The last life usually goes while the player is typing: letters and Enter are on their way when the word lands. If any key ended the beat at once, the beat would almost never be seen by the players who type fastest, and it would be skipped by a key that was aimed at a word. 260 ms is one `bleedMs`: long enough for the stroke to be on the field, short enough that a deliberate press feels answered. If the owner wants the literal reading, `RUN_END_MIN_MS` is one constant.

R16 asks that a key pressed during the beat "is not lost". There is nothing for it to be lost from: the engine has stopped, so the key was never going to be an answer. What it can do is end the wait, and it does.

The beat also closes a gap that was there before this phase and is still there at `off`: with no beat, an Enter already on its way when the last life goes lands on the freshly focused Play again and starts a new run. See §10.

## 6. A perfect wave (R17)

### 6.1 What counts

`createPerfectWaveTracker` is a function of the engine's events and nothing else.

- `waveStarting` starts a clean wave and takes down the last wave's mark.
- `wordMissed` or `wrongSubmit` makes the wave not clean.
- `waveCleared` on a clean wave, wave 2 or later, puts the mark up for that wave.
- `gameOver` takes it down.

A resumed run's first wave starts with a `resumed` event and no `waveStarting`; it is counted from the moment play resumes, clean until proved otherwise. A wave where every word was typed correctly first time is the only kind that earns the mark: a wrong answer costs it even if no life was lost (Q10a), and wave 1 never earns it (Q10b).

### 6.2 What is shown

The HUD's wave block gains a mark to the right of the number, in the pause between waves, for as long as that wave's number is showing:

- **the word `perfect`**, in the HUD's label face and the accent colour, as text. This is the state, and it renders at every level;
- **a small ensō** drawn beside it in a DOM canvas, 3.5rem at HUD scale 1, in the ink colour with the cyan fringe at alpha 0.85, played over 1200 ms. This is the decoration: the calm sheet at half alpha at `reduced`, absent at `off`.

Both come down when the next wave starts. The ensō's life (1200 ms) is inside the pause (1500 ms). It is the same clip the ceremony uses, played by the same DOM player; the HUD warms its sheet from wave 2.

Yellow here is accent on a label, which is what yellow is for. The mark is never the only signal of anything the player must act on.

### 6.3 The sheet stays decoded

The first build cost one frame of about 100 ms every time the mark went up. The DOM player drew from an `<img>`, and a browser throws away an image's decoded pixels once it has gone unused for some seconds; the perfect waves of a run are half a minute apart, so each one decoded the ensō's whole 2688×2304 sheet again, on the main thread, for a mark about 60 px across. Measured in the frame-timing run: a frame of 103 to 109 ms at the clear of six of the seven perfect waves, and no frame that long anywhere else in natural play.

`inkCanvas.ts` now turns each loaded sheet into an `ImageBitmap` (`heldSheet`), decoded once and off the main thread, and holds it for the session. Measured the same way: the first draw of the sheet from an image was 98 to 116 ms, and again after 50 idle seconds 113 ms; from a held bitmap 17 to 20 ms the first time and 17 ms after the same idle. In the re-run no frame in any wave-clear window was over 24.3 ms. Where there is no `createImageBitmap`, or it fails, the image is drawn as before.

This is every DOM ink's gain, not only this mark's: the ceremony's ensō and the buffer's strike use the same player. The cost is memory: a held sheet is its pixels, 25 MB for the ensō's glitch sheet, for as long as the page is open, and only for the sheets a session actually plays.

## 7. Effects matrix

| Moment | `full` | `reduced` | `off` |
|---|---|---|---|
| Wave clear | `wash`, glitch, ink 0.3, no fringe | `wash-calm`, 0.15 | No ink. HUD and voice as ever |
| Perfect wave | `perfect` + ensō, glitch, 0.85 + fringe | `perfect` + calm ensō, half alpha | `perfect` |
| Run lost | 1200 ms beat; `wash` from the floor, vermillion 0.45, no fringe | 1200 ms beat; calm, 0.225 | No beat. Results at once |
| Run cleared | 1200 ms beat; `enso`, ink 0.8 + fringe | 1200 ms beat; calm, 0.4 | No beat. Results at once |
| Tier cleared | Line + seal, glitch, pressed | Line + calm seal | Line |

**Amended 2026-12-06 (the wash).** The wave-clear and run-lost rows are the wash's (§3.3). Before, they read: `sweep`, ink 0.8 + fringe, calm 0.4; and `sweep` mirrored, vermillion 0.9 + fringe, calm 0.45.

`crt` changes none of it: the stage ink is under the same filters as all stage ink, and the DOM canvases are outside them. A first run under `prefers-reduced-motion` starts at `reduced` and gets that column.

No renderer path here branches on the effects level by name (R22). The stage reads `inkAlpha` and the sheet style; the hook and the two components read `inkAlpha` and `inkGlitch` from `visualParams`.

## 8. Amendments to earlier specs

Made in place, each marked **Amended 2026-12-06 (phase 4)**.

- **`2026-08-08-juice-pass-design.md`** §5.1 (the wave-clear row), §6 (the tier celebration) and §10 (its tests): the confetti and the banner are retired.
- **`2026-08-15-visual-identity-design.md`**: its two mentions of the confetti palette.
- **`2026-10-07-visual-identity-second-pass-design.md`** §4.3 (wave clear) and §11 (the deferred results celebration, now done).
- **`2026-12-05-ink-flipbooks-design.md`** §3 (the clips), §4.4 (the effects contract), §6 (a clip that stays) and §7 (weight).
- **`2026-12-05-ink-follow-through-prd.md`**: status, Q7, Q8 and Q10 moved to decided, and R15 to R17 amended where this design is narrower or more exact than their wording.

## 9. Testing

- **Unit.** `inkCanvas.test.ts`: a loaded sheet is held as a bitmap, and the image is used where a bitmap cannot be made. The tracker (`perfectWave.test.ts`): a clean wave 2 marks, wave 1 does not, a miss or a wrong answer costs it, a new wave and a game over take it down, a resumed wave counts. The geometry (`inkFlipbook.test.ts`): the new sheets match their JSON, the seal's last cell is not empty, the sweep and the perfect ensō end inside the pause between waves, the beat is one beat and its floor is under a quarter of it.
- **Component.** `GameScreen.runEnd.test.tsx`: the results are held at `full` and `reduced` and not at `off`; a key ends the beat but not before the floor; a click does; a repeat and a modifier do not; a second run gets its own beat; unmounting mid-beat leaves no timer. `ResultsScreen.test.tsx`: seal at `full` and `reduced`, none at `off`, none without a tier, fanfare once. `Hud.test.tsx`: label and ensō per level. `useEngine.moments.test.tsx`: the hook marks a clean wave 2, a wrong answer costs it, a lost run calls `playRunEnd(false)`, a capped run warms the ensō and calls `playRunEnd(true)`.
- **In the running game.** `docs/qa/2026-12-05-ink-follow-through-phase-4-checklist.md`.

## 10. What this leaves

- **The same Enter at `off`.** With no beat, a key already in flight when the last life goes still lands on Play again. It was so before this phase. A fix that did not depend on the beat (ignoring keys for a moment after the results mount) would be a behaviour change at every level and is not part of R16.
- **Narrow windows.** The perfect mark hangs to the right of a centred header. Under about 560 px of width it would reach the combo block. The game is not laid out for windows that narrow anywhere else either.
- **Short windows.** The sweep's place is a share of the field's height and the notice line's is fixed, so in a short enough window the two meet again. At 1280×800 they are 30 px apart. **Amended 2026-12-06 (the wash).** No longer a limit: the wash is not placed, it covers the field at any shape (captured at 2200×900 and 800×1000).
- **Phase 5:** R18 to R20. **Any time:** R5, R6, R23, and Q4, Q9 and Q11.
