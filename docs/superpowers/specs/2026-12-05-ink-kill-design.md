# The Ink Kill — Design Spec

**Date:** 2026-12-05
**Status:** Implemented on `ink-phase-1-kill`. Phase 1 of `2026-12-05-ink-follow-through-prd.md`: R7 (slash variants), R8 (combo escalation), R9 (retire the hairline slash), R10 (a relit kill has its own stroke), R22 (no renderer path branches on `effects` directly).
**Scope:** What plays on the stage when a word is killed. Presentation only. No engine, data or server changes; the engine's seeded determinism is untouched.
**Builds on:** `2026-12-05-ink-flipbooks-design.md` (the clips, the two styles, the pipeline), which this spec extends; `2026-10-07-visual-identity-second-pass-design.md` (§4.3 Kill, §6 the effects contract) and `2026-10-24-the-lapse-design.md` (§6.3 the relit kill), both amended in place (§9).

## 1. Purpose

The kill is the game's most frequent moment, and after the ink flipbooks landed it had three problems.

- **It was one picture.** Every kill played the same stroke, turned half way round at random. Forty kills in, the eye had learned it.
- **It was five layers deep.** A flare, the ink slash, its fringe, the old procedural brush slash on top, and droplets. The old slash had been the kill's body; under the ink it was a leftover hairline.
- **It said nothing about the kill.** A fifth-step combo only widened the stroke. Clearing a word that had gone dark, the game's comeback moment, cut the same stroke as any other.

After this pass a kill is a flare, one stroke of ink with its fringe, and droplets. The stroke is one of four and never the one before. Every fifth combo step is a cross-cut. A relit kill rises instead of cutting.

### Non-goals

- **Sound** for the stroke. R13, phase 3.
- **The miss.** Floor ink that tells a lapse from a lesson is R11, phase 2.
- **New motion grammar.** Everything here is the flipbooks' existing grammar: ink forms, a neon fringe, horizontal glitch bands.
- **Engine changes.** Which stroke plays is presentation randomness. `combo` and `light` arrive on events the engine already emits.

## 2. Decisions log

| Decision | Chosen | Rejected | Why |
|---|---|---|---|
| How variants differ | The hand, not only the seed: each has its own angle, length, bow, pressure and ink load, and its own seed | Four seeds of one geometry | The same path with different streaks is the same silhouette. At play speed the silhouette is what is seen |
| How many | Four slashes | Six or eight | Each costs about 320 KB with its calm sheet. Four already makes an immediate repeat impossible and leaves room in the 4 MB budget for the later phases |
| Choosing one | Any of the other three, uniformly, by `Math.random` | A shuffled bag; the engine's seeded stream | "Never twice in a row" is the whole requirement, and a kill effect must not consume engine randomness or replays would diverge |
| The cross-cut's second stroke | Another of the four, mirrored | A fifth clip authored as a cross; a half-turn of the first | A mirror is an honest transform (the bands stay level) and makes the stroke run the other way, so two shallow strokes make a flat X inside the same footprint. A half-turn lies along the same line and would not cross |
| When the second stroke starts | The same frame as the first | One flicker step later, as "cut, cut" | Tried first with a 90 ms delay and captured: a clip is only whole in two short windows (as it is drawn, and when it snaps back at 160 to 240 ms), so a delayed second stroke was torn whenever the first was whole and the X never showed. Starting together, both are whole together twice. It also keeps the rule that nothing about a kill is deferred |
| The relit stroke | A new clip: a rising stroke, pressed low on the left and lifted to a point | A mirrored slash; a recoloured slash | It must be told from a kill by shape or direction and not by colour alone (R10). A steep stroke among shallow ones is told apart at a glance, and "up" is the right direction for a light coming on. A mirrored slash is already the cross-cut's second stroke |
| The relit stroke and the ordinary slash | The relit stroke replaces the slash on that kill | Both | Both would be the layering R9 removes |
| A relit kill on a fifth combo step | The relit stroke, crossed by a mirrored slash | Only one of the two | The existing rule is that `×N!` takes the label and the relit voice still plays (lapse spec §6.3). The ink follows it: both events are in the picture |
| Orientation of the relit stroke | Fixed: never turned, never mirrored | A random half-turn, like the slashes | Turned, it would be drawn from the top down. The light comes on upward, every time, which also makes it learnable |
| The old procedural slash | Removed at every level (PRD Q3, decided) | Kept as the `reduced` kill | The calm ink stroke is the `reduced` kill since phase 0 |
| `effects` branches in the renderer | Three new `visualParams` fields | Leaving `filters.ts` as it was | R22 names two paths; `filters.ts` was a third. The requirement's title is that no renderer path branches on `effects`, so all three moved |

## 3. The four slashes

All four share the slash's cell (512 × 256), timeline (24 cells at 50 fps), life (`--duration-burst`), colour, alpha and size rule, so the game places any of them the same way. `slash` is the stroke that shipped in the flipbook pass, unchanged byte for byte.

| Clip | The hand | Angle | Length | Width | Notes |
|---|---|---|---|---|---|
| `slash` | The original: a shallow bow, a small hook where the brush was set down | 16° | 2.9 | 0.19 | Seed 7 |
| `slash-2` | A fast cut with a light hand: long, thin and flat, bowing the other way | 11° | 3.05 | 0.15 | Seed 19 |
| `slash-3` | A chop: short, steep and heavy, set down hard, the brush still full | 22° | 2.5 | 0.24 | Seed 31 |
| `slash-4` | A dry brush that wavers: streaked most of its length | 16° | 2.85 | 0.20 | Seed 43 |

Lengths and widths are in the clip's units; a unit is 128 px in the cell.

**Choosing.** `nextSlashClip(last, roll)` returns one of the three that are not `last`, each over an equal third of the roll. The stage keeps the last clip any stroke used, across kills and across the two strokes of a cross-cut. The random half-turn from the flipbook pass still applies on top.

## 4. What a kill plays

On `wordKilled`, all on the kill's frame:

| Part | Ordinary kill | Fifth combo step | Relit kill | Relit kill on a fifth step |
|---|---|---|---|---|
| Flare | Yes | Yes | Yes | Yes |
| First stroke | A slash | A slash | The relit stroke | The relit stroke |
| Second stroke | | A slash, mirrored | | A slash, mirrored |
| Droplets | By combo tier | By combo tier | By combo tier | By combo tier |
| Glyph relight | | | Yes | Yes |
| Label | | `×N!` | `relit` | `×N!` |

Every stroke has its neon fringe at `full` and is its calm clip at `reduced`.

### 4.1 Layers

A kill used to push five things: flare, fringe, ink, the procedural slash, droplets. It now pushes four: flare, fringe, ink, droplets. The procedural slash is gone with its texture, its constants (`SLASH_SEED`, `SLASH_LENGTH_RATIO`, `SLASH_ANGLE_RAD`, the thickness pair, `SLASH_LIFE_MS`), `slashFrame`, `slashHeightPx`, `visualParams.slashAlpha`, the `--duration-slash` token and their tests. It was also the only part of a kill drawn in front of the words; nothing is now.

### 4.2 The cross-cut

`isComboStep(combo)` is true on every fifth step above zero, the same condition the `×N!` flash has always used.

- **The second stroke** is another of the four slashes at the same centre and size, mirrored (`scale.x` negated), with its own random half-turn and its own fringe.
- **Its alpha** is 0.8 of the first's (`CROSS_CUT_ALPHA_RATIO`). Where the two cross, ink lies on ink: 0.85 over 0.68 composites to 0.95, still under the words.
- **Its footprint** is the first stroke's own cell, mirrored. A cross-cut is no wider and no taller than a single slash at that combo tier.
- **Live words.** Ink sits below the word layer (`INK_Z_INDEX`), so no stroke covers a live glyph at any alpha; it passes behind.

### 4.3 The relit stroke

`relit`: a quadratic curve from the lower left, setting off sideways and swinging up to about 76° at its tip, pressed at the heel (half-width 0.2) and tapered hard to a point. Cell 384 × 352, 24 cells on the kill timeline, seed 13.

- **Size.** The cell is 4.2 word-heights wide (`relitInkWidthPx`), which stands the stroke a little over two word-heights tall: through the word and clear of it at both ends. It does not stretch with the word's width, because it crosses the word instead of running along it. It grows by the slash's combo tiers.
- **Told apart by** direction and shape: it climbs steeply where every slash runs shallow, and it is short and pointed where they are long and frayed. Colour is the same ink and the same fringe.
- **Unchanged:** the detached glyph copy that flickers dark to lit, the `relit` label, and the rule that `×N!` wins the label on a shared kill.

## 5. Effects contract

These rows replace the second-pass table's "Slash / splatter / flare" row and the flipbook spec's "Kill slash ink" row.

| Element | Kind | `full` | `reduced` | `off` |
|---|---|---|---|---|
| Kill stroke (slash or relit) | decoration | Glitch clip with fringe, 0.85 | Calm clip, no fringe, 0.425 | None |
| Cross-cut second stroke | decoration | Glitch clip with fringe, 0.68 | Calm clip, no fringe, 0.34 | None |
| Kill droplets | decoration | All | Half, rounded up | None |
| Kill flare | decoration | Full | Half alpha | None |
| Kill label (`×N!`, `relit`) | decoration | Pops | Pops | None |

The combo is state and stays in the HUD at every level; the word's removal is state and is instant at every level.

**The flicker rule at `reduced`.** A cross-cut there is two calm strokes drawn together and faded together. Nothing is torn, nothing changes brightness in steps.

**Flash area.** The cross-cut adds ink inside the footprint a single slash already had, so the area argument in the flipbook spec §4.3 stands: about 316 × 158 px at 52 px words on the highest combo tier. The relit cell is about 218 × 200 px. Both are estimates from cell sizes, as before, and no photosensitivity tool has been run.

## 6. `visualParams`

| Field | `full` | `reduced` | `off` | Was |
|---|---|---|---|---|
| `killFlash` | 1 | 1 | 0 | `getSettings().effects !== 'off'` in `PixiStage.playKill` |
| `particleScale` | 1 | 0.5 | 0 | `burstCount(effects, base)` branching in `particleSim.ts` |
| `bloom` | 1 | 0 | 0 | `settings.effects === 'full'` in `filters.ts` |
| `slashAlpha` | removed | | | The procedural slash's alpha |

`burstCount(scale, base)` is now `ceil(base × scale)`, which gives the counts it always gave: all, half rounded up, none. No file under `src/render/` compares `effects` to a level any more; each reads `visualParams(effects)`.

## 7. Authoring and runtime

- **`ink_brush.py`.** `slash_clip` takes the hand as arguments (angle, length, bow, hook, sway, width, shift, and the stroke's taper and dryness); its defaults are the original stroke. `KILL_TIMELINE` is the 24-cell glitch, erode and snap timeline, shared by the four slashes and `relit`. Each clip now carries its own `seed`, and `--seed` on the command line is only an override, so a re-render cannot pick the wrong one. A calm clip takes its glitch clip's seed by construction.
- **`inkFlipbook.ts`.** `InkClip` gains `slash-2`, `slash-3`, `slash-4` and `relit`; `SLASH_CLIPS` lists the four. `nextSlashClip`, `isComboStep`, `relitInkWidthPx` and `CROSS_CUT_ALPHA_RATIO` are pure and tested.
- **`PixiStage.ts`.** `pushSlash` chooses the clip, rolls the half-turn and takes a `mirror`. `playKill` plays the table in §4. `warmInk` decodes the four slashes, `relit` and `floor` in the current style when the stage is built and when the setting changes.
- **Memory.** At `full` the stage now holds five kill sheets instead of one: four at 2048 × 1536 and one at 1920 × 1760, about 64 MB of texture memory decoded, up from about 13 MB. At `reduced` the calm sheets come to about 16 MB.

## 8. Weight

| Sheet | Glitch | Calm |
|---|---|---|
| `slash` (unchanged) | 299 KB | 59 KB |
| `slash-2` | 223 KB | 45 KB |
| `slash-3` | 352 KB | 65 KB |
| `slash-4` | 260 KB | 52 KB |
| `relit` | 220 KB | 34 KB |

Phase 1 adds 1.30 MB with the JSON. `public/fx/ink/` is 2.78 MB against the PRD's 4 MB ceiling, which leaves 1.2 MB for phases 2 and 4.

## 9. Amendments to earlier specs

Made in place, each marked with its date:

1. **Second pass §4.2:** the `--duration-slash` token is retired.
2. **Second pass §4.3 Kill and §6:** the slash is an ink flipbook; the procedural stroke is retired; the effects row is replaced by §5 above.
3. **Lapse §6.3:** a relit kill's stroke is its own, not "today's kill". Nothing else in §6.3 changes.
4. **Ink flipbooks §3, §5, §7, §10:** the clip list, the seed rule and the weights point here.

## 10. Testing

- **Unit.** `nextSlashClip`: never the last clip for any roll, every other clip over an equal share, all four from a cold start, a 2,000-stroke run with no repeat, and bad rolls (1, negative, NaN) stay in the list. `isComboStep` on and off the fifth steps and at zero. The cross-cut pair composites under 1. `relitInkWidthPx`: stroke height in word-heights, no stretch with the word, combo tiers. `burstCount` by scale and on out-of-range scales. `visualParams` per level with the three new fields. The token parity test, without `--duration-slash`.
- **Sheet parity.** The existing suite now runs over fourteen sheets. The four slash sheets must share one cell and frame count and must be four different files.
- **End to end.** The three keystone flows are unchanged and must stay green.
- **Manual.** `docs/qa/2026-12-05-ink-follow-through-phase-1-checklist.md`: frozen captures of each kind of kill at each level, the four-kill burst, the no-repeat rule observed in play, and the frame timing.

## 11. What this leaves

- **Judgements for the owner, from the captures** (PRD §8): that a relit kill is told from a kill with the label covered, and that four kills in a burst read as four.
- **The label sits on the relit stroke.** The `relit` text and the relit glyph are drawn at the word's centre, over the middle of the stroke. That is the existing layout; whether the label should move is a tuning question, not decided here.
- Tracked in the PRD: the miss (R11, R12), sound (R13), the bigger moments (R14 to R17).
