"""Ink-wash backdrops for KanjiFall, made in Blender.

One still per word pool: a few strokes of far landscape standing on the kill
line, brushed with the same bundle of bristles as the game's ink flipbooks
(ink_brush.py), so the place a level is played in belongs to the strokes
that are played on it.

  n5    far hills: two ridgelines, one behind the other
  n4    reeds at the water's edge, and the far bank
  n3    a pine leaning in from the right
  n2    a torii, and the hill behind it
  open  a far shore                     (mixed, imported lists, revenge)

Each is one motif, kept low and to the sides: words fall in five lanes down
the middle of the field and are read all the way down. Nothing here is
animated and nothing glitches.

A backdrop is packed as an alpha mask, white with the ink in its alpha (the
stroke's grey shading is folded in). The game uses it as a CSS mask over a
palette token, so its colour is whatever the token is when it is drawn, and
it is shown at a few percent of that: see src/render/inkBackdrop.ts.

Run headless, one backdrop at a time:

  blender -b --factory-startup --python scripts/blender/ink_backdrops.py -- \\
      --backdrop n5 --quality final

Stages: render (EEVEE, one PNG per layer) -> pack (WebP into
public/fx/backdrop/). Per-layer renders live in .cache/ink/ (gitignored).
"""

import argparse
import math
import os
import shutil
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ink_brush  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WORK = os.path.join(REPO, ".cache", "ink")
OUT = os.path.join(REPO, "public", "fx", "backdrop")

# How many times oversize a layer is rendered before it is averaged down.
QUALITY = {"draft": 1, "final": 4}

# The picture: 10 by 3.75 units, its bottom edge the kill line, drawn at 160
# px per unit. The five lanes are at x = -3.5, -1.75, 0, 1.75 and 3.5.
UNITS = (10.0, 3.75)
PX_PER_UNIT = 160
# The game shows a backdrop at a tenth of a pale token at most, which is some
# twenty steps of an 8-bit screen. More steps of alpha than this cannot be
# seen, and fewer steps pack smaller.
ALPHA_LEVELS = 48
# Far strokes are softened by this many px, as ink bleeds into wet paper;
# near ones keep their bristles.
FAR_BLUR_PX = 2.2
# The ink thins to this share of itself at the kill line, over this many
# units above it (the miss reveal stands in the lowest half unit).
FOOT_INK = 0.4
FOOT_MIST = 0.7
LAYERS = ("far", "near")


def through(points):
    """A path along a polyline, its corners cut round. Past its end (the
    brush's frayed tip, u > 1) it carries straight on."""
    pts = np.asarray(points, dtype=float)
    for _ in range(4):  # Chaikin: each pass cuts every corner
        q = 0.75 * pts[:-1] + 0.25 * pts[1:]
        r = 0.25 * pts[:-1] + 0.75 * pts[1:]
        pts = np.concatenate([pts[:1], np.stack([q, r], axis=1).reshape(-1, 2), pts[-1:]])
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    along = np.concatenate([[0.0], np.cumsum(seg)])
    length = float(along[-1])
    end_dir = (pts[-1] - pts[-2]) / np.linalg.norm(pts[-1] - pts[-2])

    def path(u):
        inside = np.clip(u, 0.0, 1.0) * length
        centre = np.stack([np.interp(inside, along, pts[:, 0]), np.interp(inside, along, pts[:, 1])], axis=1)
        centre = centre + (np.clip(u - 1.0, 0.0, None) * length)[:, None] * end_dir[None, :]
        return (centre, *ink_brush.along_path(centre))

    return path, length


def stroke(pts, half_width, tone=1.0, layer="near", **brush):
    """One brush stroke through `pts`. `tone` is how much ink the brush
    carried (far things are paler), `layer` whether it bleeds."""
    path, length = through(pts)
    spec = dict(path=path, half_width=half_width, flecks=0, start=0, heads=(),
                bristles=max(6, int(half_width * 420)), points=max(40, int(length * 70)),
                # Keep the grain of the ink the size it is in a kill slash.
                grain=length / 2.9)
    spec.update(brush)
    return dict(spec=spec, tone=tone, layer=layer)


def hill(rng, x0, x1, height, peak_at, tone, layer, half_width=0.1, rough=0.03, base=0.14):
    """A hill from x0 to x1, rising to `height` at `peak_at` (0..1 along it)
    and falling away: its outline in one pull, and under that two wider,
    drier, paler pulls that follow it down, which is the hill's mass thinning
    into mist. The pulls under the outline always bleed."""
    n = 11
    t = np.linspace(0.0, 1.0, n)
    rise = np.where(t < peak_at, ink_brush.smooth(0.0, peak_at, t), 1.0 - ink_brush.smooth(peak_at, 1.0, t))
    y = base + (height - base) * rise ** 1.2 + rough * rng.normal(0, 1, n) * rise
    x = x0 + (x1 - x0) * t
    out = [stroke(np.stack([x, np.maximum(y, 0.05)], axis=1), half_width, tone, layer,
                  taper=0.5, dry_from=0.15, dry_run=0.5)]
    for drop, widen, share, dry in ((2.0, 2.2, 0.72, 0.24), (5.0, 3.6, 0.46, 0.34)):
        under = np.maximum(y - drop * half_width * rise, 0.04)
        out.append(stroke(np.stack([x, under], axis=1), half_width * widen, tone * share, "far",
                          taper=0.6, dry_base=dry, dry_from=0.1, dry_run=0.5, streaks=2.0))
    return out


def water(x0, x1, y, tone, half_width=0.035):
    """One dry level pull: a waterline, a far bank."""
    mid = (x0 + x1) / 2
    return stroke([(x0, y), (mid, y - 0.02), (x1, y + 0.01)], half_width, tone, "near",
                  taper=0.6, dry_from=0.0, dry_run=0.7)


def hills():
    """N5. Two hills and nothing else: the far one high on the left and
    pale, the near one low on the right. The middle of the field is left
    open between where they die away."""
    rng = np.random.default_rng(105)
    return [
        *hill(rng, -5.3, 0.2, 1.3, 0.3, 0.7, "far", half_width=0.12),
        *hill(rng, 5.3, -0.8, 0.85, 0.24, 0.9, "near", half_width=0.1),
        water(5.2, 2.4, 0.1, 0.5),
    ]


def reeds():
    """N4. A stand of reeds in the water at the left edge, bent the way the
    wind has left them, three of them carrying a seed head, and a low far
    bank on the right. The blades are pulled with the side of the brush, a
    finger wide: at the strength a backdrop is shown, a hairline is not
    there at all."""
    rng = np.random.default_rng(104)
    out = [*hill(rng, 5.3, 0.8, 0.5, 0.2, 0.7, "far", half_width=0.08, rough=0.015)]
    # The stand's mass, pale and bled, behind the blades that draw it.
    out.append(stroke([(-5.2, 0.5), (-4.6, 0.62), (-4.0, 0.3)], 0.3, 0.5, "far",
                      taper=0.5, dry_base=0.3, dry_from=0.1, dry_run=0.4, streaks=2.0))
    heads = []
    for i in range(11):
        x = -5.0 + 0.1 * i + rng.normal(0, 0.03)
        tall = rng.uniform(1.0, 2.2) * (1.0 - 0.04 * i)
        lean = rng.uniform(0.05, 0.22) * tall
        out.append(stroke([(x, -0.05), (x + lean * 0.2, tall * 0.5), (x + lean, tall)],
                          rng.uniform(0.035, 0.06), rng.uniform(0.65, 1.0), "near",
                          taper=0.88, dry_from=0.3, dry_run=0.5, bristles=12))
        heads.append((x + lean, tall))
    # Seed heads: one short loaded dab along the top of a stem.
    for k in (1, 4, 8):
        x, y = heads[k]
        out.append(stroke([(x - 0.03, y - 0.3), (x, y - 0.02)], 0.055, 1.0, "near",
                          taper=0.1, dry_base=0.05, dry_from=0.6, dry_run=0.3, bristles=14, points=30))
    # Three blades that have broken over, and the dashes of water at the foot.
    for x, tall, reach in ((-4.9, 1.0, 0.6), (-4.55, 1.3, 0.8), (-4.2, 0.75, 0.55)):
        out.append(stroke([(x, -0.05), (x + reach * 0.25, tall), (x + reach, tall * 0.7)],
                          0.045, 0.8, "near", taper=0.9, dry_from=0.2, dry_run=0.6, bristles=12))
    out += [water(-5.1, -3.6, 0.09, 0.6, 0.04), water(-4.4, -3.3, 0.2, 0.45, 0.03)]
    return out


def pine():
    """N3. A pine leaning in from the right edge: the trunk in one heavy pull
    that partly stands past the edge, three boughs reaching into the field,
    and on each bough the needles, laid as fans of short dry strokes over a
    pale pull of the side of the brush."""
    rng = np.random.default_rng(103)
    out = [
        stroke([(5.0, -0.05), (4.68, 0.8), (4.84, 1.55), (4.6, 2.3), (4.7, 3.05)], 0.16, 1.0, "near",
               taper=0.62, dry_from=0.1, dry_run=0.5, wander=0.14, swell=0.3),
    ]
    boughs = (
        ((4.74, 1.18), (4.3, 1.38), (3.72, 1.2), 1.0),
        ((4.7, 2.0), (4.3, 2.2), (3.88, 2.1), 0.85),
        ((4.64, 2.74), (4.4, 2.9), (4.1, 2.84), 0.7),
    )
    for p0, p1, p2, size in boughs:
        out.append(stroke([p0, p1, p2], 0.045, 0.9, "near", taper=0.7, dry_from=0.2, dry_run=0.5))
        # The mass of the needles, pale, under the strokes that draw them.
        out.append(stroke([(p0[0] - 0.1, p0[1] + 0.16), (p1[0], p1[1] + 0.14), (p2[0] - 0.1, p2[1] + 0.12)],
                          0.17 * size, 0.6, "far", taper=0.4, dry_base=0.3, dry_from=0.1, dry_run=0.4, streaks=2.0))
        for t in np.linspace(0.2, 1.08, 5):
            cx, cy = p0[0] + (p2[0] - p0[0]) * t, p0[1] + (p2[1] - p0[1]) * t + 0.12
            for angle in np.radians(np.linspace(12, 168, 11) + rng.normal(0, 5, 11)):
                reach = rng.uniform(0.3, 0.46) * size
                out.append(stroke([(cx, cy), (cx + math.cos(angle) * reach, cy + math.sin(angle) * reach * 0.62)],
                                  0.02, rng.uniform(0.55, 0.95), "near",
                                  taper=0.9, dry_from=0.2, dry_run=0.5, bristles=5, points=24))
    return out


def torii():
    """N2. A torii low at the left: two posts leaning a little toward each
    other, the lintel across them lifted at its ends, the tie beam under it.
    Blunt strokes, as a built thing is, but brushed, not carved like the
    seal: they run dry. One far hill behind, off to the right."""
    rng = np.random.default_rng(102)
    left, right, top = -4.85, -3.98, 1.42
    post = dict(taper=0.12, blunt=True, fray=0.25, dry_base=0.12, dry_from=0.3, dry_run=0.4)
    return [
        *hill(rng, 5.3, 1.0, 1.0, 0.3, 0.7, "far", half_width=0.11),
        stroke([(left + 0.05, top), (left, -0.05)], 0.062, 0.95, "near", **post),
        stroke([(right - 0.05, top), (right, -0.05)], 0.062, 0.95, "near", **post),
        # The lintel: one pull, past both posts, its ends turned up.
        stroke([(left - 0.2, top + 0.2), (left + 0.12, top + 0.1), (right - 0.12, top + 0.1), (right + 0.2, top + 0.2)],
               0.07, 1.0, "near", taper=0.2, blunt=True, fray=0.4, dry_base=0.1, dry_from=0.4, dry_run=0.4),
        stroke([(left - 0.02, top - 0.3), (right + 0.02, top - 0.3)], 0.042, 0.85, "near",
               taper=0.15, blunt=True, fray=0.4, dry_base=0.14, dry_from=0.3, dry_run=0.5),
    ]


def shore():
    """Open water, for a run that belongs to no level: a far shore in dry
    level pulls that do not meet, and one low island, all of it standing
    off the kill line with mist under it."""
    rng = np.random.default_rng(101)
    return [
        *hill(rng, 5.3, 2.4, 1.05, 0.42, 0.75, "far", half_width=0.08, rough=0.015, base=0.62),
        *hill(rng, -5.3, -3.2, 0.9, 0.3, 0.6, "far", half_width=0.07, rough=0.01, base=0.66),
        water(-5.2, -1.4, 0.74, 0.85, 0.05),
        water(5.2, 1.2, 0.6, 0.75, 0.045),
        water(-2.4, -0.7, 0.52, 0.5, 0.03),
    ]


BACKDROPS = {"n5": (hills, 105), "n4": (reeds, 104), "n3": (pine, 103), "n2": (torii, 102), "open": (shore, 101)}


def load_rgba(path):
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)[::-1].copy()  # top row first


def save_image(arr, path, file_format, **options):
    h, w, _ = arr.shape
    img = bpy.data.images.new("out", w, h, alpha=True)
    img.alpha_mode = "STRAIGHT"
    img.pixels.foreach_set(np.ascontiguousarray(arr[::-1]).ravel())
    img.filepath_raw = path
    img.file_format = file_format
    img.save(**options)
    bpy.data.images.remove(img)


def author(name):
    """The backdrop as one drawing per layer, in ink_brush's stroke tuples."""
    make, seed = BACKDROPS[name]
    # A still: one cell, nothing torn, every stroke fully drawn (`heads` empty).
    still = dict(units=UNITS, bottom=0.0, frames=1, hold=1, whole=True, glitch=(0.0,), erode=(0.0,), snap=(0.0,))
    drawings = {layer: [] for layer in LAYERS}
    for k, item in enumerate(make()):
        built = ink_brush.build_stroke(np.random.default_rng([seed, k]), item["spec"])
        for xy, radius, opacity, grey, flat in ink_brush.author_frame({**still, "strokes": [item["spec"]]}, [built], seed, 0):
            drawings[item["layer"]].append((xy, radius, opacity * item["tone"], grey, flat))
    return [drawings[layer] for layer in LAYERS]


def stage_render(name, frames_dir, supersample):
    scene = ink_brush.build_scene(dict(units=UNITS, bottom=0.0, frames=len(LAYERS)), supersample)
    w, h = int(UNITS[0] * PX_PER_UNIT), int(UNITS[1] * PX_PER_UNIT)
    scene.render.resolution_x = w * supersample
    scene.render.resolution_y = h * supersample
    ink_brush.commit(scene, author(name))
    os.makedirs(frames_dir, exist_ok=True)
    for f, layer in enumerate(LAYERS):
        path = os.path.join(frames_dir, f"{layer}.png")
        scene.frame_set(f + 1)
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        if supersample > 1:
            px = load_rgba(path)
            px[..., :3] *= px[..., 3:4]  # average premultiplied, or edges darken
            px = px.reshape(h, supersample, w, supersample, 4).mean(axis=(1, 3))
            alpha = px[..., 3:4]
            px[..., :3] = np.where(alpha > 1e-5, px[..., :3] / np.maximum(alpha, 1e-5), 1.0)
            save_image(px, path, "PNG")
    print(f"[backdrop] rendered {len(LAYERS)} layers {w}x{h} -> {frames_dir}")


def blurred(a, sigma):
    radius = int(math.ceil(sigma * 3))
    kernel = np.exp(-0.5 * (np.arange(-radius, radius + 1) / sigma) ** 2)
    kernel /= kernel.sum()
    a = np.apply_along_axis(lambda row: np.convolve(row, kernel, mode="same"), 1, a)
    return np.apply_along_axis(lambda col: np.convolve(col, kernel, mode="same"), 0, a)


def stage_pack(name, frames_dir):
    # Ink as one number per texel: how much of it there is, times how dark
    # the bristle that left it was.
    layers = {}
    for layer in LAYERS:
        px = load_rgba(os.path.join(frames_dir, f"{layer}.png"))
        layers[layer] = px[..., 3] * px[..., 0]
    far = blurred(layers["far"], FAR_BLUR_PX)
    ink = far + layers["near"] * (1.0 - far)
    # The heaviest ink sits at 1, so the game's alpha is the picture's peak.
    solid = ink[ink > 0.3]
    ink = np.clip(ink / (float(np.percentile(solid, 99)) if solid.size else 1.0), 0.0, 1.0)
    h, w = ink.shape
    # Fade the top edge only. The sides are the screen's edges, which a pine
    # may stand past, and the bottom is the kill line, which reeds stand on.
    t = (np.arange(h, dtype=np.float32) + 0.5) / h
    ink *= np.clip(t / 0.06, 0.0, 1.0)[:, None]
    # Mist at the foot: everything thins toward the kill line, to FOOT_INK of
    # itself on it. That is how a hill is left standing in ink wash, and it is
    # where the game is busiest: the approach, the floor's glow, and the miss
    # reveal, which is the dimmest text on the field.
    rise = (1.0 - t) * UNITS[1] / FOOT_MIST
    ink *= (FOOT_INK + (1.0 - FOOT_INK) * ink_brush.smooth(0.0, 1.0, rise))[:, None]
    ink = np.round(ink * ALPHA_LEVELS) / ALPHA_LEVELS

    out = np.ones((h, w, 4), dtype=np.float32)
    out[..., 3] = ink
    os.makedirs(OUT, exist_ok=True)
    image = os.path.join(OUT, f"backdrop-{name}.webp")
    # The colour is flat white, so quality only buys the alpha, which Blender
    # keeps lossless.
    save_image(out, image, "WEBP", quality=75)
    covered = float((ink > 0).mean())
    print(f"[backdrop] packed {name} {w}x{h}, {os.path.getsize(image)} bytes, ink on {covered:.1%} of it")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--backdrop", required=True, choices=sorted(BACKDROPS))
    ap.add_argument("--quality", default="draft", choices=sorted(QUALITY))
    ap.add_argument("--stage", default="render,pack")
    args = ap.parse_args(argv)
    stages = set(args.stage.split(","))
    frames_dir = os.path.join(WORK, f"backdrop-{args.backdrop}-{args.quality}", "frames")
    if "render" in stages:
        if os.path.isdir(frames_dir):
            shutil.rmtree(frames_dir)
        stage_render(args.backdrop, frames_dir, QUALITY[args.quality])
    if "pack" in stages:
        stage_pack(args.backdrop, frames_dir)


main()
