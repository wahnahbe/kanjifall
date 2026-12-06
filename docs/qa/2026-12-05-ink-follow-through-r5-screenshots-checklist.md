# Ink follow-through, R5, the README screenshots — QA checklist

R5 of `docs/superpowers/specs/2026-12-05-ink-follow-through-prd.md`: the
two screenshots the README shows are current. No code changed. This records
how each picture was taken, so it can be taken again.

Browser: `kanjifall-e2e` (port 5183, `data/e2e.db`) only, never the dev
config, which writes to the real study database.

**How they were taken (2026-12-06).**

- A temporary Playwright script on system Brave, headless, 1280×800 at a
  device scale of 1, opened `?seed=42&mode=reading&pool=n5` on a test
  database deleted just before, so the run is a first run.
- Effects `full`, `crt` off: what a new player has without
  `prefers-reduced-motion`. Sound was off in the stored settings; it draws
  nothing.
- The page's clock was stepped by the script, 40 ms at a time, so a frame
  could be taken a known time after a moment.
- Each picture is one frame of the running game, as it was drawn. Nothing
  was placed on the stage by the script and nothing was edited afterwards.

## 1. The pictures

| Check | Expected | Observed | Result |
|---|---|---|---|
| `gameplay.png` shows the ink (R5) | The kill's brushed stroke | Two brushed strokes cross where 一 was cleared, with the neon flare behind them and `×20!` over them. The picture on `main` had no ink in it at all. | PASS |
| `ceremony.png` shows the ink (R5) | The ensō around the new word | The brushed ring, whole, around 今, with its cyan fringe and glitch lines. The picture on `main` had no ring. | PASS |
| Taken last | After every requirement that draws | Taken after R20 merged (wahnahbe/kanjifall#20). R6 and R23 draw nothing. | PASS |
| Same size as before | 1280×800 | Both 1280×800, 8-bit RGB. | PASS |
| The README describes what is shown | Alt text matches the picture | Both alt texts rewritten to name the ink. | PASS |
| `title.png` | Current, or retaken | Not used by the README. Taken again and compared: the same screen, differing only in where the drifting ghost words were. `TitleScreen.tsx` has not changed since it was taken. Left as it is. | PASS, unchanged |

## 2. What each picture is

**`gameplay.png`.** Wave 4, score 6,586, three lives. A bot typed each
word's reading, and let each fall 86% of the way to the floor first, so
that four words were in the air at once, as in the picture this replaces.
The frame is 190 ms after the twentieth clear in a row. The word cleared
was 一; its reading and gloss, いち and "one", are beside the buffer. The
bot had then typed いま and not yet pressed Enter, so 今 is locked. 何 and
人 are falling.

Fourteen such moments were captured in waves 2 to 7, six frames each from
40 to 250 ms after the kill. This one was chosen by eye.

**`ceremony.png`.** The first word of the first ceremony of a first run,
今, "1 of 2". Nothing has been typed. The frame is from the part of the
ensō's clip where the ring is whole.

## 3. What they do not show

- **A fifth kill, not a usual one.** Every fifth clear in a row is a
  cross-cut with the `×N!` flash (PRD R8). The other four are one stroke.
  The picture shows the game at its loudest.
- **The ring does not stay.** The ensō's clip is 2.2 s: it is drawn,
  glitches and breaks up. A player who reads the ceremony for longer than
  that sees it without the ring, which is the picture on `main`.
- **The ink's exact age in `ceremony.png` was not recorded.** The frame is
  400 ms of page time after the script first stepped the clock, and the
  clip starts when its sheet has decoded, which the script did not time.
- **Everything else the ink does.** No miss, no floor ink, no lapse, no
  wave-clear stroke, no perfect-wave mark, no seal. Each has captures in
  its own phase's proof; the README has two pictures.
- **Not at `reduced` or `off`.** The README shows `full`. At `off` there is
  no ink to show.

## 4. Gates

| Gate | Result |
|---|---|
| `npm run check` | 99 files, 1,105 tests pass. No code changed. |
| End-to-end, frame timing, effects matrix | Not re-run: nothing that runs changed. Two images, two alt texts and this document. |
| The real study database | Not opened. `data/kotoba.db` still dated 2026-12-05 15:09. |
