"""
From the exact body function to panels: charts (2D maps onto the surface),
trimmed boundary loops, curvature-adapted triangulation with exact normals,
rolled edges and dark gap channels. Needs Blender's `mathutils` for the
constrained Delaunay triangulation.
"""
import hashlib
import json
import os
import struct

import numpy as np

import surface as S

SYM = "sym"          # boundary on the centre plane: no edge, the mirrored half continues there
CACHE = None         # folder for chart tables; set by the build script


# ------------------------------------------------------------------ parts bin
class Bin:
    """Collects triangles per node and material."""

    def __init__(self):
        self.data = {}

    def add(self, node, mat, P, N, T, ao=1.0):
        if len(T) == 0:
            return
        P, N, T = np.asarray(P, float), np.asarray(N, float), np.asarray(T, np.int64)
        fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
        ok = np.linalg.norm(fn, axis=1) > 1e-13
        T, fn = T[ok].copy(), fn[ok]
        flip = np.einsum("ij,ij->i", fn, N[T].sum(1)) < 0
        T[flip] = T[flip][:, ::-1]
        ao = np.broadcast_to(np.asarray(ao, float), (len(P),)).copy()
        self.data.setdefault(node, {}).setdefault(mat, []).append((P, N, T, ao))

    def both(self, node, mat, P, N, T, ao=1.0):
        """The part and its mirror image."""
        P, N, T = np.asarray(P, float), np.asarray(N, float), np.asarray(T, np.int64)
        m = np.array([-1.0, 1, 1])
        self.add(node, mat, P, N, T, ao)
        self.add(node, mat, P * m, N * m, T[:, ::-1], ao)

    def right(self, node, mat, P, N, T, ao=1.0):
        """Only the mirror image."""
        m = np.array([-1.0, 1, 1])
        self.add(node, mat, np.asarray(P, float) * m, np.asarray(N, float) * m, np.asarray(T, np.int64)[:, ::-1], ao)

    def merged(self, node):
        out = {}
        for mat, items in self.data[node].items():
            o, L = 0, ([], [], [], [])
            for P, N, T, A in items:
                for k, v in enumerate((P, N, T + o, A)):
                    L[k].append(v)
                o += len(P)
            out[mat] = tuple(np.concatenate(x) for x in L)
        return out

    def count(self):
        return {n: {m: sum(len(i[2]) for i in L) for m, L in d.items()} for n, d in self.data.items()}


# --------------------------------------------------------------- ray casting
def solve(at, ta, tb, n):
    """First zero (from + to -) of at(t) on the way from ta to tb, element by element."""
    vlo = at(ta)
    found = vlo <= 0
    lo, hi, fhi = ta.copy(), np.where(found, ta, tb), np.where(found, vlo, 0.0)
    prev, vprev = ta, vlo
    for i in range(1, n + 1):
        t = ta + (tb - ta) * i / n
        v = at(t)
        new = ~found & (v <= 0)
        lo, vlo = np.where(new, prev, lo), np.where(new, vprev, vlo)
        hi, fhi = np.where(new, t, hi), np.where(new, v, fhi)
        found |= new
        prev, vprev = t, v
        if found.all():
            break
    a, b, va, vb = lo, hi, vlo, fhi
    for _ in range(12):
        with np.errstate(all="ignore"):
            t = b - vb * (b - a) / (vb - va)
        t = np.where(np.isfinite(t), t, 0.5 * (a + b))
        v = at(t)
        left = v > 0
        a, b = np.where(left, t, a), np.where(left, b, t)
        va, vb = np.where(left, v, va * 0.5), np.where(left, vb * 0.5, v)
        if np.abs(np.where(found, v, 0)).max() < 1e-10:
            break
    t = np.where(np.abs(va) < np.abs(vb), a, b)
    return np.where(found, t, np.nan)


def march(at, start, stop, n=90):
    """As solve(), but walks by the function value: about ten times fewer evaluations. start > stop."""
    t = np.full(at(0.0).shape, float(start)) if np.isscalar(start) else start.copy()
    for _ in range(n):
        v = at(t)
        t = np.maximum(t - 0.8 * v, stop - 0.01)
        if np.abs(np.where(t > stop, v, 0)).max() < 2e-4:
            break
    miss = t <= stop
    h = 1e-4
    for _ in range(12):
        v = at(t)
        s = (at(t + h) - v) / h
        t = t - np.clip(v / np.where(np.abs(s) < 0.08, 0.08, s), -0.004, 0.004)
        if np.abs(np.where(miss, 0, v)).max() < 1e-10:
            break
    return np.where(miss | (np.abs(at(t)) > 1e-5), np.nan, t)


def cast(O, D, ta, tb, n=70):
    O, D = np.broadcast_arrays(np.asarray(O, float), np.asarray(D, float))
    sh = O.shape[:-1]
    at = lambda t: S.body(O[..., 0] + D[..., 0] * t, O[..., 1] + D[..., 1] * t, O[..., 2] + D[..., 2] * t)
    return solve(at, np.full(sh, float(ta)), np.full(sh, float(tb)), n)


def view(u, v, axis, start, direction, reach):
    """Points of the surface seen along one axis."""
    u, v = np.broadcast_arrays(np.atleast_1d(np.asarray(u, float)), np.atleast_1d(np.asarray(v, float)))
    O = np.empty(u.shape + (3,))
    o = [k for k in range(3) if k != axis]
    O[..., o[0]], O[..., o[1]], O[..., axis] = u, v, start
    D = np.zeros(3)
    D[axis] = direction
    t = cast(O, D, 0, reach)
    if np.isnan(t).any():
        raise ValueError(f"{np.isnan(t).sum()} of {t.size} points miss the body (axis {axis}), first at {O[np.isnan(t)][0]}")
    return O + D * t[..., None]


on_side = lambda y, z: view(y, z, 0, 1.15, -1.0, 1.0)     # (y, z)
on_top = lambda x, y: view(x, y, 2, 1.40, -1.0, 1.3)      # (x, y)
on_front = lambda x, z: view(x, z, 1, -2.50, 1.0, 1.6)    # (x, z)
on_rear = lambda x, z: view(x, z, 1, 2.60, -1.0, 1.6)     # (x, z)

WRAP_F, WRAP_R = -1.50, 1.60


def wrap(deg, z, origin, sign):
    a, z = np.broadcast_arrays(np.radians(np.atleast_1d(np.asarray(deg, float))), np.atleast_1d(np.asarray(z, float)))
    D = np.stack([np.where(np.abs(a) < 1e-9, 0, np.sin(a)), sign * np.cos(a), 0 * a], -1)
    O = np.stack([0 * a, 0 * a + origin, z], -1)
    t = cast(O, D, 1.30, 0.3)
    if np.isnan(t).any():
        raise ValueError(f"wrap: {np.isnan(t).sum()} points miss, first at {np.degrees(a[np.isnan(t)][0]):.1f} deg z {z[np.isnan(t)][0]:.3f}")
    return O + D * t[..., None]


on_nose = lambda deg, z: wrap(deg, z, WRAP_F, -1.0)       # horizontal rays from an axis inside the nose; 0 deg = centre
on_tail = lambda deg, z: wrap(deg, z, WRAP_R, 1.0)


# -------------------------------------------------------------------- charts
def stamp():
    """Changes whenever the shape of the body changes."""
    return hashlib.md5((open(S.__file__, encoding="utf8").read() + open(S.lse.__code__.co_filename, encoding="utf8").read()).encode()).hexdigest()[:12]


class Chart:
    """2D map onto the surface with a dense table for sampling and fast, exact evaluation."""

    na, nb = 240, 200
    tmax, tmin = 1.5, 0.12

    def __init__(self, *box):
        self.box = box
        self.a, self.b = np.linspace(box[0], box[1], self.na), np.linspace(box[2], box[3], self.nb)
        code = open(__file__, encoding="utf8").read()
        code = code[code.index("class Chart:"): code.index("# ------------------------------------------------------- polylines")]
        key = hashlib.md5((stamp() + code + repr((type(self).__name__, box, self.na, self.nb, self.extra()))).encode()).hexdigest()
        path = os.path.join(CACHE, f"chart-{key}.npz") if CACHE else None
        if path and os.path.exists(path):
            z = np.load(path)
            self.t, self.P, self.N = z["t"], z["P"], z["N"]
            return
        A, B = np.meshgrid(self.a, self.b, indexing="ij")
        O, D = self.ray(A, B)
        sh = A.shape
        self.t = self._fill(march(self.along(O, D), np.full(sh, self.tmax), self.tmin) if self.tmax > self.tmin else solve(self.along(O, D), np.full(sh, self.tmax), np.full(sh, self.tmin), 60))
        self.P = O + D * self.t[..., None]
        self.N = S.gradient(self.P.reshape(-1, 3))[0].reshape(self.P.shape)
        if path:
            np.savez(path, t=self.t, P=self.P, N=self.N)

    def extra(self):
        return ""

    def along(self, O, D):
        return lambda t: S.body(O[..., 0] + D[..., 0] * t, O[..., 1] + D[..., 1] * t, O[..., 2] + D[..., 2] * t)

    @staticmethod
    def _fill(t):
        bad = ~np.isfinite(t)
        if bad.any():
            t = t.copy()
            rows = np.arange(t.shape[1])
            for i in range(t.shape[0]):
                g = np.isfinite(t[i])
                if g.any():
                    t[i] = np.interp(rows, np.flatnonzero(g), t[i][g])
            g = np.isfinite(t[:, 0])
            if (~g).any():
                for j in rows:
                    t[~g, j] = np.interp(np.flatnonzero(~g), np.flatnonzero(g), t[g, j])
        return t

    def point(self, a, b, steps=8):
        """Exact surface points and unit normals for chart coordinates."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        u = np.clip((a - self.a[0]) / (self.a[1] - self.a[0]), 0, self.na - 1.000001)
        v = np.clip((b - self.b[0]) / (self.b[1] - self.b[0]), 0, self.nb - 1.000001)
        i, j = u.astype(int), v.astype(int)
        p, q = u - i, v - j
        T = self.t
        t = (1 - p) * ((1 - q) * T[i, j] + q * T[i, j + 1]) + p * ((1 - q) * T[i + 1, j] + q * T[i + 1, j + 1])
        O, D = self.ray(a, b)
        at = self.along(O, D)
        h = 1e-4
        for _ in range(steps):
            v0 = at(t)
            s = (at(t + h) - v0) / h
            s = np.where(np.abs(s) < 0.12, np.copysign(0.12, s), s)
            t = t - np.clip(v0 / s, -0.01, 0.01)
            if np.abs(v0).max() < 1e-10:
                break
        P = O + D * t[:, None]
        return P, S.gradient(P)[0]


class Hull(Chart):
    """
    (a, b): the car unrolled from nose to tail. Between the ends a is y and the
    rays lie in the cross-section; at the ends the section plane turns around a
    vertical axis (a runs on as an arc length). Whole numbers of b follow the
    feature lines: lower limit, sill blade, shoulder crease (at the tail: the
    edge of the lip), waist, roof rail, centre line.
    """

    AF, AR, R = -1.50, 1.60, 0.85
    ZC = S.Curve([(-2.25, 0.38), (-1.2, 0.41), (-0.6, 0.45), (0.6, 0.47), (1.4, 0.50), (2.37, 0.55)], 0.05)
    A0, A1 = AF - R * np.pi / 2, AR + R * np.pi / 2
    na, nb = 460, 300
    _crease = _ends = None

    def __init__(self, *box, ends=True):
        self.ends = ends
        if Hull._crease is None:
            Hull._crease = self._find_crease()
            Hull._ends = self._find_ends()
        super().__init__(*box)

    def extra(self):
        return repr(self.ends)

    @classmethod
    def place(cls, a, ends=True):
        """Origin (y, z) and horizontal direction (x, y) of the section plane."""
        t = np.where(a > cls.AR, (a - cls.AR) / cls.R, np.where(a < cls.AF, (a - cls.AF) / cls.R, 0.0)) if ends else 0 * a
        y = np.clip(a, cls.AF, cls.AR) if ends else a
        c = np.cos(t)
        return y, cls.ZC(y), np.where(np.abs(np.abs(t) - np.pi / 2) < 1e-9, 0.0, c), np.sin(t)

    @classmethod
    def _find_crease(cls):
        """Where the side and the upper surface meet, for every section plane."""
        path = os.path.join(CACHE, "crease-" + stamp() + ".npy") if CACHE else None
        if path and os.path.exists(path):
            return np.load(path)
        a, f = np.linspace(cls.A0, cls.A1, 420), np.radians(np.linspace(-8, 62, 260))
        A, F = np.meshgrid(a, f, indexing="ij")
        y, zc, cx, cy = cls.place(A)
        O, D = np.stack([0 * y, y, zc], -1), np.stack([np.cos(F) * cx, np.cos(F) * cy, np.sin(F)], -1)
        t = march(cls.line(O, D), np.full(A.shape, 1.35), 0.1)
        P = O + D * np.where(np.isfinite(t), t, 0.5)[..., None]
        c = S.Row(P[..., 1])
        d = S.around(P[..., 0], P[..., 1], P[..., 2], c) - S.upper(P[..., 0], P[..., 1], P[..., 2], c)
        d = np.where(np.isfinite(t), d, np.nan)
        out = np.full(len(a), np.nan)
        for i in range(len(a)):
            k = np.flatnonzero((d[i, :-1] > 0) & (d[i, 1:] <= 0))
            if len(k):
                k = k[-1]
                out[i] = f[k] + (f[k + 1] - f[k]) * d[i, k] / (d[i, k] - d[i, k + 1])
        g = np.isfinite(out)
        out = np.stack([a, np.interp(a, a[g], out[g])])
        if path:
            np.save(path, out)
        return out

    @classmethod
    def _find_ends(cls):
        """Elevation of the crease lines of nose and tail, for every section plane there."""
        x = np.linspace(0, 0.97, 120)
        out = []
        for a, front in ((np.linspace(cls.A0, cls.AF, 90), True), (np.linspace(cls.AR, cls.A1, 90), False)):
            y0, zc, cx, cy = cls.place(a)
            z = np.full_like(a, 0.45 if front else 0.66)
            for _ in range(12):  # height and distance of the surface point settle together
                O, D = np.stack([0 * a, y0, z], -1), np.stack([cx, cy, 0 * a], -1)
                t = cast(O, D, 1.35, 0.3)
                X = t * cx
                z = S.crease_front(np.minimum(X, 0.95)) if front else np.full_like(a, 0.6635)
            out.append(np.stack([a, np.arctan2(z - zc, t)]))
        return out

    def knots(self, a):
        y = np.clip(a, self.AF, self.AR) if self.ends else a
        c, zc = S.Row(y), self.ZC(y)
        r = lambda v, z: np.arctan2(z - zc, v)
        low, blade = r(0.90, 0.02), r(c.xb, c.zb)
        if self.ends:  # around nose and tail the blade line runs on as the crease there
            for (t0, t1), line in zip(((self.AF - 0.10, self.AF + 0.30), (self.AR - 0.30, self.AR + 0.10)), self._ends):
                k = 1 - S.ease(t0, t1, a) if t0 < 0 else S.ease(t0, t1, a)
                blade = (1 - k) * blade + k * np.interp(a, *line)
        crease = np.interp(a, *self._crease) if self.ends else r(c.ws, c.zs)
        w = S.ease(-0.85, -0.45, y)
        x = (1 - w) * (c.ws - c.ec) + w * c.bg
        waist = r(x, S.shoulder(x, c))
        zr = np.interp(y, [-0.5, -0.2, 0.05, 0.3, 0.6, 1.0, 1.5, 2.0, 2.4], [0.93, 1.06, 1.17, 1.205, 1.195, 1.13, 1.0, 0.925, 0.92])
        dz = zr - S.Z_WAIST
        v = S.ease(-0.75, -0.42, y)
        rail = r((1 - v) * c.xc + v * (c.bg - S.TUMBLE * dz - 0.5 * S.GLASS_CURVE * dz * dz), (1 - v) * S.bonnet(c.xc, c) + v * zr)
        top = np.full_like(low, np.pi / 2)
        if self.ends:  # towards the ends the lines above the crease spread evenly
            k = np.maximum(S.ease(self.AR - 0.3, self.AR + 0.25, a), 1 - S.ease(self.AF - 0.25, self.AF + 0.3, a))
            waist = (1 - k) * waist + k * (crease + 0.20 * (top - crease))
            rail = (1 - k) * rail + k * (crease + 0.55 * (top - crease))
        waist = np.maximum(waist, crease + 0.02)
        rail = np.maximum(rail, waist + 0.03)
        return np.stack([low, np.minimum(blade, crease - 0.05), crease, waist, rail, top], -1)

    def ray(self, a, b):
        k = self.knots(a)
        i = np.clip(np.floor(b), 0, 4).astype(int)
        p = np.take_along_axis(k, i[..., None], -1)[..., 0]
        q = np.take_along_axis(k, i[..., None] + 1, -1)[..., 0]
        f = p + (q - p) * (b - i)
        cs = np.where(np.abs(b - 5) < 1e-9, 0.0, np.cos(f))
        y, zc, cx, cy = self.place(a, self.ends)
        return np.stack([0 * a, y, zc], -1), np.stack([cs * cx, cs * cy, np.sin(f)], -1)

    @staticmethod
    def line(O, D):
        """Body function along rays; sections with constant y evaluate the curves only once."""
        if O.ndim == 3:
            flat = np.abs(D[..., 1]).max(1) < 1e-12

            def at(t):
                v = np.empty(D.shape[:2])
                t = np.broadcast_to(t, v.shape)
                for m, full in ((flat, False), (~flat, True)):
                    if m.any():
                        o, d, s = O[m], D[m], t[m]
                        v[m] = S.body(d[..., 0] * s, o[..., 1] + d[..., 1] * s if full else o[:, :1, 1], o[..., 2] + d[..., 2] * s)
                return v

            return at
        return lambda t: S.body(D[..., 0] * t, O[..., 1] + D[..., 1] * t, O[..., 2] + D[..., 2] * t)

    def along(self, O, D):
        return self.line(O, D)

    def inv(self, P):
        x, y = P[:, 0], P[:, 1]
        a, r = y.copy(), x.copy()
        if self.ends:
            for m, e in ((y > self.AR, self.AR), (y < self.AF, self.AF)):
                a[m] = e + self.R * np.arctan2(y[m] - e, x[m])
                r[m] = np.hypot(x[m], y[m] - e)
        k = self.knots(a)
        f = np.arctan2(P[:, 2] - self.ZC(np.clip(y, self.AF, self.AR) if self.ends else y), r)
        i = np.clip((f[:, None] >= k[:, 1:-1]).sum(1), 0, 4)
        n = np.arange(len(P))
        return np.stack([a, i + (f - k[n, i]) / (k[n, i + 1] - k[n, i])], 1)


class Top(Chart):
    """(x, y) seen from above."""

    na, nb = 180, 240
    tmax, tmin = 0.0, 1.35

    def ray(self, a, b):
        return np.stack([a, b, 0 * a + 1.4], -1), np.broadcast_to(np.array([0, 0, -1.0]), a.shape + (3,))

    def inv(self, P):
        return P[:, :2].copy()


# ------------------------------------------------------- polylines and loops
def spline(points, n=240, stiff=1e-4):
    """Fair curve through 2D or 3D points, parametrised by chord length."""
    p = np.array(points, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    s = s / s[-1]
    t = np.linspace(0, 1, n)
    if len(p) == 2:
        return p[0] + (p[1] - p[0]) * t[:, None]
    return np.stack([S.Curve(list(zip(s, p[:, i])), stiff, -0.02, 1.02, max(12, 4 * len(p)))(t) for i in range(p.shape[1])], 1)


def lengths(P):
    return np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])


def resample(P, step=None, n=None):
    s = lengths(P)
    t = np.linspace(0, s[-1], n or max(2, int(np.ceil(s[-1] / step)) + 1))
    return np.stack([np.interp(t, s, P[:, i]) for i in range(P.shape[1])], 1)


def crossing(A, B, pick="first"):
    """Intersection of two 2D polylines as fractional indices on A and on B."""
    a0, a1, b0, b1 = A[:-1, None], A[1:, None], B[None, :-1], B[None, 1:]
    r, q, w = a1 - a0, b1 - b0, b0 - a0
    det = r[..., 0] * q[..., 1] - r[..., 1] * q[..., 0]
    with np.errstate(all="ignore"):
        s = (w[..., 0] * q[..., 1] - w[..., 1] * q[..., 0]) / det
        t = (w[..., 0] * r[..., 1] - w[..., 1] * r[..., 0]) / det
    e = 1e-7
    hit = np.argwhere((s >= -e) & (s <= 1 + e) & (t >= -e) & (t <= 1 + e))
    if len(hit) == 0:
        return None
    h = hit[0] if pick == "first" else hit[-1]
    return h[0] + np.clip(s[h[0], h[1]], 0, 1), h[1] + np.clip(t[h[0], h[1]], 0, 1)


def cut(P, u, v):
    """Part of a polyline between two fractional indices (reversed when u > v)."""
    if u > v:
        return cut(P, v, u)[::-1]

    def at(w):
        k = min(int(w), len(P) - 2)
        return P[k] + (P[k + 1] - P[k]) * (w - k)

    return np.concatenate([[at(u)], P[int(np.floor(u)) + 1: int(np.ceil(v))], [at(v)]])


class Edge:
    """How a panel ends: half gap, edge radius, depth and material of the flange."""

    def __init__(self, gap=0.002, r=0.0016, depth=0.013, flange="Dark", steps=2):
        self.gap, self.r, self.depth, self.flange, self.steps = gap, r, depth, flange, steps


SHUT = Edge()


def build_loop(chart, segs, default_r=0.006, closed_curve=False):
    """
    segs: [(3D polyline, Edge or SYM, corner radius at its end[, "first"/"last"]), ...] around the panel.
    Neighbours are cut at their intersection and the corner is rounded.
    """
    if closed_curve:  # one smooth closed curve
        P, tag = segs[0][0], [segs[0][1]] * len(segs[0][0])
        if np.linalg.norm(P[0] - P[-1]) < 1e-6:
            P, tag = P[:-1], tag[:-1]
        return P, tag
    q = [chart.inv(s[0]) for s in segs]
    n = len(segs)
    ends = []
    for i in range(n):
        j = (i + 1) % n
        c = crossing(q[i], q[j], segs[i][3] if len(segs[i]) > 3 else "first")
        if c is None:  # they only touch: use the nearest points
            d = np.linalg.norm(segs[i][0][:, None] - segs[j][0][None], axis=-1)
            k = np.unravel_index(np.argmin(d), d.shape)
            if d[k] > 0.012:
                raise ValueError(f"segments {i} and {j} do not meet ({d[k]:.3f} m apart near {segs[i][0][k[0]].round(3)})")
            c = (float(k[0]), float(k[1]))
        ends.append(c)
    parts = [cut(segs[i][0], ends[i - 1][1], ends[i][0]) for i in range(n)]
    trims = []
    pick = lambda P, L, d: np.array([np.interp(d, L, P[:, k]) for k in range(3)])
    for i in range(n):
        j = (i + 1) % n
        r = segs[i][2] if len(segs[i]) > 2 and segs[i][2] is not None else default_r
        if segs[i][1] is SYM or segs[j][1] is SYM or r <= 0:
            trims.append(None)
            continue
        r = max(r, 0.0015 + max(segs[k][1].gap + segs[k][1].r for k in (i, j)))
        A, B = parts[i][::-1], parts[j]
        la, lb = lengths(A), lengths(B)
        e = max(0.003, r * 0.8)
        ta, tb = pick(A, la, min(e, la[-1] * 0.4)) - A[0], pick(B, lb, min(e, lb[-1] * 0.4)) - B[0]
        ta, tb = ta / np.linalg.norm(ta), tb / np.linalg.norm(tb)
        half = 0.5 * np.arccos(np.clip(ta @ tb, -1, 1))
        if half > np.radians(86):  # nearly straight: no corner
            trims.append(None)
            continue
        d = min(r / max(np.tan(half), 0.05), 0.45 * la[-1], 0.45 * lb[-1])
        pa, pb = pick(A, la, d), pick(B, lb, d)
        m = max(6, int(np.degrees(np.pi - 2 * half) / 6))
        t = np.linspace(0, 1, m + 1)[:, None]
        w = np.sin(half)
        k = (1 - t) ** 2, 2 * t * (1 - t) * w, t ** 2
        trims.append((d, (k[0] * pa + k[1] * A[0] + k[2] * pb) / (k[0] + k[1] + k[2])))
    out, tag = [], []
    for i in range(n):
        P, L = parts[i], lengths(parts[i])
        a = trims[i - 1][0] if trims[i - 1] else 0.0
        b = L[-1] - (trims[i][0] if trims[i] else 0.0)
        s = np.concatenate([[a], L[(L > a + 1e-5) & (L < b - 1e-5)], [b]])
        out.append(np.stack([np.interp(s, L, P[:, k]) for k in range(3)], 1))
        tag += [segs[i][1]] * len(s)
        if trims[i]:
            arc = trims[i][1][1:-1]
            out.append(arc)
            tag += [segs[i][1]] * (len(arc) // 2) + [segs[(i + 1) % n][1]] * (len(arc) - len(arc) // 2)
    P = np.concatenate(out)
    keep = np.linalg.norm(P - np.roll(P, 1, 0), axis=1) > 1e-6
    return P[keep], [t for t, k in zip(tag, keep) if k]


def inside(poly, pts):
    """Point in polygon, vectorised."""
    x, y = pts[:, 0], pts[:, 1]
    r = np.zeros(len(pts), bool)
    b = np.roll(poly, -1, 0)
    for (x0, y0), (x1, y1) in zip(poly, b):
        if y0 != y1:
            c = (y0 > y) != (y1 > y)
            r[c] ^= x[c] < (x1 - x0) * (y[c] - y0) / (y1 - y0) + x0
    return r


def seg_dist(poly, pts, chunk=3000):
    """Distance from points to a closed polyline."""
    e = np.roll(poly, -1, 0) - poly
    l2 = (e * e).sum(1) + 1e-18
    out = np.empty(len(pts))
    for i in range(0, len(pts), chunk):
        p = pts[i: i + chunk, None] - poly[None]
        t = np.clip((p * e).sum(-1) / l2, 0, 1)
        d = p - t[..., None] * e
        out[i: i + chunk] = np.sqrt((d * d).sum(-1).min(1))
    return out


def seg_dist3(P, pts, chunk=2000):
    """Distance from points to a closed 3D polyline."""
    e = np.roll(P, -1, 0) - P
    l2 = (e * e).sum(1) + 1e-18
    out = np.empty(len(pts))
    for i in range(0, len(pts), chunk):
        p = pts[i: i + chunk, None] - P[None]
        t = np.clip((p * e).sum(-1) / l2, 0, 1)
        d = p - t[..., None] * e
        out[i: i + chunk] = np.sqrt((d * d).sum(-1).min(1))
    return out


# ------------------------------------------------------------------- panels
class Detail:
    """
    Largest step in metres, largest turn of the normal per step in degrees, turn along boundaries, largest chord error of
    boundaries, and how far (degrees) an interpolated normal may stray from the exact one: that is what reflections show.
    shift: metres by which a reflection may be displaced.
    """

    def __init__(self, name, step, turn, edge_turn, chord, stray, shift):
        self.name, self.step, self.turn, self.edge_turn, self.chord, self.stray, self.shift = name, step, np.radians(turn), np.radians(edge_turn), chord, np.radians(stray), shift

    def pick(self, high, low):
        return low if self.name == "low" else high


HIGH = Detail("high", 0.055, 6.5, 18, 0.0003, 0.23, 0.0014)
LOW = Detail("low", 0.100, 11.5, 30, 0.0014, 0.9, 0.0030)
NEAR = Detail("low", 0.070, 8.0, 20, 0.0005, 0.36, 0.0016)          # low file, front panels: the page shows them from less than a metre


def index_maps(chart, poly, detail):
    """Monotone maps from chart coordinates to an index space in which steps of one are fine enough."""
    A, B = np.meshgrid(chart.a, chart.b, indexing="ij")
    pts = np.stack([A.ravel(), B.ravel()], 1)
    da, db = chart.a[1] - chart.a[0], chart.b[1] - chart.b[0]
    lo, hi = poly.min(0) - [da, db], poly.max(0) + [da, db]
    box = ((pts >= lo) & (pts <= hi)).all(1)
    m = np.zeros(len(pts), bool)
    m[box] = inside(poly, pts[box])
    m = m.reshape(A.shape)
    g = m.copy()
    g[1:] |= m[:-1]
    g[:-1] |= m[1:]
    g[:, 1:] |= m[:, :-1]
    g[:, :-1] |= m[:, 1:]

    def rate(X, axis, h):
        d = np.zeros(X.shape[:2])
        s = np.linalg.norm(np.diff(X, axis=axis), axis=-1) / h
        i0, i1 = [slice(None)] * 2, [slice(None)] * 2
        i0[axis], i1[axis] = slice(0, -1), slice(1, None)
        d[tuple(i0)] = s
        d[tuple(i1)] = np.maximum(d[tuple(i1)], s)
        return d

    def collapse(r, axis):
        r = np.where(g, r, np.nan)
        with np.errstate(all="ignore"):
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                q = np.nanpercentile(r, 90, axis=axis)
        good = np.isfinite(q)
        q = np.interp(np.arange(len(q)), np.flatnonzero(good), q[good])
        k = np.array([1, 4, 6, 4, 1.0]) / 16
        return np.maximum(np.convolve(np.pad(q, 2, "edge"), k, "valid"), 1e-6)

    qa = collapse(np.maximum(rate(chart.P, 0, da) / detail.step, rate(chart.N, 0, da) / detail.turn), 1)
    qb = collapse(np.maximum(rate(chart.P, 1, db) / detail.step, rate(chart.N, 1, db) / detail.turn), 0)
    ua = np.concatenate([[0], np.cumsum(0.5 * (qa[1:] + qa[:-1]) * da)])
    ub = np.concatenate([[0], np.cumsum(0.5 * (qb[1:] + qb[:-1]) * db)])
    fwd = lambda p: np.stack([np.interp(p[:, 0], chart.a, ua), np.interp(p[:, 1], chart.b, ub)], 1)
    back = lambda p: np.stack([np.interp(p[:, 0], ua, chart.a), np.interp(p[:, 1], ub, chart.b)], 1)
    return fwd, back


def unit(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-18)


def frame(P, N, closed=True):
    """Tangent, and the in-surface direction to the left of travel."""
    T = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0) if closed else np.gradient(P, axis=0))
    return T, unit(np.cross(N, T))


def triangulate(points, loops):
    """Constrained Delaunay triangulation; loops: index ranges of closed boundaries, the first is the outer one."""
    from mathutils import Vector
    from mathutils.geometry import delaunay_2d_cdt

    edges = [(a + i, a + (i + 1) % n) for a, n in loops for i in range(n)]
    v, _, f, ov, _, _ = delaunay_2d_cdt([Vector(p) for p in points], edges, [], 0, 1e-9, True)
    back = np.array([o[0] if o else -1 for o in ov])
    xy = np.array([(p[0], p[1]) for p in v])
    T = np.array([t for t in f if len(t) == 3])
    c = xy[T].mean(1)
    keep = inside(points[loops[0][0]: loops[0][0] + loops[0][1]], c)
    for a, n in loops[1:]:
        keep &= ~inside(points[a: a + n], c)
    T = T[keep]
    a = xy[T]
    area = np.abs((a[:, 1, 0] - a[:, 0, 0]) * (a[:, 2, 1] - a[:, 0, 1]) - (a[:, 1, 1] - a[:, 0, 1]) * (a[:, 2, 0] - a[:, 0, 0]))
    T = back[T[area > 1e-9]]
    bad = (T < 0).any(1)
    return T[~bad], xy[back < 0]


def without_sym(tags):
    """Edge for every boundary point; on the centre plane that of the nearest real edge."""
    real = np.array([i for i, g in enumerate(tags) if g is not SYM])
    if not len(real):
        return [SHUT] * len(tags)
    n = len(tags)
    k = np.arange(n)[:, None] - real[None]
    return [tags[real[j]] for j in np.minimum(np.abs(k), n - np.abs(k)).argmin(1)]


def dense_loop(chart, segs, corner, hole, closed_curve):
    """Evenly dense boundary on the surface, moved into the panel by half a gap and the edge radius."""
    P, tag = build_loop(chart, segs, corner, closed_curve)
    Q = np.concatenate([P, P[:1]])
    s = lengths(Q)
    t = np.linspace(0, s[-1], max(24, int(s[-1] / 0.0035)), endpoint=False)
    is_sym = np.array([g is SYM for g in tag])
    keys = s[:-1][is_sym & ~(np.roll(is_sym, 1) & np.roll(is_sym, -1))]
    if len(keys):  # keep the points where the centre plane begins and ends
        t = t[np.abs(t[:, None] - keys[None]).min(1) > 0.0012]
        t = np.unique(np.concatenate([t, keys]))
    P = np.stack([np.interp(t, s, Q[:, k]) for k in range(3)], 1)
    tag = [tag[i] for i in np.clip(np.searchsorted(s, t + 1e-9, side="right") - 1, 0, len(tag) - 1)]
    sym = np.array([g is SYM for g in tag])
    if sym.any():
        sym |= np.abs(P[:, 0]) < 1e-6
        P[sym, 0] = 0.0
    P = S.project(P, steps=3)
    P[sym, 0] = 0.0
    N = S.gradient(P)[0]
    N[sym, 0] = 0.0
    N = unit(N)
    ab = chart.inv(P)
    _, B = frame(P, N)
    probe = chart.inv(P + B * 0.003)
    inner = np.mean(inside(ab, probe[~sym])) >= 0.5
    if inner == hole:
        B = -B
    ends = sym & ~(np.roll(sym, 1) & np.roll(sym, -1))
    for i in np.flatnonzero(ends):  # there the boundary crosses the centre plane at a right angle
        nb = (i + 1) % len(P) if not sym[(i + 1) % len(P)] else i - 1
        b = np.cross(N[i], [1.0, 0, 0])
        B[i] = b * np.sign(b @ B[nb])
    e = without_sym(tag)
    pad = lambda a: np.concatenate([a[-2:], a, a[:2]])
    smooth = lambda a: np.convolve(pad(a), np.ones(5) / 5, "valid")
    inset = smooth(np.array([g.gap + g.r for g in e]))
    inset[sym & ~ends] = 0
    P1 = S.project(P + B * inset[:, None], steps=3)
    P1[sym, 0] = 0.0
    return P1, B, tag, sym, ends, smooth


def sample_loop(P, B, tag, sym, ends, smooth, u, detail, chart_to_index):
    """Picks boundary points: fine in corners and where reflections turn, coarse on straight stretches, on the rows of the grid along the centre plane."""
    n = len(P)
    P2, u2 = np.concatenate([P, P[:1]]), np.concatenate([u, u[:1]])
    d = np.diff(P2, axis=0)
    ln = np.linalg.norm(d, axis=1) + 1e-15
    T = d / ln[:, None]
    turn = smooth(np.arccos(np.clip(np.einsum("ij,ij->i", T, np.roll(T, 1, 0)), -1, 1)))
    bend = np.maximum(turn / detail.edge_turn, np.sqrt(turn * ln / (8 * detail.chord)))
    N = S.gradient(P)[0]
    curl = np.linalg.norm(np.roll(N, -3, 0) - 2 * N + np.roll(N, 3, 0), axis=1) / 9        # second difference of the normal per point of the dense loop
    curl = np.sqrt(smooth(smooth(np.minimum(curl, np.median(curl) * 30 + 1e-5))) / (8 * detail.stray))
    dens = np.max([0.75 * np.linalg.norm(np.diff(u2, axis=0), axis=1), bend, ln / (detail.step * 1.6), curl], axis=0)
    cum = np.concatenate([[0], np.cumsum(dens)])
    marks = sorted({0.0, cum[-1], *cum[np.flatnonzero(ends)]})
    pos = []
    for a, b in zip(marks[:-1], marks[1:]):
        if b - a < 1e-9:
            continue
        ia, ib = np.interp([a, b], cum, np.arange(n + 1))
        if sym[int(0.5 * (ia + ib)) % n]:
            k = np.arange(int(round(ia)), int(round(ib)) + 1)
            v = u2[k]
            axis = int(np.ptp(v[:, 1]) >= np.ptp(v[:, 0]))
            v = v[:, axis] * np.sign(v[-1, axis] - v[0, axis])
            v = np.maximum.accumulate(v) + np.arange(len(v)) * 1e-9
            rows = np.arange(np.ceil(v[0] + 0.3), v[-1] - 0.3)
            pos += [round(ia), *np.interp(rows, v, k)]
        else:
            pos += list(np.round(np.interp(np.linspace(a, b, max(1, int(np.ceil(b - a))), endpoint=False), cum, np.arange(n + 1))))
    pos = np.unique(np.array(pos) % n)
    i, f = np.floor(pos).astype(int), (pos % 1)[:, None]
    Q = P2[i] * (1 - f) + P2[i + 1] * f
    k = f[:, 0] > 1e-6
    if k.any():
        Q[k] = S.project(Q[k], steps=4)
        Q[k, 0] = 0.0
    v = u[i].copy()
    if k.any():
        v[k] = chart_to_index(Q[k])
    return Q, B[i], [tag[j] for j in i], sym[i], v


def edges_of(T):
    """Inner edges as (i, j), with the opposite corners and the numbers of the two triangles."""
    e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    far, tri = np.concatenate([T[:, 2], T[:, 0], T[:, 1]]), np.tile(np.arange(len(T)), 3)
    e = np.sort(e, 1)
    o = np.lexsort((e[:, 1], e[:, 0]))
    e, far, tri = e[o], far[o], tri[o]
    k = np.flatnonzero((e[1:] == e[:-1]).all(1))
    return e[k], np.stack([far[k], far[k + 1]], 1), np.stack([tri[k], tri[k + 1]], 1)


def stray(exact, u, P, N, e):
    """Along edges (three samples): largest angle between interpolated and exact normals, the same with height errors counted as angles, length."""
    out, both = np.zeros((len(e), 3)), np.zeros((len(e), 3))
    length = np.linalg.norm(P[e[:, 0]] - P[e[:, 1]], axis=1)
    for k, t in enumerate((0.5, 0.22, 0.78)):
        Q, M = exact(u[e[:, 0]] * (1 - t) + u[e[:, 1]] * t)
        flat = P[e[:, 0]] * (1 - t) + P[e[:, 1]] * t
        out[:, k] = np.linalg.norm(M - unit(N[e[:, 0]] * (1 - t) + N[e[:, 1]] * t), axis=1)
        both[:, k] = out[:, k] + 0.35 * np.linalg.norm(Q - flat, axis=1) / (length + 0.004)
    return out.max(1), both.max(1), length


def tilt(P, N, T):
    """How well triangles agree with the normals of their corners (1: perfectly)."""
    g = unit(np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]))
    return np.abs(np.einsum("ij,ikj->ik", g, N[T])).min(1)


def refine(exact, u, P, N, loops, detail, rounds=5):
    """
    Triangulates, then compares interpolated and exact normals along every inner edge: adds points where
    they differ too much, and finally turns diagonals that would bend a reflection.
    """
    cost = {}

    def price(e):
        need = np.array(sorted({(i, j) for i, j in e.tolist()} - cost.keys()), np.int64).reshape(-1, 2)
        if len(need):
            cost.update(zip(map(tuple, need.tolist()), np.stack(stray(exact, u, P, N, need), 1).tolist()))
        return np.array([cost[i, j] for i, j in e.tolist()]).reshape(-1, 3)

    for k in range(rounds):
        T, bad = triangulate(u, loops)
        if k == rounds - 1:
            break
        e, _, _ = edges_of(T)
        v = price(e)
        turn = np.arccos(np.clip(np.einsum("ij,ij->i", N[e[:, 0]], N[e[:, 1]]), -1, 1))
        # a wrong normal shifts a reflection by (error / turn) x length: next to a crease that is next to nothing
        split = (v[:, 0] > detail.stray) & (v[:, 2] > detail.pick(0.0045, 0.012)) & (v[:, 0] * v[:, 2] > detail.shift * turn)
        if not split.any():
            break
        m = u[e[split]].mean(1)
        Q, M = exact(m)
        u, P, N = np.concatenate([u, m]), np.concatenate([P, Q]), np.concatenate([N, M])
    for _ in range(4):
        e, far, tri = edges_of(T)
        a, b, c, d = u[e[:, 0]], u[e[:, 1]], u[far[:, 0]], u[far[:, 1]]
        side = lambda p, q, r: (q[:, 0] - p[:, 0]) * (r[:, 1] - p[:, 1]) - (q[:, 1] - p[:, 1]) * (r[:, 0] - p[:, 0])
        # the quad must be convex, with some reserve: both ends of the edge lie clearly on different sides of the other diagonal
        s0, s1, whole = side(c, d, a), side(c, d, b), np.abs(side(a, b, c)) + np.abs(side(a, b, d))
        ok = np.flatnonzero((s0 * s1 < 0) & (np.minimum(np.abs(s0), np.abs(s1)) > 0.15 * whole))
        e, far, tri = e[ok], far[ok], tri[ok]
        t0, t1 = np.stack([far[:, 0], far[:, 1], e[:, 0]], 1), np.stack([far[:, 0], far[:, 1], e[:, 1]], 1)
        before = np.minimum(tilt(P, N, T[tri[:, 0]]), tilt(P, N, T[tri[:, 1]]))
        after = np.minimum(tilt(P, N, t0), tilt(P, N, t1))
        gain = np.where(after > before - 1e-4, price(e)[:, 1] - price(np.sort(far, 1))[:, 1], 0.0)
        busy, turned = np.zeros(len(T), bool), 0
        for k in np.argsort(-gain):
            if gain[k] < 3e-4:
                break
            if not busy[tri[k]].any():
                busy[tri[k]] = True
                T[tri[k, 0]], T[tri[k, 1]] = t0[k], t1[k]
                turned += 1
        if not turned:
            break
    return P, N, T, bad


def panel(bin_, node, mat, chart, segs, detail, both=True, offset=0.0, corner=0.006, holes=(), closed_curve=False, name="", ao=1.0, inner=False):
    """
    Builds one panel with rolled edges and flanges and adds it (and its mirror image) to the bin.
    both: with its mirror image, False: only the left one, "right": only the mirror image.
    offset > 0 moves it inwards along the normal. holes: list of (segs, closed_curve).
    inner: a lining that is seen from inside the car.
    """
    raw = [dense_loop(chart, segs, corner, False, closed_curve)] + [dense_loop(chart, h, corner, True, c) for h, c in holes]
    fwd, back = index_maps(chart, chart.inv(raw[0][0]), detail)
    L = [sample_loop(*r, fwd(chart.inv(r[0])), detail, lambda p: fwd(chart.inv(p))) for r in raw]
    polys = [l[4] for l in L]
    start = np.cumsum([0] + [len(p) for p in polys])
    loops = [(int(a), len(p)) for a, p in zip(start, polys)]
    lo, hi = np.floor(polys[0].min(0)), np.ceil(polys[0].max(0))
    gx, gy = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1), indexing="ij")
    grid = np.stack([gx.ravel(), gy.ravel()], 1)
    keep = inside(polys[0], grid)
    for p in polys[1:]:
        keep &= ~inside(p, grid)
    grid = grid[keep]
    for p in polys:
        if len(grid):
            grid = grid[seg_dist(p, grid) > 0.42]
    P1 = np.concatenate([l[0] for l in L])
    N1 = S.gradient(P1)[0]
    sym = np.concatenate([l[3] for l in L])
    N1[sym, 0] = 0
    N1 = unit(N1)
    G, GN = chart.point(*back(grid).T) if len(grid) else (np.zeros((0, 3)), np.zeros((0, 3)))
    V, VN, T, bad = refine(lambda u: chart.point(*back(u).T, 4), np.concatenate(polys + [grid]), np.concatenate([P1, G]), np.concatenate([N1, GN]), loops, detail)
    if len(bad):
        print(f"KERN panel {name}: boundary crosses itself near {chart.point(*back(bad).T)[0].round(3).tolist()}")
    V = V - VN * offset
    put = {True: bin_.both, False: bin_.add, "right": bin_.right}[both]
    B = np.concatenate([l[1] for l in L])
    B = unit(B - np.einsum("ij,ij->i", B, N1)[:, None] * N1)
    tags = [t for l in L for t in l[2]]
    m = len(P1)
    nxt = np.concatenate([a + (np.arange(n) + 1) % n for a, n in loops])
    solid = ~(sym & sym[nxt])
    real = [g for l in L for g in without_sym(l[2])]
    r = np.array([g.r for g in real])[:, None]
    steps = max(g.steps for g in real)
    base, n0 = V[:m], len(V)
    VV, NN, rings = [V], [VN], [np.arange(m)]
    for j in range(1, steps + 1):
        a = 0.5 * np.pi * j / steps
        VV.append(base - B * r * np.sin(a) - N1 * r * (1 - np.cos(a)))
        NN.append(N1 * np.cos(a) - B * np.sin(a))
        rings.append(n0 + (j - 1) * m + np.arange(m))
    V, VN = np.concatenate(VV), np.concatenate(NN)
    quads = [T]
    for a, b in zip(rings[:-1], rings[1:]):
        quads += [np.stack([a, a[nxt], b[nxt]], 1)[solid], np.stack([a, b[nxt], b], 1)[solid]]
    shade = np.concatenate([np.full(n0, 1.0)] + [np.full(m, 1.0 - 0.5 * (j / steps) ** 2) for j in range(1, steps + 1)])
    put(node, mat, V, -VN if inner else VN, np.concatenate(quads), ao * shade)
    groups = {}
    for i in np.flatnonzero(solid):
        g = tags[i] if tags[i] is not SYM else tags[nxt[i]]
        if g is not SYM and g.depth != 0:
            groups.setdefault((g.flange or mat, g.depth), []).append(i)
    top = V[rings[-1]]
    for (fm, depth), ids in groups.items():
        i = np.array(ids)
        put(node, fm, np.concatenate([top, top - N1 * depth]), np.concatenate([-B, -B]),
            np.concatenate([np.stack([i, nxt[i], nxt[i] + m], 1), np.stack([i, nxt[i] + m, i + m], 1)]), np.concatenate([np.full(m, 0.45), np.full(m, 0.05)]))
    return dict(P=P1, N=N1, B=B, tags=tags, sym=sym, nxt=nxt, loops=loops)


def ribbon(bin_, node, mat, P, width, depth, both=True, step=0.035, bulge=0.0, ao=1.0, N=None, shift=0.0, turn=12):
    """Strip that follows a line on the surface, `depth` below it: closes gaps, makes seals and trims."""
    P = resample(P, step=0.004)
    if N is None:
        P = S.project(P, steps=3)
        N = S.gradient(P)[0]
    T, B = frame(P, N, closed=False)
    bend = np.concatenate([[0], np.arccos(np.clip(np.einsum("ij,ij->i", T[1:], T[:-1]), -1, 1))])
    cum = np.cumsum(np.maximum(np.concatenate([[0], np.diff(lengths(P))]) / step, bend / np.radians(turn)))
    k = np.unique(np.round(np.interp(np.linspace(0, cum[-1], max(2, int(np.ceil(cum[-1])) + 1)), cum, np.arange(len(P)))).astype(int))
    P, N, B = P[k], N[k], B[k]
    off = [-0.5, 0.5] if not bulge else [-0.5, -0.3, 0.0, 0.3, 0.5]
    V, VN, m, i, tri = [], [], len(P), np.arange(len(P) - 1), []
    for j, o in enumerate(off):
        V.append(P + B * (width * o + shift) - N * (depth - bulge * (1 - (2 * o) ** 2)))
        VN.append(unit(N + B * (bulge * 8 * o / width)))
        if j:
            a, b = (j - 1) * m, j * m
            tri += [np.stack([a + i, a + i + 1, b + i + 1], 1), np.stack([a + i, b + i + 1, b + i], 1)]
    (bin_.both if both else bin_.add)(node, mat, np.concatenate(V), np.concatenate(VN), np.concatenate(tri), ao)


# --------------------------------------------------------------------- glTF
def write_glb(path, nodes):
    """nodes: [(name, translation, quaternion, mesh key, {material: (P, N, T, ao)})]. The same key shares one mesh."""
    blob, views, acc, meshes, gn, mats, seen = bytearray(), [], [], [], [], [], {}

    def add(a, target, typ, minmax=False):
        while len(blob) % 4:
            blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": a.nbytes, "target": target})
        blob.extend(a.tobytes())
        ct = {np.dtype(np.float32): 5126, np.dtype(np.uint32): 5125, np.dtype(np.uint8): 5121}[a.dtype]
        d = {"bufferView": len(views) - 1, "componentType": ct, "count": a.size if typ == "SCALAR" else len(a), "type": typ}
        if ct == 5121:
            d["normalized"] = True
        if minmax:
            d["min"], d["max"] = [float(v) for v in a.min(0)], [float(v) for v in a.max(0)]
        acc.append(d)
        return len(acc) - 1

    ax = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)
    for name, tr, rot, key, prims in nodes:
        if key not in seen:
            out = []
            for mat, (P, N, T, A) in prims.items():
                used, inv = np.unique(T, return_inverse=True)
                if mat not in mats:
                    mats.append(mat)
                g = np.clip(A[used] * 255 + 0.5, 0, 255).astype(np.uint8)
                att = {"POSITION": add(ax(P[used]).astype(np.float32), 34962, "VEC3", True), "NORMAL": add(unit(ax(N[used])).astype(np.float32), 34962, "VEC3"),
                       "COLOR_0": add(np.stack([g, g, g, np.full_like(g, 255)], 1), 34962, "VEC4")}
                out.append({"attributes": att, "indices": add(inv.reshape(-1).astype(np.uint32), 34963, "SCALAR"), "material": mats.index(mat)})
            meshes.append({"name": key, "primitives": out})
            seen[key] = len(meshes) - 1
        n = {"name": name, "mesh": seen[key]}
        if tr is not None:
            n["translation"] = [float(tr[0]), float(tr[2]), float(-tr[1])]
        if rot is not None:
            n["rotation"] = [float(v) for v in rot]
        gn.append(n)
    while len(blob) % 4:
        blob.append(0)
    js = {"asset": {"version": "2.0", "generator": "vanta-coupe"}, "scene": 0, "scenes": [{"nodes": list(range(len(gn)))}], "nodes": gn, "meshes": meshes,
          "materials": [{"name": m, "pbrMetallicRoughness": {}} for m in mats], "accessors": acc, "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}
    j = json.dumps(js).encode()
    j += b" " * (-len(j) % 4)
    with open(path, "wb") as fh:
        fh.write(struct.pack("<III", 0x46546C67, 2, 28 + len(j) + len(blob)) + struct.pack("<II", len(j), 0x4E4F534A) + j + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
