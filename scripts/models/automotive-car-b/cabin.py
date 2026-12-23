"""The cabin behind the tinted glass: lining, dashboard, wheel, seats, console, doors."""
import numpy as np

import cuts
import surface as S
from curves import Curve, ease
from mesh import SYM, Detail, Edge, on_side, on_top, panel
from solids import box, cap, circle, ellipsoid, extrude, flip, frame3, grid, join, lathe, mirrored, move, oriented, rect, rot, rounded, sharp, sweep, tube, unit

DRIVER = 0.365
LINING = Detail("lining", 0.20, 22, 45, 0.0030, 3.0, 0.02)        # dark cloth behind tinted glass


def facing(m, d):
    return m if np.sum(m[1] @ np.asarray(d, float)) >= 0 else flip(m)


class Cabin:
    def __init__(self, bin_, skin):
        self.b, self.skin, self.L, self.D = bin_, skin, skin.L, skin.detail

    def n(self, high, low):
        return self.D.pick(high, low)

    def add(self, mat, m, ao=1.0):
        self.b.add("Body", mat, *m, ao)

    def both(self, mat, m, ao=1.0):
        self.b.both("Body", mat, *m, ao)

    def lining(self):
        """Roof lining and pillars: the inside of the skin, 30 mm further in."""
        L, sec = self.L, self.skin.section
        cut_ = Edge(0.003, 0.0010, -0.024, "Interior", 1)
        plain = Edge(0.0, 0.0010, 0.0, None, 1)
        mid = self.skin.middle
        panel(self.b, "Body", "Interior", sec, [(L["header"], cut_, 0.04), (L["rail"], plain, 0.04), (L["rear_top"], cut_, 0), (mid(0.0, 0.76, "top"), SYM)], LINING, offset=0.030, inner=True, name="lining", ao=0.8)
        at = lambda a, b: sec.point(np.broadcast_to(a, np.broadcast(a, b).shape).astype(float).ravel(), np.broadcast_to(b, np.broadcast(a, b).shape).astype(float).ravel())[0]
        low = at(np.linspace(-0.60, 1.80, 160), 2.75)
        front, back = at(-0.52, np.linspace(2.4, 4.8, 60)), at(1.74, np.linspace(2.4, 4.9, 60))
        panel(self.b, "Body", "Interior", sec, [(L["rail"], cut_, 0.01), (back, plain, 0.01), (low, plain, 0.01), (front, plain, 0.01)], LINING, offset=0.030, inner=True, name="pillars", ao=0.8,
              holes=[([(L["belt"], cut_, 0.004, "last"), (L["window_top"], cut_, 0.004)], False)])

    def dashboard(self):
        n = self.n
        x = np.linspace(-0.785, 0.785, n(33, 15))
        wind = lambda x: 0.27 * x * x
        hood = np.exp(-((x - DRIVER) / 0.17) ** 4)
        # section from the windscreen over the top to the knees
        sec = [(-0.555, 0.872), (-0.45, 0.878), (-0.33, 0.868), (-0.262, 0.852), (-0.240, 0.838), (-0.240, 0.838), (-0.252, 0.806), (-0.252, 0.806), (-0.262, 0.766), (-0.262, 0.766), (-0.290, 0.715), (-0.345, 0.640), (-0.42, 0.45), (-0.60, 0.160)]
        G = []
        for i, (y, z) in enumerate(sec):
            f = np.interp(i, [0, 2, 4, 6, 8], [0, 0.5, 1, 0.4, 0])
            G.append(np.stack([x, y + wind(x) + 0.030 * hood * f, z + 0.034 * hood * np.interp(i, [0, 1, 3, 5, 6], [0, 0.4, 1, 0.9, 0])], 1))
        G = np.stack(G)
        roof = on_top(np.abs(G[:3, :, 0]).ravel(), G[:3, :, 1].ravel())[:, 2].reshape(3, -1)
        G[:3, :, 2] = np.minimum(G[:3, :, 2], roof - 0.040)          # below the scuttle, also at the outer ends
        ao = np.repeat(np.interp(range(len(sec)), [0, 3, 8, 13], [0.7, 1.0, 0.7, 0.15]), len(x))
        cols = len(x)
        m = facing(grid(G), (0, 0.5, 1))
        band = np.arange(len(sec) * cols).reshape(len(sec), cols)
        rows = m[2] // cols
        lo, hi = rows.min(1), rows.max(1)
        accent = (lo == 7) & (hi == 8) | (lo == 6) & (hi == 7) & False
        self.add("Interior", (m[0], m[1], m[2][~accent]), ao)
        self.add("InteriorAccent", (m[0], m[1], m[2][accent]), 0.9)
        # thin metal line above the leather band
        P = np.stack([x, -0.250 + wind(x), np.full_like(x, 0.8065)], 1)
        self.add("Metal", sweep(rect(0.006, 0.0045), P), 0.9)
        # instruments and centre screen
        R, o = frame3((DRIVER, -0.262 + wind(DRIVER), 0.853), (-1, 0, 0), (0, 1, 0.22))
        self.add("Trim", move(extrude(rect(0.285, 0.082, 0.012, 2), 0.010, 0.001, 1), o + [0, 0.030, 0], R))
        R, o = frame3((0.0, -0.232, 0.775), (-1, 0, 0), (0, 1, 0.35))
        self.add("Trim", move(extrude(rect(0.235, 0.135, 0.010, 2), 0.012, 0.0015, 1, back=True), o, R))

    def steering(self):
        n = self.n
        c = np.array([DRIVER, -0.075, 0.795])
        R, o = frame3(c, (-1, 0, 0), (0, 1, 0.42))
        t = np.linspace(0, 2 * np.pi, n(48, 24), endpoint=False)
        r = 0.180 * (1 - 0.10 * np.exp(-((np.degrees(np.arctan2(np.cos(t), -np.sin(t)))) / 34.0) ** 4))
        ring = np.stack([r * np.cos(t), r * np.sin(t), 0 * t], 1)
        self.add("Interior", move(sweep(circle(0.0150, n(10, 6)) * [0.95, 1.12], ring, closed_path=True), o, R))
        hub = extrude(rounded([(-0.062, 0.030), (-0.050, -0.040), (0.0, -0.058), (0.050, -0.040), (0.062, 0.030), (0.0, 0.040)], 0.016, 3, closed=True), 0.040, 0.010, n(3, 1))
        self.add("Interior", move(hub, o + R @ np.array([0, 0, 0.004]), R))
        for a0, w in ((-8, 0.026), (188, 0.026), (-90, 0.034)):
            a = np.radians(a0)
            d = np.array([np.cos(a), np.sin(a), 0])
            P = np.stack([d * 0.045, d * 0.110 + [0, 0, 0.002], d * 0.168])
            self.add("Metal", move(sweep(rounded([(-w / 2, -0.004), (w / 2, -0.004), (w / 2, 0.004), (-w / 2, 0.004)], 0.002, 1, closed=True), P, up=(0, 0, 1)), o, R))
        self.add("Interior", tube(np.array([o - R @ np.array([0, 0, 0.02]), o - R @ np.array([0, 0, 0.26])]), 0.036, n(12, 7)), 0.5)

    @staticmethod
    def cushion(rows, m, power=3.4):
        """Upholstered body: superelliptic sections (centre, half width, half depth, forward direction) from bottom to top. Returns the surface and the angle around each point."""
        t = 2 * np.pi * (np.arange(m) + 0.5) / m
        soft_ = lambda v: np.sign(v) * np.abs(v) ** (2 / power)
        G = []
        for c, w, d, f, bolster in rows:
            u, k = soft_(np.cos(t)), soft_(np.sin(t))
            G.append(c + np.outer(u * w, [1, 0, 0]) + np.outer(k * d + bolster * ease(0.35, 0.95, np.abs(u)) * (np.sin(t) > 0), f))
        G = np.array(G)
        return oriented(grid(G, close_j=True), np.array([r[0] for r in rows])), t

    def seat(self):
        n = self.n
        smooth = lambda pts, v: Curve(pts, 2e-5, -0.4, 1.4, 36)(v)
        arc = np.sin(np.linspace(0, np.pi / 2, n(7, 4)))
        # backrest: up to the shoulders, there it closes in a soft edge
        high, edge = 0.560, 0.062
        s = np.concatenate([np.linspace(0, high - edge, n(10, 6), endpoint=False), high - edge + edge * arc])
        v, q = s / high, np.concatenate([np.zeros(n(10, 6)), arc])
        k = np.sqrt(np.clip(1 - q * q, 0, 1))
        lean = lambda s: np.radians(np.interp(s, [0, 0.45, 0.80], [21.0, 24.0, 15.0]))
        fine_ = np.linspace(0, 0.85, 200)
        along = np.stack([0 * fine_ + DRIVER, 0.450 + np.concatenate([[0], np.cumsum(np.sin(lean(fine_[1:])) * np.diff(fine_))]), 0.340 + np.concatenate([[0], np.cumsum(np.cos(lean(fine_[1:])) * np.diff(fine_))])], 1)
        at = lambda s: np.array([np.interp(s, fine_, along[:, j]) for j in range(3)])
        ahead = lambda s: np.array([0, -np.cos(lean(s)), np.sin(lean(s))])
        w = smooth([(0, 0.215), (0.2, 0.243), (0.5, 0.256), (0.8, 0.238), (1.0, 0.222)], v) - 0.075 * (1 - k)
        d = smooth([(0, 0.058), (0.3, 0.052), (0.7, 0.041), (1.0, 0.038)], v) * np.maximum(k, 0.02)
        bol = smooth([(0, 0.030), (0.2, 0.052), (0.5, 0.056), (0.8, 0.026), (1.0, 0.010)], v) * k
        m = n(30, 18)
        (P, N, T), t = self.cushion([(at(a), wi, di, ahead(a), b) for a, wi, di, b in zip(s, w, d, bol)], m)
        ao = np.interp(P[:, 2], [0.35, 0.60, 0.80], [0.30, 0.75, 1.0])
        front = np.flatnonzero((np.sin(t) > 0) & (np.abs(np.cos(t)) ** (2 / 3.4) < 0.62))
        mid = (T % (m + 1) >= front.min()).all(1) & (T % (m + 1) <= front.max()).all(1) & ((T // (m + 1)).max(1) < n(9, 5))
        self.both("Interior", (P, N, T[~mid]), ao)
        self.both("InteriorAccent", (P, N, T[mid]), ao)
        # head restraint on two posts
        q = np.sin(np.linspace(-np.pi / 2, np.pi / 2, n(23, 9)))
        k = np.sqrt(np.clip(1 - np.abs(q) ** 2.6, 0.0004, 1))
        s0 = 0.678
        rows = [(at(s0 + 0.080 * a) + ahead(s0) * 0.012, 0.128 - 0.034 * (1 - b), 0.043 * b, ahead(s0 + 0.080 * a), 0.0) for a, b in zip(q, k)]
        self.both("Interior", self.cushion(rows, n(28, 16), 3.0)[0], 1.0)
        for dx in (-0.055, 0.055):
            self.both("Metal", tube(np.array([at(0.530) + [dx, 0, 0], at(0.640) + [dx, 0, 0]]), 0.0065, n(8, 5), caps=False), 0.8)
        nu = n(17, 9)
        u = np.linspace(-1, 1, nu)
        cols = 2 * nu + 1
        # cushion
        nv = n(9, 5)
        v = np.linspace(0, 1, nv)
        F, B = [], []
        for q in v:
            y = 0.50 - 0.56 * q
            z = 0.300 + 0.075 * q - 0.05 * np.clip((q - 0.86) / 0.14, 0, 1) ** 2
            ww = np.interp(q, [0, 0.3, 1], [0.215, 0.255, 0.245])
            h = 0.075 + 0.050 * np.clip((np.abs(u) - 0.45) / 0.45, 0, 1) ** 1.6 * np.interp(q, [0, 0.4, 1], [0.6, 1, 0.55]) - 0.008 * (1 - u * u)
            h = h * np.where(np.abs(u) > 0.99, 0.55, 1)
            F.append(np.stack([DRIVER + u * ww, np.full(nu, y), z + h], 1))
            B.append(np.stack([DRIVER + u * ww * 0.97, np.full(nu, y), np.full(nu, z - 0.09)], 1))
        ring = np.concatenate([np.stack(F), np.stack(B)[:, ::-1]], 1)
        m = oriented(grid(ring, close_j=True), np.stack([np.full(nv, DRIVER), 0.50 - 0.56 * v, 0.33 + 0.075 * v], 1))
        c = m[2] % cols
        mid = (c.min(1) >= int(nu * 0.27)) & (c.max(1) <= nu - 1 - int(nu * 0.27))
        self.both("Interior", (m[0], m[1], m[2][~mid]), 0.45)
        self.both("InteriorAccent", (m[0], m[1], m[2][mid]), 0.5)
        self.both("Interior", cap(ring[-1], (0, -1, 0)), 0.4)

    def console(self):
        n = self.n
        top = rounded([(-0.27, 0.690), (-0.12, 0.585), (0.10, 0.548), (0.42, 0.560), (0.70, 0.560)], [0, 0.10, 0.10, 0.05, 0], n(4, 2))
        x = np.array([-0.128, -0.120, -0.105, 0.105, 0.120, 0.128])
        G = np.stack([np.stack([x, np.full(6, y), z + np.array([-0.30, -0.012, 0, 0, -0.012, -0.30])], 1) for y, z in top])
        self.add("Interior", facing(grid(G), (0, 0, 1)), np.tile([0.15, 0.6, 0.7, 0.7, 0.6, 0.15], len(top)))
        self.add("Trim", move(box((0.130, 0.215, 0.006), 0.002, 1), (0, -0.015, 0.571), rot((1, 0, 0), -9.5)), 0.8)
        self.add("InteriorAccent", move(box((0.150, 0.270, 0.050), 0.018, n(3, 1)), (0, 0.31, 0.575)), 0.7)
        self.add("Metal", move(lathe([(0.030, 0.0), (0.030, 0.020), (0.026, 0.0245), (0.0, 0.0245)], n(20, 10)), (0, 0.075, 0.553), rot((0, 1, 0), -90)), 0.9)

    def doors(self):
        n = self.n
        y = np.linspace(-0.60, 0.99, n(17, 9))
        z = np.array([0.16, 0.46, 0.555, 0.555, 0.600, 0.600, 0.700, 0.800, 0.862, 0.892])
        d = np.array([0.100, 0.100, 0.105, 0.150, 0.150, 0.112, 0.100, 0.092, 0.078, 0.050])
        rows = []
        for zz, dd in zip(z, d):
            P = on_side(y, np.full_like(y, zz))
            rows.append(P - [dd, 0, 0])
        G = np.stack(rows)
        G[:, :, 0] = np.minimum(G[:, :, 0], 0.80)
        belt = self.L["belt"]
        G[-1] = np.stack([np.interp(y, belt[:, 1], belt[:, 0]) - 0.054, y, np.interp(y, belt[:, 1], belt[:, 2]) - 0.0145], 1)       # ends under the sill of the window
        doubled = [0, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9]
        G = G[doubled]
        m = facing(grid(G), (-1, 0, 0))
        cols = len(y)
        r = m[2] // cols
        accent = (r.min(1) >= 9) & (r.max(1) <= 11)
        ao = np.repeat(np.interp(z[doubled], [0.2, 0.55, 0.75, 0.9], [0.15, 0.4, 0.7, 0.9]), cols)
        self.both("Interior", (m[0], m[1], m[2][~accent]), ao)
        self.both("InteriorAccent", (m[0], m[1], m[2][accent]), ao)
        # top of the door between lining and glass
        P = belt[(belt[:, 1] > -0.60) & (belt[:, 1] < 1.00)][:: max(1, n(8, 16))]
        g = np.stack([P - [0.012, 0, 0.012], np.stack([P[:, 0] - 0.058, P[:, 1], P[:, 2] - 0.016], 1)], 1)
        self.both("Interior", facing(grid(g), (0, 0, 1)), 0.85)
        hy = np.linspace(-0.10, 0.06, 6)
        P = on_side(hy, np.full(6, 0.735)) - [0.112, 0, 0]
        self.both("Metal", sweep(rounded([(-0.004, -0.007), (0.004, -0.007), (0.004, 0.007), (-0.004, 0.007)], 0.003, 1, closed=True), P), 0.9)

    def rear(self):
        """Wall behind the seats and the covered luggage shelf below the rear window."""
        n = self.n
        x = np.linspace(-0.70, 0.70, n(15, 9))
        side = lambda y, b, d: (lambda P, N: P - N * d)(*self.skin.section.point(np.asarray(y, float), np.full(len(y), b)))        # inside of the rear pillars
        ys = np.linspace(0.90, 1.80, n(10, 6))
        wide = lambda y: float(np.interp(y, ys, side(ys, 2.75, 0.030)[:, 0]))
        rows = [(0.86, 0.165, 0.80), (0.90, 0.62, 0.80), (0.955, 0.855, 0.80), (0.985, 0.872, wide(0.985)), (0.985, 0.872, wide(0.985)), (1.25, 0.876, wide(1.25)), (1.50, 0.872, wide(1.50)), (1.72, 0.885, wide(1.72)), (1.80, 0.95, 0.70)]
        G = [np.stack([x / 0.70 * w, np.full_like(x, y), np.full_like(x, z)], 1) for y, z, w in rows]
        G[-1] = on_top(np.abs(x), cuts.REAR_LOW(np.abs(x)) + 0.004) * [0, 1, 1] + np.stack([x, 0 * x, 0 * x - 0.020], 1)      # meets the lower edge of the rear window
        self.add("Interior", facing(grid(np.stack(G)), (0, -0.5, 1)), np.repeat([0.1, 0.35, 0.7, 0.8, 0.8, 0.75, 0.65, 0.5, 0.4], len(x)))
        P = side(ys, 2.75, 0.030)
        self.both("Interior", facing(grid(np.stack([np.stack([P[:, 0], ys, 0 * ys + 0.862], 1), P - [0.002, 0, 0.004], side(ys, 2.95, 0.022)], 1)), (-1, 0, 0)), 0.6)
        for xc in (-0.36, 0.36):
            self.add("InteriorAccent", move(box((0.34, 0.030, 0.13), 0.012, 1), (xc, 0.918, 0.775), rot((1, 0, 0), -13)), 0.75)
        # floor and the side walls under the shelf
        P = np.array([(-0.80, -0.60, 0.165), (0.80, -0.60, 0.165), (0.80, 0.90, 0.165), (-0.80, 0.90, 0.165)])
        self.add("Interior", (P, np.tile([0, 0, 1.0], (4, 1)), np.array([[0, 1, 2], [0, 2, 3]])), 0.12)

    def mirror(self):
        """Inside mirror: a slim dark shell on a short foot that sits on the windscreen."""
        n = self.n
        c = np.array([0, -0.115, 1.108])
        ring = rect(0.222, 0.056, 0.022, n(5, 2))
        rows = [np.stack([ring[:, 0] * k, np.full(len(ring), y), ring[:, 1] * k + 0.10 * y], 1) for y, k in ((0.0170, 0.965), (0.0185, 0.985), (0.0160, 1.0), (0.0, 1.0), (-0.0080, 0.965), (-0.0140, 0.86), (-0.0175, 0.60), (-0.0185, 0.0))]
        self.add("Plastic", move(oriented(grid(np.array(rows), close_j=True), np.array([[0, 0, 0.0]])), c), 0.9)
        self.add("Trim", move(cap(rows[0], (0, 1, 0.1)), c), 0.35)        # shows the dark cabin, not the studio
        y = -0.165
        top = on_top(0.0, y)[0] - [0, 0, 0.010]
        self.add("Plastic", tube(np.array([c + [0, -0.010, 0.006], c + [0, -0.030, 0.018], top]), 0.0075, n(10, 6)), 0.9)

    def all(self):
        for f in (self.lining, self.dashboard, self.steering, self.seat, self.console, self.doors, self.rear, self.mirror):
            f()
