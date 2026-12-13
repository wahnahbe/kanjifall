"""Brushed ink that glitches apart: the clips, drawn in Grease Pencil.

Nothing here is simulated. A brush stroke is a bundle of bristles, each a
Grease Pencil stroke of its own, so the ink runs dry the way a real brush
does: neighbouring bristles give out together and leave streaks of bare
ground toward the tail. Every cell is a separate drawing, which is what lets
the glitch be geometry instead of a filter: the bristles are cut along
horizontal bands and the bands are thrown sideways, dropped, echoed and
interlaced, then everything is snapped to a coarsening grid until it breaks
into stair-steps and scan bars.

  slash  one stroke cut across a word                         (kill)
  relit  a rising stroke, pressed low and lifted to a point   (kill of a dark word)
  floor  a streak slammed into the floor, swept out both ways (miss)
  snuff  a dab pressed on the floor and a thread climbing off (miss of a lit or dark word)
  strike a short dry scratch                                  (wrong answer)
  enso   a circle brushed around a new word                   (ceremony, perfect wave, run cleared)
  wash   a wide flat brush pulled down the whole field        (wave clear, run lost)
  seal   a square seal, stamped, which stays                  (tier cleared)
  tick   a short flick lifted through a pip                   (a heart given back)
  underline one stroke pulled under a line, which stays       (a new best)

The kill has four slashes (`slash`, `slash-2` ... `slash-4`): the same kind
of stroke from a different hand each time, so two kills in a row are never
the same picture.

The bands are horizontal in the cell, so the game may mirror a clip or turn
it half way round, and nothing else.

Each clip also has a calm version (`slash-calm`, ...): the same strokes from
the same seed, drawn and left whole. That is what plays for someone who has
asked for less motion, and the game fades it out itself.

Imported by ink_flipbooks.py, which owns the command line and the packing.
"""

import math
import os

import bpy
import numpy as np

# Every clip is authored at 128 px per unit, so a bristle is the same
# hairline in all of them.
PX_PER_UNIT = 128
DEFAULT_SEED = 7  # a clip that names no seed of its own
U_MAX = 1.16  # a stroke overshoots its nominal end: the frayed tip


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def ramp(frames, start, lo, hi, power=1.0):
    """0 until `start`, then lo -> hi by the last frame."""
    out = [0.0] * start
    n = frames - start
    out += [lo + (hi - lo) * (i / (n - 1)) ** power for i in range(n)]
    return tuple(out)


class ValueNoise:
    """Tileable 2D value noise in [0, 1]."""

    def __init__(self, rng, size=64):
        self.table = rng.random((size, size))
        self.size = size

    def __call__(self, x, y):
        x, y = np.broadcast_arrays(np.asarray(x, np.float64), np.asarray(y, np.float64))
        xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
        fx, fy = x - xi, y - yi
        fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
        n, t = self.size, self.table
        top = t[xi % n, yi % n] * (1 - fx) + t[(xi + 1) % n, yi % n] * fx
        bottom = t[xi % n, (yi + 1) % n] * (1 - fx) + t[(xi + 1) % n, (yi + 1) % n] * fx
        return top * (1 - fy) + bottom * fy


def along_path(centre):
    """Unit tangent and left-hand normal at each point of a polyline."""
    d = np.gradient(centre, axis=0)
    tangent = d / np.linalg.norm(d, axis=1, keepdims=True)
    return tangent, np.stack([-tangent[:, 1], tangent[:, 0]], axis=1)


# ---------------------------------------------------------------- clips ----
#
# A clip is: the cell (`units`, and the y its bottom edge sits at), a
# per-cell timeline (`glitch` strength, `erode` how far the ink has dried
# back, `snap` the grid it is quantised to), and its strokes. A stroke is a
# `path(u)` returning (centre, tangent, normal) for u in [0, U_MAX], a
# width, and `heads`: how far along the brush has got on each cell after the
# stroke's `start` (past the end of `heads` it is fully drawn). The ink
# starts running dry at `dry_from` along the stroke, by `dry_run`.

SLASH_ANGLE = math.radians(16)  # the line every kill has been cut along since the second pass

# What happens to a kill stroke over its 24 cells: drawn in three, torn in
# the next five, snaps back whole for a beat, then breaks up for good.
KILL_TIMELINE = dict(
    frames=24, hold=2,
    glitch=(0.0, 0.0, 0.15, 0.55, 1.0, 1.0, 0.85, 0.7, 0.3, 0.12, 0.1, 0.2,
            0.6, 0.8, 0.55, 0.4, 0.55, 0.7, 0.8, 0.9, 1.0, 1.0, 1.0, 1.0),
    erode=(0.0,) * 9 + (0.02, 0.04, 0.07, 0.1, 0.14, 0.18, 0.23, 0.29, 0.36,
                        0.44, 0.53, 0.63, 0.74, 0.86, 0.95),
    snap=(0.0,) * 12 + (0.012, 0.016, 0.02, 0.024, 0.03, 0.036, 0.042, 0.05,
                        0.058, 0.066, 0.075, 0.085),
)


def slash_clip(seed=7, angle=SLASH_ANGLE, length=2.9, bow=0.08, hook=0.07, sway=0.0,
               half_width=0.19, shift=-0.08, **brush):
    """One stroke cut across a word. The defaults are the first slash; the
    others change the hand: how steep, how long, which way it bows, how hard
    it was set down, how much ink the brush carried (`brush` goes to the
    stroke: taper, dry_from, dry_run)."""
    direction = np.array([math.cos(angle), math.sin(angle)])
    normal = np.array([-direction[1], direction[0]])
    slope = math.tan(angle)

    def path(u):
        along = (u - 0.5) * length
        # A shallow bow, and a small hook where the brush was set down.
        side = bow * (4 * u * (1 - u) - 0.6) - hook * (1 - smooth(0.0, 0.12, u))
        if sway:
            side = side + sway * np.sin(u * math.tau)
        centre = along[:, None] * direction[None, :] + side[:, None] * normal[None, :]
        centre[:, 0] += shift  # leaves room past the tip for the flecks it throws
        return centre, np.broadcast_to(direction, centre.shape), np.broadcast_to(normal, centre.shape)

    def scatter(rng, spread):
        x = rng.uniform(-1.7, 1.6)
        return x, x * slope + rng.normal(0, spread)

    return dict(
        units=(4.0, 2.0), bottom=-1.0, seed=seed, **KILL_TIMELINE,
        scatter=scatter,
        strokes=[dict(path=path, half_width=half_width, bristles=170, points=200, flecks=70,
                      start=0, heads=(0.2, 0.52, 0.8, 1.0), **brush)],
    )


def slash_variant(**hand):
    return lambda: slash_clip(**hand)


def relit_clip():
    """Clearing a word that had gone dark: not a cut but a rising stroke,
    the brush pressed low on the left and lifted through the word to a
    point. It climbs steeply where every slash runs shallow, so it is told
    from them by its line alone. The game never turns or mirrors it: the
    light comes on upward."""
    p0, p1, p2 = np.array([-0.55, -0.8]), np.array([0.12, -0.5]), np.array([0.45, 0.8])

    def path(u):  # a quadratic curve: setting off sideways, then up
        centre = ((1 - u) ** 2)[:, None] * p0 + (2 * u * (1 - u))[:, None] * p1 + (u ** 2)[:, None] * p2
        return (centre, *along_path(centre))

    return dict(
        units=(3.0, 2.75), bottom=-1.25, seed=13, **KILL_TIMELINE,
        strokes=[dict(path=path, half_width=0.2, taper=0.82, dry_from=0.3, dry_run=0.5,
                      bristles=140, points=170, flecks=44,
                      # Two thirds of a slash's length: keep the grain of the ink the same size.
                      grain=1.9 / 2.9,
                      start=0, heads=(0.22, 0.56, 0.84, 1.0))],
    )


def floor_clip():
    """A word hitting the floor: the streak it fell down, and the ink it
    drove out of the impact, along the floor to either side and up in two
    shorter spurts. Every stroke is pressed at the impact and frays away
    from it. The cell's bottom edge is the floor, so nothing may be drawn
    below y = 0."""

    def streak(u):  # bottom up: pressed hard at the floor, frayed at the top
        centre = np.stack([0.02 + 0.05 * u + 0.03 * np.sin(u * 5.0), 0.07 + 1.15 * u], axis=1)
        return (centre, *along_path(centre))

    def sweep(reach, lift, power):
        def path(u):
            centre = np.stack([math.copysign(0.05, reach) + reach * u,
                               0.105 + lift * np.clip(u, 0, None) ** power], axis=1)
            return (centre, *along_path(centre))
        return path

    def spurt(degrees, length):
        angle = math.radians(degrees)
        def path(u):  # thrown up and out, already starting to fall
            centre = np.stack([0.04 * math.cos(angle) + math.cos(angle) * length * u,
                               0.1 + math.sin(angle) * length * u - 0.16 * u * u], axis=1)
            return (centre, *along_path(centre))
        return path

    strokes = [
        dict(path=streak, half_width=0.085, taper=0.8, bristles=80, points=120, flecks=12,
             start=0, heads=(0.6,)),
        dict(path=sweep(-1.55, 0.2, 2.2), half_width=0.095, taper=0.62, bristles=110, points=170,
             flecks=30, start=1, heads=(0.3, 0.62, 0.86, 1.0)),
        dict(path=sweep(1.3, 0.26, 2.0), half_width=0.085, taper=0.62, bristles=100, points=150,
             flecks=26, start=1, heads=(0.34, 0.66, 0.88, 1.0)),
        dict(path=spurt(34, 0.85), half_width=0.06, taper=0.7, bristles=60, points=100,
             flecks=14, start=1, heads=(0.45, 0.85, 1.0)),
        dict(path=spurt(142, 0.68), half_width=0.055, taper=0.7, bristles=56, points=90,
             flecks=12, start=1, heads=(0.5, 0.88, 1.0)),
    ]
    frames = 24
    return dict(
        units=(4.0, 1.5), bottom=0.0, frames=frames, hold=2, floor=0.0,
        glitch=(0.0, 0.0, 0.2, 0.6, 1.0, 1.0, 0.8, 0.5, 0.2, 0.1, 0.15, 0.5,
                0.8, 0.6, 0.4, 0.55, 0.7, 0.8, 0.9, 1.0, 1.0, 1.0, 1.0, 1.0),
        erode=ramp(frames, 9, 0.02, 0.95, 1.5),
        snap=ramp(frames, 12, 0.012, 0.085, 1.2),
        strokes=strokes,
    )


def snuff_clip():
    """A word that was lit, or had already gone dark, hitting the floor:
    nothing splashes. The brush is pressed flat where the light was, and
    one thread of ink climbs off it and wavers, running dry as it goes, the
    way smoke leaves a wick. It is narrow and tall where the floor impact is
    wide and low, so the two are told apart by their outline alone. It is
    drawn slowly, ticks once as the light goes and once more, and then
    dries back from the top instead of breaking up. The cell's bottom edge
    is the floor, so nothing may be drawn below y = 0."""

    def dab(u):  # the press: short, flat, left to right
        centre = np.stack([-0.2 + 0.4 * u, 0.06 + 0.012 * np.sin(u * 3.0)], axis=1)
        return (centre, *along_path(centre))

    def thread(u):  # straight off the dab, swaying wider the higher it gets
        sway = (0.02 + 0.17 * np.clip(u, 0, None)) * np.sin(u * 7.6 + 0.5)
        centre = np.stack([0.01 + 0.08 * u + sway, 0.09 + 1.46 * u], axis=1)
        return (centre, *along_path(centre))

    frames = 24
    return dict(
        units=(2.0, 2.0), bottom=0.0, seed=23, frames=frames, hold=2, floor=0.0,
        glitch=(0.0, 0.0, 0.35, 0.6, 0.15, 0.04, 0.04, 0.04, 0.06, 0.08, 0.4, 0.6,
                0.2, 0.12, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.0),
        erode=ramp(frames, 9, 0.02, 0.95, 2.6),
        snap=ramp(frames, 16, 0.012, 0.07, 1.2),
        strokes=[
            dict(path=dab, half_width=0.07, taper=0.5, dry_from=0.4, dry_run=0.4,
                 bristles=60, points=70, flecks=3, grain=0.4 / 2.9,
                 start=0, heads=(0.55, 1.0)),
            # Thin, and dry from a third of the way up: it ends in separate hairs.
            dict(path=thread, half_width=0.042, taper=0.72, dry_from=0.3, dry_run=0.36,
                 bristles=40, points=180, flecks=3, grain=1.7 / 2.9,
                 start=1, heads=(0.1, 0.22, 0.36, 0.5, 0.64, 0.78, 0.9, 1.0)),
        ],
    )


def strike_clip():
    """A wrong answer: one short scratch with a brush that is almost dry,
    so it is a few separate hairs more than a stroke. It runs downhill where
    every slash runs up, is drawn in two cells and is gone in eleven. The
    smallest ink in the game, and the quietest."""
    angle = math.radians(-6)
    direction = np.array([math.cos(angle), math.sin(angle)])
    normal = np.array([-direction[1], direction[0]])
    length = 1.5

    def path(u):
        along = (u - 0.5) * length
        side = 0.025 * (4 * u * (1 - u) - 0.6)
        centre = along[:, None] * direction[None, :] + side[:, None] * normal[None, :]
        centre[:, 0] -= 0.05
        return centre, np.broadcast_to(direction, centre.shape), np.broadcast_to(normal, centre.shape)

    def scatter(rng, spread):
        x = rng.uniform(-0.8, 0.75)
        return x, x * math.tan(angle) + rng.normal(0, spread * 0.5)

    return dict(
        units=(2.0, 0.5), bottom=-0.25, seed=37, frames=11, hold=2,
        glitch=(0.0, 0.0, 0.3, 0.9, 0.5, 0.15, 0.5, 0.8, 1.0, 1.0, 1.0),
        erode=(0.0, 0.0, 0.0, 0.0, 0.05, 0.12, 0.22, 0.36, 0.55, 0.75, 0.95),
        snap=(0.0,) * 6 + (0.012, 0.02, 0.03, 0.04, 0.05),
        scatter=scatter,
        strokes=[dict(path=path, half_width=0.085, taper=0.3, dry_from=0.0, dry_run=0.5,
                      bristles=18, points=110, flecks=5, grain=length / 2.9,
                      start=0, heads=(0.45, 1.0))],
    )


def enso_clip():
    """An enso: the circle drawn in one breath, here around a new word. It
    is left open, as they are, with the frayed tail reaching for the start.
    It is drawn slowly, holds, ticks twice, and is gone before the word has
    been typed."""
    radius, sweep = 1.08, math.tau * 0.8

    def path(u):
        theta = math.radians(215) - sweep * u  # from lower left, clockwise over the top
        r = radius * (0.975 + 0.05 * u)
        centre = np.stack([r * np.cos(theta), r * np.sin(theta)], axis=1)
        return (centre, *along_path(centre))

    frames = 40
    return dict(
        units=(3.0, 3.0), bottom=-1.5, frames=frames, hold=1,
        glitch=(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.1, 0.15, 0.5, 0.9, 0.7,
                0.25, 0.08, 0.06, 0.08, 0.1, 0.55, 0.75, 0.3, 0.1, 0.1, 0.15, 0.3,
                0.5, 0.7, 0.6, 0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 1.0, 1.0,
                1.0, 1.0, 1.0, 1.0),
        erode=ramp(frames, 19, 0.02, 0.95, 1.4),
        snap=ramp(frames, 24, 0.012, 0.085, 1.2),
        # A full brush: it carries its ink most of the way round.
        strokes=[dict(path=path, half_width=0.13, taper=0.55, dry_from=0.52, dry_run=0.5,
                      bristles=130, points=420, flecks=36,
                      # Twice the slash's length: keep the grain of the ink the same size.
                      grain=radius * sweep / 2.9,
                      start=0, heads=(0.1, 0.26, 0.44, 0.6, 0.74, 0.86, 0.95, 1.0))],
    )


def wash_clip():
    """A wash laid over the whole field: a wave cleared (in ink, from the
    top) or a run lost (in vermillion, turned half way round, so it climbs
    from the floor). One wide flat brush, loaded, set down above the top
    edge and pulled straight down past the bottom one. It is wider than the
    cell, so the ink runs off both sides, and it is the only clip whose cell
    is meant to be stretched to what it covers. The brush is loaded, so the
    wash reaches the bottom whole and the field is covered. Then it dries
    back the way all the ink here does, the thin places first, and what is
    left on the way out is streaks.

    Nothing snaps back whole in this one: a stroke that tears and returns is
    a flicker when it is the size of the screen. The glitch stays low while
    the wash is whole and rises only as the ink leaves."""
    width, height = 4.0, 2.5

    def path(u):
        centre = np.stack([0.02 * np.sin(u * 4.0), (height + 0.12) - (height + 0.2) * u], axis=1)
        return (centre, *along_path(centre))

    def scatter(rng, spread):
        return rng.uniform(-width / 2 + 0.1, width / 2 - 0.1), rng.uniform(0.15, height - 0.1)

    frames = 24
    return dict(
        units=(width, height), bottom=0.0, seed=71, frames=frames, hold=2,
        glitch=(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.08, 0.15, 0.25, 0.35, 0.3, 0.3,
                0.4, 0.5, 0.55, 0.6, 0.7, 0.8, 0.9, 1.0, 1.0, 1.0, 1.0, 1.0),
        erode=ramp(frames, 8, 0.02, 0.97, 1.2),
        snap=ramp(frames, 14, 0.012, 0.085, 1.2),
        scatter=scatter,
        strokes=[dict(path=path, half_width=2.25, taper=0.0, blunt=True,
                      # Loaded: nearly every bristle reaches the bottom. The streaks
                      # come from the ink drying back, not from the brush running out.
                      dry_base=0.03, dry_from=0.3, dry_run=0.2,
                      bristles=380, points=200, flecks=0,
                      # A brush twenty times a slash's width has twenty times its bristles'
                      # worth of streaks, not the slash's few made wider. Its bristles do
                      # not wander by a twentieth of that width, nor does it swell by one.
                      streaks=6.0, wander=0.006, swell=0.008,
                      start=0, heads=(0.12, 0.32, 0.54, 0.76, 0.96, 1.1))],
    )


def seal_clip():
    """A seal pressed beside the line that says a tier was cleared: a square
    frame with 上 ("up") cut inside it. It is not drawn, it is stamped: every
    stroke is whole in the first cell. Then it tears twice and settles, and
    unlike every other clip it stays: its last cell is the seal, whole, and
    nothing dries back. Its lines are carved, not brushed: blunt at both
    ends and inked nearly all the way, with one corner worn where two of
    them give out together. Small: it is shown at a few lines of text high."""
    a = 0.56  # half the frame's side

    def line(p0, p1):
        p0, p1 = np.array(p0, dtype=float), np.array(p1, dtype=float)

        def path(u):
            # The whole stroke fits between its ends: no tip past the corner.
            centre = p0[None, :] + (u / U_MAX)[:, None] * (p1 - p0)[None, :]
            return (centre, *along_path(centre))
        return path

    def stroke(p0, p1, half_width, bristles, fray=0.12):
        reach = float(np.linalg.norm(np.array(p1, dtype=float) - np.array(p0, dtype=float)))
        return dict(path=line(p0, p1), half_width=half_width, taper=0.06, blunt=True, fray=fray,
                    dry_base=0.07, dry_from=0.5, dry_run=0.16,
                    bristles=bristles, points=max(40, int(reach * 80)), flecks=0,
                    grain=reach / 2.9, start=0, heads=(1.0,))

    frames = 14
    return dict(
        units=(1.5, 1.5), bottom=-0.75, seed=53, frames=frames, hold=2, stays=True,
        glitch=(0.0, 0.0, 0.5, 1.0, 0.8, 0.4, 0.12, 0.3, 0.7, 0.4, 0.15, 0.2, 0.08, 0.0),
        erode=(0.0,) * frames,
        snap=(0.0, 0.0, 0.012, 0.024, 0.018, 0.012, 0.0, 0.012, 0.018, 0.012, 0.0, 0.012, 0.0, 0.0),
        strokes=[
            # The frame, in the order 口 is written, each side run past its corners.
            stroke((-a, a + 0.07), (-a, -a - 0.07), 0.07, 40),
            stroke((-a - 0.07, a), (a + 0.07, a), 0.07, 40),
            stroke((a, a + 0.07), (a, -a - 0.05), 0.07, 40, fray=0.55),
            stroke((-a - 0.07, -a), (a + 0.05, -a), 0.075, 42, fray=0.55),
            # 上: the upright, the short arm to its right, the base.
            stroke((-0.04, 0.37), (-0.04, -0.3), 0.075, 44),
            stroke((-0.02, 0.06), (0.32, 0.06), 0.065, 38),
            stroke((-0.36, -0.28), (0.36, -0.28), 0.08, 46),
        ],
    )


def tick_clip():
    """A heart given back by a perfect wave: one short flick through the pip
    that has just come on again, pressed low on the left and lifted to a
    point, the way the relit stroke is, because it is the same event at a
    smaller size: something that had gone out is back. It is the smallest
    stroke that is still a brush stroke, drawn in two cells, and it leaves
    while the perfect wave's enso, across the header from it, is still being
    drawn: the circle is the moment and this is its footnote. Never turned
    or mirrored: it rises."""
    p0, p1, p2 = np.array([-0.27, -0.3]), np.array([0.02, -0.24]), np.array([0.2, 0.36])

    def path(u):  # a quadratic curve: setting off sideways, then up
        centre = ((1 - u) ** 2)[:, None] * p0 + (2 * u * (1 - u))[:, None] * p1 + (u ** 2)[:, None] * p2
        return (centre, *along_path(centre))

    return dict(
        units=(1.0, 1.0), bottom=-0.5, seed=67, frames=12, hold=2,
        glitch=(0.0, 0.0, 0.3, 0.9, 0.5, 0.12, 0.1, 0.4, 0.7, 0.9, 1.0, 1.0),
        erode=(0.0, 0.0, 0.0, 0.0, 0.0, 0.04, 0.1, 0.2, 0.36, 0.55, 0.75, 0.95),
        snap=(0.0,) * 7 + (0.012, 0.02, 0.03, 0.04, 0.05),
        # No flecks: at the size of a pip a fleck is a stray pixel.
        # Less taper than the relit stroke: the pip covers its middle, so the
        # lifted end has to have a body of its own to be seen above it.
        strokes=[dict(path=path, half_width=0.06, taper=0.6, dry_from=0.35, dry_run=0.45,
                      bristles=40, points=90, flecks=0,
                      # A quarter of a slash's length: keep the grain of the ink the same size.
                      grain=0.8 / 2.9,
                      start=0, heads=(0.5, 1.0))],
    )


def underline_clip():
    """A new best on the results screen: one stroke pulled under the line
    that says so, left to right, pressed at the heel and running dry toward
    its tail. Like the seal it is a mark left on a document, so it stays:
    it is drawn, tears once, and settles whole. Unlike the seal it is
    brushed, not carved: it tapers and frays. It climbs a degree or two, as
    a line drawn by hand under a word does."""
    angle = math.radians(1.6)
    direction = np.array([math.cos(angle), math.sin(angle)])
    normal = np.array([-direction[1], direction[0]])
    length = 2.2

    def path(u):
        along = (u - 0.5) * length
        side = 0.02 * (4 * u * (1 - u) - 0.6)
        centre = along[:, None] * direction[None, :] + side[:, None] * normal[None, :]
        centre[:, 0] -= 0.1  # the frayed tip overshoots; keep it inside the cell
        return centre, np.broadcast_to(direction, centre.shape), np.broadcast_to(normal, centre.shape)

    def scatter(rng, spread):
        x = rng.uniform(-1.15, 1.1)
        return x, x * math.tan(angle) + rng.normal(0, spread * 0.4)

    frames = 12
    return dict(
        units=(3.0, 0.5), bottom=-0.25, seed=79, frames=frames, hold=2, stays=True,
        glitch=(0.0, 0.0, 0.0, 0.4, 0.9, 0.6, 0.2, 0.1, 0.35, 0.15, 0.05, 0.0),
        erode=(0.0,) * frames,
        snap=(0.0, 0.0, 0.0, 0.012, 0.02, 0.016, 0.012, 0.0, 0.012, 0.0, 0.0, 0.0),
        scatter=scatter,
        strokes=[dict(path=path, half_width=0.06, taper=0.5, dry_from=0.35, dry_run=0.5,
                      bristles=36, points=160, flecks=0, grain=length / 2.9,
                      start=0, heads=(0.3, 0.66, 1.0))],
    )


def calm(make):
    """The clip with nothing torn: only the cells in which its strokes are
    drawn, and one more with every stroke whole. No glitch, no drying back,
    no grid and no bands (a glitch clip's bristles are cut where its bands
    meet even before anything moves, which shows as seams that jump from
    cell to cell). There is nothing left to play after that; the game holds
    the last cell and fades it. Same strokes as the clip it comes from, as
    long as it is rendered with the same seed."""
    def clip():
        c = make()
        frames = max(s["start"] + len(s["heads"]) for s in c["strokes"]) + 1
        still = (0.0,) * frames
        return {**c, "frames": frames, "glitch": still, "erode": still, "snap": still, "whole": True}
    return clip


GLITCH_CLIPS = {
    "slash": slash_clip,
    # Long, thin and flat, bowing the other way: a fast cut with a light hand.
    "slash-2": slash_variant(seed=19, angle=math.radians(11), length=3.05, bow=-0.1, hook=0.02,
                             half_width=0.15, shift=-0.12, dry_from=0.12, dry_run=0.5),
    # Short, steep and heavy: a chop, set down hard, the brush still full.
    "slash-3": slash_variant(seed=31, angle=math.radians(22), length=2.5, bow=0.13, hook=0.11,
                             half_width=0.24, shift=-0.05, taper=0.4, dry_from=0.34, dry_run=0.5),
    # A dry brush that wavers: streaks most of its length.
    "slash-4": slash_variant(seed=43, length=2.85, bow=0.03, hook=0.05, sway=0.06,
                             half_width=0.2, taper=0.6, dry_from=0.04, dry_run=0.66),
    "relit": relit_clip,
    "floor": floor_clip,
    "snuff": snuff_clip,
    "strike": strike_clip,
    "enso": enso_clip,
    "wash": wash_clip,
    "seal": seal_clip,
    "tick": tick_clip,
    "underline": underline_clip,
}
CLIPS = {**GLITCH_CLIPS, **{f"{name}-calm": calm(make) for name, make in GLITCH_CLIPS.items()}}


# ---------------------------------------------------------------- brush ----

def build_stroke(rng, spec):
    """One stroke as arrays of shape (bristle, point). `margin` is how much
    ink a bristle has left at a point: it is drawn where that is > 0."""
    noise = ValueNoise(rng)
    bristles, points = spec["bristles"], spec["points"]
    grain = spec.get("grain", 1.0)
    # How fine the variation across the brush is. 1.0 changes nothing: every
    # clip but the wash is drawn exactly as before.
    streaks = spec.get("streaks", 1.0)
    u = np.linspace(0.0, U_MAX, points)
    v = np.linspace(-1, 1, bristles) + rng.normal(0, 0.4 / bristles, bristles)
    U, V = np.meshgrid(u, v)

    # Pressed down hard at the start, lifting off toward the tail.
    # (A blunt stroke is not: it is cut square at the start, as a carved line is.)
    blunt = spec.get("blunt", False)
    press = 1.0 if blunt else np.sqrt(smooth(0.0, 0.07, u))
    width = spec["half_width"] * press * (1 - spec.get("taper", 0.52) * np.clip(u, 0, 1) ** 1.4)
    width *= 1 + spec.get("swell", 0.1) * (noise(u * 7 * grain, 3.3) - 0.5)
    centre, tangent, normal = spec["path"](u)
    wander = spec.get("wander", 0.05) * (noise(V * 9 * streaks + 11, U * 5 * grain) - 0.5)
    lateral = width[None, :] * (V + wander)
    pos = centre[None, :, :] + lateral[:, :, None] * normal[None, :, :]

    # Ink reserve: broad streaks that run dry together, plus fine variation.
    ink = 0.62 * noise(V * 7 * streaks + 3, U * 3.2 * grain) + 0.38 * noise(V * 34 * streaks + 50, U * 9 * grain)
    # `fray` is how much of the tip gives out: all of it, unless the stroke says less.
    dry = (spec.get("dry_base", 0.21) + spec.get("dry_run", 0.56) * smooth(spec.get("dry_from", 0.2), 1.02, U)
           + 0.3 * np.abs(V) ** 3 + 0.9 * spec.get("fray", 1.0) * smooth(1.0, U_MAX, U))
    dry -= 0.16 * (1 - smooth(0.0, 0.2, U))  # the press at the start is loaded
    start = 0.02 * rng.random(bristles)[:, None] + (0.0 if blunt else 0.11) * V ** 2  # a rounded heel
    margin = np.where(U < start, -1.0, ink - dry)
    # Bristles do not arrive in a straight line while the stroke is drawn.
    lead = 0.07 * (noise(v * 11 * streaks + 90, 0.5) - 0.5) + 0.02 * rng.random(bristles)

    radius = np.maximum(width[None, :] / bristles * 1.5, 0.0032)
    radius = radius * (0.7 + 0.6 * rng.random(bristles)[:, None])
    load = noise(V * 13 * streaks + 21, U * 1.6 * grain)
    opacity = np.clip(0.42 + 0.75 * load + 0.15 * (rng.random(bristles)[:, None] - 0.5), 0.3, 1.0)
    grey = 0.7 + 0.3 * noise(V * 16 * streaks + 7, U * 2.5 * grain)

    # Flecks thrown off the brush: most from the tip, forward, the rest
    # sideways off the edges. (u it leaves at, where, fling, size, opacity)
    flecks = []
    for _ in range(spec["flecks"]):
        from_tip = rng.random() < 0.42
        fu = rng.uniform(0.98, 1.1) if from_tip else rng.uniform(0.18, 0.95)
        k = min(int(fu / U_MAX * (points - 1)), points - 1)
        sign = rng.choice([-1.0, 1.0])
        if from_tip:
            fling = tangent[k] * rng.uniform(0.08, 0.5) + normal[k] * rng.normal(0, 0.11)
            base = centre[k]
        else:
            fling = tangent[k] * rng.uniform(0.02, 0.2) + normal[k] * sign * rng.exponential(0.1)
            base = centre[k] + normal[k] * sign * width[k]
        flecks.append((fu, base, fling, 0.004 + 0.022 * rng.random() ** 4, 0.7 + 0.3 * rng.random()))
    return dict(U=U, pos=pos, margin=margin, lead=lead, radius=radius, opacity=opacity,
                grey=grey, flecks=flecks, centre=centre, normal=normal,
                start=spec["start"], heads=spec["heads"], bristles=bristles)


def build_strokes(clip, seed):
    # The first stroke takes the bare seed, as the slash always has.
    return [build_stroke(np.random.default_rng(seed if k == 0 else [seed, k]), spec)
            for k, spec in enumerate(clip["strokes"])]


# --------------------------------------------------------------- glitch ----

def glitch_plan(clip, strokes, seed, frame):
    """What the glitch does to one cell: horizontal bands with a sideways
    throw each, plus holes, scan bars and data blocks along the ink."""
    a = clip["glitch"][frame]
    rng = np.random.default_rng([seed, 1000 + frame // clip["hold"]])
    whole = clip.get("whole") or (clip.get("stays") and a == 0 and clip["snap"][frame] == 0)
    cuts = [clip["bottom"]]
    while cuts[-1] < clip["bottom"] + clip["units"][1]:
        # A whole cell is one band: a bristle is never cut where bands meet.
        # A whole clip is whole in every cell; a clip that stays (the seal)
        # is whole in every cell the glitch leaves alone, the held one included.
        cuts.append(cuts[-1] + (clip["units"][1] + 1.0 if whole else rng.uniform(0.025, 0.2)))
    n = len(cuts) - 1
    big = rng.random(n) < 0.42 * a
    dx = np.where(big, rng.choice([-1, 1], n) * rng.uniform(0.12, 0.62, n) * a,
                  rng.normal(0, 0.025, n) * a)
    drop = rng.random(n) < 0.1 * a
    echo = (rng.random(n) < 0.22 * a) & ~drop
    echo_dx = rng.choice([-1, 1], n) * rng.uniform(0.08, 0.3, n)
    interlace = rng.random(n) < 0.3 * a

    def on_ink(spread):
        if "scatter" in clip:
            return clip["scatter"](rng, spread)
        stroke = strokes[rng.integers(len(strokes))]
        k = rng.integers(len(stroke["centre"]))
        x, y = stroke["centre"][k] + stroke["normal"][k] * rng.normal(0, spread)
        return x, max(y, clip["bottom"] + 0.04)

    holes = [(*on_ink(0.2), rng.uniform(0.06, 0.28), rng.uniform(0.015, 0.06))
             for _ in range(int(round(a * 3)))]
    bars = [(*on_ink(0.16), rng.uniform(0.06, 0.4), int(rng.integers(1, 5)),
             rng.uniform(0.0035, 0.007), rng.uniform(0.45, 1.0))
            for _ in range(int(round(a * 6)))]
    blocks = [(*on_ink(0.13), rng.uniform(0.012, 0.07), rng.uniform(0.01, 0.035),
               rng.uniform(0.5, 1.0))
              for _ in range(int(round(a * 9)))]
    return dict(cuts=np.array(cuts), dx=dx, drop=drop, echo=echo, echo_dx=echo_dx,
                interlace=interlace, holes=holes, bars=bars, blocks=blocks)


def author_frame(clip, strokes, seed, frame):
    """One cell as a list of strokes: (xy, radius, opacity, grey, flat_caps)."""
    plan = glitch_plan(clip, strokes, seed, frame)
    erode = clip["erode"][frame]
    snap = clip["snap"][frame]
    floor = clip.get("floor")
    out = []

    def displace(xy):
        band = np.clip(np.searchsorted(plan["cuts"], xy[:, 1], side="right") - 1, 0, len(plan["dx"]) - 1)
        moved = xy.copy()
        moved[:, 0] += plan["dx"][band]
        alive = ~plan["drop"][band]
        # Interlaced bands lose every other scanline.
        alive &= ~(plan["interlace"][band] & (np.mod(xy[:, 1], 0.034) < 0.015))
        for cx, cy, hw, hh in plan["holes"]:
            alive &= ~((np.abs(moved[:, 0] - cx) < hw) & (np.abs(moved[:, 1] - cy) < hh))
        return moved, band, alive

    def snapped(xy):
        return xy if snap <= 0 else np.round(xy / snap) * snap

    def chunky(radius):
        """Once the stroke is on the grid its lines fatten toward pixels."""
        return radius if snap <= 0 else np.maximum(radius, snap * 0.3)

    def emit_runs(xy, radius, opacity, grey, key):
        """A bristle becomes one stroke per unbroken run inside one band."""
        edges = np.flatnonzero(np.diff(key) != 0) + 1
        for s, e in zip(np.concatenate([[0], edges]), np.concatenate([edges, [len(key)]])):
            if key[s] < 0 or e - s < 2:
                continue
            out.append((snapped(xy[s:e]), chunky(radius[s:e]), opacity[s:e], grey[s:e], snap > 0))
            if plan["echo"][key[s]]:
                ghost = xy[s:e].copy()
                ghost[:, 0] += plan["echo_dx"][key[s]]
                out.append((snapped(ghost), chunky(radius[s:e] * 0.8), opacity[s:e] * 0.42, grey[s:e], snap > 0))

    for stroke in strokes:
        local = frame - stroke["start"]
        if local < 0:
            continue
        heads = stroke["heads"]
        drawing_on = local < len(heads)
        head = heads[local] if drawing_on else U_MAX
        margin = stroke["margin"] - erode
        for i in range(stroke["bristles"]):
            reach = head + stroke["lead"][i] if drawing_on else U_MAX
            present = (margin[i] > 0) & (stroke["U"][i] <= reach)
            if not present.any():
                continue
            xy, band, alive = displace(stroke["pos"][i])
            # Thin toward where the ink gives out, so streaks end in points.
            taper = 0.3 + 0.7 * np.clip(margin[i] / 0.07, 0, 1)
            emit_runs(xy, stroke["radius"][i] * taper, stroke["opacity"][i], stroke["grey"][i],
                      np.where(present & alive, band, -1))

        for fu, base, fling, size, opacity in stroke["flecks"]:
            if head < fu:
                continue
            airborne = drawing_on and (local == 0 or heads[local - 1] < fu)
            centre = base + fling * (0.55 if airborne else 1.0)
            if floor is not None and centre[1] < floor + 2 * size:
                centre = np.array([centre[0], 2 * (floor + 2 * size) - centre[1]])  # off the floor
            moved, _, alive = displace(centre[None, :])
            if not alive[0] or erode * 1.25 > opacity * (0.5 + size * 20):
                continue
            unit = fling / (np.linalg.norm(fling) + 1e-9)
            stretch = size * (4.0 if airborne else 1.6)
            xy = np.stack([moved[0] - unit * stretch * 1.4, moved[0] + unit * stretch * 0.6])
            out.append((snapped(xy), np.array([size * 0.2, size]), np.full(2, opacity), np.full(2, 0.92), False))

    def flat_line(x0, x1, y, r, opacity):
        xy = np.array([[x0, y], [x1, y]])
        out.append((snapped(xy), np.full(2, r), np.full(2, opacity * (1 - erode)), np.full(2, 0.95), True))

    for cx, cy, hw, lines, r, opacity in plan["bars"]:
        for k in range(lines):
            flat_line(cx - hw, cx + hw, cy + (k - (lines - 1) / 2) * 0.022, r, opacity)
    for cx, cy, hw, hh, opacity in plan["blocks"]:
        r = 0.004
        for y in np.arange(cy - hh + r, cy + hh, r * 1.6):  # stacked into a solid
            flat_line(cx - hw, cx + hw, y, r, opacity)
    return out


# ---------------------------------------------------------------- scene ----

def cell_px(clip):
    return int(clip["units"][0] * PX_PER_UNIT), int(clip["units"][1] * PX_PER_UNIT)


def build_scene(clip, supersample):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("InkCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = max(clip["units"])
    cam = bpy.data.objects.new("InkCam", cam_data)
    cam.location = (0, clip["bottom"] + clip["units"][1] / 2, 5)  # looking down -Z: x right, y up
    scene.collection.objects.link(cam)
    scene.camera = cam
    # Grease Pencil is drawn by the GPU engines; flat ink needs no path tracer.
    scene.render.engine = "BLENDER_EEVEE"
    w, h = cell_px(clip)
    scene.render.resolution_x = w * supersample
    scene.render.resolution_y = h * supersample
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    # Standard, not AgX: the greys authored here are the greys in the sheet.
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "16"
    scene.frame_start = 1
    scene.frame_end = clip["frames"]
    return scene


def attribute(attrs, name, data_type, domain="POINT"):
    return attrs.get(name) or attrs.new(name, data_type, domain)


def commit(scene, frames):
    """One Grease Pencil object, one drawing per cell."""
    gp = bpy.data.grease_pencils.new("Ink")
    ob = bpy.data.objects.new("Ink", gp)
    scene.collection.objects.link(ob)
    mat = bpy.data.materials.new("Ink")
    bpy.data.materials.create_gpencil_data(mat)
    mat.grease_pencil.color = (1, 1, 1, 1)
    gp.materials.append(mat)
    layer = gp.layers.new("ink")
    layer.use_lights = False
    for f, strokes in enumerate(frames):
        drawing = layer.frames.new(f + 1).drawing
        if not strokes:
            continue
        sizes = [len(s[0]) for s in strokes]
        total = sum(sizes)
        drawing.add_strokes(sizes)
        xyz = np.zeros((total, 3), dtype=np.float32)
        xyz[:, :2] = np.concatenate([s[0] for s in strokes])
        rgba = np.ones((total, 4), dtype=np.float32)  # alpha 1: replace the material colour
        rgba[:, :3] = np.concatenate([s[3] for s in strokes])[:, None]
        flat = np.array([1 if s[4] else 0 for s in strokes], dtype=np.int8)
        attrs = drawing.attributes
        attrs["position"].data.foreach_set("vector", xyz.ravel())
        attribute(attrs, "radius", "FLOAT").data.foreach_set(
            "value", np.concatenate([s[1] for s in strokes]).astype(np.float32))
        attribute(attrs, "opacity", "FLOAT").data.foreach_set(
            "value", np.concatenate([s[2] for s in strokes]).astype(np.float32))
        attribute(attrs, "vertex_color", "FLOAT_COLOR").data.foreach_set("color", rgba.ravel())
        for cap in ("start_cap", "end_cap"):
            attribute(attrs, cap, "INT8", "CURVE").data.foreach_set("value", flat)
    print(f"[ink] {sum(len(s) for s in frames)} strokes over {len(frames)} drawings")
    return ob


def render_frames(name, frames_dir, supersample, seed, load_rgba, save_png):
    """Author, draw and render every cell into frames_dir as NNN.png at the
    cell size. Renders `supersample` times larger and averages down, which
    antialiases hair-thin bristles far better than the engine's own filter.
    `seed` None means the clip's own, which is what the game's sheets use."""
    clip = CLIPS[name]()
    if seed is None:
        seed = clip.get("seed", DEFAULT_SEED)
    strokes = build_strokes(clip, seed)
    frames = [author_frame(clip, strokes, seed, f) for f in range(clip["frames"])]
    scene = build_scene(clip, supersample)
    commit(scene, frames)
    os.makedirs(frames_dir, exist_ok=True)
    w, h = cell_px(clip)
    for f in range(clip["frames"]):
        path = os.path.join(frames_dir, f"{f:03d}.png")
        scene.frame_set(f + 1)
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        if supersample > 1:
            px = load_rgba(path)
            px[..., :3] *= px[..., 3:4]  # average premultiplied, or edges darken
            px = px.reshape(h, supersample, w, supersample, 4).mean(axis=(1, 3))
            alpha = px[..., 3:4]
            px[..., :3] = np.where(alpha > 1e-5, px[..., :3] / np.maximum(alpha, 1e-5), 1.0)
            save_png(px, path)
    print(f"[ink] rendered {clip['frames']} cells -> {frames_dir}")
