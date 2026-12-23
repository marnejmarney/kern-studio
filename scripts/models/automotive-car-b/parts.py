"""Everything bolted to the skin: lamps, intakes, splitter, diffuser, trim, mirrors, wipers, plate, emblem."""
import numpy as np

import cuts
import surface as S
from curves import Curve, ease
from mesh import crossing, cut, frame, lengths, on_front, on_nose, on_rear, on_side, on_tail, on_top, resample, ribbon
from solids import box, cap, circle, ellipsoid, extrude, flip, frame3, grid, join, lathe, letters, mirrored, move, offset2d, oriented, rect, rot, rounded, sharp, sweep, tube, unit

table = lambda pts, stiff=1e-4: (lambda c: c)(Curve(pts, stiff, min(p[0] for p in pts) - 2, max(p[0] for p in pts) + 2, 60))
NOSE_Z, LOW_Z = table(cuts.NOSE_LINE), table(cuts.LAMP_LOW)
TOP_Z, BOT_Z = table(cuts.BAND_TOP), table(cuts.BAND_LOW)
FRONT_LOW = table(cuts.FRONT_LOW)
# section of the black blade that runs around the foot of the car: outwards from the paint, height above the edge of the paint
BLADE = np.array([(-0.024, 0.0052), (0.0030, 0.0042), (0.0116, 0.0016), (0.0150, -0.0018), (0.0158, -0.0052), (0.0146, -0.0086), (0.0074, -0.0140), (-0.045, -0.0325), (-0.100, -0.0325)])
BLADE_END = np.array([-0.014, 0.0070])            # there it disappears behind the paint
FLOOR = 0.1182                                    # height of the underside
RISE = 1.600                                      # from here it rises to the tail
WALL = 0.575, 0.125                               # side wall of the diffuser: distance from the middle where it begins, how far it moves out
taper = lambda d, run: 1 - (1 - np.clip(d / run, 0, 1)) ** 1.7        # 0 at the tip, 1 after `run`: starts softly, ends in a straight point


def radial(deg, sign):
    a = np.radians(np.asarray(deg, float))
    return np.stack([np.sin(a), sign * np.cos(a), 0 * a], -1)


def in_nose(deg, z, depth):
    """Point behind the front skin: `depth` metres towards the inside."""
    deg, z, depth = np.broadcast_arrays(*(np.asarray(v, float) for v in (deg, z, depth)))
    s = np.where(deg < 0, -1.0, 1.0)
    P = on_nose(np.abs(deg).ravel(), z.ravel()).reshape(deg.shape + (3,)) - radial(np.abs(deg), -1.0) * depth[..., None]
    P[..., 0] *= s
    return P


def in_tail(deg, z, depth):
    deg, z, depth = np.broadcast_arrays(*(np.asarray(v, float) for v in (deg, z, depth)))
    s = np.where(deg < 0, -1.0, 1.0)
    P = on_tail(np.abs(deg).ravel(), z.ravel()).reshape(deg.shape + (3,)) - radial(np.abs(deg), 1.0) * depth[..., None]
    P[..., 0] *= s
    return P


def denser(ring, m, r):
    """m points on a closed outline, closer together where it turns (as if every corner were longer by r times its angle)."""
    d = np.roll(ring, -1, 0) - ring
    a = np.arctan2(d[:, 1], d[:, 0])
    turn = np.abs((a - np.roll(a, 1) + np.pi) % (2 * np.pi) - np.pi)
    w = np.linalg.norm(d, axis=1) + r * 0.5 * (turn + np.roll(turn, -1))
    s = np.concatenate([[0], np.cumsum(w)])
    q = np.concatenate([ring, ring[:1]])
    t = np.linspace(0, s[-1], m, endpoint=False)
    return np.stack([np.interp(t, s, q[:, j]) for j in (0, 1)], 1)


def facing(m, d):
    """Turns a sheet so that it looks along d on average."""
    return m if np.sum(m[1] @ np.asarray(d, float)) >= 0 else flip(m)


def facing_out(m, d):
    """Turns a hull of thin section so that its outer side looks along d."""
    P, N, _ = m
    w = P @ d
    k = w > np.quantile(w, 0.75)
    return m if np.sum(N[k] @ d) >= 0 else flip(m)


class Parts:
    def __init__(self, bin_, skin):
        self.b, self.L, self.D, self.skin = bin_, skin.L, skin.detail, skin

    def add(self, mat, m, ao=1.0, node="Body"):
        self.b.add(node, mat, *m, ao)

    def both(self, mat, m, ao=1.0, node="Body"):
        self.b.both(node, mat, *m, ao)

    def n(self, high, low):
        return self.D.pick(high, low)

    def between(self, name, a, b, chart=None):
        """Part of a line between two others, a little longer, so that strips overlap at the corners."""
        return self.skin.piece(name, a, b, chart or self.skin.hull, 0.010)

    def web(self, P, at, d0, d1, step=0.05):
        """Upright black sheet along a line of the skin, `at` to its left, from depth d0 to d1: joins two strips that lie at different depths."""
        P = S.project(resample(P, step=step), steps=3)
        N = S.gradient(P)[0]
        B = frame(P, N, closed=False)[1]
        self.both("Dark", grid(np.stack([P + B * at - N * d for d in (d0, d1)], 1)), 0.1)

    def stop(self, name, start, end, after, half, d0, d1):
        """Upright black plate across a shut line, `after` metres behind its crossing with the line `start`: nobody looks along the groove."""
        P = self.skin.piece(name, start, end, self.skin.hull)
        P = S.project(resample(P, step=0.002), steps=3)
        N = S.gradient(P)[0]
        B = frame(P, N, closed=False)[1]
        i = int(np.argmin(np.abs(lengths(P) - after)))
        self.both("Dark", grid(np.array([[P[i] + B[i] * k - N[i] * d for d in (d0, d1)] for k in (-half, half)])), 0.1)

    def patch(self, x, y, z, size, depth):
        """Small black plate below a corner where several gaps meet."""
        p = S.project(np.array([[x, y, z]], float), steps=5)
        n = S.gradient(p)[0][0]
        u = unit(np.cross([0, 1.0, 0], n))
        v = np.cross(n, u)
        self.both("Dark", grid(np.array([[p[0] - n * depth + (u * i + v * j) * size / 2 for j in (-1, 1)] for i in (-1, 1)])), 0.1)

    # ---------------------------------------------------------------- front
    def intake(self):
        L, n = self.L, self.n
        low, top = Curve(cuts.INTAKE_LOW, 1e-5, -0.3, 1.0, 40), Curve(cuts.INTAKE_TOP, 1e-5, -0.3, 1.0, 40)
        (xl, zl), (xt, zt) = cuts.INTAKE_LOW[-1], cuts.INTAKE_TOP[-1]
        end = lambda z: xl + (z - zl) * (xt - xl) / (zt - zl)                       # the slanted outer end of the opening
        on = lambda x, z, d: on_front(np.abs(x).ravel(), np.broadcast_to(z, x.shape).ravel()).reshape(x.shape + (3,)) * np.stack([np.where(x < 0, -1.0, 1.0), 0 * x + 1, 0 * x + 1], -1) + [0, d, 0]
        half = L["intake"][L["intake"][:, 0] >= 0]
        ring = np.concatenate([half, (half * [-1, 1, 1])[::-1]])
        ring = ring[np.linalg.norm(ring - np.roll(ring, 1, 0), axis=1) > 1e-5]
        ring = resample(np.concatenate([ring, ring[:1]]), n=n(140, 56))[:-1]
        c = np.array([0, 0, 0.30])
        big = ring + (ring - c) * [0.010, 0, 0.07]
        m = grid(np.stack([big + [0, d, 0] for d in (0.011, 0.050, 0.105)]), close_j=True)
        m = m if np.sum((c - m[0])[:, [0, 2]] * m[1][:, [0, 2]]) > 0 else flip(m)
        self.add("Plastic", m, np.repeat([0.45, 0.25, 0.06], len(ring) + 1))
        X, Z = np.meshgrid(np.linspace(-0.775, 0.775, n(40, 16)), np.linspace(0.185, 0.455, 4), indexing="ij")
        self.add("Dark", facing(grid(on(X, Z, 0.100)), (0, -1, 0)), 0.1)
        for x in (-0.54, -0.27, 0.0, 0.27, 0.54):            # upright walls behind the grille: nobody looks in on one side and out on the other
            z = np.linspace(0.185, 0.455, 4)
            self.add("Dark", grid(np.stack([on(0 * z + x, z, d) for d in (0.036, 0.101)], 1)), 0.1)
        # woven grille: two families of fine ridged strips, cut to the opening
        pitch, width, lean, z0, z1 = n(0.0185, 0.036), n(0.0030, 0.0052), 0.9, 0.195, 0.450
        t = np.linspace(0, 1, 60)
        strips = []
        for sgn in (1, -1):
            for x0 in np.arange(-0.86, 0.86, pitch):
                x, z = x0 + sgn * lean * (z1 - z0) * (t - 0.5), z0 + (z1 - z0) * t
                k = np.flatnonzero((np.abs(x) < end(z) + 0.012) & (z < top(np.abs(x)) + 0.012))
                if len(k) < 6:
                    continue
                q = np.linspace(t[k[0]], t[k[-1]], n(4, 3))
                P = on(np.interp(q, t, x), np.interp(q, t, z), 0.0300 + 0.0012 * sgn)
                s = unit(np.cross(unit(np.gradient(P, axis=0)), [0, 1.0, 0])) * width / 2
                strips.append(facing(grid(np.stack([P - s + [0, width * 0.5, 0], P, P, P + s + [0, width * 0.5, 0]], 1)), (0, -1, 0)))
        self.add("Plastic", join(*strips), 0.5)
        # slim blades: their lines pass from the straight lower edge into the arc of the upper one
        prof = rounded([(0.0, -0.0025), (0.0, 0.0025), (0.017, 0.0045), (0.017, -0.0045)][::-1], [0, 0, 0.0021, 0.0021], 2, closed=True)
        for k in (0.26, 0.51, 0.76):
            line = lambda x: low(x) + (top(x) - low(x)) * k
            w = 0.66
            for _ in range(20):
                w = float(end(line(w)))
            xs = np.linspace(-w - 0.008, w + 0.008, n(35, 25))
            self.add("Trim", sweep(prof, on(xs, line(np.abs(xs)), 0.0105)), 0.85)

    def slots(self):
        """Vertical intakes in the corners: a deep, dark channel divided by one slim blade."""
        ring = resample(self.L["slot"], n=self.n(56, 26))[:-1]
        c = ring.mean(0)
        inward = -radial(np.array([48.0]), -1.0)[0]
        N = S.gradient(ring)[0]
        T = unit(np.roll(ring, -1, 0) - np.roll(ring, 1, 0))
        B = np.cross(N, T)
        B *= np.sign(np.sum(B * (ring - c)))
        big = ring + B * 0.0045 - N * 0.0050        # around the opening, behind the paint
        G = np.stack([big, big + inward * 0.075])
        m = grid(G, close_j=True)
        m = m if np.sum(np.einsum("ij,ij->i", c + inward * 0.04 - m[0], m[1])) > 0 else flip(m)
        self.both("Plastic", m, np.repeat([0.45, 0.05], len(ring) + 1))
        self.both("Dark", cap(G[1], -inward), 0.1)
        (x0, z0), (x1, z1), (x2, z2), (x3, z3) = cuts.SLOT
        k = np.linspace(-0.02, 1.02, self.n(14, 7))
        x, z = 0.5 * (x0 + x1) + (0.5 * (x2 + x3) - 0.5 * (x0 + x1)) * k, 0.5 * (z0 + z1) + (0.5 * (z2 + z3) - 0.5 * (z0 + z1)) * k
        P = on_front(x, z) + inward * 0.007
        prof = rounded([(-0.0016, 0.0), (0.0016, 0.0), (0.0040, 0.045), (-0.0040, 0.045)], [0.0014, 0.0014, 0, 0], 2, closed=True)
        self.both("Trim", sweep(prof, P, up=inward), 0.8)

    def blade(self, base, out, edge, reach, full):
        """The slim black blade at the foot of the car. It overlaps the edge of the paint; where `full` falls to 0 it slips behind it."""
        f = full[:, None, None]
        o = np.where(BLADE[:, 0] > 0, BLADE[:, 0] * reach, BLADE[:, 0])
        q = BLADE_END + (np.stack([o, BLADE[:, 1]], 1) - BLADE_END) * f
        G = base[:, None] * [1, 1, 0] + out[:, None] * q[..., :1] + np.array([0, 0, 1.0]) * (edge[:, None, None] + q[..., 1:])
        ao = np.tile(np.interp(BLADE[:, 0], [-0.10, -0.024, 0.004], [0.05, 0.35, 1.0]), len(base))
        self.both("Carbon", facing_out(grid(G), out.mean(0)), ao)

    def splitter(self):
        """Along the nose and, in the same section, below the sills; both run out in front of the wheels."""
        n = self.n
        deg = np.concatenate([np.linspace(0, 62, n(28, 13), endpoint=False), np.linspace(62, 73.8, n(12, 7))])
        edge = FRONT_LOW(deg)
        self.blade(on_nose(deg, edge + 0.005), radial(deg, -1.0), edge, 1.0, taper(73.8 - deg, 10.5))
        y0, y1 = S.YF + S.ARCH_F + 0.016, S.YR - S.ARCH_R - 0.016
        y = np.concatenate([np.linspace(y0, y0 + 0.17, n(9, 5), endpoint=False), np.linspace(y0 + 0.17, y1 - 0.17, n(9, 5), endpoint=False), np.linspace(y1 - 0.17, y1, n(10, 6))])
        self.blade(on_side(y, cuts.SILL_LOW(y) + 0.005), np.tile([1.0, 0, 0], (len(y), 1)), cuts.SILL_LOW(y), 0.72, taper(y - y0, 0.17) * taper(y1 - y, 0.17))

    def lamps(self):
        n = self.n
        s = np.linspace(0, 1, n(34, 24))
        deg = 29.9 + (65.4 - 29.9) * s
        up, low = NOSE_Z(deg) - 0.0035, LOW_Z(deg) + 0.003
        h = np.maximum(up - low, 0.0015)
        taper = np.clip((1 - s) / 0.22, 0, 1) ** 0.7
        deep = 0.010 + 0.050 * taper
        # housing: roof, floor, back and inner end; larger than the opening, begins behind the paint
        t = np.linspace(0, 1, 4)
        up, low = up + 0.0060, low - 0.0065
        h = up - low
        roof = np.stack([in_nose(deg, up, 0.0050 + (deep - 0.0050) * k) for k in t], 1)
        floor = np.stack([in_nose(deg, low, 0.0050 + (deep - 0.0050) * k) for k in t], 1)
        back = np.stack([in_nose(deg, low + h * k, deep) for k in (0, 0.5, 1)], 1)
        ao = np.tile([0.9, 0.55, 0.35, 0.25], len(deg))
        self.both("Trim", facing(grid(roof), (0, 0, -1)), ao)
        self.both("Trim", facing(grid(floor), (0, 0, 1)), ao)
        self.both("Trim", facing(grid(back), (0.5, -1, 0)), 0.3)
        end = np.stack([in_nose(np.full(4, deg[0] - 0.35), low[0] + h[0] * k, 0.0050 + (deep[0] - 0.0050) * t) for k in (0, 1)], 1)
        self.both("Trim", facing(grid(end), (1, 0, 0)), 0.5)
        # light guide: one thin blade of light along the upper edge, turning down at the inner end
        g = np.linspace(0.012, 0.955, n(31, 27))
        gd = 30.2 + 34.0 * g
        gup, gl = NOSE_Z(gd) - 0.0055, LOW_Z(gd) + 0.004
        gh = np.minimum(0.0105, np.maximum(0.5 * (gup - gl), 0.002))
        prof = rounded([(-0.5, 0), (0.5, 0), (0.5, 1), (-0.5, 1)], 0.24, 2, closed=True)
        rings = np.stack([in_nose(gd, gup - gh * (0.5 - v), 0.0065 + 0.010 * d) for v, d in prof], 1)
        self.both("LampFront", oriented(grid(rings, close_j=True), in_nose(gd, gup - gh * 0.5, 0.0115)))
        self.both("LampFront", cap(rings[0], (-1, 0, 0)))
        # carrier under the guide
        rings = np.stack([in_nose(gd, gup - gh - 0.0018 - 0.0022 * np.minimum(1, gh / 0.0105) * v, 0.0045 + 0.050 * d * np.clip((1 - g) / 0.2, 0.1, 1)) for v, d in [(1, 0), (1, 1), (0, 1), (0, 0)]], 1)
        self.both("Chrome", oriented(grid(rings[:, [0, 0, 1, 1, 2, 2, 3, 3]], close_j=True), rings.mean(1)), 0.8)
        # three projector modules in a row
        for d0, w in ((34.6, 0.040), (39.7, 0.040), (44.9, 0.040)):
            zl, zu = LOW_Z(d0) + 0.0055, NOSE_Z(d0) - 0.0205
            hh = float(zu - zl)
            o = in_nose(np.array([d0]), np.array([0.5 * (zl + zu)]), np.array([0.018]))[0]
            R, o = frame3(o, np.array([np.cos(np.radians(d0)), np.sin(np.radians(d0)), 0.10]), radial(d0 - 12, -1.0) + [0, 0, 0.05])
            outer, inner = rect(w, hh, 0.0055, n(3, 2)), rect(w - 0.0045, hh - 0.0045, 0.0040, n(3, 2))
            self.both("Chrome", move(extrude(outer, 0.018, 0.0007, 1, holes=[inner]), o, R), 0.85)
            u, v = np.meshgrid(np.linspace(-1, 1, n(9, 5)), np.linspace(-1, 1, n(7, 5)), indexing="ij")
            dome = np.stack([u * (w - 0.004) / 2, v * (hh - 0.004) / 2, -0.007 + 0.0055 * (1 - u ** 2) * (1 - v ** 2)], -1)
            self.both("Mirror", move(facing(grid(dome), (0, 0, 1)), o, R), 0.28)
            self.both("LampFront", move(extrude(rect(w * 0.50, hh * 0.20, 0.0016, 2), 0.002), o + R @ np.array([0, -0.0010, 0.0016]), R))

    def tail_light(self):
        """A dark recess across the whole tail with ribs at the back, one bright bar and one hairline above it."""
        n = self.n
        edge = 61.4
        deg = np.linspace(-edge, edge, n(81, 33))
        a = np.abs(deg)
        gap = 0.0038
        up, low = TOP_Z(a) + gap, BOT_Z(a) - gap
        k = np.clip((edge - a) / 9.0, 0, 1) ** 0.7
        deep = 0.010 + 0.030 * k
        t = np.linspace(0, 1, 3)
        roof = np.stack([in_tail(deg, up, 0.0050 + (deep - 0.0050) * v) for v in t], 1)
        floor = np.stack([in_tail(deg, low, 0.0050 + (deep - 0.0050) * v) for v in t], 1)
        self.add("Trim", facing(grid(roof), (0, 0, -1)), np.tile([0.6, 0.35, 0.2], len(deg)))
        self.add("Trim", facing(grid(floor), (0, 0, 1)), np.tile([0.9, 0.65, 0.4], len(deg)))
        # ribbed back wall
        m = n(150, 50)
        g = np.repeat(np.linspace(-edge, edge, m), 2)
        ga = np.abs(g)
        kk = np.clip((edge - ga) / 9.0, 0, 1) ** 0.7
        dp = 0.010 + 0.030 * kk - np.where((np.arange(m) % 2)[np.repeat(np.arange(m), 2)] == 1, 0.0045, 0.0) * kk
        P = np.stack([in_tail(g, np.where(v, TOP_Z(ga) + gap, BOT_Z(ga) - gap), dp) for v in (0, 1)], 1)
        self.add("Trim", facing(grid(P), (0, 1, 0)), 0.5)
        # light bar on a slim carrier
        g = np.linspace(-edge + 1.2, edge - 1.2, n(65, 33))
        ga = np.abs(g)
        gu, gl = TOP_Z(ga), BOT_Z(ga)
        kk = np.clip((edge - ga) / 9.0, 0.12, 1)
        for share, high, front, steps in ((0.47, 0.0098, 0.0065, 2), (0.80, 0.0024, 0.0105, 1)):
            prof = rounded([(-0.5, 0), (0.5, 0), (0.5, 1), (-0.5, 1)], 0.34, steps, closed=True)
            mid = gl + (gu - gl) * share
            hh = np.minimum(high, 0.55 * (gu - gl) * (high / 0.0098) ** 0.5)
            rings = np.stack([in_tail(g, mid + hh * v, front + 0.009 * d * kk) for v, d in prof], 1)
            self.add("LampRear", oriented(grid(rings, close_j=True), in_tail(g, mid, front + 0.0045 * kk)))
            rings = np.stack([in_tail(g, mid + (hh + 0.0035 * kk) * v, front + 0.0055 + 0.026 * d * kk) for v, d in [(-0.5, 0), (0.5, 0), (0.5, 1), (-0.5, 1)]], 1)
            self.add("Plastic", oriented(grid(rings[:, [0, 0, 1, 1, 2, 2, 3, 3]], close_j=True), rings.mean(1)), 0.6)

    # ----------------------------------------------------------------- rear
    def plate(self):
        n = self.n
        half = self.L["plate"]
        ring = np.concatenate([half[half[:, 0] >= 0], (half[half[:, 0] >= 0] * [-1, 1, 1])[::-1]])
        ring = resample(np.concatenate([ring, ring[:1]]), n=n(90, 40))[:-1]
        c = np.array([0, 0, 0.545])
        big = ring + (ring - c) * [0.006, 0, 0.03]
        G = np.stack([big - [0, 0.012, 0], big - [0, 0.034, 0]])
        m = grid(G, close_j=True)
        m = m if np.sum((c - m[0])[:, [0, 2]] * m[1][:, [0, 2]]) > 0 else flip(m)
        self.add("Trim", m, np.repeat([0.8, 0.45], len(ring) + 1))
        X, Z = np.meshgrid(np.linspace(-0.31, 0.31, n(17, 9)), np.linspace(0.461, 0.626, 3), indexing="ij")
        P = on_rear(np.abs(X).ravel(), Z.ravel()).reshape(X.shape + (3,))
        P[..., 0] = X
        self.add("Trim", facing(grid(P - [0, 0.032, 0]), (0, 1, 0)), 0.55)
        y = on_rear(0.0, 0.545)[0, 1]
        R, o = frame3((0, y - 0.012, 0.543), (-1, 0, 0), (0, 1, 0.02))
        self.add("Trim", move(extrude(rect(0.520, 0.112, 0.008, 3), 0.004, 0.001, 1), o, R))
        rim = extrude(rect(0.520, 0.112, 0.008, 3), 0.001, holes=[rect(0.513, 0.105, 0.006, 3)])
        self.add("Metal", move(rim, o + R @ np.array([0, 0, 0.0008]), R))
        for p in letters("VANTA", 0.052, 0.17, 0.42):
            self.add("Chrome", move(extrude(p, 0.0016, 0.0004, 1), o + R @ np.array([0, 0, 0.0016]), R))

    def diffuser(self):
        """One body: the floor rises to the black panel, opens into a tunnel between the tail pipes, carries six fins and closes with a low wall beside each wheel."""
        n = self.n
        top, _, half = cuts.MOUTH
        low = cuts.VALANCE_LOW[0][1]
        s = np.linspace(0, 1, n(11, 7))
        rise = lambda z, p: FLOOR + (z - FLOOR) * s ** p
        ramp, flank, foot, wall = rise(top + 0.0085, 1.3), rise(low + 0.0080, 1.3), rise(low - 0.0010, 2.1), rise(low + 0.0050, 2.4)
        arc = np.radians(np.linspace(0, 90, n(4, 3)))

        def root(x, sgn, up, foot, r):
            """Rounded inner corner between the panel at height `up` and an upright flank at x that looks to the side sgn."""
            q = np.minimum(r, 0.45 * np.maximum(up - foot, 0))
            return [(x + sgn * (q - q * np.sin(a)), up - q + q * np.cos(a)) for a in arc]

        def tip(x, sgn, up, foot, r):
            """Rounded lower edge of that flank."""
            q = np.minimum(r, 0.30 * np.maximum(up - foot, 0))
            return [(x - sgn * (q - q * np.cos(a)), foot + q - q * np.sin(a)) for a in arc[:: len(arc) - 1]]

        def body(line, depth, p):
            """Loft from the floor to `depth` behind the skin of the tail; `p`: how late it comes out of the shade under the car."""
            X, Z = (np.stack([np.broadcast_to(q[k], s.shape) for q in line], 1) for k in (0, 1))
            y0, y1 = RISE, on_rear(X[-1], np.minimum(Z[-1], top))[:, 1] - depth
            G = np.stack([X, y0 + (y1 - y0) * s[:, None], Z], 2)
            m = grid(G)
            self.both("Carbon", m if m[1][:, 2].sum() < 0 else flip(m), np.outer(0.15 + 0.85 * s ** p, np.interp(X[-1], [out[-1] - 0.03, out[-1] - 0.001], [1.0, 0.35])).ravel())
            return G[-1]

        out = WALL[0] + WALL[1] * s ** 1.5
        line = [(x, ramp) for x in (0.0, 0.11, 0.22)] + root(half + 0.001, -1, ramp, flank, 0.012) + tip(half + 0.001, -1, ramp, flank, 0.0030)
        line += [(half + 0.004 + (out - half - 0.014) * k, flank) for k in (0.33, 0.67)] + root(out, -1, flank, wall, 0.010) + tip(out, -1, flank, wall, 0.0020) + [(out + 0.0045, wall + 0.0015), (out + 0.0045, flank + 0.030)]
        E = body(line, 0.0115, 5)
        # closes the slit between this body and the edge of the panel in front of it
        d = unit(np.gradient(E[:-2, [0, 2]], axis=0))
        self.both("Carbon", facing(grid(np.stack([E[:-2], E[:-2] + np.stack([-d[:, 1], 0 * d[:, 0] - 0.05, d[:, 0]], 1) * 0.022])), (0, 1, 0)), 0.1)
        for x in (0.054, 0.160, 0.265):
            t = 0.0022 + 0.0022 * s
            E = body(root(x - t, -1, ramp, foot, 0.012) + tip(x - t, -1, ramp, foot, 0.0016) + tip(x + t, 1, ramp, foot, 0.0016)[::-1] + root(x + t, 1, ramp, foot, 0.012)[::-1], 0.0060, 1.6)
            k = len(E) // 2
            self.both("Carbon", facing(grid(np.stack([E[:k], E[:k - 1:-1]], 1)), (0, 1, 0)))
        # tail pipes: a flush, rounded frame around a dark tube
        x0, z0, w0, h0, r0 = cuts.EXHAUST
        q = rect(w0, h0, r0, n(8, 4)) + [x0, z0]
        base = on_rear(q[:, 0], q[:, 1])
        c = np.array([x0, on_rear(x0, z0)[0, 1], z0])

        def at(d, depth):
            """The outline drawn in by d and moved `depth` into the car."""
            q = offset2d(base[:, [0, 2]], d)
            return np.stack([q[:, 0], np.interp(q[:, 0], *self._exhaust_y(c)) - depth + (q[:, 1] - c[2]) * self._exhaust_lean, q[:, 1]], 1)

        self._exhaust_lean = float((on_rear(c[0], c[2] + 0.03) - on_rear(c[0], c[2] - 0.03))[0, 1] / 0.06)
        path = np.stack([np.linspace(c[0] - 0.05, c[0] + 0.05, 9), np.full(9, c[1] - 0.012), np.full(9, c[2])], 1)
        rim = grid(np.stack([at(*q) for q in ((0.0030, 0.040), (0.0030, 0.0070), (0.0035, 0.0044), (0.0052, 0.0028), (0.0085, 0.0028), (0.0100, 0.0044), (0.0105, 0.0085))]), close_j=True)
        self.both("Chrome", facing(rim, (0, 1, 0)), np.repeat([0.05, 0.5, 0.9, 1, 1, 0.9, 0.6], len(base) + 1))
        inner = grid(np.stack([at(0.0105, 0.0085), at(0.0105, 0.045), at(0.0105, 0.120)]), close_j=True)
        inner = inner if np.sum((c - inner[0])[:, [0, 2]] * inner[1][:, [0, 2]]) > 0 else flip(inner)
        self.both("Metal", inner, np.repeat([0.30, 0.10, 0.02], len(base) + 1))
        self.both("Dark", cap(at(0.0105, 0.060), (0, 1, 0)), 0.1)
        self.both("Dark", facing(grid(np.stack([at(-0.012, 0.030), at(0.006, 0.030)]), close_j=True), (0, 1, 0)), 0.1)

    @staticmethod
    def _exhaust_y(c):
        xs = np.linspace(c[0] - 0.12, c[0] + 0.12, 25)
        return xs, on_rear(xs, np.full_like(xs, c[2]))[:, 1]

    def housings(self):
        """The closed floor and wheel houses that follow the arches and stand on it: whoever looks into the car from above never sees the road."""
        n = self.n
        down = lambda G: self.both("Plastic", facing(grid(np.stack(G, 1)), (0, 0, -1)), 0.12)
        flat = lambda P, k: P * [k, 1, 0] + [0, 0, FLOOR]

        def edge(P, out, low, f):
            """Outer edge of the floor: rests on the inner edge of the blade and, where the blade runs out, behind the edge of the paint."""
            Q = P - out * (0.0045 + 0.0875 * f)[:, None]
            Q[:, 2] = low + 0.0050 * (1 - f) - 0.0318 * f
            return Q

        d = np.concatenate([np.linspace(0, 62, n(12, 7), endpoint=False), np.linspace(62, 73.8, n(6, 4)), [74.4]])
        nose = edge(on_nose(d, FRONT_LOW(d) + 0.005), radial(d, -1.0), FRONT_LOW(d), taper(73.8 - d, 10.5))
        down([flat(nose, 0), flat(nose, 0.6), nose])
        y = np.array([nose[-1, 1] - 0.002, RISE + 0.002])
        down([np.stack([0 * y + x, y, 0 * y + FLOOR], 1) for x in (0.0, WALL[0])])
        y0, y1 = S.YF + S.ARCH_F + 0.016, S.YR - S.ARCH_R - 0.016
        k = 0.17 * np.linspace(0, 1, n(6, 4)) ** 1.5
        y = np.concatenate([[y0 - 0.008], y0 + k, np.linspace(y0 + 0.17, y1 - 0.17, n(6, 4))[1:-1], (y1 - k)[::-1], [y1 + 0.008]])
        sill = edge(on_side(y, cuts.SILL_LOW(y) + 0.005), np.tile([1.0, 0, 0], (len(y), 1)), cuts.SILL_LOW(y), taper(y - y0, 0.17) * taper(y1 - y, 0.17))
        down([np.stack([0 * y + 0.56, y, 0 * y + FLOOR], 1), sill])
        # behind the rear wheel: from the side wall of the diffuser to the edge of the black panel
        low = table(cuts.VALANCE_LOW)
        rise = lambda x, y, z, p: FLOOR + (z - FLOOR) * np.clip((y - RISE) / (on_rear(x, z)[0, 1] - 0.0115 - RISE), 0, 1) ** p
        x1, z1 = sum(WALL), float(low(0.0))
        s = lambda y: np.clip((y - RISE) / (on_rear(x1, z1)[0, 1] - 0.0115 - RISE), 0, 1)
        d = np.linspace(84, 36, 200)
        Q = on_tail(d, low(d) + 0.0060) - radial(d, 1.0) * 0.0078
        Q = Q[(Q[:, 1] > S.YR + S.ARCH_R + 0.010) & (Q[:, 0] > WALL[0] + WALL[1] * s(Q[:, 1]) ** 1.5 + 0.002)]
        Q = resample(Q, n=n(14, 8))
        W = np.stack([WALL[0] + WALL[1] * s(Q[:, 1]) ** 1.5 + 0.0025, Q[:, 1], FLOOR + (z1 + 0.0050 - FLOOR) * s(Q[:, 1]) ** 2.4 + 0.010], 1)
        down([W, Q])
        # wheel houses: (x, height) of the floor in front of and behind each of them, from its inner edge to the paint
        a, b, c = ((0.6 * nose[-1, 0], FLOOR), nose[-1, [0, 2]]), ((0.56, FLOOR), sill[0, [0, 2]]), ((0.56, FLOOR), sill[-1, [0, 2]])
        for name, yc, ends, w, feet in (("arch_f", S.YF, (0.166, 0.152), 0.56, (a, b)), ("arch_r", S.YR, (0.160, 0.200), 0.52, (c, (W[0, [0, 2]], Q[0, [0, 2]])))):
            P = self.L[name]
            P = P[P[:, 2] > np.where(P[:, 1] < yc, *ends)]
            P = resample(P, n=n(48, 24))
            d = unit(np.gradient(P[:, 1:], axis=0))
            o = np.stack([d[:, 1], -d[:, 0]], 1)
            o *= np.sign(np.sum(o * (P[:, 1:] - [yc, 0.36])))
            rows = []
            for x, k in ((None, 0.0040), (0.80, 0.0120), (w, 0.0160)):
                q = P[:, 1:] + o * k
                rows.append(np.stack([P[:, 0] - 0.0125 if x is None else np.full(len(P), x), q[:, 0], q[:, 1]], 1))
            G = np.stack(rows)
            foot = [G[:, i].copy() for i in (0, -1)]
            for E, (i, j) in zip(foot, feet):
                E[:, 2] = np.minimum(E[:, 2] - 0.0010, np.interp(E[:, 0], [i[0], j[0]], [i[1], j[1]]) - 0.0010)
            G = np.concatenate([foot[0][:, None], G, foot[1][:, None]], 1)
            m = grid(G)
            m = m if np.sum((np.array([yc, 0.36]) - m[0][:, 1:]) * m[1][:, 1:]) > 0 else flip(m)
            self.both("Plastic", m, np.repeat([0.35, 0.14, 0.04], G.shape[1]))
            # inner wall, down to the floor; at the back it follows the rising one
            back = np.linspace(G[2, -1, 1], min(G[2, -1, 1], RISE), 4)
            ground = [rise(w, v, float(low(0.0)) + 0.0080, 1.3) - 0.0010 for v in back] + [FLOOR - 0.0010]
            ring = np.concatenate([rows[2], np.stack([np.full(5, w), np.append(back, G[2, 0, 1]), ground], 1)])
            self.both("Dark", cap(ring, (1, 0, 0)), 0.05)

    # ------------------------------------------------------------ side, glass
    def trim(self):
        """Seals and slim gloss black frames around the glass."""
        L, n, b = self.L, self.n, self.b
        hull, sec = self.skin.hull, self.skin.section
        st = n(0.035, 0.09)
        q = hull.inv(L["belt"])
        w = hull.inv(L["window_top"])
        c0, c1 = crossing(q, w), crossing(q, w, "last")
        ribbon(b, "Body", "Trim", cut(L["belt"], c0[0], c1[0]), 0.0110, 0.0030, step=st, bulge=0.0042, shift=0.0045)
        ribbon(b, "Body", "Trim", cut(L["window_top"], c0[1], c1[1]), 0.0100, 0.0040, step=st, bulge=0.0016, shift=-0.0045, turn=n(9, 18))
        # B-pillar behind the gap between the panes, up to the frame above them
        P = cuts.pillar_b(0.0)
        c = crossing(sec.inv(P), sec.inv(L["window_top"]))[0]
        P = P[(P[:, 2] > 0.925) & (P[:, 2] < P[int(c), 2] + 0.012)]
        ribbon(b, "Body", "Trim", P, 0.040, 0.0065, step=0.06, ao=0.8)
        ribbon(b, "Body", "Rubber", P, 0.0050, 0.0052, step=0.06, bulge=0.0012)
        # screens: rubber seal and the black printed border under the glass
        edges = [("cowl", None, "rail", 1), ("header", None, "rail", -1), ("rear_top", None, "rail", 1), ("rear_low", None, "rail", -1)]
        for name, a, z, side in edges:
            P = self.between(name, a, z, sec)
            ribbon(b, "Body", "Dark", P, 0.012, 0.0050, step=st, ao=0.5)
            ribbon(b, "Body", "Dark", P, 0.052 if name != "cowl" else 0.075, 0.0062, step=st, shift=side * 0.024)
        self.web(self.between("cowl", None, "rail", sec), 0.008, 0.0050, 0.0185)                    # between the glass and the scuttle, which lies lower
        self.patch(0.7285, -0.5540, 0.8845, 0.050, 0.0175)                                          # where bonnet, wing and door meet
        self.patch(0.4700, 1.8000, 0.9650, 0.060, 0.0160)                                           # corner of rear window and boot lid
        self.stop("door_back", "belt", "skirt", 0.003, 0.016, 0.0030, 0.0150)         # where the shut lines end below the windows
        self.stop("rail", "rear_low", "band_top", 0.012, 0.018, 0.0045, 0.0150)
        for a, z in (("cowl", "header"), ("rear_top", "rear_low")):
            ribbon(b, "Body", "Dark", self.between("rail", a, z, sec), 0.012, 0.0050, step=st, ao=0.5)
            ribbon(b, "Body", "Dark", self.skin.piece("rail", a, z, sec, 0.035), 0.034, 0.0062, step=st, shift=0.015)       # also closes the round corners

    def mirror(self):
        """Door mirror: a small, taut shell in two tones on a slender arm."""
        n = self.n
        c = np.array([1.002, -0.428, 0.982])
        m, nv = n(66, 28), n(15, 8)
        out = rounded([(-0.094, -0.036), (0.066, -0.034), (0.102, 0.012), (0.082, 0.045), (-0.086, 0.057)], [0.020, 0.040, 0.030, 0.024, 0.022], 8, closed=True)
        out = denser(out, m, 0.045)
        k0 = np.argmin(np.linalg.norm(out - [-0.092, -0.010], axis=1))          # where the two tones meet, inside
        out = np.roll(out, -k0, 0)
        k1 = int(np.argmin(np.linalg.norm(out - [0.100, 0.004], axis=1)))        # and outside
        lean = lambda x: 0.022 * (x / 0.1) + 0.05 * (x / 0.1) ** 2 * 0.1
        apex = np.array([-0.012, 0.010])
        v = np.sin(np.linspace(0, np.pi / 2, nv))
        rings = []
        ang = np.arctan2((out[:, 1] - 0.010) / 0.050, (out[:, 0] - 0.004) / 0.098)
        soft_ = np.stack([0.004 + 0.098 * np.cos(ang), 0.010 + 0.050 * np.sin(ang)], 1)      # the outline calms down towards the front
        for q in v:
            k = np.sqrt(max(1 - q ** 2.5, 0.0))
            e = ease(0.0, 0.95, q)
            xz = apex + (out * (1 - e) + soft_ * e - apex) * k
            rings.append(np.stack([xz[:, 0], -0.100 * q + lean(xz[:, 0]), xz[:, 1]], 1))
        G = np.stack(rings, 1)
        shell = oriented(grid(G, close_i=True), np.array([[apex[0], -0.03, apex[1]]]))
        row = shell[2] // nv
        lower = (row.min(1) < k1) & (row.max(1) <= k1)
        if out[: k1].mean(0)[1] > 0:
            lower = ~lower
        P, N, T = move(shell, c)
        self.both("Paint", (P, N, T[~lower]))
        self.both("Trim", (P, N, T[lower]))
        # frame and glass
        ctr = out.mean(0)
        frame = []
        for k, dy in ((1.0, 0.0), (0.988, 0.0035), (0.955, 0.0042), (0.930, 0.0020), (0.925, -0.0060)):
            xz = ctr + (out - ctr) * k
            frame.append(np.stack([xz[:, 0], dy + lean(xz[:, 0]), xz[:, 1]], 1))
        self.both("Trim", move(facing(grid(np.stack(frame), close_j=True), (0, 1, 0)), c))
        self.both("Mirror", move(cap(frame[-1], (0.10, 1, 0)), c))
        # arm: from the shoulder of the door into the foot of the shell
        foot = on_top(0.846, -0.420)[0]
        path = rounded([foot + [-0.020, 0, -0.010], foot + [0.036, -0.002, 0.012], c + [-0.066, 0.0, -0.030], c + [-0.030, -0.006, -0.012]], [0, 0.05, 0.05, 0], n(5, 3))
        prof = rounded([(-0.036, 0.0), (-0.014, -0.0052), (0.022, -0.0040), (0.030, 0.0), (0.022, 0.0040), (-0.014, 0.0052)], 0.004, 2, closed=True)
        fw = np.linspace(0, 1, len(path))
        self.both("Trim", sweep(prof, path, up=np.tile([-0.35, 0, 1.0], (len(path), 1)), scale=np.stack([1.0 - 0.15 * fw, 1.0 + 0.1 * fw], 1)), 0.9)

    def wipers(self):
        """Two arms that rest on the scuttle, half hidden behind the bonnet."""
        n = self.n
        for x0, x1, dy in ((0.60, 0.02, 0.0), (-0.02, -0.60, 0.0)):
            xs = np.linspace(x0, x1, n(16, 8))
            y = cuts.COWL(xs) + np.linspace(-0.004, 0.030, len(xs)) + dy
            P = on_top(np.abs(xs), y)
            P[:, 0] = xs
            N = S.gradient(np.abs(P) * [1, 0, 0] + P * [0, 1, 1])[0]
            N[:, 0] *= np.where(xs < 0, -1, 1)
            blade = P + N * 0.010
            self.add("Rubber", sweep([(-0.004, 0.004), (0.004, 0.004), (0.0012, -0.004), (-0.0012, -0.004)], blade, up=N), 0.9)
            pivot = on_top(abs(x0 - 0.05), cuts.COWL(x0 - 0.05) - 0.055)[0] * [np.sign(x0) if x0 else -1, 1, 1] + [0, 0, 0.002]
            mid = blade[int(len(blade) * 0.55)] + N[0] * 0.007
            arm = rounded([pivot, pivot + (mid - pivot) * 0.25 + [0, 0, 0.012], mid], [0, 0.05, 0], 4)
            self.add("Plastic", sweep([(-0.0055, -0.002), (-0.004, 0.003), (0.004, 0.003), (0.0055, -0.002)], arm, scale=np.linspace(1.25, 0.6, len(arm))))
            self.add("Plastic", move(lathe([(0.016, 0.0), (0.016, 0.009), (0.014, 0.011), (0.0, 0.012)], n(14, 8)), pivot - [0, 0, 0.006], rot((0, 1, 0), -90)))

    def emblem(self):
        """Own sign: two thin wings that form a V."""
        wing = np.array([(0.0015, -0.0165), (0.0110, -0.0165), (0.0480, 0.0135), (0.0330, 0.0135), (0.0015, -0.0105)])
        P, N, T = extrude(wing, 0.0050, 0.0009, 1)
        Q = on_front(P[:, 0], 0.513 + P[:, 1])          # follows the skin
        M = S.gradient(Q)[0]
        U = unit(np.array([1.0, 0, 0]) - M * M[:, :1])
        self.both("Chrome", (Q + M * (P[:, 2:] + 0.0030), unit(U * N[:, :1] + np.cross(M, U) * N[:, 1:2] + M * N[:, 2:]), T))

    def all(self):
        for f in (self.intake, self.slots, self.splitter, self.lamps, self.tail_light, self.plate, self.diffuser, self.housings, self.trim, self.mirror, self.wipers, self.emblem):
            f()
