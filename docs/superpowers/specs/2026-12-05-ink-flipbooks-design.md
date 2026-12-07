# Ink Flipbooks — Design Spec

**Date:** 2026-12-05
**Status:** Implemented. The three clips shipped in wahnahbe/kanjifall#11 and wahnahbe/kanjifall#12; the calm style (§4) and this document are phase 0 of `2026-12-05-ink-follow-through-prd.md` (R1, R4).
**Scope:** The brushed ink that plays on a kill, on a miss and behind the acquisition ceremony: what each clip is, how it is drawn, how it plays at each effects level, and why its numbers are what they are. Presentation only. No engine, data or server changes.
**Builds on:** `2026-10-07-visual-identity-second-pass-design.md` (the motion grammar §4.1, the moments of play §4.3, the effects contract §6, the flicker rule §7.7), which this spec amends in three places (§9), and `2026-08-15-visual-identity-design.md` (the colour order and the legibility rules).

## 1. Purpose

The second pass declared "brushed ink lit as neon" and drew its kill as a hairline: a displaced bar a few pixels tall, with droplets and a flare carrying the moment. The ink half of the identity was still thin where the player looks most often.

This spec gives three moments a real brush stroke, drawn bristle by bristle, that glitches apart as it leaves: the ink is the body, and the tearing and the cyan fringe are the light.

- **The kill** gets a slash across the word.
- **The miss** gets the streak the word fell down and the ink it drives out along the floor.
- **The acquisition ceremony** gets an ensō brushed around the new word.

### Non-goals

- **Game state.** All three are decoration. The word's removal, the miss reveal, the pip and the ceremony's text are state and do not depend on any of this.
- **New colours.** The sheets are greyscale ink with alpha. Colour is always a palette token multiplied over them.
- **Simulation.** See the first row of §2.

## 2. Decisions log

| Decision | Choice | Rejected | Why |
|---|---|---|---|
| How the ink is made | Drawn in Blender's Grease Pencil, one stroke per bristle, every cell its own drawing | Fluid simulation (Mantaflow ink in water), built first and shipped in the first commit of #11 | The owner's verdict on the simulation: "more watery drops than ink slashes or glitches". A simulated splash has no stroke and no direction |
| How it glitches | The glitch is geometry: bristles are cut along horizontal bands and the bands are thrown sideways, dropped, echoed and interlaced, then snapped to a coarsening grid | A shader or filter over a clean stroke | One animation that is both the slash and the glitch, which is what was asked for; nothing to compute at runtime |
| The neon | A second copy of the clip in `--color-system`, additive, a little to one side and one frame ahead | Baking cyan into the sheet | Colour stays in tokens; the two copies disagree exactly where the stroke tears |
| Asset form | A WebP sprite sheet and a Pixi spritesheet JSON per clip, committed | Rendering at runtime; video | A kill never waits on anything; a sheet is one decode |
| `reduced` | A calm style of each clip: the same stroke, drawn and then faded, nothing torn, no fringe | No ink at `reduced`; the glitch at half opacity (what first shipped) | Owner's decision (PRD Q1). `reduced` is where reduced-motion players start, and half opacity is still a tearing form |
| The flash rule | Amended to allow the glitch at `full` only (§4.3) | Toning the glitch down to three steps | Owner's decision (PRD Q2). The glitch is the effect; `reduced` and `off` stay strict |
| The old hairline slash | Still plays under the ink in this phase; retired in phase 1 | — | Owner's decision (PRD Q3, R9). Out of scope here |

## 3. The clips

| | Slash | Floor | Ensō |
|---|---|---|---|
| Moment | `wordKilled` | `wordMissed` | A ceremony card mounts |
| Drawn as | One stroke at 16°, pressed at the heel, frayed at the tip, flecks thrown forward | The streak the word fell down, two sweeps along the floor, two shorter spurts upward | A circle in one stroke, 80% of the way round, left open |
| Cell | 512 × 256 | 512 × 192 | 384 × 384 |
| Glitch clip | 24 cells | 24 cells | 40 cells |
| Calm clip | 5 cells | 6 cells | 9 cells |
| Life | `--duration-burst` (480 ms) | `--duration-slow` (600 ms) | `--duration-linger` (2200 ms) |
| Colour | `--color-ink` | `--color-danger` | `--color-ink` |
| Peak alpha at `full` | 0.85 | 0.9 | 0.3 |
| Placed | Centred on the word | Standing on the kill line at the word's x | Centred a little above the middle of the ceremony |
| Size | The wider of 4.6 word-heights and 1.7 word-widths, plus 8% per combo tier (four tiers) | 9 word-heights wide | `min(92vh, 94vw)` square |
| Varied by | A half-turn, at random | A mirror, at random | Nothing |
| Layer | Pixi stage, above the floor and its glows, below the words | Same | A DOM canvas inside the ceremony overlay |

**Amended 2026-12-05 (phase 1).** The kill now has four slashes and a stroke of its own for a relit kill, and a fifth-step combo plays two. `2026-12-05-ink-kill-design.md` describes them; the Slash column above is the first of the four. **Amended 2026-12-05 (phase 2).** The miss has a second clip, `snuff`, for a lit or dark word on the floor, and a wrong answer has `strike`, on the buffer in the DOM. `2026-12-05-ink-miss-design.md` describes both; the Floor column above is now the lesson's miss only. **Amended 2026-12-06 (phase 4).** Two more clips: `sweep`, one long stroke for a cleared wave and, mirrored in vermillion, for a lost run; and `seal`, the mark pressed beside a cleared tier. The ensō is also played on the stage for a cleared revenge round and beside the wave number after a perfect wave. `2026-12-05-ink-moments-design.md` describes all four.

**Why the alphas are under 1.** Words must stay the brightest thing on the field (first spec §3.1). The slash is ink-coloured and cuts behind neighbouring words, so it stops at 0.85. The floor ink is the dimmest ink there is, danger red on the dark ground behind the floor's own glow, so it runs high at 0.9; the miss reveal is drawn over it. The ensō sits around the ceremony's text, and the lines below the word are small and dim, so it stays at 0.3 and is gone before the word has been typed.

**Why only a mirror or a half-turn.** The glitch bands are horizontal in the cell. Any other rotation would tilt them, and a scanline that is not level stops reading as one.

**Why the ensō is not in Pixi.** The ceremony is a DOM overlay, 88% opaque, over the stage. Anything Pixi drew would sit under it.

## 4. Two styles

### 4.1 Glitch

The whole performance. The stroke is drawn in its first few cells, tears, snaps back whole for a beat, then breaks up for good: the ink dries back, the grid coarsens, and the last cells fade to nothing, so the clip ends on an empty cell and nothing has to clean up after it. The fringe copy runs one frame ahead at 60% of the ink's alpha, offset by a tenth of a word-height on the stage and 5 px in the ensō's cell.

### 4.2 Calm

The same strokes from the same seed with nothing torn: no bands, no grid, no drying back. A calm clip is only the cells in which the stroke is being drawn, plus one with every stroke whole.

- The drawn cells play at the pace of the glitch clip, so the brush moves at one speed in both styles: the slash is down in about 80 ms, the floor ink in about 125 ms, the ensō in about 440 ms.
- The last cell then holds and fades over what is left of the same life, slowly at first (`1 − x²`): forms leave accelerating, as `--ease-drain` does.
- There is no fringe. The fringe exists to disagree with the ink where it tears, and nothing tears.

### 4.3 The glitch and the flicker rule

Second-pass §4.1 and §7.7 cap a flicker at three brightness steps, each under 300 ms, never repeating, and gone at `reduced`. The glitch changes its pattern far more often than that: every other cell on the stage clips (25 times a second for the slash, 20 for the floor), every cell in the ensō (18 times a second).

It is allowed, at `full` only, because it is a different thing from what that rule was written for, and because it is bounded:

- **A flicker is light changing: a whole element stepping in brightness. A glitch is a form being displaced:** bands of one stroke thrown sideways and snapped to a grid. The stroke's brightness does not step; where it is does.
- **It is confined to the ink flipbooks.** Never a word, never the HUD, never anything that carries state.
- **It is local and brief.** One clip per event, never looped, at most 600 ms on the stage. The ensō runs 2200 ms at 0.3 opacity.
- **It never plays at `reduced` or `off`.** `prefers-reduced-motion` selects `reduced` at first run, so a player who asked their system for less motion never sees it.

**What was and was not checked.** The areas involved are small: a slash cell at the 52 px reference word size is about 240 × 120 px, of which the ink is a fraction. That is under the size at which WCAG 2.3.1 counts a flash as general (roughly 341 × 256 px at 1024 × 768). The ensō is large on screen, but at 0.3 opacity over the dark overlay its ink reaches a relative luminance of about 0.08, under the 0.10 step that definition needs. These are estimates from cell sizes and alphas. **No photosensitivity analysis tool has been run on the game**, and this spec does not claim conformance; `reduced` is the supported answer for anyone who needs one.

### 4.4 Effects contract

These rows join the second-pass table (§6). `visualParams` carries them as `inkAlpha` and `inkGlitch`.

| Element | Kind | `full` | `reduced` | `off` |
|---|---|---|---|---|
| Kill slash ink | decoration | Glitch clip with fringe, 0.85 | Calm clip, no fringe, 0.425 | None |
| Floor impact ink | decoration | Glitch clip with fringe, 0.9 | Calm clip, no fringe, 0.45 | None |
| Ceremony ensō | decoration | Glitch clip with fringe, 0.3 | Calm clip, no fringe, 0.15 | Absent |

**Amended 2026-12-05 (phase 2).** The floor impact row is now the lesson's miss. A lapse and a second drop play `snuff` (no fringe at any level), and a wrong answer plays `strike`: their rows are in `2026-12-05-ink-miss-design.md` §6. **Amended 2026-12-06 (phase 4).** The rows for wave clear, the perfect wave, the end of a run and the tier seal are in `2026-12-05-ink-moments-design.md` §7.

Changing the level takes effect on the next kill, miss or ceremony card; an effect already playing finishes in the style it started in.

## 5. Authoring

`scripts/blender/ink_brush.py` draws; `scripts/blender/ink_flipbooks.py` owns the command line, the render and the packing. Blender 5.3, headless.

- **A stroke is a bundle of bristles.** Each bristle carries an ink reserve from two scales of value noise, so neighbouring bristles run dry together and leave streaks of bare ground toward the tail. Each unbroken run of a bristle is one Grease Pencil stroke with its own radius, opacity and grey.
- **A clip is a timeline per cell:** `glitch` strength, `erode` (how far the ink has dried back) and `snap` (the grid it is quantised to), over strokes that each have a path, a width and `heads` (how far the brush has got on each cell).
- **A calm clip is derived, not authored.** `calm()` takes a clip, keeps the cells in which its strokes are drawn plus one, zeroes the three timelines and makes the cell a single band. The single band matters: a glitch clip's bristles are cut where its bands meet even before anything moves, which shows as seams that jump from cell to cell.
- **Rendering.** EEVEE, orthographic camera, transparent film, Standard view transform so the greys authored are the greys in the sheet. Each cell is rendered at four times its size and averaged down premultiplied, which antialiases hair-thin bristles better than the engine's own filter.
- **Packing.** The shading is lifted so the brightest ink sits near white, because the game multiplies a token over it. An edge guard fades anything the glitch throws at the cell's border, except on the side the clip is anchored to. Empty texels keep a neutral grey so bilinear filtering never drags a dark edge in. WebP at quality 90 with lossless alpha.
- **Determinism.** Everything is seeded (`--seed`, default 7). Re-rendering a glitch clip that has not been edited reproduces its sheet byte for byte; this was checked for the slash when the script was generalised and again when the calm clips were added. A calm clip must be rendered with its glitch clip's seed, or it is a different stroke. **Amended 2026-12-05 (phase 1).** Each clip now carries its own seed in `ink_brush.py`, and a calm clip takes its glitch clip's by construction; `--seed` is only an override.

```bash
blender -b --factory-startup --python scripts/blender/ink_flipbooks.py -- --clip slash --quality final
```

Clip names: `slash`, `slash-2`, `slash-3`, `slash-4`, `relit`, `floor`, `snuff`, `strike`, `enso`, and each with `-calm`. `npm run dev` serves a viewer at `/scripts/blender/ink-preview.html` that plays both styles with the game's own timing.

## 6. Runtime

- **`src/render/inkFlipbook.ts`**: pure numbers. `INK_SHEETS` and `INK_CALM_SHEETS` restate each sheet's geometry so the DOM player needs one image and no fetch; `inkFrameIndex` and `inkCalmFrame` map progress through a life to a cell and an alpha; the alphas and size rules of §3 live here.
- **`src/render/inkTextures.ts`**: loads a sheet's frames through Pixi's `Assets`, once, keyed by sheet. `tryInkFrames` is synchronous on purpose: a kill never waits for a decode and then plays its ink late.
- **`src/render/PixiStage.ts`**: `pushInkStroke` plays one stroke in the style the effects level asks for. Glitching, it is two sprites, the fringe under the ink; calm, it is one. The stage warms the sheets for the current level at construction and again when the setting changes.
- **`src/ui/InkEnso.tsx`**: a canvas of one cell that CSS stretches. **Amended 2026-12-05 (phase 2).** The player described here now lives in `src/ui/inkCanvas.ts`, shared with the wrong answer's strike; `InkEnso` calls it. It tints each cell on a scratch canvas (multiply the token in, cut back to the cell's alpha) and draws the fringe, then the ink. The ceremony mounts it with a `key` per card so each new word gets its own circle. `data-ink-style` on the canvas says which style is playing. **Amended 2026-12-06 (phase 4).** The player takes an optional life, and a clip named in `INK_STAYS` (the seal) is held on its last cell at full alpha, in both styles, instead of fading.

**Failure.** A sheet that fails to load logs once and is not refetched; the effect that wanted it plays without it. Nothing here can block a kill, a miss or a ceremony.

## 7. Weight

| Sheet | Size |
|---|---|
| `ink-slash.webp` | 299 KB |
| `ink-floor.webp` | 254 KB |
| `ink-enso.webp` | 672 KB |
| `ink-slash-calm.webp` | 60 KB |
| `ink-floor-calm.webp` | 53 KB |
| `ink-enso-calm.webp` | 120 KB |

About 1.5 MB with the JSON, against the PRD's ceiling of 4 MB for `public/fx/ink/`. **Amended 2026-12-05 (phase 1).** The three new slashes and the relit stroke bring it to 2.78 MB; their weights are in `2026-12-05-ink-kill-design.md` §8. **Amended 2026-12-05 (phase 2).** `snuff` and `strike` bring it to 2.93 MB (`2026-12-05-ink-miss-design.md` §8). Only one style of the two stage clips is decoded in a session unless the setting is changed mid-run; the ensō's sheet loads the first time a ceremony shows. **Amended 2026-12-06 (phase 4).** `sweep` and `seal` bring it to 3.59 MB (`2026-12-05-ink-moments-design.md` §3.1). The stage now also decodes the sweep, and the ensō for a capped run. **Amended 2026-12-06 (the wash).** `wash` replaces `sweep` and brings it to 3.90 MB (3,903,609 bytes; `2026-12-05-ink-moments-design.md` §3.3). It is the heaviest sheet, and the reason the packer can now quantise a clip's alpha.

## 8. Testing

- **Unit.** `inkFrameIndex` and `inkCalmFrame` across a life, at the edges and on bad input. `slashInkWidthPx` at its floor, on a wide word and per combo tier. Every ink alpha strictly between 0 and 1. `visualParams` per level, including `inkGlitch`.
- **Sheet parity.** For each of the six sheets: the image exists, the animation is the one Pixi is asked for with the declared frame count, every frame sits on the declared grid inside the image, a glitch clip ends empty and a calm clip does not, and a calm clip was packed at its glitch clip's frame rate. A re-render that changes a clip fails here until the constants follow.
- **Component.** The ensō is one cell and hidden from assistive tech; it plays `glitch` at `full` and `calm` at `reduced` at the alphas in §4.4; it is absent at `off`; each ceremony card gets a fresh canvas; the ceremony is whole without it.
- **End to end.** The three keystone flows are unchanged and must stay green.
- **Manual.** `docs/qa/2026-12-05-ink-follow-through-phase-0-checklist.md` records the walk at each level and the frame timing.

## 9. Amendments to the second-pass spec

Made in place in `2026-10-07-visual-identity-second-pass-design.md`, each marked with its date:

1. **Non-goals, "Illustration or sprite art":** the ink flipbooks are sprite art, drawn offline and committed. Everything else is still procedural.
2. **§4.1 and §7.7, the flicker rule:** a glitching form is not a flicker, under the bounds in §4.3 above.
3. **§6, the effects table:** the three rows in §4.4 above.

## 10. What this leaves

Done in phase 1 (`2026-12-05-ink-kill-design.md`): slash variants (R7), combo escalation (R8), retiring the hairline slash (R9), a stroke of its own for a relit kill (R10). Done in phase 2 (`2026-12-05-ink-miss-design.md`): floor ink that tells a lapse from a lesson (R11) and the wrong answer's strike (R12). Done in phase 3 (`2026-12-05-ink-sound-design.md`): sound for the slash, the splash, the strike and the wave beat (R13).
