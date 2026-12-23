"""
Wheels, tyres, brakes. Local axes: x along the axle towards the outside of the
car, x = 0 at the outer face of the tyre.
"""
import numpy as np

from solids import cap, circle, extrude, flip, grid, join, lathe, letters, move, oriented, rect, rot, rounded, sharp, tube, unit

RIM = 0.2665          # bead seat of a 21 inch rim
SPOKES = 10           # twin spokes
ALONG_X = np.array([[0, 0, 1.0], [1, 0, 0], [0, 1, 0]])   # (u, v, out) -> (x = out, y = u, z = v)


class Wheel:
    def __init__(self, radius, width, dish, disc, detail):
        self.R, self.W, self.dish, self.disc, self.D = radius, width, dish, disc, detail
        self.x = -0.073 - dish      # outer face of the brake disc, clear of the spokes
        self.parts = {}

    def n(self, high, low):
        return self.D.pick(high, low)

    def add(self, mat, m, ao=1.0):
        P, N, T = m
        self.parts.setdefault(mat, []).append((P, N, T, np.broadcast_to(np.asarray(ao, float), (len(P),)).copy()))

    # ---------------------------------------------------------------- spokes
    def face(self, r):
        """Position of the spoke face along the axle: deep in the middle, rising towards the rim."""
        t = np.clip((r - 0.050) / (0.262 - 0.050), 0, 1.05)
        return -0.0130 - self.dish * (1 - t ** 1.55)

    def spokes(self):
        n = self.n
        step = 2 * np.pi / SPOKES
        rr = np.linspace(0.2555, 0.0930, n(8, 5))
        wide = lambda r: np.interp(r, [0.09, 0.14, 0.262], [0.0150, 0.0125, 0.0112])
        lean = lambda r: np.radians(9.0) * np.clip((r - 0.098) / (0.262 - 0.098), 0, 1) ** 0.86
        outer = lambda r: r * np.sin(lean(r)) + wide(r) / 2 + np.interp(r, [0.09, 0.13], [0.0045, 0.0])
        inner = lambda r: r * np.sin(lean(r)) - wide(r) / 2
        turn = lambda p, a: np.stack([p[:, 0] * np.cos(a) - p[:, 1] * np.sin(a), p[:, 0] * np.sin(a) + p[:, 1] * np.cos(a)], 1)
        holes = []
        right = np.stack([rr, outer(rr)], 1)
        left = turn(np.stack([rr, -outer(rr)], 1), step)[::-1]
        arc = lambda p, q, k: np.stack([0.2555 * np.cos(np.linspace(np.arctan2(p[1], p[0]), np.arctan2(q[1], q[0]), k)), 0.2555 * np.sin(np.linspace(np.arctan2(p[1], p[0]), np.arctan2(q[1], q[0]), k))], 1)[1:-1]
        big = np.concatenate([right, left, arc(left[-1], right[0], n(6, 4))])
        rs = np.zeros(len(big))
        k = len(right)
        rs[[0, k - 1, k, 2 * k - 1]] = [0.0050, 0.0075, 0.0075, 0.0050]
        big = rounded(big, rs, n(3, 2), closed=True)
        r2 = np.linspace(0.2555, 0.1560, n(6, 4))
        a, b = np.stack([r2, inner(r2)], 1), np.stack([r2, -inner(r2)], 1)[::-1]
        small = np.concatenate([a[::1], b, arc(b[-1], a[0], n(4, 3))])
        rs = np.zeros(len(small))
        k = len(a)
        rs[[0, k - 1, k, 2 * k - 1]] = [0.0045, 0.0018, 0.0018, 0.0045]
        small = rounded(small, rs, n(3, 2), closed=True)
        for i in range(SPOKES):
            holes += [turn(big, i * step), turn(small, i * step)]
        P, N, T = extrude(circle(0.2650, n(80, 40)), 0.030, 0.0022, n(2, 1), holes=holes, angle=35)
        r = np.hypot(P[:, 0], P[:, 1])
        h = 1e-4
        d = (self.face(r + h) - self.face(r - h)) / (2 * h)
        fu, fv = d * P[:, 0] / np.maximum(r, 1e-6), d * P[:, 1] / np.maximum(r, 1e-6)
        ao = np.interp(P[:, 2], [-0.030, -0.004, 0.0], [0.28, 0.85, 1.0]) * np.interp(r, [0.05, 0.12, 0.25], [0.80, 1.0, 1.0])
        P = P + np.stack([0 * r, 0 * r, self.face(r) + np.interp(P[:, 2], [-0.031, -0.029, 0], [-0.016, 0, 0]) * np.interp(r, [0.08, 0.2], [1.0, 0.0])], 1)
        N = unit(np.stack([N[:, 0] - fu * N[:, 2], N[:, 1] - fv * N[:, 2], N[:, 2]], 1))
        self.add("Rim", move((P, N, T), R=ALONG_X), ao)

    # ------------------------------------------------------------------- rim
    def rim(self):
        n, w = self.n, self.W
        lip = rounded([(-0.0230, 0.2585), (-0.0110, 0.2635), (-0.0052, 0.2790), (-0.0052, 0.2835), (-0.0085, 0.2860), (-0.0150, 0.2860)], [0, 0.004, 0.003, 0.0022, 0.0022, 0], n(2, 1))
        m = lathe(lip, n(80, 44))
        self.add("Rim", oriented(m, np.stack([np.full(80, -0.0140), 0.2790 * np.sin(np.linspace(0, 6.28, 80)), 0.2790 * np.cos(np.linspace(0, 6.28, 80))], 1)))
        barrel = [(-0.0400, 0.2590), (-0.0400, 0.2532), (-0.0400, 0.2532), (-0.0420, 0.2512), (-0.0420, 0.2512), (-0.085, 0.2492), (-0.085, 0.2492), (-0.092, 0.2440), (-w + 0.030, 0.2440)]      # starts with a step that crosses the inside of the spoke ring
        k = n(64, 32)
        m = lathe(barrel, k)
        m = m if np.sum(m[0][:, 1:] * m[1][:, 1:]) < 0 else flip(m)
        self.add("Rim", m, np.repeat(np.interp([p[0] for p in barrel], [-w, -0.10, -0.0380], [0.05, 0.16, 0.65]), k + 1))
        # closes the view through the wheel
        self.add("Dark", cap(np.stack([np.full(n(40, 20), -w + 0.050), *(circle(0.249, n(40, 20)).T)], 1), (1, 0, 0)), 0.1)
        # valve
        a = np.radians(90.0)
        o = np.array([self.face(0.236) - 0.006, 0.2440 * np.sin(a), 0.2440 * np.cos(a)])
        self.add("Metal", tube(np.array([o, o + [0.010, -0.012 * np.sin(a), 0], o + [0.022, -0.017 * np.sin(a), 0]]), 0.0036, n(8, 5)), 0.9)

    def hub(self):
        n = self.n
        f = float(self.face(np.array(0.05)))
        seat = f + 0.0012
        # centre cap with the sign
        self.add("Trim", lathe(sharp([(seat - 0.004, 0.0350), (seat + 0.0045, 0.0345), (seat + 0.0075, 0.0315), (seat + 0.0088, 0.0)][::-1], angle=60), n(36, 20)))
        self.add("Chrome", lathe([(seat + 0.0090, 0.0300), (seat + 0.0094, 0.0312), (seat + 0.0070, 0.0326)], n(36, 20)))
        wing = np.array([(0.0008, -0.0085), (0.0058, -0.0085), (0.0245, 0.0070), (0.0168, 0.0070), (0.0008, -0.0053)])
        for s in (1, -1):
            self.add("Chrome", move(extrude(wing * [s, 1], 0.003), (seat + 0.0108, 0, 0), ALONG_X))
        # five bolts in deep pockets
        for i in range(5):
            a = 2 * np.pi * (i + 0.5) / 5
            c = np.array([0, 0.0570 * np.sin(a), 0.0570 * np.cos(a)])
            g = float(self.face(np.array(0.057)))
            self.add("Dark", move(cap(np.stack([np.zeros(n(14, 8)), *(circle(0.0125, n(14, 8)).T)], 1), (1, 0, 0)), c + [g + 0.0006, 0, 0]), 0.3)
            nut = extrude(rounded(circle(0.0092, 6, a), 0.0012, 1, closed=True) if n(1, 0) else circle(0.0092, 6, a), 0.012, n(0.0014, 0), 1)
            self.add("Metal", move(nut, c + [g + 0.0068, 0, 0], ALONG_X))

    # ------------------------------------------------------------------ tyre
    def tyre(self):
        n, w, R = self.n, self.W, self.R
        # outer half: bead, rim protector, side wall, shoulder
        wall = np.array([(-0.0125, 0.2830), (-0.0045, 0.2870), (-0.0012, 0.2925), (-0.0040, 0.2985), (-0.0012, 0.3060), (0.0, 0.3140), (-0.0006, 0.3205), (-0.0024, 0.3222), (-0.0018, 0.3245), (-0.0052, 0.3340), (-0.0115, R - 0.0125), (-0.0170, R - 0.0062)])
        if n(0, 1):
            wall = wall[[0, 1, 3, 5, 8, 10, 11]]
        k = n(80, 44)
        outer = lathe(wall[::-1], k)
        mid = np.stack([np.full(60, -w / 2), 0.32 * np.sin(np.linspace(0, 6.28, 60)), 0.32 * np.cos(np.linspace(0, 6.28, 60))], 1)
        ao = np.repeat(np.interp(wall[::-1][:, 1], [0.283, 0.292, 0.30], [0.35, 0.8, 1.0]), k + 1)
        self.add("Rubber", oriented(outer, mid), ao)
        back = lathe(wall[::-1][[0, 1, 3, -1]] if n(1, 0) else wall[::-1], n(44, 30))          # inner side: hardly ever seen
        self.add("Rubber", oriented(move(back, (-w, 0, 0), scale=(-1, 1, 1)), mid), 0.45)
        # tread: three grooves around, block edges across at the shoulders
        c = -w / 2
        half = w / 2 - 0.0170
        crown = lambda x: R - 0.0030 * ((x - c) / half) ** 2 * 1.0 - 0.0030 * np.clip((np.abs(x - c) / half - 0.72) / 0.28, 0, 1) ** 2
        g = 0.0045
        prof = []
        for x0 in (-0.40, 0.0, 0.40):
            xg = c + x0 * half
            prof += [(xg - g, 0), (xg - g, 0), (xg - g * 0.8, -0.0065), (xg - g * 0.8, -0.0065), (xg + g * 0.8, -0.0065), (xg + g * 0.8, -0.0065), (xg + g, 0), (xg + g, 0)]
        edge = 0.66 * half
        prof = [(c - edge, 0)] + prof + [(c + edge, 0), (c + edge, 0), (c + edge, -0.0066)]          # ends with the wall that closes the grooves of the shoulder
        shade = [0.8 if d == 0 else 0.2 for _, d in prof]             # the grooves are dark inside
        prof = np.array([(x, crown(x) + d) for x, d in prof])
        if n(0, 1):
            prof = np.array([(x, float(crown(x))) for x in np.linspace(c - half, c + half, 5)])
            shade = [0.8] * 5
        self.add("Rubber", oriented(lathe(prof, k), mid), np.repeat(shade, k + 1))
        if n(1, 0):
            blocks = 54
            t = 2 * np.pi / blocks
            a = np.concatenate([[i * t, i * t, i * t + 0.82 * t, i * t + 0.82 * t, i * t + 0.87 * t, i * t + 0.94 * t] for i in range(blocks)])
            low = np.tile([0, 0, 0, 0, 1, 1], blocks).astype(float)
            a, low = np.append(a, 2 * np.pi), np.append(low, 0.0)
            dark = np.append(np.tile([1.0, 0, 0, 1, 1, 1], blocks), 1.0)          # slopes and floor of the grooves
            for s in (1, -1):            # the shoulder on the inner side is hidden: no blocks there
                if s < 0:
                    a, low, dark = np.linspace(0, 2 * np.pi, k + 1), np.zeros(k + 1), np.zeros(k + 1)
                xs = np.array([c + s * edge, c + s * half, c + s * (half + 0.0055)])
                rs = np.array([crown(xs[0]), R - 0.0062, R - 0.0125])
                depth = np.array([0.0050, 0.0050, 0.0])
                r = rs[:, None] - depth[:, None] * low[None]
                G = np.stack([np.repeat(xs[:, None], len(a), 1), r * np.sin(a), r * np.cos(a)], -1)
                self.add("Rubber", oriented(grid(G), mid), (0.8 - np.array([0.65, 0.65, 0.4])[:, None] * dark[None]).ravel())

    # ---------------------------------------------------------------- brakes
    def brake(self):
        n = self.n
        x, r1 = self.x, self.disc
        r0 = r1 - 0.074
        k = n(72, 40)
        ring = sharp([(x - 0.034, r0), (x, r0), (x, r1 - 0.001), (x - 0.001, r1), (x - 0.011, r1), (x - 0.011, r1 - 0.006), (x - 0.023, r1 - 0.006), (x - 0.023, r1), (x - 0.034, r1)], angle=30)
        mid = np.stack([np.full(60, x - 0.017), (r0 + 0.036) * np.sin(np.linspace(0, 6.28, 60)), (r0 + 0.036) * np.cos(np.linspace(0, 6.28, 60))], 1)
        self.add("Disc", oriented(lathe(ring, k), mid))
        hat = sharp([(x + 0.0, r0 + 0.001), (x + 0.002, r0 - 0.006), (x + 0.030, r0 - 0.014), (x + 0.030, 0.045)], angle=30)
        m = lathe(hat, n(48, 28))
        m = m if m[1][:, 0].sum() > 0 else flip(m)
        self.add("Metal", m, 0.55)
        holes = []
        for i in range(n(14, 10)):
            for j in range(n(5, 3)):
                a = 2 * np.pi * (i + 0.17 * j) / n(14, 10)
                r = r0 + 0.012 + (r1 - r0 - 0.022) * j / (n(5, 3) - 1)
                holes.append(move(cap(np.stack([np.zeros(7), *(circle(0.0042, 7).T)], 1), (1, 0, 0)), (x + 0.0005, r * np.sin(a), r * np.cos(a))))
        self.add("Dark", join(*holes), 0.3)

    def build(self):
        for f in (self.spokes, self.rim, self.hub, self.tyre, self.brake):
            f()
        c = np.array([self.W / 2, 0, 0])     # origin of the node: middle of the wheel
        return {m: self._merge([(P + c, N, T, A) for P, N, T, A in L]) for m, L in self.parts.items()}

    @staticmethod
    def _merge(L):
        o, out = 0, ([], [], [], [])
        for P, N, T, A in L:
            for k, v in enumerate((P, N, T + o, A)):
                out[k].append(v)
            o += len(P)
        return tuple(np.concatenate(v) for v in out)


def caliper(disc, x_disc, width, middle, detail, pistons=3, side=1):
    """
    Fixed monobloc caliper around the disc. `middle`: angle in degrees from
    straight up, positive towards the rear. Same local axes as the wheel.
    """
    n = detail.pick
    x = x_disc - 0.017
    a1 = 36.0
    t = np.linspace(-1, 1, n(25, 11))
    end = np.clip((1 - np.abs(t)) / 0.16, 0, 1) ** 0.5
    ang = np.radians(middle + t * a1)
    ri, ro = disc - 0.082, disc + 0.016
    parts = {}

    def add(mat, m, ao=1.0):
        P, N, T = m
        parts.setdefault(mat, []).append((P, N, T, np.broadcast_to(np.asarray(ao, float), (len(P),)).copy()))

    def body(xo, xi, r0, r1, ao):
        """Curved block between two radii, corners rounded, ends drawn in."""
        c, h = 0.5 * (xo + xi), 0.5 * (xo - xi)
        prof = rounded([(-1, 0), (1, 0), (1, 1), (-1, 1)], [0.0, 0.10, 0.24, 0.0], n(3, 2), closed=True)
        rings = []
        for a, e in zip(ang, end):
            k = 0.80 + 0.20 * e
            q = np.stack([c + prof[:, 0] * h * k, r0 + (r1 - r0) * (0.5 + (prof[:, 1] - 0.5) * (0.62 + 0.38 * e))], 1)
            rings.append(np.stack([q[:, 0], q[:, 1] * np.sin(a), q[:, 1] * np.cos(a)], 1))
        mid = 0.5 * (r0 + r1)
        path = np.stack([np.full_like(ang, c), mid * np.sin(ang), mid * np.cos(ang)], 1)
        m = oriented(grid(np.array(rings), close_j=True), path)
        ends = [cap(rings[0], path[0] - path[1]), cap(rings[-1], path[-1] - path[-2])]
        add("Caliper", join(m, *ends), ao)

    body(x + 0.056, x + 0.020, ri, ro - 0.004, 1.0)          # outer half
    body(x - 0.020, x - 0.050, ri, ro - 0.004, 0.4)          # inner half
    # bridges over the disc
    for m0 in (-0.86, -0.30, 0.30, 0.86):
        aa = np.radians(middle + (m0 + np.linspace(-0.13, 0.13, 4)) * a1)
        prof = np.array([(x + 0.050, ro - 0.012), (x + 0.040, ro), (x - 0.036, ro), (x - 0.046, ro - 0.012)])
        G = np.stack([np.stack([prof[:, 0], prof[:, 1] * np.sin(a), prof[:, 1] * np.cos(a)], 1) for a in aa])
        g = grid(G)
        d = np.array([0, np.sin(aa.mean()), np.cos(aa.mean())])
        add("Caliper", g if np.sum(g[1] @ d) > 0 else flip(g), 0.8)
    # pads
    for xo in (x + 0.0185, x - 0.0285):
        aa = np.radians(middle + np.linspace(-0.72, 0.72, n(7, 4)) * a1)
        G = np.stack([np.stack([[xo, xo, xo + 0.010, xo + 0.010], np.array([ri + 0.010, disc - 0.002, disc - 0.002, ri + 0.010]) * np.sin(a), np.array([ri + 0.010, disc - 0.002, disc - 0.002, ri + 0.010]) * np.cos(a)], 1) for a in aa])
        add("Metal", oriented(grid(G[:, [0, 1, 1, 2, 2, 3, 3, 0]], close_j=True), G.mean(1)), 0.4)
    # piston bosses and bolts on the outer face
    for i in range(pistons):
        a = np.radians(middle + (i - (pistons - 1) / 2) * 21.0)
        r = 0.5 * (ri + ro) - 0.004
        o = (x + 0.0556, r * np.sin(a), r * np.cos(a))
        add("Caliper", move(lathe([(0.0, 0.0), (0.0020, 0.0135), (0.0014, 0.0165), (-0.003, 0.0185)], n(20, 10)), o), 0.95)
    for m0 in (-0.86, 0.86):
        a = np.radians(middle + m0 * a1)
        r = ro - 0.024
        add("Metal", move(extrude(circle(0.0062, 6), 0.010, 0.001, 1), (x + 0.060, r * np.sin(a), r * np.cos(a)), ALONG_X))
    # word mark, readable from outside
    a = np.radians(middle)
    r = ro - 0.0145
    for p in letters("VANTA", 0.0125, 0.20, 0.45):
        q = move(extrude(p, 0.0010), scale=(side, 1, 1))     # stays readable when the caliper is mirrored for the other side
        q = move(q, R=rot((0, 0, 1), -middle))
        add("Chrome", move(q, (x + 0.0572, r * np.sin(a), r * np.cos(a)), ALONG_X))
    c = np.array([width / 2, 0, 0])
    return {m: Wheel._merge([(P + c, N, T, A) for P, N, T, A in L]) for m, L in parts.items()}
