"""The kill slash: one loaded brush stroke that glitches apart.

Unlike the fluid clips this one is drawn, not simulated. The stroke is a
bundle of bristles, each a Grease Pencil stroke of its own, so the ink runs
dry the way a real brush does: neighbouring bristles give out together and
leave streaks of bare ground toward the tail. Every cell is a separate
drawing, which is what lets the glitch be geometry instead of a filter:
the bristles are cut along horizontal bands and the bands are thrown
sideways, dropped, echoed and interlaced, then the whole stroke is snapped
to a coarsening grid until it breaks into stair-steps and scan bars.

The bands are horizontal in the cell, so the game must not rotate this
sprite by anything but a half turn.

Imported by ink_flipbooks.py, which owns the command line and the packing.
"""

import math
import os

import bpy
import numpy as np

# The cell is 4 x 2 units. The stroke rises to the right at the angle the
# game's own slash line uses (killFx.ts SLASH_ANGLE_RAD).
CELL_UNITS = (4.0, 2.0)
ANGLE = math.radians(16)
DIR = np.array([math.cos(ANGLE), math.sin(ANGLE)])
NRM = np.array([-DIR[1], DIR[0]])
SLOPE = math.tan(ANGLE)
LENGTH = 2.9
CENTRE_X = -0.08  # leaves room past the tip for the flecks it throws
HALF_WIDTH = 0.19
BRISTLES = 170
POINTS = 200
U_MAX = 1.16  # the stroke overshoots its nominal end: the frayed tip

# Per-cell timeline, 24 cells. The stroke is drawn in three, torn in the
# next five, snaps back whole for a beat, then breaks up for good.
HEAD = (0.2, 0.52, 0.8, 1.0)  # how far along the stroke the brush has got
GLITCH = (0.0, 0.0, 0.15, 0.55, 1.0, 1.0, 0.85, 0.7, 0.3, 0.12, 0.1, 0.2,
          0.6, 0.8, 0.55, 0.4, 0.55, 0.7, 0.8, 0.9, 1.0, 1.0, 1.0, 1.0)
ERODE = (0.0,) * 9 + (0.02, 0.04, 0.07, 0.1, 0.14, 0.18, 0.23, 0.29, 0.36,
                      0.44, 0.53, 0.63, 0.74, 0.86, 0.95)
SNAP = (0.0,) * 12 + (0.012, 0.016, 0.02, 0.024, 0.03, 0.036, 0.042, 0.05,
                      0.058, 0.066, 0.075, 0.085)
FRAME_COUNT = len(GLITCH)
GLITCH_HOLD = 2  # cells a glitch pattern lasts before it is re-rolled


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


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


# ---------------------------------------------------------------- brush ----

def build_brush(seed):
    """The whole stroke as arrays of shape (bristle, point). `margin` is how
    much ink a bristle has left at a point: it is drawn where that is > 0."""
    rng = np.random.default_rng(seed)
    noise = ValueNoise(rng)
    u = np.linspace(0.0, U_MAX, POINTS)
    v = np.linspace(-1, 1, BRISTLES) + rng.normal(0, 0.4 / BRISTLES, BRISTLES)
    U, V = np.meshgrid(u, v)

    # Pressed down hard at the start, lifting off toward the tail.
    width = HALF_WIDTH * np.sqrt(smooth(0.0, 0.07, u)) * (1 - 0.52 * np.clip(u, 0, 1) ** 1.4)
    width *= 1 + 0.1 * (noise(u * 7, 3.3) - 0.5)
    along = (u - 0.5) * LENGTH
    # A shallow bow, and a small hook where the brush was set down.
    side = 0.08 * (4 * u * (1 - u) - 0.6) - 0.07 * (1 - smooth(0.0, 0.12, u))
    centre = along[:, None] * DIR[None, :] + side[:, None] * NRM[None, :]
    centre[:, 0] += CENTRE_X

    wander = 0.05 * (noise(V * 9 + 11, U * 5) - 0.5)
    lateral = width[None, :] * (V + wander)
    pos = centre[None, :, :] + lateral[:, :, None] * NRM[None, None, :]

    # Ink reserve: broad streaks that run dry together, plus fine variation.
    ink = 0.62 * noise(V * 7 + 3, U * 3.2) + 0.38 * noise(V * 34 + 50, U * 9)
    dry = 0.21 + 0.56 * smooth(0.2, 1.02, U) + 0.3 * np.abs(V) ** 3 + 0.9 * smooth(1.0, U_MAX, U)
    dry -= 0.16 * (1 - smooth(0.0, 0.2, U))  # the press at the start is loaded
    start = 0.02 * rng.random(BRISTLES)[:, None] + 0.11 * V ** 2  # a rounded heel
    margin = np.where(U < start, -1.0, ink - dry)
    # Bristles do not arrive in a straight line while the stroke is drawn.
    lead = 0.07 * (noise(v * 11 + 90, 0.5) - 0.5) + 0.02 * rng.random(BRISTLES)

    radius = np.maximum(width[None, :] / BRISTLES * 1.5, 0.0032)
    radius = radius * (0.7 + 0.6 * rng.random(BRISTLES)[:, None])
    load = noise(V * 13 + 21, U * 1.6)
    opacity = np.clip(0.42 + 0.75 * load + 0.15 * (rng.random(BRISTLES)[:, None] - 0.5), 0.3, 1.0)
    grey = 0.7 + 0.3 * noise(V * 16 + 7, U * 2.5)

    # Flecks thrown off the brush: most from the tip, forward, the rest
    # sideways off the edges. (u it leaves at, where, fling, size, opacity)
    flecks = []
    for _ in range(70):
        from_tip = rng.random() < 0.42
        fu = rng.uniform(0.98, 1.1) if from_tip else rng.uniform(0.18, 0.95)
        k = min(int(fu / U_MAX * (POINTS - 1)), POINTS - 1)
        sign = rng.choice([-1.0, 1.0])
        if from_tip:
            fling = DIR * rng.uniform(0.08, 0.5) + NRM * rng.normal(0, 0.11)
            base = centre[k]
        else:
            fling = DIR * rng.uniform(0.02, 0.2) + NRM * sign * rng.exponential(0.1)
            base = centre[k] + NRM * sign * width[k]
        flecks.append((fu, base, fling, 0.004 + 0.022 * rng.random() ** 4, 0.7 + 0.3 * rng.random()))
    return dict(U=U, pos=pos, margin=margin, lead=lead, radius=radius,
                opacity=opacity, grey=grey, flecks=flecks)


# --------------------------------------------------------------- glitch ----

def glitch_plan(seed, frame):
    """What the glitch does to one cell: horizontal bands with a sideways
    throw each, plus holes, scan bars and data blocks along the stroke."""
    a = GLITCH[frame]
    rng = np.random.default_rng([seed, 1000 + frame // GLITCH_HOLD])
    cuts = [-CELL_UNITS[1] / 2]
    while cuts[-1] < CELL_UNITS[1] / 2:
        cuts.append(cuts[-1] + rng.uniform(0.025, 0.2))
    n = len(cuts) - 1
    big = rng.random(n) < 0.42 * a
    dx = np.where(big, rng.choice([-1, 1], n) * rng.uniform(0.12, 0.62, n) * a,
                  rng.normal(0, 0.025, n) * a)
    drop = rng.random(n) < 0.1 * a
    echo = (rng.random(n) < 0.22 * a) & ~drop
    echo_dx = rng.choice([-1, 1], n) * rng.uniform(0.08, 0.3, n)
    interlace = rng.random(n) < 0.3 * a

    def on_stroke(spread):
        x = rng.uniform(-1.7, 1.6)
        return x, x * SLOPE + rng.normal(0, spread)

    holes = [(*on_stroke(0.2), rng.uniform(0.06, 0.28), rng.uniform(0.015, 0.06))
             for _ in range(int(round(a * 3)))]
    bars = [(*on_stroke(0.16), rng.uniform(0.06, 0.4), int(rng.integers(1, 5)),
             rng.uniform(0.0035, 0.007), rng.uniform(0.45, 1.0))
            for _ in range(int(round(a * 6)))]
    blocks = [(*on_stroke(0.13), rng.uniform(0.012, 0.07), rng.uniform(0.01, 0.035),
               rng.uniform(0.5, 1.0))
              for _ in range(int(round(a * 9)))]
    return dict(cuts=np.array(cuts), dx=dx, drop=drop, echo=echo, echo_dx=echo_dx,
                interlace=interlace, holes=holes, bars=bars, blocks=blocks)


def author_frame(brush, seed, frame):
    """One cell as a list of strokes: (xy, radius, opacity, grey, flat_caps)."""
    plan = glitch_plan(seed, frame)
    drawing_on = frame < len(HEAD)
    head = HEAD[frame] if drawing_on else U_MAX
    erode = ERODE[frame]
    snap = SNAP[frame]
    strokes = []

    def displace(xy):
        band = np.clip(np.searchsorted(plan["cuts"], xy[:, 1], side="right") - 1, 0, len(plan["dx"]) - 1)
        out = xy.copy()
        out[:, 0] += plan["dx"][band]
        alive = ~plan["drop"][band]
        # Interlaced bands lose every other scanline.
        alive &= ~(plan["interlace"][band] & (np.mod(xy[:, 1], 0.034) < 0.015))
        for cx, cy, hw, hh in plan["holes"]:
            alive &= ~((np.abs(out[:, 0] - cx) < hw) & (np.abs(out[:, 1] - cy) < hh))
        return out, band, alive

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
            strokes.append((snapped(xy[s:e]), chunky(radius[s:e]), opacity[s:e], grey[s:e], snap > 0))
            if plan["echo"][key[s]]:
                ghost = xy[s:e].copy()
                ghost[:, 0] += plan["echo_dx"][key[s]]
                strokes.append((snapped(ghost), chunky(radius[s:e] * 0.8), opacity[s:e] * 0.42, grey[s:e], snap > 0))

    margin = brush["margin"] - erode
    for i in range(BRISTLES):
        reach = head + brush["lead"][i] if drawing_on else U_MAX
        present = (margin[i] > 0) & (brush["U"][i] <= reach)
        if not present.any():
            continue
        xy, band, alive = displace(brush["pos"][i])
        # Thin toward where the ink gives out, so streaks end in points.
        taper = 0.3 + 0.7 * np.clip(margin[i] / 0.07, 0, 1)
        emit_runs(xy, brush["radius"][i] * taper, brush["opacity"][i], brush["grey"][i],
                  np.where(present & alive, band, -1))

    for fu, base, fling, size, opacity in brush["flecks"]:
        if head < fu:
            continue
        airborne = frame < len(HEAD) and (frame == 0 or HEAD[frame - 1] < fu)
        centre = base + fling * (0.55 if airborne else 1.0)
        moved, _, alive = displace(centre[None, :])
        if not alive[0] or erode * 1.25 > opacity * (0.5 + size * 20):
            continue
        unit = fling / (np.linalg.norm(fling) + 1e-9)
        stretch = size * (4.0 if airborne else 1.6)
        xy = np.stack([moved[0] - unit * stretch * 1.4, moved[0] + unit * stretch * 0.6])
        strokes.append((snapped(xy), np.array([size * 0.2, size]), np.full(2, opacity), np.full(2, 0.92), False))

    def flat_line(x0, x1, y, r, opacity):
        xy = np.array([[x0, y], [x1, y]])
        strokes.append((snapped(xy), np.full(2, r), np.full(2, opacity * (1 - erode)), np.full(2, 0.95), True))

    for cx, cy, hw, lines, r, opacity in plan["bars"]:
        for k in range(lines):
            flat_line(cx - hw, cx + hw, cy + (k - (lines - 1) / 2) * 0.022, r, opacity)
    for cx, cy, hw, hh, opacity in plan["blocks"]:
        r = 0.004
        for y in np.arange(cy - hh + r, cy + hh, r * 1.6):  # stacked into a solid
            flat_line(cx - hw, cx + hw, y, r, opacity)
    return strokes


# ---------------------------------------------------------------- scene ----

def build_scene(cell, supersample):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("SlashCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = CELL_UNITS[0]
    cam = bpy.data.objects.new("SlashCam", cam_data)
    cam.location = (0, 0, 5)  # looking down -Z: x right, y up
    scene.collection.objects.link(cam)
    scene.camera = cam
    # Grease Pencil is drawn by the GPU engines; flat ink needs no path tracer.
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = cell[0] * supersample
    scene.render.resolution_y = cell[1] * supersample
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    # Standard, not AgX: the greys authored here are the greys in the sheet.
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "16"
    scene.frame_start = 1
    scene.frame_end = FRAME_COUNT
    return scene


def point_attribute(attrs, name, data_type, domain="POINT"):
    return attrs.get(name) or attrs.new(name, data_type, domain)


def commit(scene, frames):
    """One Grease Pencil object, one drawing per cell."""
    gp = bpy.data.grease_pencils.new("Slash")
    ob = bpy.data.objects.new("Slash", gp)
    scene.collection.objects.link(ob)
    mat = bpy.data.materials.new("SlashInk")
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
        point_attribute(attrs, "radius", "FLOAT").data.foreach_set(
            "value", np.concatenate([s[1] for s in strokes]).astype(np.float32))
        point_attribute(attrs, "opacity", "FLOAT").data.foreach_set(
            "value", np.concatenate([s[2] for s in strokes]).astype(np.float32))
        point_attribute(attrs, "vertex_color", "FLOAT_COLOR").data.foreach_set("color", rgba.ravel())
        for cap in ("start_cap", "end_cap"):
            point_attribute(attrs, cap, "INT8", "CURVE").data.foreach_set("value", flat)
    print(f"[ink] slash: {sum(len(s) for s in frames)} strokes over {len(frames)} drawings")
    return ob


def render_frames(frames_dir, cell, supersample, seed, load_rgba, save_png):
    """Author, draw and render every cell into frames_dir as NNN.png at the
    cell size. Renders `supersample` times larger and averages down, which
    antialiases hair-thin bristles far better than the engine's own filter."""
    brush = build_brush(seed)
    frames = [author_frame(brush, seed, f) for f in range(FRAME_COUNT)]
    scene = build_scene(cell, supersample)
    commit(scene, frames)
    os.makedirs(frames_dir, exist_ok=True)
    w, h = cell
    for f in range(FRAME_COUNT):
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
    print(f"[ink] rendered {FRAME_COUNT} cells -> {frames_dir}")
