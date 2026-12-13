# Ink Backdrops and Two Small Marks — Design Spec

**Date:** 2026-12-09
**Status:** Implemented on `wip/blender-backdrops-clips`.
**Scope:** A still, brushed backdrop behind the play field for each word pool, and ink for two moments that had only words: a heart given back by a perfect wave, and a new best on the results screen. Presentation only. No engine, data or server changes, no new settings, no new sounds.
**Builds on:** `2026-12-05-ink-flipbooks-design.md` (the brush, the two styles, the DOM player), `2026-12-05-ink-moments-design.md` (the perfect wave's ensō, the tier seal, a clip that stays), `2026-10-07-visual-identity-second-pass-design.md` (§3.1 the atmosphere and its brightness ceiling, §6 the effects contract) and `2026-08-15-visual-identity-design.md` (the colour order, the legibility rules). §6 lists what it amends in them; those files are not edited by this branch.

## 1. Purpose

Every level was played on the same ground. The atmosphere gives the field depth but no place: N5 and N2 look alike until a word appears. And two moments the game already announces had no stroke of their own, in a game where every other moment has one.

- **Each pool gets a place:** a few strokes of far landscape standing on the kill line, in the brush the kill slash is drawn with.
- **A heart given back** gets a flick of ink through its pip.
- **A new best** gets a stroke pulled under its line.

### Non-goals

- **Scenery that competes.** A backdrop is the quietest thing on the screen. If it can be noticed while reading a word, it is wrong (§2.3).
- **Animation.** A backdrop is a still. Nothing in it moves, drifts or glitches.
- **A backdrop per run type.** Mixed runs, imported lists and revenge rounds share one (§2.1).
- **New state.** Both marks decorate something the game already says in words at every effects level.

## 2. The backdrops

### 2.1 One motif per pool

| Pool | File | Motif | Where the ink is |
|---|---|---|---|
| N5 | `backdrop-n5.webp` | Far hills: two of them, one behind the other | Low, left and right; the middle is open between where they die away |
| N4 | `backdrop-n4.webp` | Reeds at the water's edge, and the far bank | The reeds in the bottom-left corner; the bank low on the right |
| N3 | `backdrop-n3.webp` | A pine leaning in from the right | Along the right edge, its trunk partly past it; three boughs reach in |
| N2 | `backdrop-n2.webp` | A torii, and the hill behind it | The torii low at the left edge; the hill low on the right |
| anything else | `backdrop-open.webp` | A far shore across open water | A few dry level pulls along the floor |

"Anything else" is a mixed run, an imported list and a revenge round (`backdropFor`). A revenge round does not get its own: it is short, it is already told apart by its notice line and its ending, and its words come from every level.

The motifs build: bare hills, then water and reeds, then a tree, then something made.

### 2.2 How one is drawn

`scripts/blender/ink_backdrops.py`, beside the flipbook scripts and importing the brush from `ink_brush.py` unchanged: the same bundles of bristles with the same ink reserve, dryness and grain. A backdrop is a list of strokes, each with a `tone` (how much ink the brush carried) and a layer.

- **Two layers.** `far` strokes are blurred by 2.2 px when packed, as ink bleeds into wet paper; `near` strokes keep their bristles. A hill is three pulls: its outline, and two wider, drier, paler pulls under it that follow it down, always on the far layer, which is the hill's mass thinning into mist.
- **The picture is 10 by 3.75 units at 160 px a unit:** 1600×600, its bottom edge the kill line. The five lanes are at x = ±3.5, ±1.75 and 0.
- **Packed as an alpha mask,** not as shaded ink: white, with the ink (alpha times the bristle's grey) in the alpha channel, normalised so the heaviest ink is 1 and quantised to 48 steps. The game shows it at 8% of a token at most, about twenty steps of an 8-bit screen, so more could not be seen.
- **Mist at the foot.** Every picture thins toward the kill line, to 40% of itself on it, over the lowest 0.7 units. That is how a hill is left standing in ink wash, and it is where the field is busiest: the approach, the floor's glow and the miss reveal. The far shore is drawn standing off the line for the same reason.
- **Only the top edge is faded out.** The sides are the screen's edges, which the pine stands past.
- **Deterministic:** every backdrop has its own seed.

```bash
blender -b --factory-startup --python scripts/blender/ink_backdrops.py -- --backdrop n5 --quality final
```

Names: `n5`, `n4`, `n3`, `n2`, `open`. Each takes a few seconds. Per-layer renders go to `.cache/ink/`.

| File | Bytes |
|---|---|
| `backdrop-n5.webp` | 32,882 |
| `backdrop-n4.webp` | 21,576 |
| `backdrop-n3.webp` | 22,090 |
| `backdrop-n2.webp` | 19,132 |
| `backdrop-open.webp` | 11,902 |

107,582 bytes in `public/fx/backdrop/`, which is its own folder: the 4 MB ceiling on `public/fx/ink/` is the flipbooks'. A run fetches one of them.

### 2.3 The contrast budget

Words fall in front of the picture and are read all the way down, so the budget is set by text, not by taste. The picture is `--color-ink-faint` at **`BACKDROP_ALPHA` = 0.08** where its ink is heaviest, at `full`. A test computes, from the palette, on each of the field's three ground colours:

- a falling word (`--color-ink`) keeps more than nine tenths of its contrast across the heaviest stroke;
- a word that has gone dark (`--color-ink-dim`) stays above 8:1;
- the lift in relative luminance is under 0.01, against the atmosphere's ceiling of about 0.08 (second-pass §3.1);
- the miss reveal's faint ink, the dimmest text the field sets and one tuned to 4.5:1 on the bare ground, still clears 4.5:1 on the base and deep grounds, which is where it stands. This is the figure that binds: at 0.09 it holds by a hair, at 0.12 it fails.

**Measured on screen.** The palette is not what a word is read against: the atmosphere's washes and shaft have already lifted the ground. So the layer was also measured in the running game at 1280×800, the atmosphere alone, with and without the picture, pixel by pixel over the field:

| | Ink covers | Largest lift (relative luminance) | A word at its worst pixel | A dark word at its worst | Faint ink in the floor band |
|---|---|---|---|---|---|
| N5 | 5.2% of the field | 0.0050 | 14.1:1 (14.7:1 without) | 7.3:1 (7.6:1) | 3.96:1 (4.00:1) |
| N4 | 2.3% | 0.0042 | 15.5:1 (16.4:1) | 8.0:1 (8.5:1) | 4.25:1 (4.49:1) |
| N3 | 1.9% | 0.0060 | 14.1:1 (15.3:1) | 7.3:1 (7.9:1) | 4.47:1 (4.69:1) |
| N2 | 2.7% | 0.0044 | 15.1:1 (15.8:1) | 7.8:1 (8.2:1) | 4.25:1 (4.49:1) |
| open | 2.0% | 0.0050 | 14.7:1 (15.5:1) | 7.6:1 (8.0:1) | 4.53:1 (4.57:1) |

- **No word is ever read at less than it already was somewhere.** The bare field's own minimum is 14.1:1, where the shaft is brightest; no backdrop takes a word under that. The most any pixel costs a word is 9%.
- **The faint ink on the floor is the honest weak point, and it was one before.** The atmosphere alone already has faint ink under 4.5:1 across the brightest parts of the floor band (4.00:1 at the foot of the shaft). The picture takes at most a further 0.24 off, where the reeds and the torii stand; the mist at the foot (§2.2) is there to keep that small. A lapse's reveal is large text (its reading is 0.75 of a word's height), for which 3:1 is the floor; its 11 px tag is not.
- At `reduced` every figure is half of this.

**Light and dark stay the game's.** The picture has no light in it: no moon, no lamp, nothing in `--color-system` and nothing in vermillion, so nothing in it can be taken for a lit word, an approach tint or a swell. It has no letterform (second-pass §2: letterforms behind live words are semantic noise). It does not use a circle, which here means a perfect wave, a new word or a cleared run. It is drawn in the faint ink token, the colour of dead ink, and at a twelfth of its strength.

### 2.4 Runtime

- **`src/render/inkBackdrop.ts`**: pure. The five backdrops, `backdropFor(pool)`, the image's size, `BACKDROP_ALPHA`.
- **`src/ui/InkBackdrop.tsx`**: fetches the pool's image when a run on it begins (`new Image()`, once a session per image) and renders one `div` when it has loaded. The image is a CSS **mask** over `background-color: var(--color-ink-faint)`, so the colour is read from the token when it is painted and a theme recolours it with no redraw. Until the image has loaded, and for good if it fails (one warning, no refetch), nothing is rendered: an unloaded mask would paint the layer in the flat token.
- **`src/ui/Atmosphere.tsx`** mounts it as the last layer of `.atmosphere-depth`, in the game scene only, for the pool `App` hands it. CSS owns the backdrop (first spec §5.1): it is DOM under the transparent stage, never Pixi.
- **Layout** (`index.css .atmosphere-backdrop`): as wide as the screen, standing on the top of the machine band, `min(37.5vw, 62vh)` tall. At 8:3 that is undistorted until the window is wide and short, where the picture is flattened rather than let climb the field.

| | `full` | `reduced` | `off` |
|---|---|---|---|
| Backdrop | Peak 0.08 | Peak 0.04 (the atmosphere's half) | Not mounted, not fetched |

It scales with `visualParams.atmosphereAlpha` by sitting inside the layer that already does; no new visual param.

## 3. A heart given back

**What was there.** When a perfect wave gives a lost heart back (`heartRestored`), the HUD's wave mark reads `perfect · heart back`, the pip comes on and pops for 480 ms, a voice plays, and the perfect wave's ensō is brushed beside the wave header over 1200 ms.

**What is added.** `tick`: one short flick through the pip that came back, pressed low on the left and lifted to a point. It is the relit stroke at a quarter of the size, because it is the same event: something that had gone out is back.

- **It works with the ensō, not beside it.** The ensō is the moment's one large mark, at the centre of the HUD. The tick is at the far right, 2.75rem square against the ensō's 3.5rem and with its middle under the pip, and lasts 480 ms, the pip's own pop, so it is gone before the circle has finished being drawn. A test holds that it is under half the ensō's life.
- **Under the pip.** The canvas is laid over the returning pip and under the row, so the pip, which is the state, is never covered. What shows is the heel of the stroke in the open field under the row and its lifted end above the pip.
- **Ink, not vermillion.** The pip is vermillion; a vermillion stroke in the HUD is a wrong answer's.

| | `tick` |
|---|---|
| Cell | 128×128, drawn 1.0 unit square |
| Glitch sheet | 12 cells, 512×384, 23,188 bytes |
| Calm sheet | 3 cells, 5,482 bytes |
| Played over | 480 ms (`burstMs`) |
| Seed | 67 |

## 4. A new best

**What was there.** The results screen's `New best · was N` line, in the accent, as text.

**What is added.** `underline`: one stroke pulled under the line, left to right, pressed at the heel and running dry toward its tail. Like the seal it is a mark left on a document, so it **stays** (`INK_STAYS`): drawn, torn once, settled whole. Unlike the seal it is brushed, not carved. It is in the ink colour with the system fringe, as the seal is; an underline in vermillion is the target's. A run can earn both marks; they are two small marks on two different lines, and the seal is the stronger (0.9 against 0.8).

| | `underline` |
|---|---|
| Cell | 384×64, drawn 3.0 by 0.5 units |
| Glitch sheet | 12 cells, 768×384, 38,354 bytes |
| Calm sheet | 4 cells, 6,936 bytes |
| Played over | 480 ms (`burstMs`), then it holds |
| Seed | 79 |

The canvas is out of flow under the line, 118% of its width, so the line does not move when it arrives.

## 5. Effects matrix

| Moment | `full` | `reduced` | `off` |
|---|---|---|---|
| Heart back | Label + pip + `tick`, glitch, 0.85 + fringe | Label + pip + calm `tick`, 0.425 | Label + pip |
| New best | Line + `underline`, glitch, 0.8 + fringe | Line + calm `underline`, 0.4, no fringe | Line |

No renderer path branches on the effects level by name; the components read `inkAlpha` and `inkGlitch`.

`public/fx/ink/` is 3,992,180 bytes with the four new sheets and their JSON (88,571 bytes of it new): under the PRD's 4 MB ceiling by 7,820 bytes if a megabyte is a million. The next clip will not fit without the ceiling being raised or a sheet being repacked.

## 6. What this amends

Not edited in place on this branch, to keep it mergeable beside five others; they should be when it lands.

- **First spec, Non-goals** ("no backgrounds-as-images") and **second pass, Non-goals** ("Illustration or sprite art", already amended for the flipbooks): the backdrops are images drawn offline and committed.
- **Second pass §3.1**, the atmosphere's layers: a seventh, the backdrop, above the vignette. **§6**, the effects table: the row in §2.4 above.
- **Flipbooks spec §3 and §7**, **moments spec §3.1 and §7**: the two clips, `INK_STAYS` now naming two, the weights above.

## 7. Testing

- **Unit** (`inkBackdrop.test.ts`): `backdropFor`; the four palette figures of §2.3; each image is a WebP with alpha at the declared size and under 80 kB; the script's table names the same five. (`inkFlipbook.test.ts`): the two clips join every sheet-parity check; the underline stays; the tick is gone with the pip's pop.
- **Component** (`InkBackdrop.test.tsx`): nothing until the image loads; the pool's image only; no fetch outside the game scene, without a pool, or at `off`; the old picture is not shown for a new pool; a failed image costs the picture, warns once and is not refetched. (`Hud.test.tsx`, `ResultsScreen.test.tsx`): each mark per level, absent at `off` with the words still there.
- **In the running game.** Captured at 1280×800 on each backdrop at `full` and `reduced` with words falling, and the lift measured on screen with and without the layer.
