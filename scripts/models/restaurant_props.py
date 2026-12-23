"""
Furniture and tableware of the NOIR dining room. All real sizes in metres,
origin on the floor (furniture) or on the surface the thing stands on.
Chairs look towards +y. The alpha of the vertex colour names the finish:
FABRIC, WOOD or METAL.
"""
import math

import numpy as np

import restaurant_kit as kit
from restaurant_kit import TAU, block, grid, lathe, merge, place, rotation, smooth_profile, tube, unit

FABRIC, WOOD, METAL = 0.0, 0.5, 1.0
INK = (0.030, 0.036, 0.036)
WALNUT = (0.060, 0.034, 0.020)
BRASS = (0.78, 0.55, 0.27)
IRON = (0.02, 0.019, 0.018)


def outline(a, b, n, seg, start=0.0):
    """Superellipse: n = 2 is an ellipse, larger n gets closer to a rectangle."""
    t = start + np.linspace(0, TAU, seg, endpoint=False)
    c, s = np.cos(t), np.sin(t)
    return np.stack([a * np.sign(c) * np.abs(c) ** (2 / n), b * np.sign(s) * np.abs(s) ** (2 / n)], axis=1)


def dome(shape, rings, w=1.0):
    """Rings (scale, z) of an outline from the middle outwards; the light map unrolls from the middle."""
    P = np.array([[(x * s, y * s, z) for s, z in rings] for x, y in shape])
    part = grid(P, close_u=True, w=w)
    if part.n[:, 2].sum() < 0:
        part.f, part.n = part.f[:, ::-1], -part.n
    r = np.linalg.norm(shape, axis=1)
    arc = np.zeros((len(shape), len(rings)))
    for j in range(1, len(rings)):
        arc[:, j] = arc[:, j - 1] + np.linalg.norm(P[:, j] - P[:, j - 1], axis=1)
    d = unit(np.concatenate([shape, shape[:1]]))
    arc = np.concatenate([arc, arc[:1]])
    part.lm = (d[:, None] * arc[:, :, None]).reshape(-1, 2)
    part.uv = part.lm.copy()
    return part


# Chair ---------------------------------------------------------------------


def shell(a, b, span, z0, high, low, thick, lean, channels, per, rows, bulge=0.012):
    """
    Curved back that wraps around the seat: padded channels inside, plain
    outside, highest behind the sitter and sloping down into short arms.
    """
    t = np.linspace(-1, 1, channels * per + 1)
    ends = np.array([-1.035, -1.028, -1.014])
    u = np.concatenate([ends, t, -ends[::-1]])
    k = np.clip(np.abs(u), 0, 1)
    drop = 1 - np.clip(k, 0, 1) ** 2.4
    top = low + (high - low) * drop
    pad = np.zeros_like(u)
    inside = np.abs(u) <= 1
    phase = ((t + 1) / 2 * channels) % 1.0
    phase[-1] = 1.0
    pad[inside] = bulge * (1 - np.abs(phase * 2 - 1) ** 1.9)
    cap = np.ones_like(u)
    cap[:3], cap[-3:] = [0.0, 0.62, 0.92], [0.92, 0.62, 0.0]
    phi = -math.pi / 2 + u * span
    # Cross-section: up the inside, over the edge, down the outside. (height, depth -1 inside .. 1 outside)
    sect = rows
    P = np.zeros((len(u), len(sect), 3))
    for j, (h, d) in enumerate(sect):
        z = z0 + (top - z0) * h
        out = lean * drop * max(h, 0) ** 1.35 + 0.012 * h
        half = thick / 2 * cap
        off = out + d * half
        if d < 0:
            off = off - pad * min(1.0, (1 - h) * 5 + 0.15) * (0.3 if h < 0.02 else 1)
        ca, sa = np.cos(phi), np.sin(phi)
        nx, ny = ca / a, sa / b
        ln = np.hypot(nx, ny)
        P[:, j, 0] = a * ca + off * nx / ln
        P[:, j, 1] = b * sa + off * ny / ln
        P[:, j, 2] = z
    part = grid(P)
    mid = np.array([0, 0, (z0 + low) / 2])
    outer = P[len(u) // 2, -1]
    # The last column of the section is outside and must face away from the middle.
    probe = part.n.reshape(len(u), len(sect), 3)[len(u) // 2, -2]
    if np.dot(probe, outer - mid) < 0:
        part.f, part.n = part.f[:, ::-1], -part.n
    j = max(range(len(sect)), key=lambda i: sect[i][0])
    return part, P[:, min(j + 1, len(sect) - 1)]


SECTION = [(0.02, -1), (0.22, -1.05), (0.50, -1.05), (0.76, -1.0), (0.92, -0.86), (0.985, -0.5), (1.0, 0.0), (0.985, 0.55), (0.93, 0.9), (0.72, 1.0), (0.38, 1.0), (0.0, 0.94)]
SECTION_LOW = [(0.02, -1), (0.5, -1.05), (0.90, -0.9), (1.0, 0.0), (0.93, 0.9), (0.4, 1.0), (0.0, 0.94)]


def legs(points, r0, r1, foot=0.045, sides=8, color=WALNUT):
    out = []
    for (x0, y0, z0), (x1, y1) in points:
        a, b = np.array([x0, y0, z0]), np.array([x1, y1, 0.0])
        cut = b + (a - b) * foot / z0
        rc = r1 + (r0 - r1) * foot / z0
        out.append(tube([a + (a - cut) * 1e-4, a, cut], [0.0, r0, rc], sides).color(color, WOOD))
        out.append(tube([cut, b], [rc + 0.0008, r1 + 0.0008], sides).color(BRASS, METAL))
    return merge(out)


def chair(detail="high", color=INK):
    hi = detail == "high"
    back, edge = shell(0.272, 0.262, math.radians(112), 0.385, 0.795, 0.640, 0.052, 0.060, 9, 4 if hi else 2, SECTION if hi else SECTION_LOW, 0.017)
    parts = [back.color(color, FABRIC)]
    if hi:
        parts.append(tube(edge[2:-2:2], 0.0042, 5).color(tuple(c * 0.75 for c in color), FABRIC))
    seat = outline(0.252, 0.246, 3.4, 36 if hi else 18)
    seat[:, 0] *= 1 + 0.05 * seat[:, 1] / 0.25
    top = [(0.0, 0.488), (0.45, 0.4865), (0.78, 0.481), (0.92, 0.471), (0.985, 0.455), (1.0, 0.440), (0.985, 0.432), (1.0, 0.424), (0.995, 0.398), (0.96, 0.385), (0.9, 0.382)]
    if not hi:
        top = [top[i] for i in (0, 2, 4, 7, 10)]
    parts.append(dome(seat, top).color(color, FABRIC))
    rail = outline(0.226, 0.222, 3.4, 24 if hi else 12)
    P = np.array([[(x, y, 0.384), (x, y, 0.352), (x * 0.9, y * 0.9, 0.350)] for x, y in rail])
    parts.append(kit.facing(grid(P, close_u=True), (0, 0, -1)).color(WALNUT, WOOD).weight(0.5))
    parts.append(
        legs([((0.184, 0.176, 0.378), (0.216, 0.220)), ((-0.184, 0.176, 0.378), (-0.216, 0.220)), ((0.168, -0.168, 0.378), (0.208, -0.248)), ((-0.168, -0.168, 0.378), (-0.208, -0.248))], 0.0165, 0.0095, sides=8 if hi else 5).weight(0.5)
    )
    return merge(parts)


def stool(detail="high", color=INK):
    hi = detail == "high"
    back, edge = shell(0.205, 0.200, math.radians(98), 0.690, 0.965, 0.840, 0.040, 0.030, 7, 4 if hi else 2, SECTION if hi else SECTION_LOW, 0.006)
    parts = [back.color(color, FABRIC)]
    if hi:
        parts.append(tube(edge[2:-2:2], 0.0038, 5).color(tuple(c * 0.75 for c in color), FABRIC))
    seat = outline(0.192, 0.190, 2.3, 32 if hi else 16)
    top = [(0.0, 0.772), (0.5, 0.770), (0.85, 0.762), (0.97, 0.748), (1.0, 0.732), (0.985, 0.724), (1.0, 0.716), (0.985, 0.692), (0.9, 0.685)]
    if not hi:
        top = [top[i] for i in (0, 2, 4, 8)]
    parts.append(dome(seat, top).color(color, FABRIC))
    feet = [((sx * 0.125, sy * 0.125, 0.690), (sx * 0.190, sy * 0.190)) for sx in (1, -1) for sy in (1, -1)]
    parts.append(legs(feet, 0.0135, 0.0095, sides=8 if hi else 5).weight(0.5))
    ring = [(0.168 * 1.03 * math.cos(a), 0.168 * 1.03 * math.sin(a), 0.285) for a in np.linspace(0, TAU, 28 if hi else 14, endpoint=False)]
    parts.append(tube(ring, 0.0075, 6 if hi else 4, closed=True).color(BRASS, METAL).weight(0.5))
    return merge(parts)


def pedestal(seg=20):
    """Cast foot of a dining table; only its lower half shows below the cloth."""
    prof = [[(0.225, 0.0), (0.225, 0.010)], [(0.225, 0.010), (0.205, 0.018), (0.09, 0.034), (0.05, 0.050), (0.036, 0.075), (0.034, 0.12)], [(0.034, 0.12), (0.034, 0.70)]]
    return lathe(prof, seg, w=0.6).color(IRON, WOOD)


# Lights --------------------------------------------------------------------

SHADE = [(0.024, 0.196), (0.050, 0.190), (0.086, 0.170), (0.120, 0.134), (0.148, 0.086), (0.168, 0.036), (0.178, 0.004)]


def turned(run, seg, sign=1, centre=(0, 0, 0.1)):
    """One smooth run around z whose outside faces away from `centre` (sign -1: towards it)."""
    part = lathe([run], seg)
    if ((part.v - np.asarray(centre)) * part.n).sum() * sign < 0:
        part.f, part.n = part.f[:, ::-1], -part.n
    return part


def pendant(seg=36):
    """Spun brass shade (origin in the middle of its lower rim). Returns shade, inside, bulb."""
    near = seg >= 24
    prof = smooth_profile(SHADE, 2) if near else np.array(SHADE)
    lip = [(0.178, 0.004), (0.1805, 0.0015), (0.1800, -0.0015), (0.1765, -0.0010)]
    cap = [[(0.0, 0.232), (0.010, 0.231), (0.013, 0.224)], [(0.013, 0.224), (0.013, 0.206), (0.0215, 0.203), (0.024, 0.196)]]
    outside = merge([turned(prof[::-1].tolist(), seg), turned(lip if near else lip[::2], seg), *(turned(run, seg // 2) for run in cap)])
    inner = [(max(r - 0.0022, 0.0), z - 0.0022) for r, z in np.array(SHADE)]
    inside = turned([(0.0, 0.188), *inner], seg, -1)
    bulb = [(0.0, 0.028), (0.026, 0.036), (0.043, 0.060), (0.046, 0.082), (0.036, 0.112), (0.020, 0.135), (0.016, 0.160)]
    return outside, inside, turned(smooth_profile(bulb, 2).tolist() if near else bulb, max(10, seg // 2), 1, (0, 0, 0.08))


def candle(wax, seg=24):
    """Tumbler with a candle burned down to `wax` metres. Returns glass, wax."""
    glass = lathe([[(0.0, 0.0), (0.030, 0.0), (0.0335, 0.0025), (0.0345, 0.008), (0.0365, 0.045), (0.0380, 0.0870)], [(0.0380, 0.0870), (0.0372, 0.0878), (0.0362, 0.0870)], [(0.0362, 0.0870), (0.0348, 0.045), (0.0325, 0.010), (0.0, 0.008)]], seg)
    body = lathe([[(0.0320, 0.0095), (0.0338, wax - 0.004), (0.0330, wax), (0.0200, wax - 0.0035), (0.0040, wax - 0.0055), (0.0, wax - 0.0055)]], seg)
    return outward(glass), kit.facing(body, (0, 0, 1))


def outward(part):
    """Turned shapes: normals of the first run point away from the axis."""
    r = part.v[:, :2]
    if (r * part.n[:, :2]).sum() < 0:
        part.f, part.n = part.f[:, ::-1], -part.n
    return part


# Table setting ---------------------------------------------------------------


def wine_glass(seg=28, detail=True):
    foot = [(0.0, 0.0012), (0.030, 0.0008), (0.0385, 0.0006), (0.0398, 0.0014), (0.0385, 0.0024), (0.026, 0.0042), (0.011, 0.0078), (0.0052, 0.0135), (0.0037, 0.024), (0.0033, 0.050), (0.0034, 0.078), (0.0046, 0.0920)]
    bowl = [(0.0046, 0.0920), (0.0110, 0.0985), (0.0230, 0.1065), (0.0345, 0.1185), (0.0425, 0.1360), (0.0450, 0.1530), (0.0440, 0.1720), (0.0405, 0.1950), (0.0365, 0.2150), (0.0345, 0.2280)]
    if not detail:
        foot, bowl = foot[1::2] + [foot[-1]], bowl[::2] + [bowl[-1]]
    return outward(lathe([foot + bowl[1:]], seg))


def water_glass(seg=24, detail=True):
    prof = [[(0.0, 0.0), (0.0290, 0.0), (0.0318, 0.0020), (0.0328, 0.0070), (0.0350, 0.0450), (0.0372, 0.0960)], [(0.0305, 0.0120), (0.0, 0.0105)]]
    if not detail:
        prof = [[(0.0, 0.0), (0.0315, 0.0010), (0.0372, 0.0960)]]
    part = outward(lathe(prof, seg))
    return part


def plate(seg=44, detail=True):
    top = [(0.0, 0.0065), (0.050, 0.0066), (0.082, 0.0072), (0.092, 0.0098), (0.101, 0.0135), (0.122, 0.0170), (0.1385, 0.0205), (0.1405, 0.0208), (0.1412, 0.0198)]
    under = [(0.1412, 0.0198), (0.137, 0.0165), (0.104, 0.0090), (0.083, 0.0035), (0.080, 0.0)]
    if not detail:
        top, under = [top[i] for i in (0, 2, 4, 7)], [top[7], under[2], under[4]]
    a = kit.facing(lathe([top], seg, lm="top"), (0, 0, 1))
    b = kit.facing(lathe([under], seg), (0, 0, -1)).weight(0.25)
    return merge([a, b])


def ribbon(ys, zs, half, thick, sides=6, dish=0.0):
    """Flat solid along y with its own width, thickness and curve; dish hollows it out."""
    a = np.linspace(0, TAU, sides, endpoint=False) + TAU / sides / 2
    ca, sa = np.cos(a), np.sin(a)
    ca = ca / np.abs(ca).max()
    dish = np.broadcast_to(np.asarray(dish, dtype=float), (len(ys),))
    P = np.zeros((len(ys), sides, 3))
    for i, (y, z, h, t) in enumerate(zip(ys, zs, half, thick)):
        P[i, :, 0] = ca * h
        P[i, :, 1] = y
        P[i, :, 2] = z + sa * t / 2 - dish[i] * (1 - np.abs(ca) ** 2)
    P = np.concatenate([P.mean(1, keepdims=True).repeat(sides, 1)[:1], P, P.mean(1, keepdims=True).repeat(sides, 1)[-1:]])
    part = grid(P, close_v=True)
    if ((part.v - P.reshape(-1, 3).mean(0)) * part.n).sum() < 0:
        part.f, part.n = part.f[:, ::-1], -part.n
    return part


def knife(detail=True):
    y = [0.0, 0.004, 0.03, 0.075, 0.098, 0.104, 0.112, 0.16, 0.20, 0.222, 0.234]
    h = [0.0045, 0.0062, 0.0068, 0.0060, 0.0052, 0.0052, 0.0088, 0.0098, 0.0092, 0.0068, 0.0012]
    t = [0.003, 0.0058, 0.0064, 0.0062, 0.0062, 0.0050, 0.0018, 0.0016, 0.0013, 0.0011, 0.0008]
    z = [0.0032] * 6 + [0.0030, 0.0028, 0.0026, 0.0025, 0.0024]
    if not detail:
        y, h, t, z = ([row[i] for i in (0, 2, 5, 6, 8, 10)] for row in (y, h, t, z))
    return ribbon(y, z, h, t, 8 if detail else 4)


def fork(detail=True):
    y = [0.0, 0.004, 0.025, 0.060, 0.100, 0.124, 0.136, 0.146, 0.154]
    h = [0.0042, 0.0072, 0.0082, 0.0056, 0.0036, 0.0040, 0.0086, 0.0118, 0.0122]
    z = [0.0026, 0.0026, 0.0028, 0.0050, 0.0100, 0.0120, 0.0095, 0.0062, 0.0042]
    t = [0.0015, 0.0022, 0.0024, 0.0028, 0.0034, 0.0032, 0.0024, 0.0020, 0.0019]
    if not detail:  # from afar the tines are one piece, a little narrower
        pick = (0, 2, 4, 5, 7)
        y, h, z, t = ([row[i] for i in pick] + tip for row, tip in ((y, [0.202]), (h, [0.0085]), (z, [0.0090]), (t, [0.0012])))
        return ribbon(y, z, h, t, 4)
    parts = [ribbon(y, z, h, t, 6)]
    for x in (-0.0099, -0.0033, 0.0033, 0.0099):
        tine = ribbon([0.150, 0.168, 0.188, 0.202], [0.0048, 0.0028, 0.0050, 0.0100], [0.0021, 0.0019, 0.0016, 0.0006], [0.0019, 0.0018, 0.0016, 0.0008], 4)
        tine.v[:, 0] += x
        parts.append(tine)
    return merge(parts)


def spoon(detail=True):
    y = [0.0, 0.004, 0.025, 0.060, 0.100, 0.124, 0.134, 0.146, 0.162, 0.180, 0.192, 0.199]
    h = [0.0042, 0.0072, 0.0082, 0.0056, 0.0036, 0.0042, 0.0104, 0.0172, 0.0205, 0.0182, 0.0118, 0.0030]
    z = [0.0026, 0.0026, 0.0028, 0.0050, 0.0100, 0.0118, 0.0104, 0.0088, 0.0080, 0.0086, 0.0098, 0.0108]
    d = [0, 0, 0, 0, 0, 0, 0.0015, 0.0045, 0.0062, 0.0050, 0.0022, 0]
    t = [0.0015, 0.0022, 0.0024, 0.0028, 0.0034, 0.0030, 0.0018, 0.0014, 0.0013, 0.0013, 0.0013, 0.0010]
    if not detail:
        y, h, z, d, t = ([row[i] for i in (0, 2, 4, 5, 7, 8, 9, 11)] for row in (y, h, z, d, t))
    return ribbon(y, z, h, t, 8 if detail else 4, d)


def napkin(seed=1, length=0.235, wide=0.088, layers=4):
    """Linen folded into a narrow strip and pressed: a soft top, the layers show around the edge."""
    rng = np.random.default_rng(seed)
    high = 0.0105
    nx, ny = 5, 9
    u, t = np.meshgrid(np.linspace(-1, 1, nx), np.linspace(-1, 1, ny), indexing="ij")
    soft = lambda a, b: (1 - np.abs(a) ** 6) * (1 - np.abs(b) ** 10)
    top = np.zeros((nx, ny, 3))
    top[..., 0] = u * (wide / 2 - 0.0012) + 0.0012 * np.sin(t * 2.2 + 0.6)
    top[..., 1] = t * (length / 2 - 0.0012) + 0.0010 * np.sin(u * 1.7)
    top[..., 2] = high + 0.0022 * soft(u, t) * (0.7 + 0.5 * np.sin(t * 2.4 + 1.0)) + 0.0010 * u * t
    lid = grid(top)
    if lid.n[:, 2].sum() < 0:
        lid.f, lid.n = lid.f[:, ::-1], -lid.n
    # Around the edge: every layer bulges a little and none lies exactly on the one below.
    rim = np.concatenate([top[:, 0], top[-1, 1:], top[-2::-1, -1], top[0, -2:0:-1]])
    out = np.zeros((len(rim), 2))
    out[:, 0] = np.where(np.abs(rim[:, 0]) > wide / 2 - 0.004, np.sign(rim[:, 0]), 0)
    out[:, 1] = np.where(np.abs(rim[:, 1]) > length / 2 - 0.004, np.sign(rim[:, 1]), 0)
    out = unit(out)
    slip = rng.uniform(-0.0026, 0.0012, (layers, 2))
    slip[0] = 0.0008
    steps = [(0.0, 0.0)]
    for k in range(layers):
        z0, z1 = 1 - k / layers, 1 - (k + 1) / layers
        steps += [(z0 * 0.72 + z1 * 0.28, k), (z0 * 0.28 + z1 * 0.72, k)]
        if k < layers - 1:
            steps.append((z1, -1))
    P = [rim]
    for z, k in steps[1:]:
        ring = rim.copy()
        ring[:, 2] = rim[:, 2] * z + 0.0004
        ring[:, :2] += out * (-0.0022 if k < 0 else 0.0012) + (0 if k < 0 else np.abs(out) * np.sign(out) * slip[k])
        P.append(ring)
    foot = P[-1].copy()
    foot[:, 2] = 0.0002
    foot[:, :2] -= out * 0.0016
    skirt = grid(np.stack(P + [foot], axis=1), close_u=True)
    if (skirt.n[:, :2] * np.repeat(np.concatenate([out, out[:1]]), len(P) + 1, axis=0)).sum() < 0:
        skirt.f, skirt.n = skirt.f[:, ::-1], -skirt.n
    return merge([lid, skirt.weight(0.7)])


def menu_card(wide=0.105, high=0.158, angle=0.30):
    """Card folded like a tent, the printed side looks towards -y. uv 0..1 on both faces."""
    parts = []
    for s in (-1, 1):
        d, h = math.sin(angle) * high, math.cos(angle) * high
        q = np.array([(-wide / 2, s * d, 0), (wide / 2, s * d, 0), (wide / 2, 0, h), (-wide / 2, 0, h)])
        n = unit(np.cross(q[1] - q[0], q[2] - q[0]))
        uv = np.array([(0, 0), (1, 0), (1, 1), (0, 1)], dtype=float)
        lm = uv * [wide, high]
        f = [[0, 1, 2], [0, 2, 3]]
        if n[1] * s < 0:
            f, n = [[0, 2, 1], [0, 3, 2]], -n
            uv[:, 0] = 1 - uv[:, 0]
        parts.append(kit.Part(q, f, np.tile(n, (4, 1)), uv, lm))
        back = kit.Part(q - n * 0.0006, [t[::-1] for t in f], np.tile(-n, (4, 1)), np.zeros((4, 2)) + 0.02, lm + [0.2, 0], w=0.5)
        parts.append(back)
    return merge(parts)


# Bottles ---------------------------------------------------------------------


def square(power):
    return lambda a: (abs(math.cos(a)) ** power + abs(math.sin(a)) ** power) ** (-1 / power) * 0.88


BOTTLES = {
    # name: (profile from the foot up, squash, label from .. to)
    "bordeaux": ([(0.030, 0.0), (0.0365, 0.003), (0.0372, 0.010), (0.0372, 0.188), (0.0350, 0.206), (0.0240, 0.225), (0.0160, 0.240), (0.0146, 0.262), (0.0146, 0.284), (0.0162, 0.286), (0.0162, 0.296), (0.0, 0.2965)], None, (0.055, 0.150)),
    "burgundy": ([(0.030, 0.0), (0.0400, 0.004), (0.0405, 0.012), (0.0405, 0.150), (0.0370, 0.180), (0.0270, 0.212), (0.0180, 0.240), (0.0148, 0.262), (0.0145, 0.288), (0.0160, 0.290), (0.0160, 0.299), (0.0, 0.2995)], None, (0.045, 0.125)),
    "sparkling": ([(0.032, 0.0), (0.0435, 0.005), (0.0445, 0.015), (0.0445, 0.150), (0.0400, 0.185), (0.0290, 0.220), (0.0190, 0.250), (0.0165, 0.272), (0.0190, 0.280), (0.0195, 0.306), (0.0150, 0.314), (0.0, 0.3150)], None, (0.050, 0.120)),
    "whisky": ([(0.040, 0.0), (0.0480, 0.004), (0.0490, 0.012), (0.0485, 0.158), (0.0430, 0.176), (0.0230, 0.190), (0.0165, 0.200), (0.0160, 0.225), (0.0205, 0.228), (0.0205, 0.250), (0.0, 0.2510)], 5.0, (0.030, 0.130)),
    "gin": ([(0.036, 0.0), (0.0455, 0.004), (0.0465, 0.012), (0.0465, 0.135), (0.0440, 0.152), (0.0330, 0.166), (0.0175, 0.174), (0.0155, 0.182), (0.0155, 0.206), (0.0215, 0.209), (0.0215, 0.236), (0.0, 0.2370)], None, (0.035, 0.115)),
    "liqueur": ([(0.026, 0.0), (0.0320, 0.004), (0.0325, 0.012), (0.0300, 0.180), (0.0255, 0.214), (0.0165, 0.246), (0.0140, 0.268), (0.0140, 0.292), (0.0168, 0.295), (0.0168, 0.316), (0.0, 0.3170)], None, (0.050, 0.130)),
    "decanter": ([(0.034, 0.0), (0.0500, 0.006), (0.0560, 0.026), (0.0545, 0.060), (0.0440, 0.098), (0.0250, 0.130), (0.0155, 0.155), (0.0150, 0.185), (0.0185, 0.196), (0.0120, 0.199), (0.0225, 0.215), (0.0240, 0.232), (0.0130, 0.250), (0.0, 0.2530)], None, None),
    "amaro": ([(0.032, 0.0), (0.0405, 0.004), (0.0415, 0.012), (0.0415, 0.112), (0.0400, 0.122), (0.0415, 0.132), (0.0405, 0.178), (0.0300, 0.200), (0.0170, 0.216), (0.0150, 0.240), (0.0185, 0.243), (0.0185, 0.262), (0.0, 0.2630)], None, (0.030, 0.105)),
}


def bottle(name, seg=16, detail=True):
    """uv.x goes once around (0.5 in front), uv.y is the height in metres."""
    prof, power, _ = BOTTLES[name]
    if not detail:
        keep = [0, 2, 3, 5, 6, 7, len(prof) - 2, len(prof) - 1]
        prof = [prof[i] for i in sorted(set(keep))]
    part = outward(lathe([prof], seg, start=-math.pi / 2 - math.pi, squash=square(power) if power else None))
    ring = np.repeat(np.linspace(0, 1, seg + 1), len(prof))
    part.uv = np.stack([ring, part.v[:, 2]], axis=1)
    return part


# Branches --------------------------------------------------------------------


def vase(seg=40):
    prof = [(0.0, 0.0), (0.075, 0.0), (0.088, 0.006), (0.120, 0.060), (0.152, 0.130), (0.165, 0.200), (0.156, 0.265), (0.122, 0.322), (0.082, 0.356), (0.066, 0.378), (0.066, 0.398), (0.076, 0.412), (0.072, 0.415), (0.058, 0.400), (0.055, 0.370), (0.0, 0.360)]
    return outward(lathe([smooth_profile(prof[1:-1], 2).tolist()], seg))


def branches(seed=7, stems=9):
    """
    Bare spring branches in a wide vase. Returns the wood and a list of
    blossoms as (position, direction, size).
    """
    rng = np.random.default_rng(seed)
    wood, flowers = [], []

    def grow(p, d, length, radius, depth, bend):
        n = max(4, int(length / 0.075))
        pts, rad = [p.copy()], [radius]
        step = length / n
        kink = rng.normal(0, 0.10, 3)
        for i in range(n):
            kink = kink * 0.55 + rng.normal(0, 0.15, 3)
            d = unit(d + kink * 0.55 + bend * step)
            p = p + d * step
            pts.append(p.copy())
            k = (i + 1) / n
            rad.append(max(0.0011, radius * (1 - 0.72 * k)))
            if depth < 3 and i > (1 if depth else 3) and rng.random() < (0.50 if depth == 0 else 0.42):
                side = unit(np.cross(d, rng.normal(size=3)))
                angle = rng.uniform(0.55, 0.95)
                nd = unit(d * math.cos(angle) + side * math.sin(angle) + np.array([0, 0, 0.22]))
                grow(p.copy(), nd, length * rng.uniform(0.28, 0.46) * (1.1 - 0.5 * k), rad[-1] * 0.72, depth + 1, bend * 0.6)
            if depth >= 1 and rng.random() < 0.62:
                side = unit(rng.normal(size=3) + np.array([0, 0, 0.4]))
                flowers.append((p + side * 0.006, side, rng.uniform(0.7, 1.15)))
        if rng.random() < 0.8:
            flowers.append((p.copy(), d.copy(), rng.uniform(0.6, 0.95)))
        wood.append(tube(pts, rad, 5 if depth == 0 else 4 if depth == 1 else 3))

    for i in range(stems):
        a = i / stems * TAU + rng.uniform(-0.3, 0.3)
        lean = rng.uniform(0.22, 0.62)
        base = np.array([0.032 * math.cos(a), 0.032 * math.sin(a), 0.36])
        d = unit([math.cos(a) * lean, math.sin(a) * lean, 1.0])
        grow(base, d, rng.uniform(0.95, 1.45), rng.uniform(0.0065, 0.0095), 0, np.array([math.cos(a) * 0.10, math.sin(a) * 0.10, -0.12]))
    return merge(wood), flowers


def blossom():
    """Five cupped petals, 15 triangles, about 3 cm wide."""
    parts = []
    for i in range(5):
        a = i / 5 * TAU
        r = rotation("z", a)
        q = np.array([(0.0, 0.0, 0.0), (0.0064, 0.0088, 0.0036), (0.0040, 0.0160, 0.0075), (-0.0040, 0.0160, 0.0075), (-0.0064, 0.0088, 0.0036)])
        f = [[0, 1, 2], [0, 2, 3], [0, 3, 4]]
        n = unit(np.array([(0, 0, 1), (-0.3, -0.2, 1), (-0.2, -0.5, 1), (0.2, -0.5, 1), (0.3, -0.2, 1)], dtype=float))
        parts.append(kit.Part(q, f, n, q[:, :2], q[:, :2]).matrix(r))
    return merge(parts)


def aim(position, direction, scale=1.0, spin=0.0):
    """Matrix that stands a model (z up) along `direction`."""
    z = unit(direction)
    x = unit(np.cross((0.0, 1.0, 0.0) if abs(z[1]) < 0.9 else (1.0, 0.0, 0.0), z))
    y = np.cross(z, x)
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = x * scale, y * scale, z * scale, position
    return m @ rotation("z", spin)
