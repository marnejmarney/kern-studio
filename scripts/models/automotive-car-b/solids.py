"""
Small modelling kit for everything that is not body skin. A solid is a tuple
(P, N, T): points, unit normals, triangles. Two equal neighbouring points in a
profile make a sharp edge.
"""
import numpy as np


def unit(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-18)


def grid(P, close_i=False, close_j=False):
    """Surface through a grid of points (ni, nj, 3), smooth except where neighbouring points coincide."""
    P = np.asarray(P, float)
    if close_i:
        P = np.concatenate([P, P[:1]], 0)
    if close_j:
        P = np.concatenate([P, P[:, :1]], 1)
    ni, nj = P.shape[:2]
    a, b, c, d = P[:-1, :-1], P[1:, :-1], P[1:, 1:], P[:-1, 1:]
    n = np.cross(c - a, d - b)
    area = np.linalg.norm(n, axis=-1)
    n = np.where(area[..., None] > 1e-12, n / (area[..., None] + 1e-18) * np.sqrt(area)[..., None], 0)
    N = np.zeros_like(P)
    N[:-1, :-1] += n
    N[1:, :-1] += n
    N[1:, 1:] += n
    N[:-1, 1:] += n
    if close_i:
        s = N[0] + N[-1]
        N[0] = N[-1] = s
    if close_j:
        s = N[:, 0] + N[:, -1]
        N[:, 0] = N[:, -1] = s
    i, j = np.meshgrid(np.arange(ni - 1), np.arange(nj - 1), indexing="ij")
    q = np.stack([i * nj + j, (i + 1) * nj + j, (i + 1) * nj + j + 1, i * nj + j + 1], -1).reshape(-1, 4)
    ok = area.reshape(-1) > 1e-12
    q = q[ok]
    return P.reshape(-1, 3), unit(N.reshape(-1, 3)), np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])


def flip(m):
    return m[0], -m[1], m[2][:, ::-1]


def join(*parts):
    P, N, T, o = [], [], [], 0
    for p, n, t in parts:
        P.append(p), N.append(n), T.append(t + o)
        o += len(p)
    return np.concatenate(P), np.concatenate(N), np.concatenate(T)


def move(m, t=(0, 0, 0), R=None, scale=None):
    P, N, T = m
    if scale is not None:
        s = np.broadcast_to(np.asarray(scale, float), (3,))
        P, N = P * s, unit(N / s)
        if np.prod(s) < 0:
            T = T[:, ::-1]
    if R is not None:
        P, N = P @ np.asarray(R).T, N @ np.asarray(R).T
    return P + np.asarray(t, float), N, T


def rot(axis, degrees):
    a = np.radians(degrees)
    x, y, z = unit(np.asarray(axis, float))
    c, s = np.cos(a), np.sin(a)
    C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def mirrored(m):
    return move(m, scale=(-1, 1, 1))


def sharp(points, corners=None, angle=25):
    """Doubles the points where a profile turns by more than `angle` degrees, so that they shade as edges."""
    p = np.asarray(points, float)
    out = [p[0]]
    for i in range(1, len(p) - 1):
        a, b = unit(p[i] - p[i - 1]), unit(p[i + 1] - p[i])
        out.append(p[i])
        if (corners is not None and i in corners) or (corners is None and np.degrees(np.arccos(np.clip(a @ b, -1, 1))) > angle):
            out.append(p[i])
    out.append(p[-1])
    return np.array(out)


def rounded(points, r, steps=3, closed=False):
    """Polyline (2D or 3D) with rounded corners; r: one radius or one per point (0 keeps the corner)."""
    p = np.asarray(points, float)
    n = len(p)
    rs = np.broadcast_to(r, (n,))
    out = [] if closed else [p[0]]
    for i in range(n) if closed else range(1, n - 1):
        a, b, c = p[i - 1], p[i], p[(i + 1) % n]
        if rs[i] <= 0:
            out.append(b)
            continue
        u, v = a - b, c - b
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        u, v = u / lu, v / lv
        half = 0.5 * np.arccos(np.clip(u @ v, -1, 1))
        d = min(rs[i] / max(np.tan(half), 1e-3), 0.49 * lu, 0.49 * lv)
        w = np.sin(half)
        for t in np.linspace(0, 1, steps + 1):
            k = (1 - t) ** 2, 2 * t * (1 - t) * w, t ** 2
            out.append((k[0] * (b + u * d) + k[1] * b + k[2] * (b + v * d)) / sum(k))
    if not closed:
        out.append(p[-1])
    return np.array(out)


def lathe(profile, seg=64, arc=(0.0, 360.0), outward=True):
    """Revolves (x, r) points around the x axis (the axle of a wheel)."""
    p = np.asarray(profile, float)
    full = abs(arc[1] - arc[0] - 360) < 1e-6
    a = np.radians(np.linspace(arc[0], arc[1], seg + 1))
    if full:
        a = a[:-1]
    G = np.stack([np.repeat(p[:, :1], len(a), 1), p[:, 1:2] * np.sin(a), p[:, 1:2] * np.cos(a)], -1)
    m = grid(G, close_j=full)
    return m if outward else flip(m)


def sweep(profile, path, up=(0, 0, 1), scale=None, closed_profile=True, closed_path=False, caps=True, twist=None):
    """
    Moves a 2D profile (u, v) along a 3D path; u points to the left of travel
    (up x tangent), v up. scale: (n,) or (n, 2) factors along the path.
    """
    path, prof = np.asarray(path, float), np.asarray(profile, float)
    T = np.roll(path, -1, 0) - np.roll(path, 1, 0) if closed_path else np.gradient(path, axis=0)
    T = unit(T)
    up = np.broadcast_to(np.asarray(up, float), path.shape)
    U = unit(np.cross(up, T))
    V = np.cross(T, U)
    s = np.ones((len(path), 2)) if scale is None else np.asarray(scale, float).reshape(len(path), -1) * np.ones((1, 2))
    if twist is not None:
        c, q = np.cos(twist)[:, None], np.sin(twist)[:, None]
        U, V = U * c + V * q, V * c - U * q
    G = path[:, None] + prof[None, :, :1] * s[:, None, :1] * U[:, None] + prof[None, :, 1:] * s[:, None, 1:] * V[:, None]
    m = oriented(grid(G, close_i=closed_path, close_j=closed_profile), path)
    if caps and closed_profile and not closed_path:
        m = join(m, cap(G[0], -T[0]), cap(G[-1], T[-1]))
    return m


def oriented(m, path):
    """Turns a tube-like surface so that it faces away from its path."""
    P, N, T = m
    k = np.linspace(0, len(P) - 1, min(400, len(P))).astype(int)
    d = np.linalg.norm(P[k][:, None] - path[None], axis=-1).argmin(1)
    return m if np.sum(np.einsum("ij,ij->i", P[k] - path[d], N[k])) >= 0 else flip(m)


def cap(ring, normal):
    """Flat, convex end face."""
    c = ring.mean(0)
    n = len(ring)
    P = np.concatenate([ring, c[None]])
    T = np.stack([np.arange(n), (np.arange(n) + 1) % n, np.full(n, n)], 1)
    fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]).sum(0)
    if fn @ normal < 0:
        T = T[:, ::-1]
    return P, np.repeat(unit(np.asarray(normal, float))[None], n + 1, 0), T


def circle(r, n=12, phase=0.0):
    a = np.linspace(0, 2 * np.pi, n, endpoint=False) + phase
    return np.stack([r * np.cos(a), r * np.sin(a)], 1)


def tube(path, r, n=10, closed=False, caps=True, scale=None):
    return sweep(circle(r, n), path, up=_steady_up(path), closed_path=closed, caps=caps, scale=scale)


def _steady_up(path):
    d = np.ptp(np.asarray(path), axis=0)
    return (0, 0, 1) if d[2] < 0.7 * max(d[0], d[1]) else (0, 1, 0) if d[1] < d[0] else (1, 0, 0)


def offset2d(poly, d):
    """Moves a closed 2D outline inwards by d (outline counter-clockwise)."""
    e = unit(np.roll(poly, -1, 0) - poly)
    n = np.stack([-e[:, 1], e[:, 0]], 1)
    m = n + np.roll(n, 1, 0)
    k = np.maximum((m * m).sum(1, keepdims=True) / 2, 0.35)
    return poly + m / k * d


def ccw(poly):
    x, y = poly[:, 0], poly[:, 1]
    return poly if np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y) > 0 else poly[::-1]


def extrude(outline, depth, bevel=0.0, steps=2, holes=(), back=False, angle=25):
    """
    Plate from a closed 2D outline: front face at z = 0 facing +z, body towards
    -z, edges of the front rounded by `bevel`.
    """
    parts, loops = [], []
    for k, poly in enumerate([outline, *holes]):
        p = ccw(np.asarray(poly, float))
        sgn = 1.0 if k == 0 else -1.0
        rings = []
        for j in range(steps + 1 if bevel > 0 else 1):
            a = 0.5 * np.pi * j / steps if bevel > 0 else 0
            rings.append((offset2d(p, sgn * bevel * (1 - np.sin(a))) if bevel > 0 else p, -bevel * (1 - np.cos(a))))
        loops.append(rings[0][0])
        closed = np.concatenate([p, p[:1]])
        e = unit(np.diff(closed, axis=0))
        turn = np.degrees(np.arccos(np.clip(np.einsum("ij,ij->i", e, np.roll(e, 1, 0)), -1, 1)))
        idx = []
        for i in range(len(p)):
            idx += [i, i] if turn[i] > angle else [i]
        idx.append(idx[0])
        if turn[0] > angle:
            idx = idx[1:]  # start behind the sharp corner, end on it
        idx = np.array(idx)
        G = [np.concatenate([r[idx], np.full((len(idx), 1), z)], 1) for r, z in rings]
        G.append(np.concatenate([p[idx], np.full((len(idx), 1), -depth)], 1))
        side = grid(np.array(G), close_j=False)
        if turn[0] <= angle:  # smooth start: share the normal
            P_, N_, T_ = side
            m = len(idx)
            for r in range(len(G)):
                s = unit(N_[r * m] + N_[r * m + m - 1])
                N_[r * m] = N_[r * m + m - 1] = s
        # face outwards
        c = side[0][: len(idx)][:, :2]
        out = np.concatenate([np.stack([e[:, 1], -e[:, 0]], 1), np.stack([e[-1:, 1], -e[-1:, 0]], 1)])[np.minimum(idx, len(e) - 1)] * sgn
        last = side[1][-len(idx):][:, :2]
        parts.append(side if np.sum(last * out) > 0 else flip(side))
    face = flat(loops[0], loops[1:])
    P = np.concatenate([face[0], np.zeros((len(face[0]), 1))], 1)
    parts.append((P, np.tile([0, 0, 1.0], (len(P), 1)), face[1]))
    if back:
        parts.append((P - [0, 0, depth], np.tile([0, 0, -1.0], (len(P), 1)), face[1][:, ::-1]))
    return join(*parts)


def flat(outline, holes=()):
    """Triangles of a flat shape with holes: (points, triangles), facing +z."""
    from mathutils import Vector
    from mathutils.geometry import delaunay_2d_cdt

    from mesh import inside

    loops = [np.asarray(outline, float), *[np.asarray(h, float) for h in holes]]
    pts = np.concatenate(loops)
    edges, o = [], 0
    for l in loops:
        edges += [(o + i, o + (i + 1) % len(l)) for i in range(len(l))]
        o += len(l)
    v, _, f, _, _, _ = delaunay_2d_cdt([Vector(p) for p in pts], edges, [], 0, 1e-9, True)
    xy = np.array([(p[0], p[1]) for p in v])
    T = np.array([t for t in f if len(t) == 3])
    c = xy[T].mean(1)
    keep = inside(loops[0], c)
    for h in loops[1:]:
        keep &= ~inside(h, c)
    T = T[keep]
    e1, e2 = xy[T[:, 1]] - xy[T[:, 0]], xy[T[:, 2]] - xy[T[:, 0]]
    neg = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0] < 0
    T[neg] = T[neg][:, ::-1]
    return xy, T


def rect(w, h, r=0.0, steps=3):
    a, b = w / 2, h / 2
    p = [(-a, -b), (a, -b), (a, b), (-a, b)]
    return rounded(p, r, steps, closed=True) if r > 0 else np.array(p, float)


def box(size, r=0.004, steps=2, taper=None):
    """Block with rounded edges, centred on the origin; size (x, y, z)."""
    x, y, z = size
    r = min(r, x * 0.49, y * 0.49, z * 0.49)
    prof = []
    for j in range(steps + 1):
        a = 0.5 * np.pi * j / steps
        prof.append((-r * (1 - np.sin(a)), z / 2 - r * (1 - np.cos(a))))
    prof = prof + [(d, -h) for d, h in prof[::-1]]
    ring = rect(x, y, r, steps)
    G = np.array([np.concatenate([offset2d(ring, -d), np.full((len(ring), 1), h)], 1) for d, h in prof])
    if taper is not None:
        k = (G[..., 2:] / z + 0.5)
        G[..., :2] *= 1 + (np.asarray(taper) - 1) * k
    m = grid(G, close_j=True)
    m = oriented(m, np.zeros((1, 3)))
    return join(m, cap(G[0], np.array([0, 0, 1.0])), cap(G[-1], np.array([0, 0, -1.0])))


def ellipsoid(size, power=2.0, nu=24, nv=14):
    """Super-ellipsoid with half axes `size`; power 2: ellipsoid, higher: boxier."""
    u, v = np.meshgrid(np.linspace(0, 2 * np.pi, nu, endpoint=False), np.linspace(-np.pi / 2, np.pi / 2, nv), indexing="ij")
    f = lambda t: np.sign(t) * np.abs(t) ** (2 / power)
    G = np.stack([size[0] * f(np.cos(v)) * f(np.cos(u)), size[1] * f(np.cos(v)) * f(np.sin(u)), size[2] * f(np.sin(v))], -1)
    return oriented(grid(G, close_i=True), np.zeros((1, 3)))


def frame3(origin, x, z):
    """Rotation matrix and origin of a local frame: x along the part, z out of it."""
    z = unit(np.asarray(z, float))
    x = np.asarray(x, float)
    x = unit(x - z * (x @ z))
    return np.stack([x, np.cross(z, x), z], 1), np.asarray(origin, float)


# ------------------------------------------------------------------ lettering
def letters(text, height, stroke=0.15, gap=0.62):
    """Outlines of the VANTA word mark: straight strokes, an A without a bar. Returns closed 2D polygons, centred."""
    s = stroke
    w = {"V": 0.98, "A": 0.98, "N": 0.92, "T": 0.86}

    def glyph(c):
        if c in "VA":
            t = s * 1.12
            p = [(0, 1), (t, 1), (0.49, s * 1.55), (0.98 - t, 1), (0.98, 1), (0.49 + t * 0.46, 0), (0.49 - t * 0.46, 0)]
            p = np.array(p)
            return [p if c == "V" else np.stack([p[:, 0], 1 - p[:, 1]], 1)]
        if c == "N":
            return [np.array([(0, 0), (s, 0), (s, 1 - s * 1.75), (0.92 - s, 0), (0.92, 0), (0.92, 1), (0.92 - s, 1), (0.92 - s, s * 1.75), (s, 1), (0, 1)])]
        if c == "T":
            return [np.array([(0, 1 - s), (0.43 - s / 2, 1 - s), (0.43 - s / 2, 0), (0.43 + s / 2, 0), (0.43 + s / 2, 1 - s), (0.86, 1 - s), (0.86, 1), (0, 1)])]
        raise ValueError(c)

    out, x = [], 0.0
    for c in text:
        for p in glyph(c):
            out.append((p + [x, 0]) * height)
        x += w[c] + gap
    total = (x - gap) * height
    return [ccw(p - [total / 2, height / 2]) for p in out]
