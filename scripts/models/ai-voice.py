"""
The telephone of MD KERN VOICE: an arched handset on a low, sloping body with two
saddles, brass plungers between them and one round glass in a machined ring.

  "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup \
      -P scripts/models/ai-voice.py -- <out dir> [--light] [--render] [--no-bake]

--light makes the version with half the triangles for weaker graphics and small cards.

How it is made: every edge is a clean loop with a small round bevel. The handset is
also described as a distance field and its loops are moved onto that field; the body
is a loft that meets the surface of the saddles, with a ball rolled along the seam.
So positions and normals are exact, soft curves sit next to crisp edges and seams keep
their width. Everything that would be turned on a lathe is a surface of revolution.
Drawn in millimetres, front is -Y, exported in metres with Y up.
"""
import json
import math
import os
import struct
import sys
import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kern_blender as kb  # noqa: E402

ARGS = kb.argv()
OUT = next((a for a in ARGS if not a.startswith("--")), ".")
os.makedirs(OUT, exist_ok=True)
DETAIL = 0.62 if "--light" in ARGS else 1.0


def seg(n, least=3):
    """Number of segments for the chosen level of detail, always even."""
    return n if DETAIL == 1.0 else max(least, 2 * round(n * DETAIL / 2))

# ---------------------------------------------------------------------------
# Dimensions in millimetres
# ---------------------------------------------------------------------------
# Handset, in its own space: s along the arc, y across, n away from the arc's centre
ARC = 236.0  # radius of the centre line
S0 = 76.0  # distance of ear and mouth from the middle, along the arc
RC = 28.2  # radius of the ear and mouth ends
WAIST = 13.0  # half width of the grip in the middle
NT = 8.0  # height of the back above the centre line
NG = 8.0  # depth of the grip below it
NC = 17.6  # depth of the ear and mouth faces below it
CROWN = 82.0  # radius of the domed back
TAPER = 1.8  # how far the sides lean in below the brass line
FACE = 26.0  # radius of the flat ear and mouth faces
SEAT = 22.4  # radius of the recess for ring and grille
BAND = -2.0  # height of the brass line around the handset
GROOVE = DETAIL == 1.0  # small pictures: a rounded bead on a smooth side instead, or the line breaks into dots
BAND_H, BAND_R, BAND_OUT = (1.4, 0.5, 0.2) if GROOVE else (1.5, 0.6, 0.35)
PILL = (45.0, 7.5)  # leather inlay: half length of its axis, half width
GAP = 0.8  # clearance between handset and saddles

# Body
FOOT_Z = 4.8
CREST_Z = 57.0  # top of the loft
DECK_Z = 46.5  # the low part between the saddles
TOP = (39.0, -8.0, 41.0)  # half width, front and rear at the crest
FOOT = (80.0, -66.0, 57.0)  # the same at the foot
REST = (0.0, 17.0, 62.3)  # middle of the handset when it lies on the saddles
CREST_N = BAND - BAND_H / 2 - 0.9  # the crests end just below the brass line
NOTCH = 11.6  # the flat deck ends here and rises into the saddle
WALL = math.radians(64.0)  # slope of that rise
R_LOW, R_HIGH = 3.6, 3.0  # its fillets: at the deck and at the crest
R_IN, R_TOP, R_EDGE = 3.8, 2.2, 1.7  # bottom of the saddle, its upper edge, outer edge
PLUNGER = 6.0
DIAL_R = 21.5  # outer radius of the machined ring
DIAL_Z = 25.0  # height of its centre on the sloping face


# ---------------------------------------------------------------------------
# Distance field tools (numpy, element by element)
# ---------------------------------------------------------------------------
def soft_min(a, b, k):
    """Cubic smooth minimum: curvature-continuous blend of width k."""
    h = np.maximum(k - np.abs(a - b), 0.0) / k
    return np.minimum(a, b) - h * h * h * k / 6.0


def soft_max(a, b, k):
    return -soft_min(-a, -b, k)


def round_max(a, b, r):
    """Intersection whose edge is rounded with radius r (a true arc)."""
    return np.minimum(np.maximum(a, b), -r) + np.hypot(np.maximum(a + r, 0.0), np.maximum(b + r, 0.0))


def soft_pos(x, k):
    """max(x, 0) with a soft knee of width k."""
    y = np.clip(x + k * 0.5, 0.0, k)
    return np.where(x > k * 0.5, x, y * y / (2.0 * k))


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def gradient(fn, p, e=0.01):
    g = np.empty_like(p)
    for i in range(3):
        a, b = p.copy(), p.copy()
        a[:, i] += e
        b[:, i] -= e
        g[:, i] = (fn(*a.T) - fn(*b.T)) / (2 * e)
    return g


def onto(fn, p, steps=8, limit=0.8):
    """Moves points onto the zero surface of fn; returns them with exact normals."""
    p = np.array(p, dtype=np.float64)
    for _ in range(steps):
        g = gradient(fn, p)
        move = g * (fn(*p.T) / np.maximum((g * g).sum(1), 1e-6))[:, None]
        length = np.linalg.norm(move, axis=1, keepdims=True)
        p = p - move * np.minimum(1.0, limit / np.maximum(length, 1e-9))
    n = gradient(fn, p)
    return p, n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


# ---------------------------------------------------------------------------
# Handset: field
# ---------------------------------------------------------------------------
FILLET = (S0 * S0 + WAIST * WAIST - RC * RC) / (2.0 * (RC - WAIST))


def bend(x, z):
    """World to handset space."""
    q = z + ARC
    return ARC * np.arctan2(x, q), np.hypot(x, q) - ARC


def unbend(s, y, n):
    s, y, n = np.broadcast_arrays(np.asarray(s, float), np.asarray(y, float), np.asarray(n, float))
    angle = s / ARC
    return np.stack([(ARC + n) * np.sin(angle), y, (ARC + n) * np.cos(angle) - ARC], axis=-1)


def outline(a, y):
    """Plan view: two circles joined by two large tangent arcs. a = |s|."""
    y = np.abs(y)
    cy = WAIST + FILLET
    side = (a - S0) * cy + y * S0  # which side of the line between the two centres
    arc = FILLET - np.hypot(a, y - cy)
    circle = np.hypot(a - S0, y) - RC
    return np.where((side < 0) & (a < S0), arc, circle)


def lean(n):
    """Inward offset of the sides below the brass line, and its slope."""
    t = np.clip((BAND - n) / (NC + BAND), 0.0, 1.1)
    return TAPER * t**1.6, TAPER * 1.6 * t**0.6 / (NC + BAND)


def sides(a, y, n):
    offset, slope = lean(n)
    return (outline(a, y) + offset) / np.sqrt(1.0 + slope * slope)


def underside(rho):
    """Height of the lower surface; rho is the distance from the ear or mouth axis."""
    length = S0 - FACE
    t = np.clip(soft_pos(rho - FACE, 1.4) / length, 0.0, 1.0)
    n = -NC + (NC - NG) * (1.0 - (1.0 - t) ** 3)
    slope = (NC - NG) * 3.0 * (1.0 - t) ** 2 / length * smoothstep(-0.7, 0.7, rho - FACE)
    return n, slope, t


def edge_radius(t):
    return 0.9 + 2.1 * smoothstep(0.08, 0.6, t)


def back(s, y):
    """Height of the domed back and its slope."""
    q = soft_pos(np.abs(s) - S0, 10.0)
    dome = y * y + q * q
    return NT - dome / (2.0 * CROWN), np.sqrt(dome) / CROWN


def pill(s, y):
    return np.hypot(np.maximum(np.abs(s) - PILL[0], 0.0), y) - PILL[1]


def handset(x, y, z):
    s, n = bend(x, z)
    a = np.abs(s)
    crown, tilt = back(s, y)
    top = (n - crown) / np.sqrt(1.0 + tilt * tilt)
    rho = np.hypot(a - S0, y)
    low, slope, t = underside(rho)
    bottom = (low - n) / np.sqrt(1.0 + slope * slope)
    d = soft_max(sides(a, y, n), top, 8.0)
    d = round_max(d, bottom, edge_radius(t))
    # Recess for ring and grille, groove for the brass line, bed for the leather
    d = round_max(d, -np.maximum(rho - SEAT, n + NC - 2.4), 0.4)
    if GROOVE:
        d = round_max(d, -np.maximum(np.abs(n - BAND) - (BAND_H / 2 + 0.25), -(outline(a, y) + 2.0)), 0.25)
    return round_max(d, -np.maximum(pill(s, y) - 0.35, -(top + 1.6)), 0.4)


# ---------------------------------------------------------------------------
# Body: the loft of the sides and the surface of the saddles
# ---------------------------------------------------------------------------
def section(z):
    """Half width, half depth, centre and exponent of the superellipse at height z."""
    t = np.clip((CREST_Z - z) / (CREST_Z - FOOT_Z), -0.3, 1.2)
    u = np.maximum(t, 0.0)
    a = TOP[0] + (FOOT[0] - TOP[0]) * u**1.5
    front = TOP[1] + (FOOT[1] - TOP[1]) * t  # a flat face for the dial
    rear = TOP[2] + (FOOT[2] - TOP[2]) * u**1.4
    return a, (rear - front) / 2, (rear + front) / 2, 4.0 - 0.3 * u


def loft(psi, z):
    a, b, c, p = section(z)
    k = (np.abs(np.cos(psi)) ** p + np.abs(np.sin(psi)) ** p) ** (-1.0 / p)
    return np.stack(np.broadcast_arrays(a * k * np.cos(psi), c + b * k * np.sin(psi), z), axis=-1)


def loft_angle(q):
    a, b, c, _ = section(q[..., 2])
    return np.arctan2((q[..., 1] - c) / b, q[..., 0] / a)


def loft_normal(psi, z, e=1e-4):
    around = loft(psi + e, z) - loft(psi - e, z)
    up = loft(psi, z + e * 50) - loft(psi, z - e * 50)
    n = np.cross(around, up)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def _section_value(x, y, z):
    a, b, c, p = section(z)
    return ((np.abs(x) / a) ** p + (np.abs(y - c) / b) ** p) ** (1.0 / p) - 1.0


def flank(x, y, z, e=0.02):
    """First-order distance to the loft."""
    g = np.zeros_like(x)
    for dx, dy, dz in ((e, 0, 0), (0, e, 0), (0, 0, e)):
        g = g + ((_section_value(x + dx, y + dy, z + dz) - _section_value(x - dx, y - dy, z - dz)) / (2 * e)) ** 2
    return _section_value(x, y, z) / np.sqrt(np.maximum(g, 1e-9))


def grip(a):
    """Half width of the handset in plan at distance a from its middle."""
    cy = WAIST + FILLET
    touch = S0 - RC * S0 / math.hypot(S0, cy)
    return np.where(a < touch, cy - np.sqrt(np.maximum(FILLET**2 - a * a, 0)), np.sqrt(np.maximum(RC**2 - (a - S0) ** 2, 0)))


REACH = 46.0  # the surface of the saddles runs past the sides of the body
STOPS = (0.0, 0.2, 0.36, 0.56, 0.68, 1.0)  # floor, its corner, wall, upper edge, crest


def channel(s, w):
    """The handset's own shape, grown by the clearance: y and n for arc position s and w from -1 to 1."""
    a, v = np.abs(s), np.abs(w)
    # Follows the underside of the handset as far as the pads, then swings down in a soft curve
    # and is level where it meets the side. The rim of the ear piece would leave a kink there.
    t = np.clip((np.abs(S0 - a) - FACE) / (S0 - FACE), 0.0, 1.0)
    floor = -NC + (NC - NG) * (1.0 - (1.0 - t) ** 3) * (1.0 - smoothstep(33.0, 47.0, a)) - GAP
    width = grip(a) + GAP
    yt, ym = width - lean(np.full_like(a, CREST_N))[0], width - lean(floor + 3.0)[0]
    yb = yt - (yt - ym) / (CREST_N - floor - 3.0) * (CREST_N - floor)
    theta = np.arctan2(CREST_N - floor, yt - yb)
    dy, dn = np.cos(theta), np.sin(theta)
    length = np.hypot(yt - yb, CREST_N - floor)
    # Where the wall is low, the upper edge gets as much radius as there is room for
    k2 = R_IN * np.tan(theta / 2)
    k1 = np.minimum(R_TOP * np.tan(theta / 2), length - k2 - 0.4)
    r_top = k1 / np.tan(theta / 2)
    f = [np.clip((v - p) / (q - p), 0, 1) for p, q in zip(STOPS[:-1], STOPS[1:])]
    y = f[0] * (yb - k2)
    n = floor + 0.0 * y
    y = np.where(v > STOPS[1], yb - k2 + R_IN * np.sin(f[1] * theta), y)
    n = np.where(v > STOPS[1], floor + R_IN * (1 - np.cos(f[1] * theta)), n)
    along = k2 + (length - k1 - k2) * f[2]
    y = np.where(v > STOPS[2], yb + dy * along, y)
    n = np.where(v > STOPS[2], floor + dn * along, n)
    turn = theta * (1 - f[3])
    y = np.where(v > STOPS[3], yt + k1 - r_top * np.sin(turn), y)
    n = np.where(v > STOPS[3], CREST_N - r_top * (1 - np.cos(turn)), n)
    y = np.where(v > STOPS[4], yt + k1 + (REACH - yt - k1) * f[4], y)
    n = np.where(v > STOPS[4], CREST_N, n)
    return y * np.sign(w), n


RISE = REST[2] + CREST_N - 1.0 - DECK_Z  # from the deck to the crest
_LOW, _HIGH = R_LOW * math.sin(WALL), R_HIGH * math.sin(WALL)
_WALL = _LOW + (RISE - (R_LOW + R_HIGH) * (1 - math.cos(WALL))) / math.tan(WALL)
SADDLE = NOTCH + _WALL + _HIGH  # the rise ends here
# Lines (0: s, 1: w) between flat and rounded parts. They have to be edges of the mesh:
# a triangle across them would mix both normals and show as a light wedge.
SEAMS = [(0, NOTCH + _WALL), (0, SADDLE)] + [(1, sign * STOPS[i]) for i in (3, 4) for sign in (1, -1)]


def rise(s):
    """0 on the deck, 1 on the saddles: fillet, straight wall, fillet, as a cutter would leave it."""
    x = np.clip(np.abs(s) - NOTCH, 0.0, _WALL + _HIGH)
    low = R_LOW - np.sqrt(np.maximum(R_LOW**2 - np.minimum(x, _LOW) ** 2, 0))
    wall = R_LOW * (1 - math.cos(WALL)) + (x - _LOW) * math.tan(WALL)
    high = RISE - R_HIGH + np.sqrt(np.maximum(R_HIGH**2 - np.minimum(_WALL + _HIGH - x, _HIGH) ** 2, 0))
    return np.where(x < _LOW, low, np.where(x < _WALL, wall, high)) / RISE


def _top(s, w):
    y, n = channel(s, w)
    high = unbend(s, y, n) + np.array(REST)
    low = np.stack([(ARC - 12.0) * np.sin(s / ARC), y + REST[1], np.full_like(y, DECK_Z)], axis=-1)
    return low + (high - low) * rise(s)[..., None]


def top(s, w):
    """Point and normal of the upper surface: a flat deck that rises into the two saddles."""
    s, w = np.asarray(s, float), np.asarray(w, float)
    n = np.cross(_top(s + 0.01, w) - _top(s - 0.01, w), _top(s, w + 1e-4) - _top(s, w - 1e-4))
    return _top(s, w), n / np.linalg.norm(n, axis=-1, keepdims=True)


def _dial_frame():
    """Centre and axes of the dial: a plane through the sloping face."""
    low, high = loft(-math.pi / 2, DIAL_Z - 12.0), loft(-math.pi / 2, DIAL_Z + 12.0)
    along = (high - low) / np.linalg.norm(high - low)
    right = np.array([1.0, 0.0, 0.0])
    return loft(-math.pi / 2, DIAL_Z), right, along, np.cross(right, along)


DIAL_O, DIAL_X, DIAL_Y, DIAL_N = _dial_frame()


# ---------------------------------------------------------------------------
# Building blocks
# ---------------------------------------------------------------------------
class Part:
    """Triangles with their own normals and texture coordinates."""

    def __init__(self, points, faces, normals, uv=None):
        self.p = np.asarray(points, float).reshape(-1, 3)
        self.f = np.asarray(faces, np.int64).reshape(-1, 3)
        self.n = np.asarray(normals, float).reshape(-1, 3)
        self.n = self.n / np.maximum(np.linalg.norm(self.n, axis=1, keepdims=True), 1e-9)
        self.uv = np.zeros((len(self.p), 2)) if uv is None else np.asarray(uv, float).reshape(-1, 2)
        # The winding follows the normals; triangles without area are dropped.
        a, b, c = (self.p[self.f[:, i]] for i in range(3))
        cross = np.cross(b - a, c - a)
        facing = (cross * self.n[self.f].sum(1)).sum(1)
        self.f = np.where((facing < 0)[:, None], self.f[:, ::-1], self.f)[np.linalg.norm(cross, axis=1) > 1e-7]

    def moved(self, offset):
        return Part(self.p + np.asarray(offset, float), self.f, self.n, self.uv)

    def placed(self, origin, x, y, z):
        m = np.stack([x, y, z], axis=1)
        return Part(self.p @ m.T + np.asarray(origin, float), self.f, self.n @ m.T, self.uv)


def merge(parts):
    offset, faces = 0, []
    for part in parts:
        faces.append(part.f + offset)
        offset += len(part.p)
    return Part(np.concatenate([q.p for q in parts]), np.concatenate(faces), np.concatenate([q.n for q in parts]), np.concatenate([q.uv for q in parts]))


def strip_faces(rows, cols, closed=True, points=None):
    """Triangles of a grid of loops; the shorter diagonal wins when points are given."""
    i, j = np.meshgrid(np.arange(rows - 1), np.arange(cols if closed else cols - 1), indexing="ij")
    k = (j + 1) % cols if closed else j + 1
    a, b, c, d = (v.ravel() for v in (i * cols + j, i * cols + k, (i + 1) * cols + k, (i + 1) * cols + j))
    if points is None:
        first = np.ones(len(a), dtype=bool)
    else:
        q = np.asarray(points).reshape(-1, 3)
        first = np.linalg.norm(q[a] - q[c], axis=1) <= np.linalg.norm(q[b] - q[d], axis=1)
    one = np.where(first[:, None], np.stack([a, b, c], 1), np.stack([a, b, d], 1))
    two = np.where(first[:, None], np.stack([a, c, d], 1), np.stack([b, c, d], 1))
    return np.concatenate([one, two])


def fill(loops, scatter, keep, lines=()):
    """Triangulates a flat region. Loops and open lines become edges; keep(centres) selects triangles."""
    points, edges, start = [], [], 0
    for chain, closed in [(q, True) for q in loops] + [(q, False) for q in lines]:
        chain = np.asarray(chain, float)
        n = len(chain)
        points.append(chain)
        edges += [(start + i, start + i + 1) for i in range(n - 1)]
        if closed:
            edges.append((start + n - 1, start))
        start += n
    if len(scatter):
        points.append(np.asarray(scatter, float))
    flat = np.concatenate(points)
    verts, _, faces, *_ = delaunay_2d_cdt([Vector(q) for q in flat], edges, [], 0, 1e-5)
    verts = np.array([q[:] for q in verts])
    faces = np.array([f for f in faces if len(f) == 3])
    faces = faces[keep(verts[faces].mean(1))]
    used, inverse = np.unique(faces, return_inverse=True)
    return verts[used], inverse.reshape(-1, 3)


def inside_loop(loop, c):
    """Even-odd test of points against a closed polyline."""
    hit = np.zeros(len(c), dtype=bool)
    for (x0, y0), (x1, y1) in zip(loop, np.roll(loop, -1, 0)):
        cross = (y0 > c[:, 1]) != (y1 > c[:, 1])
        if cross.any():
            hit ^= cross & (c[:, 0] < (x1 - x0) * (c[:, 1] - y0) / (y1 - y0 + 1e-15) + x0)
    return hit


def sew(verts, points, normals, loop, loop_points, loop_normals):
    """Vertices that lie on a loop get exactly the loop's points, so that patches close without cracks."""
    for start in range(0, len(verts), 512):
        d = np.linalg.norm(verts[start : start + 512, None] - loop[None], axis=2)
        near = d.argmin(1)
        hit = np.nonzero(d[np.arange(len(near)), near] < 1e-4)[0]
        points[start + hit] = loop_points[near[hit]]
        normals[start + hit] = loop_normals[near[hit]]
    return points, normals


def hexagons(lo, hi, step, mask):
    """Evenly scattered points, for the inside of flat regions."""
    ys = np.arange(lo[1], hi[1], step * 0.866)
    rows = [np.stack([np.arange(lo[0] + (i % 2) * step / 2, hi[0], step), np.full(len(np.arange(lo[0] + (i % 2) * step / 2, hi[0], step)), y)], 1) for i, y in enumerate(ys)]
    points = np.concatenate(rows)
    return points[mask(points)]


def bevel(points, radii, steps=4):
    """Rounds the corners of an open profile. Returns points and the normals on their left-hand side."""
    p = [np.array(q, float) for q in points]
    out, normals = [], []

    def left(d):
        return np.array([d[1], -d[0]])

    for i, q in enumerate(p):
        before = None if i == 0 else (q - p[i - 1]) / np.linalg.norm(q - p[i - 1])
        after = None if i == len(p) - 1 else (p[i + 1] - q) / np.linalg.norm(p[i + 1] - q)
        if before is None or after is None:
            out.append(q)
            normals.append(left(after if before is None else before))
            continue
        turn = math.acos(np.clip(before @ after, -1, 1))
        r = radii[i]
        if turn < 1e-3 or r <= 0:
            out.append(q)
            normals.append(left(before + after))
            continue
        cut = r * math.tan(turn / 2)
        a = q - before * cut
        bend_left = np.sign(before[0] * after[1] - before[1] * after[0])
        centre = a + np.array([-before[1], before[0]]) * r * bend_left
        for k in range(steps + 1):
            t = turn * k / steps * bend_left
            c, s = math.cos(t), math.sin(t)
            arm = a - centre
            out.append(centre + np.array([arm[0] * c - arm[1] * s, arm[0] * s + arm[1] * c]))
            d = np.array([before[0] * c - before[1] * s, before[0] * s + before[1] * c])
            normals.append(left(d))
    out, normals = np.array(out), np.array(normals)
    return out, normals / np.linalg.norm(normals, axis=1, keepdims=True)


def lathe(points, radii, segments, steps=4):
    """Surface of revolution about z from a (radius, height) profile with rounded corners, outside on the right."""
    segments, steps = seg(segments), seg(steps, 2)
    p, n = bevel(points, radii, steps)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    angle = np.linspace(0, 2 * np.pi, segments + 1)
    c, s = np.cos(angle), np.sin(angle)
    grid = np.stack([np.outer(p[:, 0], c), np.outer(p[:, 0], s), np.repeat(p[:, 1:2], segments + 1, 1)], -1)
    normal = np.stack([np.outer(n[:, 0], c), np.outer(n[:, 0], s), np.repeat(n[:, 1:2], segments + 1, 1)], -1)
    uv = np.stack([np.repeat(angle[None] / (2 * np.pi), len(p), 0), np.repeat(run[:, None], segments + 1, 1)], -1)
    return Part(grid, strip_faces(len(p), segments + 1, closed=False, points=grid), normal, uv)


def disc(radius, height, dome, segments, rings=5):
    """Slightly domed round plate; texture coordinates run from -1 to 1."""
    segments, rings = seg(segments), seg(rings, 2)
    r = np.linspace(radius, 0, rings + 1)
    angle = np.linspace(0, 2 * np.pi, segments, endpoint=False)
    z = height + dome * (1 - (r / radius) ** 2)
    slope = 2 * dome * r / radius**2
    grid = np.stack([np.outer(r, np.cos(angle)), np.outer(r, np.sin(angle)), np.repeat(z[:, None], segments, 1)], -1)
    normal = np.stack([np.outer(slope, np.cos(angle)), np.outer(slope, np.sin(angle)), np.ones((rings + 1, segments))], -1)
    return Part(grid, strip_faces(rings + 1, segments), normal, grid[..., :2] / radius)


def sweep(path, tangent_normal, points, radii, steps=3):
    """Profile (outwards, up) along a closed flat path with outward normals."""
    p, n = bevel(points, radii, seg(steps, 2))
    path, out = np.asarray(path, float), np.asarray(tangent_normal, float)
    grid = np.empty((len(p), len(path), 3))
    normal = np.empty_like(grid)
    for i, (q, m) in enumerate(zip(p, n)):
        grid[i, :, :2] = path + out * q[0]
        grid[i, :, 2] = q[1]
        normal[i, :, :2] = out * m[0]
        normal[i, :, 2] = m[1]
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    uv = np.stack([np.repeat(run[None] / 40, len(p), 0), np.repeat(p[:, 1:2], len(path), 1)], -1)
    return grid, normal, uv, strip_faces(len(p), len(path), points=grid)


# ---------------------------------------------------------------------------
# Handset: parts
# ---------------------------------------------------------------------------
def outline_path(round_steps=44, side_steps=26):
    """Points around the plan view with outward normals, evenly spaced per piece."""
    round_steps, side_steps = seg(round_steps), seg(side_steps)
    cy = WAIST + FILLET
    half = math.pi - math.atan2(cy, S0)  # opening of the circle towards the grip
    rest = math.pi / 2 - math.atan2(cy, S0)
    pts, nrm = [], []
    for a in np.linspace(-half, half, round_steps, endpoint=False):
        pts.append((S0 + RC * math.cos(a), RC * math.sin(a)))
        nrm.append((math.cos(a), math.sin(a)))
    for a in np.linspace(rest, -rest, side_steps, endpoint=False):
        pts.append((FILLET * math.sin(a), cy - FILLET * math.cos(a)))
        nrm.append((-math.sin(a), math.cos(a)))
    for a in np.linspace(math.pi - half, math.pi + half, round_steps, endpoint=False):
        pts.append((-S0 + RC * math.cos(a), RC * math.sin(a)))
        nrm.append((math.cos(a), math.sin(a)))
    for a in np.linspace(-rest, rest, side_steps, endpoint=False):
        pts.append((FILLET * math.sin(a), -cy + FILLET * math.cos(a)))
        nrm.append((-math.sin(a), -math.cos(a)))
    return np.array(pts), np.array(nrm)


def pill_loop(offset, straight=18, ends=20):
    """The outline of the leather inlay, grown by offset."""
    straight, ends = seg(straight), seg(ends)
    r = PILL[1] + offset
    top = [(x, r) for x in np.linspace(PILL[0], -PILL[0], straight, endpoint=False)]
    left = [(-PILL[0] + r * math.cos(a), r * math.sin(a)) for a in np.linspace(math.pi / 2, math.pi * 1.5, ends, endpoint=False)]
    low = [(x, -r) for x in np.linspace(-PILL[0], PILL[0], straight, endpoint=False)]
    right = [(PILL[0] + r * math.cos(a), r * math.sin(a)) for a in np.linspace(-math.pi / 2, math.pi / 2, ends, endpoint=False)]
    return np.array(top + left + low + right)


def handset_shell():
    path, out = outline_path()
    m = len(path)
    a = np.abs(path[:, 0])
    hi, lo = BAND + BAND_H / 2 + 0.25, BAND - BAND_H / 2 - 0.25  # edges of the groove
    rows = []

    def row(inset, n):
        inset = np.broadcast_to(np.asarray(inset, float), (m,))
        q = path - out * inset[:, None]
        rows.append(unbend(q[:, 0], q[:, 1], np.broadcast_to(np.asarray(n, float), (m,))))

    # Shoulder from the back down to the groove
    q = path - out * 6.5
    crown = back(q[:, 0], q[:, 1])[0]
    reach = crown - (hi + 0.7)
    for inset in (3.2, 2.5, 1.9, 1.35, 0.9, 0.52, 0.24, 0.06)[:: 1 if DETAIL == 1.0 else 2]:
        row(inset, hi + 0.7 + reach * math.sqrt(max(0.0, 1 - ((6.5 - inset) / 6.5) ** 2)))
    row(0.0, hi + 0.62)
    if GROOVE:
        row(0.0, hi + 0.25)
        row(0.03, hi + 0.13)
        row(0.1, hi + 0.04)
        row(0.25, hi)
        row(1.4, hi)
        upper = len(rows)
        row(1.4, lo)
        row(0.25, lo)
        row(0.1, lo - 0.04)
        row(0.03, lo - 0.13)
        row(0.0, lo - 0.25)
    row(0.0, lo - 0.6)
    # Lower side: where does it meet the underside?
    inset = np.full(m, 0.5)
    for _ in range(12):
        q = path - out * inset[:, None]
        low, _, t = underside(np.hypot(np.abs(q[:, 0]) - S0, q[:, 1]))
        inset = lean(low)[0]
    r = edge_radius(t)
    for k in (0.2, 0.4, 0.6, 0.8, 1.0) if DETAIL == 1.0 else (0.33, 0.66, 1.0):
        n = (lo - 0.6) + (low + r - (lo - 0.6)) * k
        row(lean(n)[0], n)
    for angle in np.radians((22.5, 45, 67.5, 90)):
        row(inset + r * (1 - np.cos(angle)), low + r * (1 - np.sin(angle)))
    q = path - out * (inset + r + 1.0)[:, None]
    row(inset + r + 1.0, underside(np.hypot(np.abs(q[:, 0]) - S0, q[:, 1]))[0])

    grid = np.stack(rows)
    p, n = onto(handset, grid.reshape(-1, 3))
    grid, normals = p.reshape(len(rows), m, 3), n.reshape(len(rows), m, 3)
    faces = strip_faces(len(rows), m, points=grid)
    if GROOVE:
        faces = faces[~((faces.min(1) // m == upper - 1) & (faces.max(1) // m == upper))]  # it stays open
    parts = [Part(p, faces, n)]

    flat = lambda loop: np.stack([bend(loop[:, 0], loop[:, 2])[0], loop[:, 1]], 1)
    inside = lambda q, d: outline(np.abs(q[:, 0]), q[:, 1]) < -d

    # The back, with the bed of the leather left open
    rim = flat(grid[0])
    edge = [pill_loop(0.35 + g) for g in (0.4, 0.26, 0.12, 0.03, 0.0)]
    more = [path - out * d for d in (5.2, 7.6, 10.5, 14.0, 18.0, 22.5)]
    free = np.concatenate(more)
    free = free[(pill(*free.T) > 1.6) & inside(free, 4.4)]
    free = np.unique(np.round(free, 4), axis=0)
    keep = [free[0]]
    for q in free[1:]:
        if np.min(np.linalg.norm(np.array(keep) - q, axis=1)) > 1.7 / DETAIL:
            keep.append(q)
    centres = np.array([(S0, 0.0), (-S0, 0.0)])
    verts, faces = fill([rim] + edge, np.concatenate([np.array(keep), centres]), lambda c: (pill(*c.T) > 0.345) & (outline(np.abs(c[:, 0]), c[:, 1]) < -2.9))
    height = back(verts[:, 0], verts[:, 1])[0]
    depth = np.clip((0.75 - pill(*verts.T)) / 0.4, 0, 1)
    p, n = onto(handset, unbend(verts[:, 0], verts[:, 1], height - 0.4 * (1 - np.sqrt(np.maximum(0, 1 - depth**2)))), limit=0.3)
    p, n = sew(verts, p, n, rim, grid[0], normals[0])
    parts.append(Part(p, faces, n))

    # The inner side, with the round seats left open
    rim = flat(grid[-1])
    circle = lambda r, sign, k=seg(72): np.stack([sign * S0 + r * np.cos(np.linspace(0, 2 * np.pi, k, endpoint=False)), r * np.sin(np.linspace(0, 2 * np.pi, k, endpoint=False))], 1)
    margin = 2.9 + 0.6
    loops, lines = [rim], []
    for sign in (1, -1):
        loops += [circle(SEAT + g, sign) for g in (0.4, 0.26, 0.12, 0.03, 0.0)]
        loops.append(circle(SEAT + 1.6, sign))
        for r in (FACE - 0.7, FACE, FACE + 0.7, FACE + 2.0):
            angle = np.linspace(-1.5, 1.5, seg(60)) + (math.pi if sign > 0 else 0.0)
            line = np.stack([sign * S0 + r * np.cos(angle), r * np.sin(angle)], 1)
            q = np.clip(underside(r)[2], 0, 1)
            ok = inside(line, TAPER * 0.6 + edge_radius(q) + 1.6)
            if ok.sum() > 3:
                lines.append(line[ok])
    rim_field = lambda q: np.min(np.linalg.norm(rim[None] - q[:, None], axis=2), axis=1)
    rho = lambda q: np.hypot(np.abs(q[:, 0]) - S0, q[:, 1])
    grid2 = hexagons((-50, -20), (50, 20), 3.6 / DETAIL, lambda q: inside(q, margin) & (rho(q) > FACE + 3.4) & (rim_field(q) > 1.8))
    within = lambda c: inside_loop(rim, c) & (rho(c) > SEAT - 0.002)
    verts, faces = fill(loops, grid2, within, lines)
    r = np.hypot(np.abs(verts[:, 0]) - S0, verts[:, 1])
    depth = np.clip((SEAT + 0.4 - r) / 0.4, 0, 1)
    height = underside(r)[0] + 0.4 * (1 - np.sqrt(np.maximum(0, 1 - depth**2)))
    p, n = onto(handset, unbend(verts[:, 0], verts[:, 1], height), limit=0.3)
    p, n = sew(verts, p, n, rim, grid[-1], normals[-1])
    parts.append(Part(p, faces, n))
    return merge(parts)


def leather():
    """The inlay: a slightly padded strip with a rolled edge."""
    rows, normals = [], []
    count = len(pill_loop(0.0))
    inner = [(0.0, -1.2, 0.0), (0.0, -0.45, 0.0), (0.09, -0.18, 28.0), (0.32, 0.04, 55.0), (0.7, 0.17, 72.0), (1.6, 0.3, 82.0), (3.2, 0.42, 87.0), (5.2, 0.48, 89.0), (PILL[1], 0.5, 90.0)]
    for inset, lift, angle in inner:
        q = pill_loop(-min(inset, PILL[1] - 1e-4))
        crown = back(q[:, 0], q[:, 1])[0]
        rows.append(unbend(q[:, 0], q[:, 1], crown + lift))
    grid = np.stack(rows)
    # Normals from the grid itself, blended over neighbouring rows
    along = np.roll(grid, -1, 1) - np.roll(grid, 1, 1)
    across = np.gradient(grid, axis=0)
    normal = np.cross(across, along)
    length = np.linalg.norm(normal, axis=2, keepdims=True)
    up = unbend(*[np.array([bend(q[0], q[2])[0] for q in grid[-1]]), grid[-1][:, 1], 1.0]) - unbend(*[np.array([bend(q[0], q[2])[0] for q in grid[-1]]), grid[-1][:, 1], 0.0])
    normal = np.where(length > 1e-6, normal / np.maximum(length, 1e-9), up[None])
    outward = normal[0] * (grid[0] - grid[-1])
    if outward.sum() < 0:
        normal = -normal
    normal[-1] = up
    s = bend(grid[..., 0], grid[..., 2])[0]
    uv = np.stack([s / 20.0, grid[..., 1] / 20.0], -1)
    return Part(grid, strip_faces(len(grid), count, points=grid), normal, uv)


def brass_line():
    path, out = outline_path()
    h = BAND_H / 2
    grid, normal, uv, faces = sweep(path, out, [(-1.4, -h), (BAND_OUT, -h), (BAND_OUT, h), (-1.4, h)], [0, BAND_R, BAND_R, 0], 3)
    s, y, n = grid[..., 0], grid[..., 1], grid[..., 2] + BAND
    angle = s / ARC
    e_s = np.stack([np.cos(angle), np.zeros_like(angle), -np.sin(angle)], -1)
    e_n = np.stack([np.sin(angle), np.zeros_like(angle), np.cos(angle)], -1)
    bent = normal[..., :1] * e_s + normal[..., 1:2] * np.array([0.0, 1.0, 0.0]) + normal[..., 2:] * e_n
    return Part(unbend(s, y, n), faces, bent, uv)


def cup_axes(sign):
    """Centre of the ear (+1) or mouth (-1) face; z points towards the listener."""
    angle = sign * S0 / ARC
    up = np.array([math.sin(angle), 0.0, math.cos(angle)])
    along = np.array([math.cos(angle), 0.0, -math.sin(angle)])
    return unbend(sign * S0, 0.0, -NC), along, -np.array([0.0, 1.0, 0.0]), -up


# ---------------------------------------------------------------------------
# Body: parts
# ---------------------------------------------------------------------------
def rolling_edge(angles):
    """A ball rolled along the inside of the edge between top and sides: where it touches both."""
    s, w = np.cos(angles) * 62.0, np.sin(angles) * 0.98
    lo, hi = np.full(len(angles), 0.2), np.ones(len(angles))
    for _ in range(44):
        mid = (lo + hi) / 2
        p, n = top(s * mid, w * mid)
        out = flank(*(p - n * R_EDGE).T) > -R_EDGE
        lo, hi = np.where(out, lo, mid), np.where(out, mid, hi)
    p, n = top(s * lo, w * lo)
    centre = p - n * R_EDGE
    g = gradient(flank, centre)
    g /= np.linalg.norm(g, axis=1, keepdims=True)
    touch = centre + g * R_EDGE
    psi = loft_angle(touch)
    return np.stack([s * lo, w * lo], 1), p, n, centre, loft(psi, touch[:, 2]), loft_normal(psi, touch[:, 2])


def even_angles(count):
    """Directions that space the edge evenly, a little closer where it bends."""
    half = np.linspace(-np.pi / 2, np.pi / 2, 2401)
    at, _, tilt, _, p, _ = rolling_edge(half)
    d = np.diff(p, axis=0)
    length = np.linalg.norm(d, axis=1)
    d /= np.maximum(length[:, None], 1e-9)
    turn = np.concatenate([[0], np.arccos(np.clip((d[1:] * d[:-1]).sum(1), -1, 1))])
    turn += 0.7 * np.arccos(np.clip((tilt[1:] * tilt[:-1]).sum(1), -1, 1))
    turn = np.convolve(turn, np.ones(31) / 31, "same")
    run = np.concatenate([[0], np.cumsum(length / length.sum() + 0.8 * turn / turn.sum())])
    right = np.interp(np.linspace(0, run[-1], count // 2 + 1), run, half)
    # One point exactly where each seam of the upper surface meets the edge
    for axis, value in SEAMS:
        off = at[:, axis] - value
        for i in np.nonzero(off[:-1] * off[1:] < 0)[0]:
            a, b = half[i], half[i + 1]
            for _ in range(30):
                mid = (a + b) / 2
                same = (rolling_edge(np.array([mid]))[0][0, axis] - value) * off[i] > 0
                a, b = (mid, b) if same else (a, mid)
            right[1 + np.abs(right[1:-1] - a).argmin()] = a
    return np.concatenate([right, np.pi - right[1:-1][::-1]])


def unrolled(q):
    """The upper surface laid out flat with nearly its true lengths, for even triangles."""
    s, w = np.asarray(q, float).T
    dense = np.linspace(0.0, 62.0, 1241)
    slope = np.gradient(rise(dense) * RISE, dense) * 0.7
    run = np.concatenate([[0], np.cumsum(np.hypot(1.0, (slope[1:] + slope[:-1]) / 2) * np.diff(dense))])
    rows = np.linspace(0.0, 1.0, 301)
    p = _top(np.repeat(s[:, None], len(rows), 1), np.repeat(rows[None], len(s), 0))
    across = np.concatenate([np.zeros((len(s), 1)), np.cumsum(np.linalg.norm(np.diff(p, axis=1), axis=2), axis=1)], 1)
    at = np.abs(w) * (len(rows) - 1)
    i = np.minimum(at.astype(int), len(rows) - 2)
    k = np.arange(len(s))
    v = across[k, i] + (across[k, i + 1] - across[k, i]) * (at - i)
    return np.stack([np.sign(s) * np.interp(np.abs(s), dense, run), np.sign(w) * v], 1)


def inset(loop, plane, distance):
    """Copies of a loop moved inwards along the surface; plane is the loop laid out flat."""
    ahead, behind = np.roll(plane, -1, 0) - plane, plane - np.roll(plane, 1, 0)
    tangent = ahead / np.linalg.norm(ahead, axis=1, keepdims=True) + behind / np.linalg.norm(behind, axis=1, keepdims=True)
    normal = np.stack([-tangent[:, 1], tangent[:, 0]], 1) / np.linalg.norm(tangent, axis=1, keepdims=True)
    if inside_loop(plane, plane + normal * 0.05).mean() < 0.5:
        normal = -normal
    # The step in s and w that moves the point by the distance in the plane
    e = np.array([1e-3, 1e-5])
    ds = (unrolled(loop + [e[0], 0]) - unrolled(loop - [e[0], 0])) / (2 * e[0])
    dw = (unrolled(loop + [0, e[1]]) - unrolled(loop - [0, e[1]])) / (2 * e[1])
    det = ds[:, 0] * dw[:, 1] - ds[:, 1] * dw[:, 0]
    move = normal * distance
    step = np.stack([(move[:, 0] * dw[:, 1] - move[:, 1] * dw[:, 0]) / det, (ds[:, 0] * move[:, 1] - ds[:, 1] * move[:, 0]) / det], 1)
    moved = loop + step
    flat = unrolled(moved)
    clear = np.min(np.linalg.norm(flat[:, None] - plane[None], axis=2), axis=1) > distance * 0.8
    return moved[clear & inside_loop(plane, flat)]


def arc_rows(centre, radius, first, last, steps):
    """Rows of a rounded edge from one normal to the other."""
    steps = seg(steps, 2)
    angle = np.arccos(np.clip((first * last).sum(1), -1, 1))[:, None]
    normals = [(np.sin((1 - k) * angle) * first + np.sin(k * angle) * last) / np.sin(angle) for k in np.linspace(0, 1, steps + 1)]
    return np.stack([centre + n * radius for n in normals]), np.stack(normals)


def body_shell(count=248, step=3.3):
    count, step = seg(count), step / DETAIL**0.9
    flat, tp, tn, centre, fp, fn = rolling_edge(even_angles(count))
    parts = []

    # Upper surface: lines along the rounded parts and two loops that follow the edge
    light = DETAIL < 1.0
    low, wall, high = NOTCH + _LOW, NOTCH + _WALL, SADDLE
    s_lines = np.concatenate([
        [0, 4, 8], np.linspace(NOTCH, low, 4 if light else 6), np.linspace(low, wall, 4 if light else 6)[1:-1], np.linspace(wall, high, 4 if light else 6),
        np.arange(high + 2.5, 47, 4.0 if light else 3.4), [49, 50.5, 53, 56, 59] if light else [47, 49, 50, 51, 53, 56, 59],
    ])
    w_lines = np.concatenate([
        [0, 0.07, 0.14], np.linspace(STOPS[1], STOPS[2], 5 if light else 7), [0.46] if light else [0.41, 0.46, 0.51],
        np.linspace(STOPS[3], STOPS[4], 5 if light else 7), np.arange(0.7, 0.92, 0.035 if light else 0.022),
    ])
    s_lines = np.unique(np.concatenate([s_lines, -s_lines]))
    w_lines = np.unique(np.concatenate([w_lines, -w_lines]))
    grid = np.stack(np.meshgrid(s_lines, w_lines), -1).reshape(-1, 2)
    grid = grid[inside_loop(flat, grid)]
    squeezed = (np.abs(grid[:, 0]) < NOTCH) & (np.abs(grid[:, 1]) > STOPS[2] + 0.01) & (np.abs(grid[:, 1]) < STOPS[4] - 0.01)
    grid = grid[~squeezed]
    plane = unrolled(flat)
    loops = np.concatenate([inset(flat, plane, 0.7)[:: 2 if light else 1], inset(flat, plane, 1.7)[::2]])
    room = lambda q, others: np.min(np.linalg.norm(unrolled(q)[:, None] - others[None], axis=2), axis=1)
    lines = (np.abs(grid[:, 1:]) == [STOPS[3], STOPS[4]]).any(1).astype(int) + (np.abs(grid[:, :1]) == [wall, high]).any(1)
    seam = grid[lines > 0][np.argsort(-lines[lines > 0], kind="stable")]  # the crossings first
    seam = seam[room(seam, plane) > 0.3]
    loops = loops[room(loops, unrolled(seam)) > 0.4]
    grid = grid[lines == 0]
    grid = np.concatenate([seam, loops, grid[room(grid, np.concatenate([plane, unrolled(loops)])) > 0.62]])
    laid = unrolled(grid)
    kept = []  # on the short walls the lines run together; one point is enough there
    for i, q in enumerate(laid):
        if not kept or np.min(np.linalg.norm(laid[kept] - q, axis=1)) > 0.4:
            kept.append(i)
    known = np.concatenate([flat, grid[kept]])
    laid = np.concatenate([plane, laid[kept]])
    seams = []
    for axis, value in SEAMS + [(0, -v) for a, v in SEAMS if a == 0]:
        steps = s_lines if axis else w_lines
        on = np.nonzero(known[:, axis] == value)[0]
        on = on[np.isin(known[on, 1 - axis], steps)]
        on = on[np.argsort(known[on, 1 - axis])]
        place = np.searchsorted(steps, known[on, 1 - axis])
        seams += [laid[[a, b]] for a, b, gap in zip(on[:-1], on[1:], np.diff(place)) if gap == 1]
        for rim in np.nonzero(np.abs(flat[:, axis] - value) < 1e-6)[0]:  # and on to the edge
            near = on[np.linalg.norm(laid[on] - laid[rim], axis=1).argmin()]
            if np.linalg.norm(laid[near] - laid[rim]) < 5.0:
                seams.append(laid[[near, rim]])
    verts, faces = fill([plane], laid[len(plane) :], lambda c: inside_loop(plane, c), seams)
    away = [np.linalg.norm(verts[i : i + 512, None] - laid[None], axis=2) for i in range(0, len(verts), 512)]
    source = np.concatenate([d.argmin(1) for d in away])
    assert max(d.min(1).max() for d in away) < 1e-3, "two seams cross without a common point"
    p, n = top(*known[source].T)
    p, n = sew(verts, p, n, plane, tp, tn)
    parts.append(Part(p, faces, n))

    # The edge itself
    p, n = arc_rows(centre, R_EDGE, tn, fn, 5)
    p[0], p[-1] = tp, fp
    parts.append(Part(p, strip_faces(len(p), count, points=p), n))

    # Sides, unrolled: length around the body and height
    dense = np.linspace(-np.pi, np.pi, 7201)
    ring = loft(dense - np.pi / 2, 28.0)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(ring, axis=0), axis=1))])
    run -= run[3600]
    tall = 1.35
    around = lambda psi: np.interp((psi + np.pi / 2 + np.pi) % (2 * np.pi) - np.pi, dense, run)
    angle = lambda u: np.interp(u, run, dense) - np.pi / 2

    # Ball along the foot
    r = 0.8
    foot_psi = angle(np.linspace(run[0], run[-1], seg(184), endpoint=False))
    z = np.full(len(foot_psi), FOOT_Z + r)
    for _ in range(12):
        z = FOOT_Z + r + r * loft_normal(foot_psi, z)[:, 2]
    low_p, low_n = loft(foot_psi, z), loft_normal(foot_psi, z)
    low_c = low_p - low_n * r
    p, n = arc_rows(low_c, r, low_n, np.tile([0.0, 0.0, -1.0], (len(z), 1)), 4)
    out = low_n[:, :2] / np.linalg.norm(low_n[:, :2], axis=1, keepdims=True)
    inner = p[-1] - np.column_stack([out * 3.5, np.zeros(len(z))])
    p, n = np.concatenate([p, inner[None]]), np.concatenate([n, n[-1:]])
    parts.append(Part(p, strip_faces(len(p), len(z), points=p), n))

    # Opening for the dial: a round edge that runs into the seat of the ring
    seat, r = DIAL_R + 0.4, 0.45
    t = np.linspace(0, 2 * np.pi, seg(120), endpoint=False)
    radial = np.cos(t)[:, None] * DIAL_X + np.sin(t)[:, None] * DIAL_Y
    hole = DIAL_O + radial * (seat + r)
    for _ in range(12):
        g = gradient(flank, hole)
        hole = hole - DIAL_N * (flank(*hole.T) / np.maximum(g @ DIAL_N, 0.2))[:, None]
    hole_psi = loft_angle(hole)
    hole, hole_n = loft(hole_psi, hole[:, 2]), loft_normal(hole_psi, hole[:, 2])
    p, n = arc_rows(hole - hole_n * r, r, hole_n, -radial, 4)
    p, n = np.concatenate([p, (p[-1] - DIAL_N * 4.0)[None]]), np.concatenate([n, n[-1:]])
    parts.append(Part(p, strip_faces(len(p), len(t), points=p), n))

    # The sides between those loops; the sheet is cut open at the back
    unroll = lambda q: np.column_stack([around(loft_angle(q)), q[:, 2] * tall])
    upper, lower, ring2 = unroll(fp), np.column_stack([around(foot_psi), low_p[:, 2] * tall]), unroll(hole)
    back_top = count // 2  # the edge starts at the front, half way round is the back
    order = np.concatenate([np.arange(back_top, count), np.arange(0, back_top + 1)])
    high = upper[order].copy()
    high[0, 0], high[-1, 0] = run[-1], run[0]
    if high[1, 0] < high[-2, 0]:
        high[0, 0], high[-1, 0] = run[0], run[-1]
    bottom = np.vstack([lower, [run[-1], lower[0, 1]]])
    bottom[0, 0] = run[0]
    if high[0, 0] > high[-1, 0]:
        high = high[::-1]
        order = order[::-1]
    zs = np.linspace(high[-1, 1], bottom[-1, 1], 18)[1:-1]
    right = np.column_stack([np.full(len(zs), run[-1]), zs])
    left = np.column_stack([np.full(len(zs), run[0]), zs[::-1]])
    outline_loop = np.vstack([high, right, bottom[::-1], left])
    near = lambda q, chain: np.min(np.linalg.norm(q[:, None] - chain[None], axis=2), axis=1)
    scatter = hexagons((run[0], 0), (run[-1], CREST_Z * tall), step, lambda q: inside_loop(outline_loop, q))
    scatter = scatter[(near(scatter, outline_loop) > step * 0.55)]
    scatter = scatter[~inside_loop(ring2, scatter)]
    scatter = scatter[near(scatter, ring2) > step * 0.55]
    verts, faces = fill([outline_loop, ring2], scatter, lambda c: inside_loop(outline_loop, c) & ~inside_loop(ring2, c))
    psi = angle(verts[:, 0])
    p, n = loft(psi, verts[:, 1] / tall), loft_normal(psi, verts[:, 1] / tall)
    p, n = sew(verts, p, n, high, fp[order], fn[order])
    p, n = sew(verts, p, n, bottom, np.vstack([low_p, low_p[:1]]), np.vstack([low_n, low_n[:1]]))
    p, n = sew(verts, p, n, ring2, hole, hole_n)
    parts.append(Part(p, faces, n))
    return merge(parts), low_c


def pads():
    """Soft pads in the saddles, where the handset touches."""
    parts = []
    at = 30.0
    w = np.linspace(0, 1, 2001)
    y, n = channel(np.full_like(w, at), w)
    run = np.concatenate([[0], np.cumsum(np.hypot(np.diff(y), np.diff(n)))])
    half_s, half_v, r = 5.0, 17.0, 3.0
    corner = np.linspace(0, np.pi / 2, 7)
    rows = [(0.0, -0.3, None), (0.0, 0.2, 0.0), (0.12, 0.42, 35.0), (0.42, 0.56, 65.0), (1.0, 0.62, 86.0), (2.4, 0.64, 90.0), (4.999, 0.65, 90.0)]
    for sign in (1, -1):
        grid, normal = [], []
        for inset, lift, tilt in rows:
            hs, hv, rr = half_s - inset, half_v - inset, max(r - inset, 0.0005)
            loop = []
            for cs, cv, start in ((1, 1, 0), (-1, 1, 1), (-1, -1, 2), (1, -1, 3)):
                for t in corner + start * np.pi / 2:
                    loop.append((cs * max(hs - rr, 0.0) + rr * math.cos(t), cv * (hv - rr) + rr * math.sin(t)))
                nxt = {0: (-1, 1), 1: (-1, -1), 2: (1, -1), 3: (1, 1)}[start]
                a, b = np.array(loop[-1]), np.array([nxt[0] * max(hs - rr, 0.0) + (rr * math.cos((start + 1) * np.pi / 2)), nxt[1] * (hv - rr) + rr * math.sin((start + 1) * np.pi / 2)])
                k = 18 if start in (1, 3) else 4
                loop += [tuple(a + (b - a) * j / k) for j in range(1, k)]
            loop = np.array(loop)
            s = at + loop[:, 0]
            ww = np.sign(loop[:, 1]) * np.interp(np.abs(loop[:, 1]), run, w)
            p, nn = top(sign * s, ww)
            grid.append(p + nn * lift)
            normal.append(nn)
        grid, normal = np.stack(grid), np.stack(normal)
        outward = grid[1] - grid[4]
        outward -= normal[1] * (outward * normal[1]).sum(1, keepdims=True)
        outward /= np.linalg.norm(outward, axis=1, keepdims=True)
        for i, (_, _, tilt) in enumerate(rows):
            t = math.radians(0.0 if tilt is None else tilt)
            normal[i] = outward * math.cos(t) + normal[i] * math.sin(t)
        uv = np.stack([grid[..., 1] / 20.0, grid[..., 0] / 20.0], -1)
        parts.append(Part(grid, strip_faces(len(grid), grid.shape[1], points=grid), normal, uv))
    return merge(parts)


def plinth(centres):
    """Brass line at the foot and the rubber below it."""
    path = centres[:, :2]
    tangent = np.roll(path, -1, 0) - np.roll(path, 1, 0)
    out = np.stack([tangent[:, 1], -tangent[:, 0]], 1)
    if (out * path).sum() < 0:
        out = -out
    out /= np.linalg.norm(out, axis=1, keepdims=True)
    grid, normal, uv, faces = sweep(path, out, [(-4.0, 1.3), (0.55, 1.3), (0.55, 4.2), (-4.0, 4.2)], [0, 0.45, 0.45, 0], 3)
    brass = Part(grid, faces, normal, uv)
    grid, normal, uv, faces = sweep(path, out, [(-9.0, 0.0), (-6.0, 0.0), (-6.0, 1.5), (-3.2, 1.5), (-3.2, 5.0)], [0, 0.4, 0, 0, 0], 2)
    return brass, Part(grid, faces, normal, uv)


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------
def build():
    """List of (node, material, part). Handset and plungers have their own origin."""
    parts = [
        ("Handset", "Lacquer", handset_shell()),
        ("Handset", "Leather", leather()),
        ("Handset", "Brass", brass_line()),
    ]
    ring = lathe([(SEAT - 0.35, -2.6), (SEAT - 0.35, 0.25), (SEAT - 2.6, 0.25), (SEAT - 3.9, -1.05), (SEAT - 3.9, -2.8)], [0, 0.4, 0.35, 0.25, 0], 96)
    grille = disc(SEAT - 3.9 + 0.05, -1.7, 0.7, 64)
    for sign, name in ((1, "GrilleEar"), (-1, "GrilleMouth")):
        frame = cup_axes(sign)
        parts.append(("Handset", "Brass", ring.placed(*frame)))
        parts.append(("Handset", name, grille.placed(*frame)))

    shell, foot = body_shell()
    parts.append(("Body", "Lacquer", shell))
    parts.append(("Body", "Leather", pads()))
    brass, rubber = plinth(foot)
    parts += [("Body", "Brass", brass), ("Body", "Rubber", rubber)]

    # The dial: machined ring around a round glass
    r = DIAL_R
    dial = lathe([(r, -4.5), (r, 1.7), (r - 4.4, 1.7), (r - 5.8, 0.3), (r - 5.8, -2.0)], [0, 0.5, 0.4, 0.3, 0], 144)
    parts.append(("Body", "BrassDial", dial.placed(DIAL_O, DIAL_X, DIAL_Y, DIAL_N)))
    parts.append(("Body", "Glass", disc(r - 5.75, -0.35, 0.75, 72, 7).placed(DIAL_O, DIAL_X, DIAL_Y, DIAL_N)))

    # Plungers: collar on the deck, pin that moves
    for sign in (1, -1):
        collar = lathe([(4.9, -0.5), (4.9, 0.9), (3.1, 0.9), (3.1, -0.5)], [0, 0.35, 0.25, 0], 40, 3)
        parts.append(("Body", "Brass", collar.moved((sign * PLUNGER, REST[1], DECK_Z))))
        pin = lathe([(2.7, -12.0), (2.7, 0.0), (0.0, 0.0)], [0, 0.8, 0], 32, 4)
        parts.append(("Plungers", "Brass", pin.moved((sign * PLUNGER, REST[1], 0.0))))
    rest = REST[2] + float(unbend(PLUNGER, 0.0, -NG)[2])
    return parts, rest


# ---------------------------------------------------------------------------
# Baked shading: how open each point is, with the handset resting and lifted
# ---------------------------------------------------------------------------
def to_object(name, part):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(part.p.tolist(), [], part.f.tolist())
    mesh.polygons.foreach_set("use_smooth", np.ones(len(mesh.polygons), dtype=bool))
    mesh.normals_split_custom_set_from_vertices(part.n.tolist())
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def bake(parts, objects, rest):
    scene = kb.use_gpu(512)
    scene.world = scene.world or bpy.data.worlds.new("World")
    scene.world.light_settings.distance = 90.0
    mat = kb.material("bake")
    for obj in objects:
        obj.data.materials.clear()
        obj.data.materials.append(mat)
        obj.data.attributes.new("open", "FLOAT_COLOR", "POINT")
        obj.data.color_attributes.active_color_index = 0
        obj.data.color_attributes.render_color_index = 0
    scene.render.bake.target = "VERTEX_COLORS"
    result = [np.ones((len(part.p), 2)) for _, _, part in parts]
    for state in (0, 1):
        for (node, _, _), obj in zip(parts, objects):
            if node == "Handset":
                obj.location = (REST[0], REST[1], REST[2] + (0 if state == 0 else 400))
            elif node == "Plungers":
                obj.location.z = rest - 0.1 + (0 if state == 0 else 3.4)
        bpy.context.view_layer.update()
        kb.select(objects)
        started = time.time()
        bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
        print(f"KERN bake {'resting' if state == 0 else 'lifted'} in {time.time() - started:.1f}s", flush=True)
        for i, obj in enumerate(objects):
            data = np.empty(len(obj.data.vertices) * 4, dtype=np.float32)
            obj.data.color_attributes["open"].data.foreach_get("color", data)
            result[i][:, state] = np.clip(data.reshape(-1, 4)[:, 0], 0, 1)
    return result


# ---------------------------------------------------------------------------
# GLB writer: one node per moving part, one primitive per material
# ---------------------------------------------------------------------------
def write_glb(parts, shade, path):
    groups = {}
    for (node, mat, part), ao in zip(parts, shade):
        groups.setdefault(node, {}).setdefault(mat, []).append((part, ao))
    blob = bytearray()
    views, accessors, meshes, nodes, names = [], [], [], [], []

    def add(data, kind, ctype, target, bounds=False, normalized=False):
        while len(blob) % 4:
            blob.append(0)
        raw = data.tobytes()
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(raw), "target": target})
        blob.extend(raw)
        entry = {"bufferView": len(views) - 1, "componentType": ctype, "count": len(data), "type": kind}
        if normalized:
            entry["normalized"] = True
        if bounds:
            entry["min"], entry["max"] = data.min(0).tolist(), data.max(0).tolist()
        accessors.append(entry)
        return len(accessors) - 1

    y_up = lambda v: np.column_stack([v[:, 0], v[:, 2], -v[:, 1]]).astype(np.float32)
    total = 0
    for node, mats in groups.items():
        primitives = []
        for mat, items in mats.items():
            if mat not in names:
                names.append(mat)
            part = merge([q for q, _ in items])
            ao = np.concatenate([q for _, q in items])
            color = np.column_stack([ao, np.ones((len(ao), 2))])
            attributes = {
                "POSITION": add(y_up(part.p) * np.float32(0.001), "VEC3", 5126, 34962, bounds=True),
                "NORMAL": add(y_up(part.n), "VEC3", 5126, 34962),
                "COLOR_0": add(np.round(np.clip(color, 0, 1) * 255).astype(np.uint8), "VEC4", 5121, 34962, normalized=True),
            }
            if mat in ("GrilleEar", "GrilleMouth", "Glass"):
                attributes["TEXCOORD_0"] = add((part.uv * 0.5 + 0.5).clip(0, 1).astype(np.float32), "VEC2", 5126, 34962)
            index = add(part.f.astype(np.uint32).ravel(), "SCALAR", 5125, 34963)
            primitives.append({"attributes": attributes, "indices": index, "material": names.index(mat)})
            total += len(part.f)
            print(f"KERN part {node}/{mat}: {len(part.p)} vertices, {len(part.f)} triangles", flush=True)
        meshes.append({"name": node, "primitives": primitives})
        nodes.append({"name": node, "mesh": len(meshes) - 1})
    while len(blob) % 4:
        blob.append(0)
    gltf = {
        "asset": {"version": "2.0", "generator": "scripts/models/ai-voice.py"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": [{"name": name, "pbrMetallicRoughness": {}} for name in names],
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(blob)}],
    }
    text = json.dumps(gltf, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(path, "wb") as out:
        out.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(text) + 8 + len(blob)))
        out.write(struct.pack("<II", len(text), 0x4E4F534A) + text)
        out.write(struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
    print(f"KERN export {os.path.basename(path)} {os.path.getsize(path) / 1024:.0f} kB, {total} triangles", flush=True)


# ---------------------------------------------------------------------------
# Pictures of the model alone, to judge shape and edges
# ---------------------------------------------------------------------------
def pictures(parts, objects, rest):
    from mathutils import Euler

    looks = {
        "Lacquer": kb.material("Lacquer", (0.012, 0.012, 0.013), 0.3),
        "Leather": kb.material("Leather", (0.045, 0.02, 0.01), 0.55),
        "Brass": kb.material("Brass", (0.78, 0.56, 0.28), 0.26, 1.0),
        "BrassDial": kb.material("BrassDial", (0.78, 0.56, 0.28), 0.26, 1.0),
        "GrilleEar": kb.material("GrilleEar", (0.03, 0.03, 0.03), 0.5, 0.6),
        "GrilleMouth": kb.material("GrilleMouth", (0.03, 0.03, 0.03), 0.5, 0.6),
        "Rubber": kb.material("Rubber", (0.01, 0.01, 0.01), 0.8),
        "Glass": kb.material("Glass", (0.004, 0.004, 0.004), 0.06),
    }
    clay = kb.material("Clay", (0.5, 0.5, 0.5), 0.45)
    scene = bpy.context.scene
    scene.world = scene.world or bpy.data.worlds.new("World")
    background = next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND")
    floor = to_object("Floor", Part([(-1500, -1500, 0), (1500, -1500, 0), (1500, 1500, 0), (-1500, 1500, 0)], [(0, 1, 2), (0, 2, 3)], [(0, 0, 1)] * 4))
    floor_mat = kb.material("Floor", (0.006, 0.006, 0.006), 0.4)
    lights = []

    def area(pos, look, size, power, color=(1, 1, 1)):
        light = bpy.data.lights.new("area", "AREA")
        light.shape = "RECTANGLE"
        light.size, light.size_y = size
        light.energy = power
        light.color = color
        obj = bpy.data.objects.new("area", light)
        obj.location = pos
        obj.rotation_euler = (Vector(look) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(obj)
        lights.append(obj)

    area((-100, 430, 520), (0, 0, 30), (1300, 140), 7.0e6)
    area((-760, -200, 330), (0, 0, 40), (260, 520), 1.6e6)
    area((430, -260, 70), (0, 0, 30), (240, 60), 0.5e6, (1.0, 0.62, 0.3))

    def pose(up):
        for (node, _, _), obj in zip(parts, objects):
            if node == "Handset":
                obj.location = REST if not up else (-6, 0, 215)
                obj.rotation_euler = (0, 0, 0) if not up else Euler((math.radians(-62), math.radians(-38), math.radians(16)))
            elif node == "Plungers":
                obj.location.z = rest - 0.1 + (3.4 if up else 0)

    def shoot(name, pos, look, fov, use, light, size=(1100, 720), samples=48):
        for (_, mat, _), obj in zip(parts, objects):
            obj.data.materials.clear()
            obj.data.materials.append(clay if use == "clay" else looks[mat])
        floor.data.materials.clear()
        floor.data.materials.append(clay if use == "clay" else floor_mat)
        background.inputs[0].default_value = (0.5, 0.5, 0.5, 1) if use == "clay" else (0.0, 0.0, 0.0, 1)
        background.inputs[1].default_value = light
        kb.render_preview(os.path.join(OUT, f"{name}.jpg"), pos, look, fov, size, samples)

    a = math.radians(26)
    turn = lambda x, y, z: (x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a), z)
    want = next((v.split("=")[1].split(",") for v in ARGS if v.startswith("--shots=")), ["clay", "look", "close"])
    if "clay" in want:
        pose(False)
        shoot("clay-34", turn(0, -700, 330), (0, -10, 34), 21, "clay", 0.7)
        shoot("clay-front", (0, -760, 200), (0, 0, 34), 20, "clay", 0.7)
        shoot("clay-side", (760, -60, 120), (0, 0, 34), 20, "clay", 0.7)
        pose(True)
        shoot("clay-up", turn(0, -900, 360), (0, 0, 120), 24, "clay", 0.7)
    if "look" in want:
        pose(False)
        shoot("look-34", turn(0, -700, 330), (0, -10, 34), 21, "look", 0.0)
        pose(True)
        shoot("look-up", turn(0, -900, 360), (0, 0, 120), 24, "look", 0.0)
    if "close" in want:
        pose(False)
        shoot("close-inlay", turn(60, -260, 230), (28, 12, 74), 14, "look", 0.0, (1400, 900), 96)
        shoot("close-rim", turn(40, -330, 90), (30, -60, 18), 14, "look", 0.0, (1400, 900), 96)
        shoot("close-dial", turn(-20, -330, 220), (0, -36, 28), 13, "look", 0.0, (1400, 900), 96)
        pose(True)
        shoot("close-saddle", turn(20, -330, 210), (0, 8, 56), 17, "look", 0.0, (1400, 900), 96)
        shoot("close-ear", turn(30, -420, 250), (30, 0, 235), 15, "look", 0.0, (1400, 900), 96)


if __name__ == "__main__":
    kb.reset()
    begin = time.time()
    made, plunger_rest = build()
    print(f"KERN built in {time.time() - begin:.1f}s, {sum(len(q.f) for _, _, q in made)} triangles", flush=True)
    things = [to_object(f"{node}-{mat}", part) for node, mat, part in made]
    if "--render" in ARGS:
        pictures(made, things, plunger_rest)
    if "--no-bake" not in ARGS:
        for thing in things:
            thing.location = (0, 0, 0)
            thing.rotation_euler = (0, 0, 0)
        for thing in [o for o in bpy.data.objects if o not in things]:
            bpy.data.objects.remove(thing)
        shading = bake(made, things, plunger_rest)
        write_glb(made, shading, os.path.join(OUT, "phone-light.glb" if DETAIL < 1.0 else "phone.glb"))
    numbers = {
        "rest": [REST[0] / 1000, REST[2] / 1000, -REST[1] / 1000],
        "plungers": (plunger_rest - 0.1) / 1000,
        "foot": [round(float(v), 3) for v in section(np.array(FOOT_Z))],
        "dial": {"at": [0, DIAL_O[2] / 1000, -DIAL_O[1] / 1000], "normal": [0, float(DIAL_N[2]), float(-DIAL_N[1])]},
    }
    print("KERN numbers", json.dumps(numbers), flush=True)
