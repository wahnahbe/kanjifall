"""Ink-in-water flipbooks for KanjiFall, simulated and rendered in Blender.

Three clips come out of one gas-sim setup, each a greyscale-shaded RGBA
flipbook the game tints with a palette token:

  splat  a radial burst with trailing filaments   (kill)
  floor  a plume striking the floor and spreading (word reaches the floor)
  bloom  a drop sinking and mushrooming           (acquisition ceremony)

Run headless, one clip at a time:

  blender -b --factory-startup --python scripts/blender/ink_flipbooks.py -- \
      --clip splat --quality final --stage bake,render,pack

Stages: bake (Mantaflow cache) -> render (Cycles, one PNG per cell) ->
pack (WebP sprite sheet + Pixi spritesheet JSON into public/fx/ink/).
Intermediate caches and frames live in .cache/ink/ (gitignored).
"""

import argparse
import json
import math
import os
import random
import shutil
import sys

import bpy
import numpy as np

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WORK = os.path.join(REPO, ".cache", "ink")
OUT = os.path.join(REPO, "public", "fx", "ink")

FPS = 30

# Per-quality knobs. `res` is Mantaflow's resolution along the domain's
# longest axis; `cell` scales each clip's cell size.
QUALITY = {
    "draft": dict(res=96, noise=False, samples=24, cell=0.5),
    "mid": dict(res=144, noise=False, samples=32, cell=1.0),
    "final": dict(res=224, noise=True, samples=192, cell=1.0),
    # Higher base grid and no wavelet upres: slower to solve per voxel but
    # keeps smooth sheets where upres noise would crumble them.
    "final-smooth": dict(res=288, noise=False, samples=192, cell=1.0),
    # The bloom's domain is deep and its sim long; it is also shown large,
    # soft and faint, so a coarser grid costs nothing visible.
    "final-soft": dict(res=176, noise=False, samples=192, cell=1.0),
}

# Domain dims are metres (x, y, z); the camera looks down +Y, so y is depth
# and the visible frame is x by z. `step` renders every Nth simulated frame.
CLIPS = {
    "splat": dict(
        domain=(4.4, 1.0, 4.4), cell=(256, 256), sim_frames=40, first=2, step=2,
        alpha=0.0, vorticity=0.12, dissolve=0, time_scale=1.0,
        density_gain=70.0, play_fps=40, fade_in=0, fade_out=6,
        anchor=(0.5, 0.5), floor_border=False, final_as="final-smooth",
    ),
    "floor": dict(
        domain=(6.0, 1.0, 2.25), cell=(512, 192), sim_frames=49, first=3, step=2,
        alpha=-0.2, vorticity=0.15, dissolve=70, time_scale=1.0,
        density_gain=60.0, play_fps=36, fade_in=0, fade_out=7,
        anchor=(0.5, 1.0), floor_border=True,
    ),
    "bloom": dict(
        domain=(2.2, 1.4, 2.2), cell=(384, 384), sim_frames=120, first=3, step=3,
        alpha=-0.07, vorticity=0.1, dissolve=0, time_scale=0.8,
        density_gain=60.0, play_fps=24, fade_in=0, fade_out=12,
        anchor=(0.5, 0.5), floor_border=False, final_as="final-soft",
    ),
}


# ---------------------------------------------------------------- scene ----

def reset_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start = 1
    return scene


def add_box(name, dims):
    """A box whose dimensions live in the mesh, so object scale stays 1."""
    bpy.ops.mesh.primitive_cube_add(size=1.0)
    obj = bpy.context.object
    obj.name = name
    for v in obj.data.vertices:
        v.co.x *= dims[0]
        v.co.y *= dims[1]
        v.co.z *= dims[2]
    return obj


def add_domain(clip, q, cache_dir):
    c = CLIPS[clip]
    dom = add_box("InkDomain", c["domain"])
    mod = dom.modifiers.new("Fluid", "FLUID")
    mod.fluid_type = "DOMAIN"
    ds = mod.domain_settings
    ds.domain_type = "GAS"
    ds.resolution_max = q["res"]
    ds.use_adaptive_domain = False
    ds.time_scale = c["time_scale"]
    # Ink is a touch denser than water: negative density buoyancy sinks it.
    ds.alpha = c["alpha"]
    ds.beta = 0.0
    ds.vorticity = c["vorticity"]
    ds.use_dissolve_smoke = c["dissolve"] > 0
    if c["dissolve"] > 0:
        ds.dissolve_speed = c["dissolve"]
        ds.use_dissolve_smoke_log = True
    for side in ("front", "back", "left", "right", "top", "bottom"):
        setattr(ds, f"use_collision_border_{side}", False)
    ds.use_collision_border_bottom = c["floor_border"]
    ds.use_noise = q["noise"]
    if q["noise"]:
        ds.noise_scale = 2
        ds.noise_strength = 1.4
        ds.noise_pos_scale = 2.4
    ds.cache_type = "ALL"
    ds.cache_data_format = "OPENVDB"
    ds.cache_directory = cache_dir
    ds.cache_frame_start = 1
    ds.cache_frame_end = c["sim_frames"]
    return dom


def key_inflow(flow_settings, obj, on_from, on_to):
    """Emit only on frames [on_from, on_to]."""
    for frame, value in ((on_from - 1, False), (on_from, True), (on_to, True), (on_to + 1, False)):
        if frame < 1:
            continue
        flow_settings.use_inflow = value
        flow_settings.keyframe_insert("use_inflow", frame=frame)
    for fc in iter_fcurves(obj):
        for kp in fc.keyframe_points:
            kp.interpolation = "CONSTANT"


def iter_fcurves(obj):
    """Yield the object's F-curves across legacy and slotted actions."""
    ad = obj.animation_data
    if ad is None or ad.action is None:
        return
    action = ad.action
    legacy = getattr(action, "fcurves", None)
    if legacy is not None:
        yield from legacy
        return
    for layer in action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                yield from bag.fcurves


def add_flow(obj, density=1.0, velocity=None, normal=0.0):
    mod = obj.modifiers.new("Fluid", "FLUID")
    mod.fluid_type = "FLOW"
    fs = mod.flow_settings
    fs.flow_type = "SMOKE"
    fs.flow_behavior = "INFLOW"
    fs.density = density
    fs.temperature = 0.0
    fs.subframes = 2
    fs.use_initial_velocity = True
    fs.velocity_factor = 1.0
    fs.velocity_normal = normal
    if velocity is not None:
        fs.velocity_coord = velocity
    return fs


def build_splat(seed):
    """A hub puff plus a ring of uneven jets fired outward in the camera
    plane. Each jet carries real momentum into the fluid, so it rolls up
    into a mushroom head and drags a filament behind it."""
    rng = random.Random(seed)
    bpy.ops.mesh.primitive_ico_sphere_add(radius=0.14, subdivisions=3)
    hub = bpy.context.object
    hub.name = "SplatHub"
    fs = add_flow(hub, density=1.0, normal=2.0)
    fs.surface_distance = 1.0
    key_inflow(fs, hub, 1, 3)
    emitters = [hub]

    count = 11
    for i in range(count):
        # Even spacing reads as a gear; jitter each jet inside its sector.
        angle = (i + rng.uniform(-0.38, 0.38)) / count * math.tau
        speed = rng.uniform(4.5, 10.5)
        radius = rng.uniform(0.06, 0.1)
        lean = rng.uniform(-0.12, 0.12)  # a little toward/away from camera
        dx, dz = math.cos(angle), math.sin(angle)
        bpy.ops.mesh.primitive_ico_sphere_add(
            radius=radius, subdivisions=2, location=(dx * 0.2, 0.0, dz * 0.2))
        jet = bpy.context.object
        jet.name = f"SplatJet{i}"
        fs = add_flow(jet, density=1.0, velocity=(dx * speed, lean * speed, dz * speed))
        fs.surface_distance = 0.6
        key_inflow(fs, jet, 1, rng.choice((4, 5, 6, 8)))
        emitters.append(jet)
    return emitters


def build_floor(dims, seed):
    """A slug of ink driven straight down into the floor, with two smaller
    off-centre slugs a beat behind so the spread is not mirror-symmetric."""
    rng = random.Random(seed)
    floor_z = -dims[2] / 2
    emitters = []
    slugs = [(0.0, 0.3, 14.0, 1, 6)]
    for side in (-1, 1):
        slugs.append((side * rng.uniform(0.3, 0.55), rng.uniform(0.12, 0.18),
                      rng.uniform(7.0, 11.0), rng.choice((2, 3)), rng.choice((5, 7))))
    for i, (x, radius, speed, start, end) in enumerate(slugs):
        bpy.ops.mesh.primitive_ico_sphere_add(
            radius=radius, subdivisions=3, location=(x, 0, floor_z + radius + 0.25))
        slug = bpy.context.object
        slug.name = f"FloorSlug{i}"
        drift = rng.uniform(-1.6, 1.6)
        fs = add_flow(slug, density=1.0, velocity=(drift, 0.0, -speed), normal=0.4)
        fs.surface_distance = 1.0
        key_inflow(fs, slug, start, end)
        emitters.append(slug)
    return emitters


def build_bloom(dims):
    """One drop released near the top; it sinks, rolls into a vortex ring
    and fingers downward."""
    top_z = dims[2] / 2
    bpy.ops.mesh.primitive_ico_sphere_add(radius=0.2, subdivisions=3, location=(0, 0, top_z - 0.36))
    drop = bpy.context.object
    drop.name = "BloomDrop"
    fs = add_flow(drop, density=1.0, velocity=(0.12, 0.0, -1.7), normal=0.0)
    fs.surface_distance = 1.0
    key_inflow(fs, drop, 1, 8)
    return [drop]


def add_ink_material(dom, gain):
    mat = bpy.data.materials.new("Ink")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    vol = nt.nodes.new("ShaderNodeVolumePrincipled")
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "density"
    # Square the density so thin haze drops away and filaments keep an edge:
    # ink in water has almost no diffusion, smoke has a lot.
    power = nt.nodes.new("ShaderNodeMath")
    power.operation = "POWER"
    power.inputs[1].default_value = 1.25
    mult = nt.nodes.new("ShaderNodeMath")
    mult.operation = "MULTIPLY"
    mult.inputs[1].default_value = gain
    nt.links.new(attr.outputs["Fac"], power.inputs[0])
    nt.links.new(power.outputs[0], mult.inputs[0])
    nt.links.new(mult.outputs[0], vol.inputs["Density"])
    vol.inputs["Color"].default_value = (0.92, 0.92, 0.92, 1.0)
    vol.inputs["Density Attribute"].default_value = ""
    vol.inputs["Anisotropy"].default_value = 0.35
    nt.links.new(vol.outputs["Volume"], out.inputs["Volume"])
    dom.data.materials.clear()
    dom.data.materials.append(mat)


def add_camera_and_light(scene, clip, q):
    c = CLIPS[clip]
    dx, dy, dz = c["domain"]
    cam_data = bpy.data.cameras.new("InkCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = max(dx, dz)
    cam_data.clip_start = 0.1
    cam_data.clip_end = 50.0
    cam = bpy.data.objects.new("InkCam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (0.0, -10.0, 0.0)
    cam.rotation_euler = (math.pi / 2, 0.0, 0.0)
    scene.camera = cam

    # Key from upper left and slightly behind the camera; a high ambient
    # floor keeps the shadowed side from going muddy once the game tints it.
    sun_data = bpy.data.lights.new("Key", "SUN")
    sun_data.energy = 4.0
    sun_data.angle = math.radians(12)
    sun = bpy.data.objects.new("Key", sun_data)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(62), 0.0, math.radians(-38))

    world = bpy.data.worlds.new("Ambient")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bg.inputs["Strength"].default_value = 0.55
    scene.world = world

    w, h = c["cell"]
    scene.render.resolution_x = max(8, int(w * q["cell"]))
    scene.render.resolution_y = max(8, int(h * q["cell"]))
    scene.render.resolution_percentage = 100


def setup_render(scene, q):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    gpu = False
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            for d in prefs.devices:
                d.use = d.type == kind
            gpu = any(d.use for d in prefs.devices)
            if gpu:
                break
        except Exception:
            continue
    scene.cycles.device = "GPU" if gpu else "CPU"
    scene.cycles.samples = q["samples"]
    scene.cycles.use_denoising = True
    scene.cycles.volume_bounces = 2
    scene.cycles.max_bounces = 4
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "16"
    print(f"[ink] cycles on {scene.cycles.device}, {q['samples']} samples")


# --------------------------------------------------------------- stages ----

def stage_bake(dom, cache_dir):
    if os.path.isdir(cache_dir):
        shutil.rmtree(cache_dir)
    os.makedirs(cache_dir, exist_ok=True)
    bpy.context.view_layer.objects.active = dom
    for o in bpy.context.view_layer.objects:
        o.select_set(o is dom)
    with bpy.context.temp_override(object=dom, active_object=dom, selected_objects=[dom]):
        result = bpy.ops.fluid.bake_all()
    print(f"[ink] bake_all -> {result}")


def stage_render(scene, clip, frames_dir, emitters):
    c = CLIPS[clip]
    if os.path.isdir(frames_dir):
        shutil.rmtree(frames_dir)
    os.makedirs(frames_dir, exist_ok=True)
    for e in emitters:
        e.hide_render = True
    sim_frames = list(range(c["first"], c["sim_frames"] + 1, c["step"]))
    for i, f in enumerate(sim_frames):
        scene.frame_set(f)
        scene.render.filepath = os.path.join(frames_dir, f"{i:03d}.png")
        bpy.ops.render.render(write_still=True)
    print(f"[ink] rendered {len(sim_frames)} cells -> {frames_dir}")


def load_rgba(path):
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)[::-1].copy()  # top row first


def save_rgba(arr, path):
    """Write a WebP: about a third of the PNG's size at quality 90, and
    Blender keeps the alpha channel lossless."""
    h, w, _ = arr.shape
    img = bpy.data.images.new("sheet", w, h, alpha=True)
    img.alpha_mode = "STRAIGHT"
    img.pixels.foreach_set(np.ascontiguousarray(arr[::-1]).ravel())
    img.filepath_raw = path
    img.file_format = "WEBP"
    img.save(quality=90)
    bpy.data.images.remove(img)


def edge_guard(w, h, anchor, band=0.1):
    """Alpha falloff over the outer `band` of the cell, so ink that reaches
    the frame fades out instead of ending on a hard sprite edge. A side the
    anchor sits on (the floor clip's bottom) is left open."""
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
    guard = edge_guard(cw, ch, c["anchor"])
    # Lift the shading so the lit side of the ink sits near white: the game
    # multiplies a palette token over this, and a grey body would dim it.
    solid = np.concatenate([cell[..., 0][cell[..., 3] > 0.6].ravel() for cell in cells])
    lift = 0.96 / float(np.percentile(solid, 98)) if solid.size else 1.0
    for i, cell in enumerate(cells):
        env = 1.0
        if c["fade_in"] and i < c["fade_in"]:
            env *= (i + 1) / (c["fade_in"] + 1)
        if c["fade_out"] and i >= n - c["fade_out"]:
            t = (n - 1 - i) / c["fade_out"]
            env *= t * t * (3 - 2 * t)  # smoothstep down to exactly 0
        cell[..., 3] *= env * guard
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
    save_rgba(sheet, image)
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


# ----------------------------------------------------------------- main ----

def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--clip", required=True, choices=sorted(CLIPS))
    ap.add_argument("--quality", default="draft", choices=sorted(QUALITY))
    ap.add_argument("--stage", default="bake,render,pack")
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args(argv)
    stages = set(args.stage.split(","))
    clip = args.clip
    # A clip can name the preset its shipped version uses, so `--quality
    # final` always rebuilds what is in public/fx/ink/.
    quality = CLIPS[clip].get("final_as", "final") if args.quality == "final" else args.quality
    q = QUALITY[quality]
    base = os.path.join(WORK, f"{clip}-{quality}")
    cache_dir = os.path.join(base, "cache")
    frames_dir = os.path.join(base, "frames")

    if stages & {"bake", "render"}:
        scene = reset_scene()
        scene.frame_end = CLIPS[clip]["sim_frames"]
        dom = add_domain(clip, q, cache_dir)
        if clip == "splat":
            emitters = build_splat(args.seed)
        elif clip == "floor":
            emitters = build_floor(CLIPS[clip]["domain"], args.seed)
        else:
            emitters = build_bloom(CLIPS[clip]["domain"])
        add_ink_material(dom, CLIPS[clip]["density_gain"])
        add_camera_and_light(scene, clip, q)
        setup_render(scene, q)
        if "bake" in stages:
            stage_bake(dom, cache_dir)
        if "render" in stages:
            stage_render(scene, clip, frames_dir, emitters)
    if "pack" in stages:
        stage_pack(clip, frames_dir)


main()
