"""Shared helpers for the kana stroke pictures (kana phase 5 design §5).

Run inside Blender's Python (bpy and numpy). The drawing frame is a square
of 100 units, x to the right and y down, as the stroke data is written; the
scene maps it onto Blender's XY plane, looked at from above by an
orthographic camera that frames exactly that square.
"""
import json
import os

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
FONT_PATH = os.environ.get('KANA_FONT', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc')
# The font's size and offset in drawing units, measured once so that 国, which
# fills the font's em square, spans about 80 units centred in the frame. Every
# glyph shares this one scale, so a small kana stays small.
FONT_SIZE = 270.0
FONT_OFFSET = (0.0, -7.25)


def to_world(x, y):
    """Drawing units (y down) to Blender XY (y up), centred on the origin."""
    return (x - 50.0, 50.0 - y, 0.0)


def reset_scene(px):
    """An empty scene with a top-down orthographic camera over the 100-unit
    square, rendering `px` square pixels with a transparent background."""
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.curves, bpy.data.materials, bpy.data.cameras, bpy.data.meshes):
        for block in list(coll):
            coll.remove(block)
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new('cam')
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = 100.0
    cam = bpy.data.objects.new('cam', cam_data)
    cam.location = (0.0, 0.0, 50.0)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'FLAT'
    scene.display.shading.color_type = 'OBJECT'
    scene.render.film_transparent = True
    scene.render.resolution_x = px
    scene.render.resolution_y = px
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'Standard'
    scene.display_settings.display_device = 'sRGB'
    return scene


_font = None


def font():
    global _font
    if _font is None:
        _font = bpy.data.fonts.load(FONT_PATH, check_existing=True)
    return _font


def add_glyph(glyph, colour=(1.0, 1.0, 1.0, 1.0)):
    """The font's glyph as a filled text object, centred on its em square."""
    curve = bpy.data.curves.new(f'glyph-{glyph}', type='FONT')
    curve.body = glyph
    curve.font = font()
    curve.size = FONT_SIZE
    curve.align_x = 'CENTER'
    curve.align_y = 'CENTER'
    ob = bpy.data.objects.new(f'glyph-{glyph}', curve)
    ob.location = (FONT_OFFSET[0], -FONT_OFFSET[1], 0.0)
    ob.color = colour
    bpy.context.scene.collection.objects.link(ob)
    return ob


def render_alpha(path):
    """Render the scene to `path` and return its alpha channel as a float
    array, row 0 at the top."""
    scene = bpy.context.scene
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    pixels = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(pixels)
    bpy.data.images.remove(img)
    return pixels.reshape(h, w, 4)[::-1, :, 3].copy()


def save_gray(array, path):
    """Write a 2-D array in 0..1 (row 0 at the top) as a greyscale PNG."""
    h, w = array.shape
    img = bpy.data.images.new('out', w, h, alpha=True)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., 0] = rgba[..., 1] = rgba[..., 2] = np.clip(array, 0, 1)
    img.pixels.foreach_set(rgba[::-1].ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


def load_strokes():
    with open(os.path.join(HERE, 'strokes.json'), encoding='utf-8') as f:
        return json.load(f)


# --- The glyph's centre line -------------------------------------------------

def thin(mask):
    """Zhang–Suen thinning: the one-pixel centre line of a boolean mask."""
    img = np.pad(mask.astype(np.uint8), 1)
    changed = True
    while changed:
        changed = False
        for step in (0, 1):
            p2 = img[:-2, 1:-1]; p3 = img[:-2, 2:]; p4 = img[1:-1, 2:]; p5 = img[2:, 2:]
            p6 = img[2:, 1:-1]; p7 = img[2:, :-2]; p8 = img[1:-1, :-2]; p9 = img[:-2, :-2]
            core = img[1:-1, 1:-1]
            ring = [p2, p3, p4, p5, p6, p7, p8, p9, p2]
            b = sum(ring[:8])
            a = sum(((ring[i] == 0) & (ring[i + 1] == 1)).astype(np.uint8) for i in range(8))
            if step == 0:
                cond = (p2 * p4 * p6 == 0) & (p4 * p6 * p8 == 0)
            else:
                cond = (p2 * p4 * p8 == 0) & (p2 * p6 * p8 == 0)
            remove = (core == 1) & (b >= 2) & (b <= 6) & (a == 1) & cond
            if remove.any():
                core[remove] = 0
                changed = True
    return img[1:-1, 1:-1].astype(bool)


NEIGHBOURS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def skeleton_points(skel):
    """Skeleton pixels as a set of (row, col)."""
    rows, cols = np.nonzero(skel)
    return set(zip(rows.tolist(), cols.tolist()))


def endpoints(points):
    """Pixels with exactly one neighbour on the skeleton."""
    out = []
    for r, c in points:
        n = sum((r + dr, c + dc) in points for dr, dc in NEIGHBOURS)
        if n == 1:
            out.append((r, c))
    return out


def nearest(points, r, c):
    return min(points, key=lambda p: (p[0] - r) ** 2 + (p[1] - c) ** 2)


def trace(points, waypoints_px, avoid=frozenset(), end_reach=0):
    """The shortest path along the skeleton through each waypoint in turn.
    Pixels in `avoid` (strokes already traced) cost more, so a stroke keeps
    to its own line where two cross. A stroke's first and last waypoints
    snap to the skeleton's nearest loose end within `end_reach` pixels, so a
    stroke runs the whole length of its line."""
    import heapq
    snapped = [nearest(points, r, c) for r, c in waypoints_px]
    if end_reach:
        loose = endpoints(points)
        for i in (0, len(snapped) - 1):
            r, c = waypoints_px[i]
            near = [p for p in loose if (p[0] - r) ** 2 + (p[1] - c) ** 2 <= end_reach ** 2]
            if near:
                snapped[i] = min(near, key=lambda p: (p[0] - r) ** 2 + (p[1] - c) ** 2)
    path = [snapped[0]]
    for start, goal in zip(snapped, snapped[1:]):
        dist = {start: 0.0}
        prev = {}
        heap = [(0.0, start)]
        while heap:
            d, p = heapq.heappop(heap)
            if p == goal:
                break
            if d > dist.get(p, 1e18):
                continue
            for dr, dc in NEIGHBOURS:
                q = (p[0] + dr, p[1] + dc)
                if q not in points:
                    continue
                step = (1.4142 if dr and dc else 1.0) * (6.0 if q in avoid and q != goal else 1.0)
                nd = d + step
                if nd < dist.get(q, 1e18):
                    dist[q] = nd
                    prev[q] = p
                    heapq.heappush(heap, (nd, q))
        if goal not in prev and goal != start:
            # The centre line breaks here (a thin join lost in thinning): go
            # straight across. The coverage check still judges the result.
            n = max(abs(goal[0] - start[0]), abs(goal[1] - start[1]), 1)
            path.extend((round(start[0] + (goal[0] - start[0]) * k / n), round(start[1] + (goal[1] - start[1]) * k / n))
                        for k in range(1, n + 1))
            continue
        seg = [goal]
        while seg[-1] != start:
            seg.append(prev[seg[-1]])
        path.extend(reversed(seg[:-1]))
    return path


def simplify(points, tolerance):
    """Ramer–Douglas–Peucker on a list of (x, y)."""
    if len(points) < 3:
        return list(points)
    pts = np.asarray(points, dtype=float)
    a, b = pts[0], pts[-1]
    ab = b - a
    norm = np.hypot(*ab)
    if norm == 0:
        d = np.hypot(*(pts - a).T)
    else:
        d = np.abs(ab[0] * (pts[:, 1] - a[1]) - ab[1] * (pts[:, 0] - a[0])) / norm
    i = int(np.argmax(d))
    if d[i] <= tolerance:
        return [tuple(a), tuple(b)]
    return simplify(points[: i + 1], tolerance)[:-1] + simplify(points[i:], tolerance)
