"""Build the kana stroke pictures (kana PRD R14, kana phase 5 design §5).

Run headless:

    blender -b --factory-startup --python-exit-code 1 \
      -P scripts/kana-strokes/build.py -- [--only あいう] [--check-only]

For every kana card in cards.json (written by export-cards.ts):

1. Each part of the kana (one glyph, or a kana and its small kana side by
   side) is drawn from the font and thinned to its centre line.
2. Each stroke written in strokes.json is traced along that line through its
   waypoints, so the stroke follows the font's shape. A small kana uses its
   full-size kana's strokes, fitted to the small glyph. Dakuten and
   handakuten marks are found as the centre line left over once the base
   strokes are traced.
3. The check: the traced strokes must cover the glyph's ink. A kana below
   COVERAGE fails the build.
4. The picture: the strokes as brush lines, each numbered at its start, the
   first stroke fully opaque and later ones lighter, on transparent ground,
   written to public/strokes/<card id>.png. The game fills it with the
   theme's ink colour as a CSS mask.

Also writes traced.json (the traced strokes, in drawing units), report.json
(coverage per kana), contact-sheet.png (every picture, for review) and
src/shared/kanaStrokes.ts (each kana's stroke count, for the game).
"""
import json
import math
import os
import sys
import unicodedata

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common  # noqa: E402

ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
PICTURES = os.path.join(ROOT, 'public', 'strokes')
WORK = os.path.join(HERE, '.work')

ANALYSIS_PX = 400  # 4 pixels to a drawing unit
PICTURE_PX = 256
COVERAGE = 0.97
# Kana whose font glyph has ink no stroke is written along, and the bar
# their strokes must still clear.
ALLOWED = {
    'ム': 0.9,  # Noto runs ム's base line out past the corner, to the left.
}
SMALL_OF = {'ゃ': 'や', 'ゅ': 'ゆ', 'ょ': 'よ', 'ャ': 'ヤ', 'ュ': 'ユ', 'ョ': 'ヨ',
            'ァ': 'ア', 'ィ': 'イ', 'ゥ': 'ウ', 'ェ': 'エ', 'ォ': 'オ'}
DAKUTEN, HANDAKUTEN = '゙', '゚'
# A two-glyph kana: the kana on the left, its small kana on the right, each
# at this scale of the full frame.
PAIR_SCALE = 0.56
PAIR_OFFSET = 22.0
STROKE_WIDTH = 6.0  # drawing units
NUMBER_SIZE = 11.0


DEBUG = '--debug' in sys.argv


def args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    only = argv[argv.index('--only') + 1] if '--only' in argv else None
    return only, '--check-only' in argv, '--debug' in argv


# --- Parts and their masks -----------------------------------------------------

def parts_of(glyph):
    """[(char, scale, (dx, dy))]: where each glyph of the kana is drawn."""
    if len(glyph) == 1:
        return [(glyph, 1.0, (0.0, 0.0))]
    return [(glyph[0], PAIR_SCALE, (-PAIR_OFFSET, 0.0)), (glyph[1], PAIR_SCALE, (PAIR_OFFSET, 0.0))]


def place(x, y, scale, offset):
    return (50.0 + (x - 50.0) * scale + offset[0], 50.0 + (y - 50.0) * scale + offset[1])


def glyph_mask(char, scale, offset):
    common.reset_scene(ANALYSIS_PX)
    ob = common.add_glyph(char)
    ob.data.size = common.FONT_SIZE * scale
    ob.location = (common.FONT_OFFSET[0] * scale + offset[0], -(common.FONT_OFFSET[1] * scale + offset[1]), 0.0)
    return common.render_alpha(os.path.join(WORK, 'mask.png')) > 0.5


def bbox(mask):
    rows, cols = np.nonzero(mask)
    return cols.min(), rows.min(), cols.max(), rows.max()


# --- Tracing -------------------------------------------------------------------

PX_PER_UNIT = ANALYSIS_PX / 100.0


def to_px(x, y):
    return (y * PX_PER_UNIT, x * PX_PER_UNIT)  # (row, col)


def to_units(r, c):
    return (c / PX_PER_UNIT, r / PX_PER_UNIT)


def dilate(mask, steps):
    out = mask.copy()
    for _ in range(steps):
        grown = out.copy()
        grown[1:, :] |= out[:-1, :]
        grown[:-1, :] |= out[1:, :]
        grown[:, 1:] |= out[:, :-1]
        grown[:, :-1] |= out[:, 1:]
        out = grown
    return out


def components(points):
    """8-connected groups of a set of (row, col)."""
    left = set(points)
    groups = []
    while left:
        seed = left.pop()
        group = {seed}
        stack = [seed]
        while stack:
            r, c = stack.pop()
            for dr, dc in common.NEIGHBOURS:
                q = (r + dr, c + dc)
                if q in left:
                    left.remove(q)
                    group.add(q)
                    stack.append(q)
        groups.append(group)
    return groups


def order_loop(group):
    """A closed loop's pixels in order, clockwise on screen, from its top."""
    rows = np.array([p[0] for p in group], dtype=float)
    cols = np.array([p[1] for p in group], dtype=float)
    cr, cc = rows.mean(), cols.mean()
    # Clockwise on screen (y down) is increasing atan2(dy, dx); start at the top.
    angle = (np.arctan2(rows - cr, cols - cc) + math.pi / 2) % (2 * math.pi)
    order = np.argsort(angle)
    path = [(int(rows[i]), int(cols[i])) for i in order]
    return path + [path[0]]


def trace_part(char, scale, offset, strokes_by_glyph):
    """The traced strokes of one glyph (in drawing units) and its coverage."""
    mask = glyph_mask(char, scale, offset)
    all_points = common.skeleton_points(common.thin(mask))
    decomposed = unicodedata.normalize('NFD', char)
    base, mark = decomposed[0], decomposed[1] if len(decomposed) > 1 else None
    points, mark_groups = all_points, []
    if mark is not None:
        # The marks are the small pieces of ink at the glyph's top right. The
        # base strokes trace only the rest, so a stroke never runs into them.
        ink = components(set(zip(*map(np.ndarray.tolist, np.nonzero(mask)))))
        total = sum(len(g) for g in ink)
        def local(group):
            x, y = to_units(*np.mean(list(group), axis=0))
            return (x - 50 - offset[0]) / scale + 50, (y - 50 - offset[1]) / scale + 50
        def is_mark(group):
            lx, ly = local(group)
            return len(group) < 0.3 * total and lx > 55 and ly < 45
        # Of the small pieces at the top right, the marks are the ones nearest
        # the corner: two ticks or one ring.
        want = 2 if mark == DAKUTEN else 1
        marks = sorted((g for g in ink if is_mark(g)), key=lambda g: local(g)[1] - local(g)[0])[:want]
        in_marks = set().union(*marks)
        points = {p for p in all_points if p not in in_marks}
        mark_groups = sorted(({p for p in all_points if p in g} for g in marks), key=lambda g: min(c for _, c in g))
    if base in SMALL_OF:
        full = SMALL_OF[base]
        fx0, fy0, fx1, fy1 = bbox(glyph_mask(full, scale, offset))
        sx0, sy0, sx1, sy1 = bbox(mask)
        def fit(x, y):
            px, py = place(x, y, scale, offset)
            c, r = px * PX_PER_UNIT, py * PX_PER_UNIT
            return (sy0 + (r - fy0) * (sy1 - sy0) / max(1, fy1 - fy0),
                    sx0 + (c - fx0) * (sx1 - sx0) / max(1, fx1 - fx0))
        waypoint_sets = [[fit(x, y) for x, y in stroke] for stroke in strokes_by_glyph[full]]
    else:
        if base not in strokes_by_glyph:
            raise KeyError(f'no strokes written for {base}')
        waypoint_sets = [[to_px(*place(x, y, scale, offset)) for x, y in stroke] for stroke in strokes_by_glyph[base]]

    traced = []
    used = set()
    for waypoints in waypoint_sets:
        path = common.trace(points, waypoints, frozenset(used), end_reach=round(6 * PX_PER_UNIT * scale))
        traced.append(path)
        used.update(path)

    if mark is not None:
        if len(mark_groups) < want:
            # A mark that touches the base glyph (ぼ's first tick, ぽ's ring,
            # meet ほ's top line): it is the centre line left over at the top
            # right once the base strokes are traced.
            near = dilate(_paint(used, mask.shape), 8)
            rest = {p for p in all_points if not near[p] and p not in in_marks}
            left = [g for g in components(rest) if len(g) >= 10 and local(g)[0] > 55 and local(g)[1] < 45]
            left.sort(key=lambda g: local(g)[1] - local(g)[0])
            mark_groups = sorted(mark_groups + left[:want - len(mark_groups)], key=lambda g: min(c for _, c in g))
            if len(mark_groups) < want:
                raise ValueError(f'{char}: found {len(mark_groups)} of {want} marks')
        if mark == DAKUTEN:
            for group in mark_groups:
                ends = common.endpoints(group) or [min(group), max(group)]
                top = min(ends)
                bottom = max(ends, key=lambda p: (p[0] - top[0]) ** 2 + (p[1] - top[1]) ** 2)
                path = common.trace(group, [top, bottom])
                traced.append(path)
                used.update(path)
        else:
            loop = order_loop(mark_groups[0])
            traced.append(loop)
            used.update(loop)

    # Ink counts as covered within reach of a traced line: the glyph's own
    # half stroke width (ink area over centre-line length), and a margin for
    # stroke ends and joins, which reach past the centre line's ends.
    half_width = mask.sum() / max(1, len(all_points)) / 2
    covered = dilate(_paint(used, mask.shape), round(half_width * 1.5) + 2)
    coverage = float((mask & covered).sum() / max(1, mask.sum()))
    if DEBUG:
        # Grey: the glyph. Black: the traced centre lines. White on grey
        # stays grey; ink the strokes miss is drawn black too, fat.
        view = np.where(mask, 0.75, 1.0)
        view[mask & ~covered] = 0.0
        view[_paint(used, mask.shape)] = 0.35
        common.save_gray(view, os.path.join(WORK, f'miss-{ord(char):x}-{int(offset[0])}.png'))
    as_units = [smooth(square_corners(common.simplify([to_units(r, c) for r, c in path], 0.6))) for path in traced]
    return as_units, coverage


def _paint(points, shape):
    canvas = np.zeros(shape, dtype=bool)
    for r, c in points:
        canvas[r, c] = True
    return canvas


def turn(a, b, c):
    """How far the line turns at b, in degrees."""
    d1 = (b[0] - a[0], b[1] - a[1])
    d2 = (c[0] - b[0], c[1] - b[1])
    n = math.hypot(*d1) * math.hypot(*d2)
    if n == 0:
        return 0.0
    cos = max(-1.0, min(1.0, (d1[0] * d2[0] + d1[1] * d2[1]) / n))
    return math.degrees(math.acos(cos))


def square_corners(points):
    """Thinning cuts a sharp corner off with a short slant (コ, ロ, ヨ). Where
    a short piece joins two longer ones at a sharp turn, put the corner back
    where the two longer lines meet."""
    pts = [tuple(p) for p in points]
    changed = True
    while changed:
        changed = False
        for i in range(1, len(pts) - 2):
            a, b, c, d = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
            if math.dist(b, c) >= 5 or math.dist(a, b) < 5 or math.dist(c, d) < 5:
                continue
            d1 = (b[0] - a[0], b[1] - a[1])
            d2 = (d[0] - c[0], d[1] - c[1])
            cross = d1[0] * d2[1] - d1[1] * d2[0]
            if abs(cross) < 1e-9 or turn(a, b, (b[0] + d2[0], b[1] + d2[1])) < 60:
                continue
            t = ((c[0] - a[0]) * d2[1] - (c[1] - a[1]) * d2[0]) / cross
            x = (a[0] + d1[0] * t, a[1] + d1[1] * t)
            if math.dist(x, ((b[0] + c[0]) / 2, (b[1] + c[1]) / 2)) < 6:
                pts[i:i + 2] = [x]
                changed = True
                break
    return pts


def smooth(points, passes=2, sharp=50):
    """Chaikin corner cutting, a smooth line through the trace. The ends and
    any sharp corner (a turn of `sharp` degrees or more) stay where they are."""
    pts = [tuple(p) for p in points]
    keep = [0] + [i for i in range(1, len(pts) - 1) if turn(pts[i - 1], pts[i], pts[i + 1]) >= sharp] + [len(pts) - 1]
    out = [pts[0]]
    for i, j in zip(keep, keep[1:]):
        piece = pts[i:j + 1]
        for _ in range(passes):
            if len(piece) < 3:
                break
            cut_ = [piece[0]]
            for a, b in zip(piece, piece[1:]):
                cut_.append((0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]))
                cut_.append((0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]))
            cut_.append(piece[-1])
            piece = cut_
        out.extend(piece[1:])
    return [(round(x, 2), round(y, 2)) for x, y in out]


# --- The picture ---------------------------------------------------------------

def add_stroke(points, value, z, index):
    """A stroke as one flat mesh: a band along each piece of the line and a
    disc at every point, for round ends and joins. (A bevelled curve flattens
    where a stroke loops over itself, as ぬ's does.)"""
    r = STROKE_WIDTH / 2
    n = 20
    verts, faces = [], []
    world = [common.to_world(x, y)[:2] for x, y in points]
    for (ax, ay), (bx, by) in zip(world, world[1:]):
        length = math.hypot(bx - ax, by - ay)
        if length == 0:
            continue
        nx, ny = -(by - ay) / length * r, (bx - ax) / length * r
        k = len(verts)
        verts += [(ax + nx, ay + ny, z), (bx + nx, by + ny, z), (bx - nx, by - ny, z), (ax - nx, ay - ny, z)]
        faces.append((k, k + 1, k + 2, k + 3))
    for wx, wy in world:
        k = len(verts)
        verts.append((wx, wy, z))
        verts += [(wx + r * math.cos(2 * math.pi * t / n), wy + r * math.sin(2 * math.pi * t / n), z) for t in range(n)]
        faces += [(k, k + 1 + t, k + 1 + (t + 1) % n) for t in range(n)]
    mesh = bpy.data.meshes.new(f'stroke-{index}')
    mesh.from_pydata(verts, [], faces)
    ob = bpy.data.objects.new(f'stroke-{index}', mesh)
    ob.color = (value, value, value, 1.0)
    bpy.context.scene.collection.objects.link(ob)


def inside(point, ring):
    """Whether a point is inside a closed stroke (ray casting)."""
    x, y = point
    hit = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
            hit = not hit
    return hit


def samples(stroke, step=1.0):
    """Points along a stroke, about `step` units apart."""
    out = [stroke[0]]
    for a, b in zip(stroke, stroke[1:]):
        n = max(1, int(math.dist(a, b) / step))
        out.extend((a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1))
    return out


def number_position(stroke, ink, numbers, rings=()):
    """Where a stroke's number goes: near its start, best just behind it,
    clear of the strokes (`ink`, sample points) and of the numbers already
    placed."""
    x0, y0 = stroke[0]
    ahead = next((p for p in samples(stroke) if math.dist(p, stroke[0]) >= 4), stroke[-1])
    norm = math.dist(ahead, stroke[0]) or 1.0
    bx, by = (x0 - ahead[0]) / norm, (y0 - ahead[1]) / norm
    best = None
    for r in (6.5, 8.5, 11.0, 14.0):
        for k in range(16):
            a = 2 * math.pi * k / 16
            dx, dy = math.cos(a), math.sin(a)
            x, y = min(95, max(5, x0 + dx * r)), min(95, max(5, y0 + dy * r))
            clear = float(np.min(np.hypot(ink[:, 0] - x, ink[:, 1] - y)))
            apart = min((math.dist((x, y), q) for q in numbers), default=99.0)
            score = 1.6 * min(clear, 8.0) + 0.6 * min(apart, 12.0) - 0.3 * r + 1.5 * max(0.0, dx * bx + dy * by)
            if apart < 8:
                score -= 20
            if clear < 5.5 or any(inside((x, y), ring) for ring in rings):  # on a stroke, or in ぱ's ring
                score -= 20
            if best is None or score > best[0]:
                best = (score, x, y)
    return best[1], best[2]


def add_number(text, x, y):
    curve = bpy.data.curves.new(f'n{text}', type='FONT')
    curve.body = text
    curve.font = common.font()
    curve.size = NUMBER_SIZE * 3.7  # a digit is about 0.27 of the size in drawing units
    curve.align_x = 'CENTER'
    curve.align_y = 'CENTER'
    ob = bpy.data.objects.new(f'n{text}', curve)
    wx, wy, _ = common.to_world(x, y)
    ob.location = (wx, wy, 20.0)
    ob.color = (1.0, 1.0, 1.0, 1.0)
    bpy.context.scene.collection.objects.link(ob)


def render_pass(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    rgba = px.reshape(h, w, 4)
    return rgba[..., 3] * rgba[..., 0]  # coverage times shade, row 0 at the bottom


def render_picture(card_id, strokes, glyph=None):
    """The picture: the strokes, then their numbers, each number cut clear of
    the strokes around it so it reads on top of them. With `glyph` (debug
    only), the font's glyph is drawn faintly underneath, to judge the strokes
    against it, and the picture goes to the work folder, never to public/."""
    common.reset_scene(PICTURE_PX)
    if glyph is not None:
        for char, scale, offset in parts_of(glyph):
            ob = common.add_glyph(char, (0.22, 0.22, 0.22, 1.0))
            ob.data.size = common.FONT_SIZE * scale
            ob.location = (common.FONT_OFFSET[0] * scale + offset[0], -(common.FONT_OFFSET[1] * scale + offset[1]), -5.0)
    n = len(strokes)
    for i, stroke in enumerate(strokes):
        value = 1.0 if n == 1 else 1.0 - 0.5 * i / (n - 1)
        add_stroke(stroke, value, 10.0 - i * 0.1, i)
    stroke_alpha = render_pass(os.path.join(WORK, 'strokes.png'))

    common.reset_scene(PICTURE_PX)
    ink = np.array([p for stroke in strokes for p in samples(stroke)])
    rings = [list(stroke) for stroke in strokes if len(stroke) > 8 and math.dist(stroke[0], stroke[-1]) < 3]
    numbers = []
    for i, stroke in enumerate(strokes):
        x, y = number_position(stroke, ink, numbers, rings)
        numbers.append((x, y))
        add_number(str(i + 1), x, y)
    number_alpha = render_pass(os.path.join(WORK, 'numbers.png'))
    halo = dilate(number_alpha > 0.3, 3)
    alpha = np.maximum(number_alpha, np.where(halo, 0.0, stroke_alpha))

    out = np.ones(alpha.shape + (4,), dtype=np.float32)
    out[..., 3] = np.clip(alpha, 0, 1)
    h, w = alpha.shape
    save = bpy.data.images.new('picture', w, h, alpha=True)
    save.alpha_mode = 'STRAIGHT'
    save.pixels.foreach_set(out.ravel())
    save.filepath_raw = os.path.join(WORK if glyph is not None else PICTURES, f'{card_id}.png')
    save.file_format = 'PNG'
    save.save()
    bpy.data.images.remove(save)
    return alpha[::-1]


def contact_sheet(tiles, path, columns=15, size=128):
    rows = math.ceil(len(tiles) / columns)
    sheet = np.ones((rows * size, columns * size), dtype=np.float32)
    for i, alpha in enumerate(tiles):
        step = alpha.shape[0] // size
        small = alpha[::step, ::step][:size, :size]
        r, c = divmod(i, columns)
        tile = 1.0 - 0.85 * small
        tile[0, :] = tile[:, 0] = 0.7
        sheet[r * size:(r + 1) * size, c * size:(c + 1) * size] = tile
    common.save_gray(sheet, path)


def write_counts(report):
    """src/shared/kanaStrokes.ts: each pictured kana's stroke count, which the
    ceremony needs for the picture's accessible name and to know a picture
    exists."""
    lines = [
        '// Generated by scripts/kana-strokes/build.py: do not edit by hand.',
        '// Each kana card with a stroke picture in public/strokes/, and its number',
        '// of strokes (kana phase 5 design §5).',
        'export const KANA_STROKE_COUNTS: Readonly<Record<string, number>> = {',
    ]
    lines += [f"  '{card_id}': {entry['strokes']}," for card_id, entry in report.items()]
    lines.append('};')
    with open(os.path.join(ROOT, 'src', 'shared', 'kanaStrokes.ts'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')


def main():
    only, check_only, debug = args()
    os.makedirs(WORK, exist_ok=True)
    os.makedirs(PICTURES, exist_ok=True)
    strokes_by_glyph = {k: v for k, v in common.load_strokes().items() if not k.startswith('_')}
    with open(os.path.join(HERE, 'cards.json'), encoding='utf-8') as f:
        cards = json.load(f)
    if only:
        cards = [c for c in cards if c['glyph'] in only or any(ch in only for ch in c['glyph'])]
    traced, report, tiles, failures = {}, {}, [], []
    for card in cards:
        strokes, coverages = [], []
        for char, scale, offset in parts_of(card['glyph']):
            part, coverage = trace_part(char, scale, offset, strokes_by_glyph)
            strokes.extend(part)
            coverages.append(coverage)
        coverage = min(coverages)
        traced[card['id']] = strokes
        report[card['id']] = {'glyph': card['glyph'], 'strokes': len(strokes), 'coverage': round(coverage, 3)}
        if coverage < ALLOWED.get(card['glyph'], COVERAGE):
            failures.append(f"{card['glyph']} {coverage:.3f}")
        if not check_only:
            tiles.append(render_picture(card['id'], strokes, card['glyph'] if debug else None))
        print(f"@@ {card['glyph']} strokes={len(strokes)} coverage={coverage:.3f}")
    suffix = '' if not only and not debug else '.partial'
    with open(os.path.join(HERE, f'traced{suffix}.json'), 'w', encoding='utf-8') as f:
        json.dump(traced, f, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(HERE, f'report{suffix}.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    if tiles:
        contact_sheet(tiles, os.path.join(HERE, f'contact-sheet{suffix}.png'))
    if not only and not debug and not check_only:
        write_counts(report)
    print(f'@@JSON {json.dumps({"cards": len(cards), "failures": failures}, ensure_ascii=False)}')
    if failures:
        raise SystemExit(f'coverage below {COVERAGE}: {", ".join(failures)}')


main()
