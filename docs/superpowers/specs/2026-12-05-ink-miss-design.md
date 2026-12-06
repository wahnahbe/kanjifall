# The Ink Miss — Design Spec

**Date:** 2026-12-05
**Status:** Implemented on `ink-phase-2-miss`. Phase 2 of `2026-12-05-ink-follow-through-prd.md`: R11 (a lapse does not look like a lesson on the floor), R12 (a wrong answer can be seen), R21 (centre-lane words do not spawn under the wave header). Q5 is decided here. Q4 is built as recommended and is the owner's to confirm (§3.3). **Amended 2026-12-06 (Q4).** Confirmed: dead ink.
**Scope:** What plays when a word reaches the floor, when a wrong answer is submitted, and what the wave header does while a word passes it. Presentation only. No engine, data or server changes; the engine's seeded determinism is untouched.
**Builds on:** `2026-12-05-ink-flipbooks-design.md` (the clips, the two styles, the pipeline) and `2026-12-05-ink-kill-design.md` (the stage's ink path), which this spec extends; `2026-10-24-the-lapse-design.md` (§6.2 the lapse on the floor) and `2026-10-07-visual-identity-second-pass-design.md` (§6 the effects contract), amended in place (§9).

## 1. Purpose

The game has three ways to fail and, before this pass, two pictures for them.

- **Every miss was the same splash.** A word being learned, a word the player owned and dropped, and a word dropped twice all hit the floor with the same red burst. The lapse spec gave the lapse its own reveal, voice and dying glyph, then handed the floor back: "the rest is today's miss".
- **A wrong answer was a sound.** It reset the combo and cleared the buffer. With sound off, the buffer simply emptied.
- **The wave header sat on the centre lane.** A word spawning there fell through `第N波` for its first second (second-pass QA finding F7).

After this pass a lesson is the splash it was. A lapse and a second drop are a light going out: a dab of dead ink on the floor and one thread climbing off it. A wrong answer marks the buffer's frame and scratches a strike across it. The header is not drawn while a word is on it.

### Non-goals

- **Sound.** The snuff and the strike take no new voice here. R13, phase 3; the lapse and the wrong answer keep the voices they have.
- **The reveal, the pip, the voice.** State, and untouched (R11).
- **Spawn position.** R21 is solved in presentation. The engine spawns where it did.
- **The other HUD blocks.** Score and combo sit over the outer lanes. Whether words pass under them was not part of F7 and is not addressed (§11).

## 2. Decisions log

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| Lapse floor ink colour (PRD Q4) | Dead ink, `--color-ink-faint`: the colour the lapse reveal is already written in | Danger red in a different shape | The lapse's whole picture is the absence of light (lapse spec §3: "dark is the *absence* of light"). Red on the floor would say "danger" at the moment the game is saying "this went out". It also separates the two misses by colour **and** shape, where red would leave only shape. Built this way on the builder's recommendation; the owner confirms from the capture (§3.3). **Amended 2026-12-06 (Q4).** Confirmed by the owner |
| The snuff's shape | A flat dab pressed on the floor and one thin thread climbing off it, wavering wider as it rises | A smaller splash; a puddle; a ring | The splash is wide and low, thrown outward. Smoke off a wick is narrow and tall, and it goes up. The two silhouettes cannot be mistaken, which is what "never by colour alone" needs |
| The snuff's fringe | None | The system-colour fringe every other glitch clip has | The fringe is the neon: light. This is the one clip about the light having gone. The ink still tears; nothing glows where it does |
| The snuff's droplets | None | Dead-ink droplets | Droplets are impact. Nothing was thrown; something went out |
| Which misses snuff | Lit (a lapse) and dark (a second drop) | Only the lapse | A dark word has no light left to lose, but it is the same story one wave on, and R11 asks for both. Its reveal is already in dead ink |
| What stays the same on every miss | The impact glow, the deadline flicker, the jolt | Softening them for a lapse | They say "the floor was hit and it cost a pip", which is true of all three. The pip is state |
| Where the wrong-answer cue lives (PRD Q5) | On the buffer, in the DOM | On the stage, above the buffer | The stage ends at the kill line. A strike drawn there would sit on the floor and read as a miss, the one thing R12 says it must be quieter than. The buffer is where the answer was |
| The rejection's state mark | The buffer's own brush frame, painted in danger for one base step (220 ms), held and then gone | Coloured kana; a shake; a fade | R12 asks for a line, not coloured text, and for nothing to move. A stepped hold is two changes of brightness, well inside the flicker rule, and reads the same at every level |
| The strike at `reduced` | The calm strike, at half alpha | Absent, as the PRD's "Decoration, at `full`" reads | R1 settled that every ink is its calm stroke at `reduced`, not missing (PRD Q1). The PRD line is amended (§9) |
| The strike's fringe | None | System fringe | The cue must be quieter than a miss, and the frame is already carrying the signal. One colour, one line |
| Header fix (R21) | The header is not drawn while a word's box touches it; it bleeds back when the word is clear | Dimming it; moving the spawn below it; moving the header | Dimmed, the two are still on top of each other. Moving the spawn is an engine change and shortens the centre lane's fall. Hiding costs nothing the player needs in that second: the wave number was just announced by the wave-start beat |
| What the duck measures | Boxes: each word's drawn box against the header's | The centre lane | In a narrow window, and in recall mode where a word is a line of English, a neighbouring lane reaches the header too |
| Who sets the duck | The frame loop writes one attribute straight to the element | React state | It must land on the frame the canvas is drawn, or the word and the header share a frame |

## 3. The miss

### 3.1 What a miss plays

On `wordMissed`, all on the miss's frame. `missInk(light)` chooses the floor ink; nothing else in the renderer asks which kind of miss it is.

| Part | Lesson (plain) | Lapse (lit) | Second drop (dark) |
|---|---|---|---|
| Reveal | The full line | The reading, and nothing else | The full line, in dead ink |
| Dying glyph | | Flickers out | |
| Floor ink | `floor`, danger, with fringe | `snuff`, dead ink, no fringe | `snuff`, dead ink, no fringe |
| Droplets | Yes | | |
| Impact glow, deadline flicker, jolt | Yes | Yes | Yes |
| Pip, voice | Unchanged | Unchanged | Unchanged |

The first two rows are the lapse spec's and are unchanged.

### 3.2 The snuff

`snuff`: two strokes. A dab, pressed left to right on the floor, 0.4 units long and 0.07 half-wide. Then a thread from the middle of the dab straight up 1.46 units, 0.042 half-wide, dry from a third of the way, its sway growing from 0.02 to 0.19 units as it climbs. Cell 256 × 256 (a unit is 128 px), 24 cells at 40 fps, seed 23. Anchored at its bottom centre, on the kill line.

- **Timeline.** The dab is down in two cells. The thread climbs over cells 1 to 8, about 200 ms: slower than any other stroke, on purpose. From cell 9 it erodes from the bottom of the timeline up, tearing in bands, and the last cell is empty at 600 ms (`--duration-slow`, the floor impact's life).
- **Size.** The cell is drawn at the floor impact's scale: 4.5 word-heights wide (`SNUFF_INK_WIDTH_RATIO`, half the splash's 9, for a cell half as wide). The thread stands about three and a half word-heights; the dab is about a brush-width.
- **Alpha.** 0.85 (`SNUFF_INK_ALPHA`). High for the splash's reason: it is dim ink on a dark ground. Just under the splash's 0.9, which is the louder event.
- **Orientation.** Mirrored at random, as the splash is, so the thread leans left or right. Never turned: it goes up.
- **Told apart from the splash by** shape (narrow and tall against wide and low), colour (dead ink against danger), the absence of the fringe, and the absence of droplets. Any one of the four would do; the first does not depend on colour.

### 3.3 Q4, for the owner

The PRD leaves the colour to the owner: dead ink, or danger red in a different shape. It is built as dead ink for the reasons in §2. `.cache/proof/phase-2/q4-220.png` shows the same lapse both ways, the snuff in dead ink beside the snuff forced to danger red. Changing it is one line, the tint in `missInk`; the shape, the missing fringe and the missing droplets would stay.

**Amended 2026-12-06 (Q4).** The owner kept dead ink. The choice was made from a fuller capture than the one above: a lesson, the lapse as built and the same lapse with only the snuff's tint changed to danger, side by side, at 90, 220, 400 and 700 ms at `full` and at 150 and 380 ms at `reduced` (`.cache/proof/q4/q4-compare.png`). What it showed was put to the owner with it. In dead ink the thread is faint, and where it crosses the reveal it is the reveal's own colour, so a lapse reads mostly as the splash not being there. In danger the thread is plain to see and is told from a lesson by shape alone. Nothing in the code changed.

## 4. The wrong answer

On a wrong submit (`wrongSubmits` going up), in the HUD:

- **State, at every level.** A span over the buffer paints its brush frame in `--color-danger` for `--duration-base` (220 ms) with `steps(1, end)`: on at once, held, off at once. It does not fade and it does not flash twice.
- **Decoration.** `strike`: one dry stroke at −6°, 1.5 units long, frayed from its first third, with scatter thrown along the line. Cell 256 × 64, 11 cells at 50 fps (220 ms, the same step), seed 37. It plays on a canvas centred on the buffer, under the kana, 3 kana-heights wide (`STRIKE_WIDTH_RATIO`; 156 × 39 px at the default size), in danger, at 0.75 (`STRIKE_ALPHA`), with no fringe.
- **Nothing moves and nothing waits.** The buffer element is not replaced, resized or shaken; the cue is two absolutely placed children. A key typed during the 220 ms appears at once, over the strike.
- **Each rejection replays it.** The cue is keyed on a count of rejections, so a second wrong answer inside the first one's life starts again from the top.
- **Not on a new run.** The count starts where the snapshot is, so mounting the HUD mid-run or starting a new run does not play it.
- **Quieter than a miss.** No glow, no jolt, no droplets, no reveal; one line and one frame, at the buffer and nowhere else.

The strike reuses the ceremony ensō's DOM player, now shared (`ui/inkCanvas.ts`).

## 5. The wave header

`createHeaderDuck(host)` is called once a frame, after the stage has drawn, with `PixiStage.wordBoxes()`: each live word's box in canvas pixels, its drawn half-width either side and 0.6 of its height above and below its centre.

- **Ducked** while any word's box comes within 12 px (`HEADER_DUCK_PAD_PX`) of the header's own. The pad is for the halo, which reaches past the glyph.
- **Out at once.** `.hud-wave[data-ducked]` is `opacity: 0` with no transition, so the header and the word never share a frame.
- **Back by the header's own rule.** When the word is clear the attribute goes, and the header returns the way it arrives at wave start: bled in over `--duration-bleed` at `full` and `reduced`, at once at `off`.
- **Cost.** The header is measured only on frames where some word is high enough to reach it, and then by two `getBoundingClientRect` calls. Most frames it is not measured at all.
- **State.** The wave number is state, and for about a second it is not on screen. The wave-start beat has just announced it at full size, and nothing about the wave changes while a word is still at the top of its fall.

## 6. Effects contract

These rows replace the flipbook spec's "Floor impact ink" row and add the wrong answer and the header.

| Element | Kind | `full` | `reduced` | `off` |
|---|---|---|---|---|
| Miss reveal, pip, voice | state | Unchanged | Unchanged | Unchanged |
| Floor impact ink (lesson) | decoration | Glitch clip with fringe, 0.9 | Calm clip, no fringe, 0.45 | None |
| Snuff ink (lapse, second drop) | decoration | Glitch clip, no fringe, 0.85 | Calm clip, 0.425 | None |
| Miss droplets (lesson only) | decoration | All | Half, rounded up | None |
| Impact glow | decoration | Full | Half alpha | None |
| Deadline flicker, jolt | decoration | Yes | None | None |
| Wrong answer: frame | state | Danger, 220 ms, stepped | The same | The same |
| Wrong answer: strike | decoration | Glitch clip, no fringe, 0.75 | Calm clip, 0.375 | None |
| Wave header duck | state | Out at once, bled back | Out at once, bled back | Out at once, back at once |

**The flicker rule.** The frame is one step on and one step off. The snuff and the strike glitch at `full` only, under the amendment the flipbook spec made for every clip (§4.3 there); at `reduced` each is drawn once and faded.

**Flash area.** The snuff's cell is 234 × 234 px at 52 px words and most of it is empty: a dab and a thread. It carries no additive light at any level. The strike's cell is 156 × 39 px. Both are smaller than the splash they stand beside or replace (468 × 176 px). Estimates from cell sizes, as before; no photosensitivity tool has been run.

## 7. Authoring and runtime

- **`ink_brush.py`.** `snuff_clip` and `strike_clip`, registered beside `floor`. Both carry their own seed and their own glitch, erode and snap timelines; neither uses the kill's.
- **`ink_flipbooks.py`.** `snuff` plays at 40 fps anchored bottom centre, `strike` at 50 fps anchored at its centre.
- **`inkFlipbook.ts`.** `InkClip` gains `snuff` and `strike`, with their sheets, calm sheets and lives; `SNUFF_INK_WIDTH_RATIO`, `SNUFF_INK_ALPHA`, `STRIKE_WIDTH_RATIO`, `STRIKE_ALPHA`.
- **`light.ts`.** `missInk(light)` returns the clip, the tint, and whether there is a fringe and droplets. It is the one place that knows a lapse from a lesson on the floor.
- **`PixiStage.ts`.** `playMiss` reads `missInk`; `pushInkStroke` takes a `fringe` flag; `warmInk` also decodes `snuff`; `wordBoxes()` is new. The stage never loads `strike` or `enso`.
- **`ui/inkCanvas.ts`.** `playInkCanvas` and `warmInkCanvas`: the DOM flipbook player that was inside `InkEnso`, with the fringe optional. `InkEnso` and `hud/BufferReject` both call it.
- **`ui/hud/BufferReject.tsx`, `Hud.tsx`.** The frame span and the strike canvas; the HUD counts rejections and warms the strike's sheet in the current style.
- **`ui/hud/headerDuck.ts`, `useEngine.ts`.** The duck, and the one call a frame that feeds it.
- **Memory.** The stage holds one more sheet: `snuff` at 1280 × 1280, about 6.5 MB decoded at `full`. The strike's sheet is 512 × 384 and lives in the DOM.

## 8. Weight

| Sheet | Glitch | Calm |
|---|---|---|
| `snuff` | 78 KB | 20 KB |
| `strike` | 27 KB | 8 KB |

Phase 2 adds 156 KB with the JSON. `public/fx/ink/` is 2.93 MB against the PRD's 4 MB ceiling, which leaves 1.07 MB for phase 4.

## 9. Amendments to earlier specs

Made in place, each marked with its date:

1. **PRD R12:** the strike is calm at `reduced`, not absent. **PRD §9:** Q5 decided; Q4 built as dead ink, awaiting the owner.
2. **Lapse §6.2, step 3:** "the rest is today's miss" no longer covers the floor ink and the droplets. The glow, the flicker, the jolt and the pip are still shared.
3. **Ink flipbooks §3, §4.4, §5, §7, §10:** the clip list, the floor ink's effects row and the weights point here.
4. **Second-pass QA checklist, F7:** closed by §5.

## 10. Testing

- **Unit.** `missInk` for each light state. The snuff: narrower than the splash, drawn at its scale, alpha under the splash's and under 1, a slow life. The strike: one base step long, alpha under 1. `boxesTouch` and `headerCovered` at, inside and outside the pad; `createHeaderDuck` sets and clears the attribute, measures only when a word can reach, finds a header that was re-mounted, and releases. The HUD: the frame at every level, the strike as glitch, calm and absent, its alpha, a replay per rejection, the buffer element kept, nothing on mount or on a new run, and the CSS rules that hold the cue still.
- **Sheet parity.** The existing suite now runs over eighteen sheets.
- **End to end.** The three keystone flows are unchanged and must stay green.
- **Manual.** `docs/qa/2026-12-05-ink-follow-through-phase-2-checklist.md`: frozen captures of each kind of miss at each level, the wrong answer at each level and on a reduced-motion first run, the header through a centre-lane spawn, and the frame timing.

## 11. What this leaves

- **Q4.** The owner's choice between dead ink and danger red, from the capture. **Amended 2026-12-06 (Q4).** Made: dead ink (§3.3).
- **Judgements for the owner, from the captures** (PRD §8): that a lapse and a lesson are told apart from the floor ink alone, and that a wrong answer is noticed with sound off.
- **Score and combo.** The outer lanes run under those HUD blocks the way the centre lane ran under the header. Not in F7 and not measured here. `createHeaderDuck` takes one element; ducking the others is the same call if it is wanted.
- Tracked in the PRD: sound for the snuff and the strike (R13), the bigger moments (R14 to R17).
