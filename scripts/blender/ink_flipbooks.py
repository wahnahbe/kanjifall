"""Ink flipbooks for KanjiFall, made in Blender.

Each clip is brushed ink that glitches apart, drawn in Grease Pencil (see
ink_brush.py) and packed as a greyscale-shaded RGBA flipbook the game tints
with a palette token:

  slash  one stroke cut across a word, in four hands          (kill)
         slash, slash-2, slash-3, slash-4
  relit  a rising stroke lifted to a point                    (kill of a dark word)
  floor  a streak slammed into the floor, swept out both ways (miss)
  snuff  a dab pressed on the floor and a thread climbing off (miss of a lit or dark word)
  strike a short dry scratch                                  (wrong answer)
  enso   a circle brushed around a new word                   (ceremony, perfect wave, run cleared)
  wash   a wide flat brush pulled down the whole field        (wave clear, run lost)
  seal   a square seal, stamped, which stays                  (tier cleared)
  tick   a short flick lifted through a pip                   (a heart given back)
  underline one stroke pulled under a line, which stays       (a new best)

Each has a calm version (slash-calm, slash-2-calm, ...): the stroke drawn
and left whole, for effects 'reduced'. It is a handful of cells, and the
game fades the last one.

Run headless, one clip at a time:

  blender -b --factory-startup --python scripts/blender/ink_flipbooks.py -- \\
      --clip slash --quality final

Stages: render (EEVEE, one PNG per cell) -> pack (WebP sprite sheet + Pixi
spritesheet JSON into public/fx/ink/). Per-cell renders live in .cache/ink/
(gitignored).
"""

import argparse
import json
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
OUT = os.path.join(REPO, "public", "fx", "ink")

# How many times oversize a cell is rendered before it is averaged down.
QUALITY = {"draft": 1, "final": 4}

# How each clip is packed and played. `anchor` is where the game pins the
# sprite; a side the anchor sits on is left open by the edge guard, whose
# `guard` is the share of the cell it fades over. A glitch clip fades to
# nothing over its last `fade_out` cells; a calm clip ends on the whole
# stroke (`fade_out` 0), and plays at the frame rate of the clip it is the
# calm version of.
KILL = dict(play_fps=50, fade_out=5, anchor=(0.5, 0.5), guard=0.1)
GLITCH_CLIPS = {
    "slash": KILL, "slash-2": KILL, "slash-3": KILL, "slash-4": KILL, "relit": KILL,
    "floor": dict(play_fps=40, fade_out=6, anchor=(0.5, 1.0), guard=0.1),
    "snuff": dict(play_fps=40, fade_out=6, anchor=(0.5, 1.0), guard=0.1),
    "strike": dict(play_fps=50, fade_out=3, anchor=(0.5, 0.5), guard=0.1),
    "enso": dict(play_fps=18, fade_out=10, anchor=(0.5, 0.5), guard=0.05),
    # Pinned by its top edge, which the ink comes in over. The game shows
    # it a little larger than the field, so the guard on the other three
    # sides falls outside it.
    # It is also the one clip that fills its cells, and a field of bristles
    # is costly to keep exactly: 2.0 MB as the others are packed. The game
    # shows it thin, under half opaque, where ten steps of alpha
    # cannot be told from 256, and they pack to a third of the size.
    "wash": dict(play_fps=40, fade_out=6, anchor=(0.5, 0.0), guard=0.04, alpha_levels=10, quality=75),
    # The one clip that stays: it ends on the whole seal, not on nothing.
    "seal": dict(play_fps=33, fade_out=0, anchor=(0.5, 0.5), guard=0.05),
    "tick": dict(play_fps=25, fade_out=3, anchor=(0.5, 0.5), guard=0.1),
    # Stays, as the seal does.
    "underline": dict(play_fps=25, fade_out=0, anchor=(0.5, 0.5), guard=0.1),
}
CLIPS = {**GLITCH_CLIPS,
         **{f"{name}-calm": {**c, "fade_out": 0} for name, c in GLITCH_CLIPS.items()}}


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


def save_png(arr, path):
    save_image(arr, path, "PNG")


def edge_guard(w, h, anchor, band):
    """Alpha falloff over the outer `band` of the cell, so ink the glitch
    throws at the frame fades out instead of ending on a hard sprite edge.
    A side the anchor sits on (the floor clip's bottom) is left open."""
    def ramp(n, lo_open, hi_open):
        t = (np.arange(n, dtype=np.float32) + 0.5) / n
        lo = np.ones(n, np.float32) if lo_open else np.clip(t / band, 0, 1)
        hi = np.ones(n, np.float32) if hi_open else np.clip((1 - t) / band, 0, 1)
        e = np.minimum(lo, hi)
        return e * e * (3 - 2 * e)
    gx = ramp(w, anchor[0] <= 0.0, anchor[0] >= 1.0)
    gy = ramp(h, anchor[1] <= 0.0, anchor[1] >= 1.0)
    return gy[:, None] * gx[None, :]


def stage_pack(clip, frames_dir):
    c = CLIPS[clip]
    names = sorted(n for n in os.listdir(frames_dir) if n.endswith(".png"))
    if not names:
        raise SystemExit(f"no frames in {frames_dir}; run --stage render first")
    cells = [load_rgba(os.path.join(frames_dir, n)) for n in names]
    n = len(cells)
    ch, cw, _ = cells[0].shape

    peak = max(float(cell[..., 3].max()) for cell in cells)
    guard = edge_guard(cw, ch, c["anchor"], c["guard"])
    # Lift the shading so the brightest ink sits near white: the game
    # multiplies a palette token over this, and a grey body would dim it.
    solid = np.concatenate([cell[..., 0][cell[..., 3] > 0.6].ravel() for cell in cells])
    lift = 0.96 / float(np.percentile(solid, 98)) if solid.size else 1.0
    for i, cell in enumerate(cells):
        env = 1.0
        if c["fade_out"] > 0 and i >= n - c["fade_out"]:
            t = (n - 1 - i) / c["fade_out"]
            env = t * t * (3 - 2 * t)  # smoothstep down to exactly 0
        cell[..., 3] *= env * guard
        if "alpha_levels" in c:
            cell[..., 3] = np.round(cell[..., 3] * c["alpha_levels"]) / c["alpha_levels"]
        cell[..., :3] = np.clip(cell[..., :3] * lift, 0.0, 1.0)
        # Transparent texels keep a neutral grey so bilinear filtering at
        # the edge of the ink never drags a dark fringe in.
        empty = cell[..., 3] <= (0.5 / 255)
        cell[empty, :3] = 0.8

    cols = math.ceil(math.sqrt(n * ch / cw))
    rows = math.ceil(n / cols)
    sheet = np.zeros((rows * ch, cols * cw, 4), dtype=np.float32)
    sheet[..., :3] = 0.8
    frames = {}
    order = []
    for i, cell in enumerate(cells):
        r, col = divmod(i, cols)
        sheet[r * ch:(r + 1) * ch, col * cw:(col + 1) * cw] = cell
        key = f"ink-{clip}-{i:02d}"
        order.append(key)
        frames[key] = {
            "frame": {"x": col * cw, "y": r * ch, "w": cw, "h": ch},
            "rotated": False,
            "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": cw, "h": ch},
            "sourceSize": {"w": cw, "h": ch},
            "anchor": {"x": c["anchor"][0], "y": c["anchor"][1]},
        }

    os.makedirs(OUT, exist_ok=True)
    image = os.path.join(OUT, f"ink-{clip}.webp")
    # About a third of the PNG's size at quality 90, and Blender keeps the
    # alpha channel lossless.
    save_image(sheet, image, "WEBP", quality=c.get("quality", 90))
    meta = {
        "frames": frames,
        "animations": {f"ink-{clip}": order},
        "meta": {
            "app": "scripts/blender/ink_flipbooks.py",
            "image": f"ink-{clip}.webp",
            "format": "RGBA8888",
            "size": {"w": cols * cw, "h": rows * ch},
            "scale": "1",
            "fps": c["play_fps"],
            "frameCount": n,
            "endsEmpty": c["fade_out"] > 0,
        },
    }
    with open(os.path.join(OUT, f"ink-{clip}.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=2)
        fh.write("\n")
    kb = os.path.getsize(image) / 1024
    print(f"[ink] packed {n} cells {cw}x{ch} -> {cols}x{rows} sheet "
          f"{cols * cw}x{rows * ch}, {kb:.0f} KiB, peak alpha {peak:.2f}, lift x{lift:.2f}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--clip", required=True, choices=sorted(CLIPS))
    ap.add_argument("--quality", default="draft", choices=sorted(QUALITY))
    ap.add_argument("--stage", default="render,pack")
    ap.add_argument("--seed", type=int, default=None,
                    help="override the clip's own seed (the game's sheets use the clip's)")
    args = ap.parse_args(argv)
    stages = set(args.stage.split(","))
    frames_dir = os.path.join(WORK, f"{args.clip}-{args.quality}", "frames")
    if "render" in stages:
        if os.path.isdir(frames_dir):
            shutil.rmtree(frames_dir)
        ink_brush.render_frames(args.clip, frames_dir, QUALITY[args.quality], args.seed,
                                load_rgba, save_png)
    if "pack" in stages:
        stage_pack(args.clip, frames_dir)


main()
