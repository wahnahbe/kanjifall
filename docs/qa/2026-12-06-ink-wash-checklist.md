# The ink wash — QA checklist

Verifies `docs/superpowers/specs/2026-12-05-ink-moments-design.md` §3.3
against the running app: the stroke that closed a wave and ended a lost run
is replaced by a wash over the whole field. The owner asked for it after
playing the build: the stroke "just doesnt fit the scene", and the
replacement should be "something that covers the screen and is different
from a slash". Both moments, and an ink wash, were the owner's choices.

Browser: `kanjifall-e2e` (port 5183, `data/e2e.db`) only, never the dev
config, which writes to the real study database.

**How this was walked (2026-12-06).**

- **The clip, before the game.** Three drafts were rendered and laid out as
  contact sheets. The first drew as loose hair with gaps and never covered
  its cell; the second covered it and swayed in a slow S. The third is the
  one shipped (`.cache/proof/wash/final-contact.png`,
  `calm-contact.png`).
- **In the game, on a stepped clock.** A temporary Playwright script on
  system Brave, headless, opened `?seed=42&mode=reading&pool=n5`, stopped
  the stage's ticker, called `playWaveClear()` and `playRunEnd(false)` and
  stepped the effects by hand, with a screenshot at each age. Once at
  `full` and once at `reduced` at 1280×800, and at `full` at 2200×900 and
  800×1000. What the stage added was read from its own effect list, not
  from the pictures. Captures are in `.cache/proof/wash/a/` with
  `report.json`.

## 1. The clip

| Check | Expected | Observed | Result |
|---|---|---|---|
| Covers its cell | No gap between bristles once the brush has passed | Draft 1 failed this. In the shipped sheet cells 5 to 8 are 96 to 97% inked (the rest is the faded edge guard), then it tears. | PASS |
| Not a slash | No taper, no heel, no diagonal | Square at both ends, straight down, as wide as the cell. | PASS |
| Ends empty | The glitch sheet's last cell has no ink; the calm sheet ends whole and the stage fades it | Cells 23 and 24 are empty. The calm sheet's cell 7 is whole, and in the `reduced` captures the field is clear again by 550 ms. | PASS |
| Sheets match the table | `INK_SHEETS.wash` 24 cells, 4 columns, 512×320; calm 7 cells, 3 columns | `inkFlipbook.test.ts` reads both JSON files and compares. | PASS |
| Ink assets ≤ 4 MB | Under 4,000,000 bytes | 3,903,609 bytes under `public/fx/ink/`. `wash` 672,996, `wash-calm` 88,508, two JSON files 13,880. `sweep` and `sweep-calm` (461,281 with JSON) are deleted. Packed like the other clips the wash alone was 2.0 MB; see the spec for the two packing options that brought it down. | PASS |

## 2. Wave clear

| Check | Expected | Observed | Result |
|---|---|---|---|
| What is added, `full` | One sprite, `wash`, ink colour, alpha 0.3, no fringe | One sprite: `ink-wash-00`, `#f6f1e6`, alpha 0.30, at (640, 0), unrotated. Field 1280×688, sprite 1395×722. | PASS |
| Covers the field | No bare edge at left, right or top | The veil reaches all three, and the floor, at 125 ms. The 4% guard falls outside the field (unit test). | PASS |
| Reads as a wash | Comes down from the top, tears, dries | 50 ms: the top three fifths, with a ragged leading edge. 125 ms: the whole field. 200 to 350 ms: level bands thrown sideways and dropped. 425 ms: streaks and dashes. 500 ms: a few dashes. 575 ms: empty. | PASS |
| Gone in time | Empty by 600 ms; the pause between waves stays 1500 ms | Life 600 ms; nothing waits for it. Unit test: "the wave-clear wash is gone long before the next wave can begin". | PASS |
| `reduced` | Calm sheet, half alpha | `ink-wash-calm-00`, alpha 0.15. Comes down with a ragged edge and fades; nothing torn. | PASS |
| `off` | No ink | `inkAlpha` is 0 and `pushInkStroke` adds nothing, as for every clip. Not captured. | PASS (by code) |
| No page errors | None | 0 in every scene. | PASS |

## 3. Run lost

| Check | Expected | Observed | Result |
|---|---|---|---|
| What is added, `full` | One sprite, `wash`, vermillion, alpha 0.45, turned half round, anchored at the floor | `ink-wash-00`, `#ff2a3c`, alpha 0.45, at (640, 688), rotation 3.142. Life 1200 ms. | PASS |
| Rises from the floor | The red comes up, not down | 100 ms: the bottom third. 250 ms: the whole field. 400 to 700 ms: bands. 850 ms: dashes. 1000 ms: a few. 1150 ms: empty. | PASS |
| Words stay in front | A word still on the field is drawn over the wash in its own colour | 女 is on the field in every capture, white, unrecoloured. | PASS |
| `reduced` | Calm sheet, half alpha | `ink-wash-calm-00`, `#ff2a3c`, alpha 0.225. | PASS |
| A cleared run is unchanged | The ensō, as before | `playRunEnd(true)` is untouched by this change. Not captured again. | PASS (by code) |

## 4. Not a flash

| Check | Expected | Observed | Result |
|---|---|---|---|
| Luminance change under 0.1 | Ink at 0.3 and vermillion at 0.45 over the ground each move relative luminance by less than 0.1 (WCAG 2.3.1's threshold for a flash) | Unit test "a wash over the whole field is a veil, not a flash" computes both. | PASS |
| No fringe | The additive cyan fringe is not drawn for this clip at any level | One sprite per moment at `full`, where every other stroke adds two. | PASS |

## 5. Other window shapes

| Window | Field | Wave clear at 200 ms | Run lost at 400 ms | Result |
|---|---|---|---|---|
| 1280×800 | 1280×688 | Covered | Covered | PASS |
| 2200×900 | wide | Covered. Bristles are wider than drawn; reads as a broader brush. | Covered | PASS |
| 800×1000 | tall | Covered. Bristles are finer. | Covered | PASS |

## 6. Regression

| Check | Observed | Result |
|---|---|---|
| `npm run check` | 100 files, 1,145 tests, typecheck and lint clean. | PASS |
| `npm run e2e` (system Brave, temporary config) | 3 of 3. | PASS |

The first e2e run failed 2 of 3: the test database still held words from
the capture session above, and the server had opened it before the suite's
setup deleted the file. Run again, on a new file, it passed. The suite's
setup can lose that race whenever a preview has used `data/e2e.db` since
the last run; that was so before this change and is not fixed here.

## 7. Not checked

- **By ear and eye at speed.** The captures are stills from a stepped
  clock. Whether the wash feels right at full speed, and whether ink at 0.3
  is strong enough, is the owner's to say after playing.
- **The run's notice line.** The old stroke was placed to miss it. The wash
  passes behind it. No capture had the line showing.
- **`off`**, and a cleared run: by code only, as noted.
