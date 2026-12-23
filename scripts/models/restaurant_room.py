"""
Architecture of the NOIR dining room: an arcade of plaster niches on the left,
tall steel windows on the right, three glowing arches behind the bar.

x runs across the room (-4.5 arcade .. 4.5 windows), y along it (-7 entrance ..
7 bar), z up. Everything sits on one rhythm of 2.6 m.
"""
import math
from collections import defaultdict

import numpy as np

import restaurant_kit as kit
from restaurant_kit import block, grid, merge, panel_frame, place, polygon, slab, sweep, tube

HALF_X, HALF_Y, HEIGHT = 4.5, 7.0, 3.6
BAY = 2.6
BAYS = [-4.55, -1.95, 0.65, 3.25]
PIERS = [-5.85, -3.25, -0.65, 1.95, 4.55]

ARCH_HALF, ARCH_BASE, ARCH_SPRING = 0.95, 0.95, 1.95
NICHE = 0.30
ALCOVE = 0.34

BAR = dict(x0=-3.42, x1=3.42, front=5.02, back=5.58, top=1.10, overhang=0.20)
WINDOW = dict(half=0.85, sill=0.38, head=3.14, reveal=0.24)
SLOTS = (-1.55, 1.55)


def arch_path(half, base, spring, seg, grow=0.0):
    """Points along an arched opening (s, z) and the outward direction at each of them."""
    r = half + grow
    a = np.linspace(math.pi, 0, seg + 1)
    pts = [(-r, base)] + [(r * math.cos(t), spring + r * math.sin(t)) for t in a] + [(r, base)]
    out = [(-1, 0)] + [(math.cos(t), math.sin(t)) for t in a] + [(1, 0)]
    return np.array(pts), np.array(out, dtype=float)


def arched_wall(add, to3, normal, depth_dir, span, z0, centers, recess, seg, back):
    """
    Wall with arched recesses. to3(s, z) places wall coordinates in the room,
    depth_dir points into the wall. back(center) receives the shape of the rear wall.
    """
    from mathutils import Vector
    from mathutils.geometry import tessellate_polygon

    soft = 0.012  # plaster edges are never sharp
    # The openings are notches in the lower edge; furniture stands in front of it.
    line = [(span[0], z0)]
    for c in centers:
        p, _ = arch_path(ARCH_HALF, z0, ARCH_SPRING, seg, soft)
        line += [(c + s, z) for s, z in p]
    line += [(span[1], z0), (span[1], HEIGHT), (span[0], HEIGHT)]
    pts = np.array(line)
    tri = np.array(tessellate_polygon([[Vector((s, z, 0)) for s, z in pts]]), dtype=int)
    v = np.array([to3(s, z) for s, z in pts])
    fn = np.cross(v[tri[:, 1]] - v[tri[:, 0]], v[tri[:, 2]] - v[tri[:, 0]])
    tri[(fn @ normal) < 0] = tri[(fn @ normal) < 0][:, ::-1]
    add("Plaster", kit.Part(v, tri, np.tile(normal, (len(v), 1)), pts, pts))

    along = np.array(to3(1, 0)) - np.array(to3(0, 0))
    up = np.array([0.0, 0.0, 1.0])
    for c in centers:
        p, out = arch_path(ARCH_HALF, ARCH_BASE, ARCH_SPRING, seg)
        path = np.array([to3(c + s, z) for s, z in p])
        side = out[:, :1] * along + out[:, 1:] * up
        q = np.linspace(0, math.pi / 2, 4)
        edge = [(soft * (1 - math.sin(a)), soft * (1 - math.cos(a))) for a in q]
        run = edge + [(0.0, recess)]
        part = sweep(path, side, depth_dir, run)
        inward = np.array(to3(c, ARCH_SPRING)) + np.asarray(depth_dir) * recess / 2
        if ((inward - part.v) * part.n).sum() < 0:
            part.f = part.f[:, ::-1]
            part.n = -part.n
        add("Plaster", part)
        back(c, p)
        # Raised band around the opening.
        band = [
            [(0.03, 0.0), (0.03, -0.016)],
            [(0.03, -0.016), (0.105, -0.016)],
            [(0.105, -0.016), (0.112, -0.009), (0.128, -0.009)],
            [(0.128, -0.009), (0.128, 0.0)],
        ]
        ring = sweep(path, side, depth_dir, band)
        away = ring.v - (np.array(to3(c, ARCH_SPRING)) + np.asarray(depth_dir) * 0.2)
        if (away * ring.n).sum() < 0:
            ring.f = ring.f[:, ::-1]
            ring.n = -ring.n
        add("Plaster", ring)


def low_wall(add, to3, normal, a, b, top):
    q = np.array([(a, 0), (b, 0), (b, top), (a, top)], dtype=float)
    add("Plaster", facing_fix(kit.Part([to3(s, z) for s, z in q], [[0, 1, 2], [0, 2, 3]], np.tile(normal, (4, 1)), q, q)))


def arcade(add, seg=26):
    x = -HALF_X
    to3 = lambda s, z: (x, s, z)
    normal, into = np.array([1.0, 0, 0]), np.array([-1.0, 0, 0])

    def back(c, p):
        q = p.copy()
        add("Plaster", polygon(q + [c, 0], (x - NICHE, 0, 0), (0, 1, 0), (0, 0, 1)))
        # Shelf on top of the seat back with an upstand that hides the light strip.
        add("Oak", block((NICHE + 0.035, 2 * ARCH_HALF - 0.004, 0.024), (x - NICHE / 2 + 0.0175, c, ARCH_BASE + 0.0), 0.003, "-z-x"))
        add("Oak", block((0.012, 2 * ARCH_HALF - 0.004, 0.030), (x + 0.012, c, ARCH_BASE + 0.026), 0.002, "-z"))
        add("Strip", slab((0.012, 2 * ARCH_HALF - 0.10, 0.004), (x - 0.055, c, ARCH_BASE + 0.0145), "-z"))

    arched_wall(add, to3, normal, into, (-HALF_Y, HALF_Y), 0.88, BAYS, NICHE, seg, back)
    for a, b in ((-HALF_Y, -5.95), (4.65, HALF_Y)):
        low_wall(add, to3, normal, a, b, 0.88)


def bar_wall(add, seg=26):
    y = HALF_Y
    to3 = lambda s, z: (s, y, z)
    normal, into = np.array([0.0, -1.0, 0]), np.array([0.0, 1.0, 0])

    def back(c, p):
        add("Backlight", polygon(p + [c, 0], (0, y + ALCOVE, 0), (1, 0, 0), (0, 0, 1)))

    arched_wall(add, to3, normal, into, (-HALF_X, HALF_X), 0.88, [-BAY, 0.0, BAY], ALCOVE, seg, back)
    for a, b in ((-HALF_X, -3.7), (3.7, HALF_X)):
        low_wall(add, to3, normal, a, b, 0.88)
    # Shelves: thin dark bronze with a brass lip.
    for c in (-BAY, 0.0, BAY):
        for z in SHELVES[1:]:
            half = shelf_half(z) - 0.004
            add("Oak", block((2 * half, ALCOVE - 0.05, 0.018), (c, y + ALCOVE / 2 + 0.015, z - 0.009), 0.002, "+y"))
            add("Brass", block((2 * half, 0.006, 0.026), (c, y + 0.037, z - 0.006), 0.0015, "+y"))
    # Low cabinet under the arches.
    add("Marble", block((7.7, 0.86, 0.030), (0, y - 0.08, 0.935), 0.004, "-z+y"))
    add("Oak", slab((7.6, 0.44, 0.86), (0, y - 0.22, 0.49), "-z+y+z"))
    for i in range(10):
        cx = -3.42 + i * 0.76
        add("Oak", panel_frame((cx - 0.35, y - 0.441, 0.12), (1, 0, 0), (0, 0, 1), 0.70, 0.74, DOOR))
        add("Brass", tube([(cx - 0.05, y - 0.468, 0.80), (cx + 0.05, y - 0.468, 0.80)], 0.005, 6))


SHELVES = [ARCH_BASE, 1.41, 1.86, 2.31]
DOOR = [[(0.0, 0.0), (0.0, 0.018), (0.055, 0.018)], [(0.055, 0.018), (0.062, 0.010), (0.075, 0.006)], [(0.075, 0.006), (0.075, 0.001)]]


def shelf_half(z):
    return ARCH_HALF if z <= ARCH_SPRING else math.sqrt(max(0.0, ARCH_HALF**2 - (z - ARCH_SPRING) ** 2))


def windows(add):
    x, w = HALF_X, WINDOW
    from mathutils import Vector
    from mathutils.geometry import tessellate_polygon

    # The wall between and around the openings as upright and level strips.
    edges = [-HALF_Y] + sum(([c - w["half"], c + w["half"]] for c in BAYS), []) + [HALF_Y]
    pts, faces = [], []

    def quad(y0, y1, z0, z1):
        i = len(pts)
        pts.extend([(y0, z0), (y1, z0), (y1, z1), (y0, z1)])
        faces.extend([[i, i + 1, i + 2], [i, i + 2, i + 3]])

    for i in range(0, len(edges), 2):
        quad(edges[i], edges[i + 1], 0, HEIGHT)
    strip = kit.Part(np.array([(x, a, b) for a, b in pts]), np.array(faces), np.tile([-1.0, 0, 0], (len(pts), 1)), pts, pts)
    add("Plaster", facing_fix(strip))
    lower = [[(0, 0.0), (0.0, 0.014), (0.05, 0.014)], [(0.05, 0.014), (0.058, 0.004), (0.07, 0.0)]]
    for c in BAYS:
        h = w["half"]
        y0, y1 = c - h, c + h
        for z0, z1 in ((0, w["sill"]), (w["head"], HEIGHT)):
            q = np.array([(y0, z0), (y1, z0), (y1, z1), (y0, z1)])
            part = kit.Part(np.array([(x, a, b) for a, b in q]), [[0, 1, 2], [0, 2, 3]], np.tile([-1.0, 0, 0], (4, 1)), q, q)
            add("Plaster", facing_fix(part))
        # Reveal, sill, casing.
        d = w["reveal"]
        for yy, s in ((y0, 1), (y1, -1)):
            q = np.array([(x, yy, w["sill"]), (x + d, yy, w["sill"]), (x + d, yy, w["head"]), (x, yy, w["head"])])
            uv = np.array([(0, w["sill"]), (d, w["sill"]), (d, w["head"]), (0, w["head"])])
            add("Plaster", facing_fix(kit.Part(q, [[0, 1, 2], [0, 2, 3]], np.tile([0, float(s), 0], (4, 1)), uv, uv)))
        q = np.array([(x, y0, w["head"]), (x + d, y0, w["head"]), (x + d, y1, w["head"]), (x, y1, w["head"])])
        uv = np.array([(0, y0), (d, y0), (d, y1), (0, y1)])
        add("Plaster", facing_fix(kit.Part(q, [[0, 1, 2], [0, 2, 3]], np.tile([0, 0, -1.0], (4, 1)), uv, uv)))
        add("Oak", block((d + 0.05, 2 * h + 0.10, 0.030), (x + d / 2 - 0.025, c, w["sill"] - 0.012), 0.004, "-z+x"))
        add("Panel", panel_frame((x, y1 - 0.06, 0.13), (0, -1, 0), (0, 0, 1), 2 * h - 0.12, w["sill"] - 0.17, lower))
        steel(add, c)
    # Skirting along both long walls and the entrance.
    foot = [[(0.0, 0.0), (0.018, 0.0)][::-1], [(0.018, 0.0), (0.018, 0.10)], [(0.018, 0.10), (0.012, 0.118), (0.004, 0.128), (0.0, 0.13)]]
    part = sweep([(x, -HALF_Y, 0), (x, HALF_Y, 0)], (-1, 0, 0), (0, 0, 1), foot)
    add("Panel", kit.facing(part, (-1, 0, 0.3)))


def facing_fix(part):
    """Winding order that agrees with the stored normals."""
    a, b, c = (part.v[part.f[:, i]] for i in range(3))
    wrong = (np.cross(b - a, c - a) * part.n[part.f[:, 0]]).sum(1) < 0
    part.f[wrong] = part.f[wrong][:, ::-1]
    return part


def steel(add, c):
    """Steel casement: slim bars, a wider pair in the middle, brass handle."""
    w = WINDOW
    x = HALF_X + w["reveal"] - 0.03
    y0, y1, z0, z1 = c - w["half"], c + w["half"], w["sill"] + 0.003, w["head"]
    hy, hz = y1 - y0, z1 - z0
    for yy in (y0 + 0.022, y1 - 0.022):
        add("Steel", block((0.05, 0.044, hz), (x, yy, (z0 + z1) / 2), 0.004, "+x-z+z"))
    for zz in (z0 + 0.022, z1 - 0.022):
        add("Steel", block((0.05, hy - 0.088, 0.044), (x, c, zz), 0.004, "+x-y+y"))
    for i in (1, 2):
        add("Steel", block((0.036, 0.026, hz - 0.088), (x, y0 + hy * i / 3, (z0 + z1) / 2), 0.004, "+x-z+z"))
    for i in (1, 2, 3):
        wide = 0.026 if i != 3 else 0.040
        for k in range(3):
            a = y0 + hy * k / 3 + (0.044 if k == 0 else 0.013)
            b = y0 + hy * (k + 1) / 3 - (0.044 if k == 2 else 0.013)
            add("Steel", block((0.030, b - a, wide), (x, (a + b) / 2, z0 + hz * i / 4), 0.004, "+x-y+y"))
    add("Brass", block((0.012, 0.022, 0.10), (x - 0.031, y0 + hy / 3 + 0.004, z0 + hz * 0.34), 0.003, "+x"))
    add("Brass", tube([(x - 0.036, y0 + hy / 3 + 0.004, z0 + hz * 0.34), (x - 0.062, y0 + hy / 3 + 0.004, z0 + hz * 0.34), (x - 0.068, y0 + hy / 3 + 0.03, z0 + hz * 0.34), (x - 0.068, y0 + hy / 3 + 0.12, z0 + hz * 0.335)], 0.0055, 6))


def ceiling(add):
    z = HEIGHT
    down = 0.24
    pts = np.array([(-HALF_X, -HALF_Y), (HALF_X, -HALF_Y), (HALF_X, HALF_Y), (-HALF_X, HALF_Y)])
    part = kit.Part([(a, b, z) for a, b in pts], [[0, 2, 1], [0, 3, 2]], np.tile([0, 0, -1.0], (4, 1)), pts, pts)
    add("Ceiling", facing_fix(part).weight(0.55))
    lines_x = [-HALF_X + 0.07, -1.5, 1.5, HALF_X - 0.07]
    lines_y = [-HALF_Y + 0.07, *PIERS, HALF_Y - 0.07]
    wx = [0.14, 0.24, 0.24, 0.14]
    wy = [0.14] + [0.24] * 5 + [0.14]
    for lx, ww in zip(lines_x, wx):
        add("Ceiling", block((ww, 2 * HALF_Y, down), (lx, 0, z - down / 2), 0.006, "+z-y+y").weight(0.7))
    for ly, ww in zip(lines_y, wy):
        for i in range(3):
            a = lines_x[i] + wx[i] / 2
            b = lines_x[i + 1] - wx[i + 1] / 2
            add("Ceiling", block((b - a, ww, down - 0.012), ((a + b) / 2, ly, z - down / 2 + 0.006), 0.006, "+z-x+x").weight(0.7))
    cove = [[(0.0, 0.10), (0.014, 0.10)], [(0.014, 0.10), (0.020, 0.075), (0.036, 0.050), (0.062, 0.036)], [(0.062, 0.036), (0.062, 0.022), (0.078, 0.022)], [(0.078, 0.022), (0.078, 0.0)]]
    for i in range(3):
        a = lines_x[i] + wx[i] / 2
        b = lines_x[i + 1] - wx[i + 1] / 2
        for j in range(len(lines_y) - 1):
            c = lines_y[j] + wy[j] / 2
            d = lines_y[j + 1] - wy[j + 1] / 2
            add("Ceiling", panel_frame((a, d, z), (1, 0, 0), (0, -1, 0), b - a, d - c, cove).weight(0.6))


def floor(add):
    pts = np.array([(-HALF_X, -HALF_Y), (HALF_X, -HALF_Y), (HALF_X, HALF_Y), (-HALF_X, HALF_Y)])
    add("Floor", kit.Part([(a, b, 0) for a, b in pts], [[0, 1, 2], [0, 2, 3]], np.tile([0, 0, 1.0], (4, 1)), pts, pts).weight(1.15))


def entrance(add):
    """The wall behind the visitor. Seen only in reflections and from the corner of the eye."""
    y = -HALF_Y
    pts = np.array([(-HALF_X, 0), (HALF_X, 0), (HALF_X, HEIGHT), (-HALF_X, HEIGHT)])
    part = kit.Part([(a, y, b) for a, b in pts], [[0, 1, 2], [0, 2, 3]], np.tile([0, 1.0, 0], (4, 1)), pts, pts)
    add("Panel", facing_fix(part).weight(0.4))
    # Two slim upright lights beside the door.
    for xx in SLOTS:
        add("Slot", slab((0.07, 0.006, 2.1), (xx, y + 0.004, 1.50), "-y"))
        for side in (-1, 1):
            add("Brass", block((0.012, 0.030, 2.14), (xx + side * 0.043, y + 0.015, 1.50), 0.002, "-y"))


def banquette(add):
    """One long bench: upright channels in the back, loose seat cushions, oak plinth."""
    y0, y1 = -5.95, 4.65
    wall = -HALF_X
    channel = (y1 - y0) / 82
    t = np.array([-1.0, -0.74, -0.32, 0.32, 0.74])
    bulge = 0.024 * (1 - np.abs(t) ** 2.6)
    ys = (y0 + channel * (np.arange(82)[:, None] + (t[None] + 1) / 2)).ravel()
    bs = np.tile(bulge, 82)
    ys, bs = np.append(ys, y1), np.append(bs, 0.0)
    # Side view of the back, (x from the wall, z, how much of the channel shape remains).
    side = [(0.245, 0.44, 0.8), (0.232, 0.52, 1.0), (0.190, 0.72, 1.0), (0.158, 0.86, 1.0), (0.138, 0.905, 0.9), (0.105, 0.930, 0.75), (0.055, 0.936, 0.5), (0.0, 0.930, 0.2)]
    P = np.zeros((len(ys), len(side), 3))
    rng = np.random.default_rng(4)
    puff = 1 + 0.10 * rng.normal(size=82).repeat(5)
    puff = np.append(puff, 1)
    for j, (dx, z, k) in enumerate(side):
        P[:, j, 0] = wall + dx + bs * k * puff
        P[:, j, 1] = ys
        P[:, j, 2] = z + (bs * 0.55 * k if j >= 4 else 0)
    add("Leather", kit.facing(grid(P), (1, 0, 0.3)))
    # Seat: eight cushions.
    n = 8
    length = (y1 - y0) / n
    prof = [(0.225, 0.455), (0.30, 0.470), (0.44, 0.476), (0.55, 0.468), (0.605, 0.446), (0.632, 0.408), (0.634, 0.36), (0.622, 0.325)]
    for i in range(n):
        s = np.array([0, 0.012, 0.05, 0.16, 0.5, 0.84, 0.95, 0.988, 1.0])
        dip = np.array([1.0, 0.45, 0.12, 0.0, -0.10, 0.0, 0.12, 0.45, 1.0])
        P = np.zeros((len(s), len(prof), 3))
        for j, (dx, z) in enumerate(prof):
            inset = 0.018 * dip
            P[:, j, 0] = wall + dx - inset * (0.9 if j >= 4 else 0.1)
            P[:, j, 1] = y0 + length * (i + s) + (0.5 - s) * 0.004
            P[:, j, 2] = z - inset * (0.9 if 0 < j < 6 else 0.2) + rng.normal() * 0.0008
        add("Leather", kit.facing(grid(P), (0.5, 0, 1)))
    add("Oak", block((0.02, y1 - y0, 0.325), (wall + 0.585, (y0 + y1) / 2, 0.1625), 0.003, "-x-z-y+y"))
    for yy in (y0 - 0.02, y1 + 0.02):
        add("Oak", block((0.63, 0.04, 0.955), (wall + 0.315, yy, 0.4775), 0.006, "-x-z"))


def bar(add):
    b = BAR
    cx, wide = (b["x0"] + b["x1"]) / 2, b["x1"] - b["x0"]
    y0 = b["front"] - b["overhang"]
    add("Marble", block((wide + 0.12, b["back"] - y0, 0.042), (cx, (y0 + b["back"]) / 2, b["top"] - 0.021), 0.005))
    # Reeded front: half-round staves.
    n = int(wide / 0.052)
    step = wide / n
    a = np.linspace(0, 1, 5)
    xs = (b["x0"] + step * (np.arange(n)[:, None] + a[None, :-1])).ravel()
    ds = np.tile(0.016 * np.sin(np.pi * a[:-1]) ** 0.7, n)
    xs, ds = np.append(xs, b["x1"]), np.append(ds, 0)
    P = np.zeros((len(xs), 2, 3))
    for j, z in enumerate((0.115, b["top"] - 0.042)):
        P[:, j] = np.stack([xs, b["front"] - ds, np.full(len(xs), z)], axis=1)
    add("Reeds", kit.facing(grid(P), (0, -1, 0)))
    add("Oak", block((wide, 0.05, 0.115), (cx, b["front"] + 0.035, 0.0575), 0.003, "+y-z-x+x"))
    # Light strip hidden under the counter, it brushes down the staves.
    add("Counter", slab((wide - 0.10, 0.010, 0.004), (cx, b["front"] - 0.045, b["top"] - 0.045), "+z"))
    for xx, s in ((b["x0"], "+x"), (b["x1"], "-x")):
        add("Oak", block((0.03, b["back"] - b["front"] + 0.02, b["top"] - 0.042), (xx, (b["front"] + b["back"]) / 2, (b["top"] - 0.042) / 2), 0.004, "-z+z"))
    add("Oak", slab((wide, 0.02, b["top"] - 0.05), (cx, b["back"] - 0.03, (b["top"] - 0.05) / 2), "-y-z+z-x+x"))
    # Brass foot rail on brackets.
    y, z = b["front"] - 0.13, 0.19
    add("Brass", tube([(b["x0"] + 0.02, y, z), (b["x1"] - 0.02, y, z)], 0.019, 10, caps=True))
    for i in range(6):
        xx = b["x0"] + 0.25 + i * (wide - 0.5) / 5
        add("Brass", tube([(xx, b["front"] - 0.01, 0.10), (xx, y + 0.02, 0.12), (xx, y, z - 0.015)], 0.009, 6))
        add("Brass", tube([(xx - 0.022, y, z), (xx + 0.022, y, z)], 0.024, 10))


def curtain(center, width, seed, height=3.24, per=10, bottom=0.010):
    """
    Heavy linen gathered between two windows. Every pleat has its own width and
    depth; they are tight at the rail, open on the way down and lean into each other.
    """
    rng = np.random.default_rng(seed)
    pleats = max(5, int(round(width / 0.135)))
    wide = rng.uniform(0.55, 1.45, pleats)
    borders = np.concatenate([[0], np.cumsum(wide)]) / wide.sum()
    deep = rng.uniform(0.55, 1.20, pleats) * np.sqrt(wide)
    drift = rng.normal(0, 0.020, pleats + 1)  # how far the valleys wander until the floor
    late = rng.normal(0, 0.014, pleats + 1)
    # Points sit closer together in the valleys, where the cloth turns.
    t = np.linspace(0, 1, per, endpoint=False)
    t = t - 0.55 * np.sin(math.tau * t) / math.tau
    pos = np.append((np.arange(pleats)[:, None] + t[None]).ravel(), pleats)
    which = np.minimum(pos.astype(int), pleats - 1)
    frac = pos - which
    zs = np.array([1.0, 0.985, 0.95, 0.86, 0.72, 0.55, 0.38, 0.20, 0.07, 0.0])
    P = np.zeros((len(pos), len(zs), 3))
    ridge = np.abs(np.sin(math.pi * frac))
    for j, z in enumerate(zs):
        low = 1 - z
        open_ = 0.55 + 0.45 * min(1.0, low * 3.0)
        shape = ridge ** (0.62 + 0.55 * low)  # round ridges, narrow valleys, softer below
        depth = (0.030 + 0.052 * open_ ** 2) * deep[which] * shape
        valley = borders + drift * low**1.4 + late * np.sin(low * 4.0) * low
        y = np.interp(pos, np.arange(pleats + 1), valley)
        P[:, j, 0] = HALF_X - 0.085 - depth - 0.006 * low * np.sin(pos * 1.3 + seed)
        P[:, j, 1] = center + (y - 0.5) * width * (1 + 0.05 * low)
        P[:, j, 2] = bottom + z * (height - bottom)
    return kit.facing(grid(P), (-1, 0, 0))


def curtains(add):
    widths = [0.92, 1.05, 0.98, 1.08, 0.95]
    for i, c in enumerate(PIERS):
        add("Curtain", curtain(c + [0.03, -0.02, 0.03, 0.0, -0.03][i], widths[i], 11 + i))
    add("Steel", tube([(HALF_X - 0.135, -HALF_Y + 0.2, 3.262), (HALF_X - 0.135, HALF_Y - 0.9, 3.262)], 0.011, 8, caps=True))


def build(only=None):
    """Material name -> list of parts for the fixed room."""
    parts = defaultdict(list)

    def add(name, part):
        parts[name].append(part)

    arcade(add)
    bar_wall(add)
    windows(add)
    ceiling(add)
    floor(add)
    entrance(add)
    banquette(add)
    bar(add)
    curtains(add)
    return parts
