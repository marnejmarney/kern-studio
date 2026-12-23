"""
All lines drawn on the body: shut lines, windows, lamps, intakes, arches.
Each function returns a dense 3D polyline on the exact surface, left half only.
"side" points are (y, z), "top" points (x, y), "front"/"rear" points (x, z),
"nose"/"tail" points (degrees around the end of the car, z).
"""
import numpy as np

import surface as S
from mesh import cut, lengths, on_front, on_nose, on_rear, on_side, on_tail, on_top, resample, spline

# ------------------------------------------------------------------- tables
COWL = lambda x: -0.602 + 0.28 * x * x            # lower edge of the windscreen
BONNET_BACK = lambda x: -0.692 + 0.27 * x * x     # trailing edge of the bonnet
HEADER = lambda x: 0.020 + 0.10 * x * x           # upper edge of the windscreen
REAR_TOP = lambda x: 0.735 + 0.10 * x * x         # rear window, upper edge
REAR_LOW = lambda x: 1.800 - 0.15 * x * x         # rear window, lower edge

RAIL = S.K([(-0.60, 0.036), (0.00, 0.036), (0.35, 0.052), (0.75, 0.088), (1.2, 0.112), (1.85, 0.135)])   # screen, roof and rear window end this far from the edge of the pillar
DLO_TOP = S.K([(-0.60, 0.024), (0.0, 0.026), (0.45, 0.030), (0.72, 0.042), (0.92, 0.071), (1.05, 0.116), (1.15, 0.172), (1.22, 0.220)], 0.01)   # height of the frame above the side glass
BELT = 0.009                                      # paint edge at the waist, outside the foot of the glass

NOSE_LINE = [(-3, 0.5735), (0, 0.5735), (16, 0.574), (30, 0.580), (40, 0.594), (49, 0.614), (57, 0.639), (64, 0.664), (67, 0.675)]
LAMP_LOW = [(29.5, 0.541), (38, 0.548), (47, 0.565), (55, 0.593), (61, 0.630), (65.5, 0.6725)]
LAMP_IN = [(28.0, 0.584), (30.2, 0.536)]

BONNET_SIDE = [(0.735, -0.50), (0.727, -0.62), (0.718, -0.90), (0.694, -1.37), (0.643, -1.75), (0.580, -2.00), (0.525, -2.12), (0.500, -2.168)]
WING_LINE = [(-1.935, 0.6765), (-1.86, 0.668), (-1.76, 0.641), (-1.60, 0.578)]   # bumper to wing (side)
DOOR_FRONT = [(-0.668, 0.15), (-0.672, 0.30), (-0.668, 0.50), (-0.655, 0.70)]   # side view, then over the shoulder ...
DOOR_FRONT_TOP = [(0.880, -0.640), (0.820, -0.622), (0.760, -0.585), (0.700, -0.525)]   # ... to the corner of the bonnet (top view)
DOOR_BACK = [(0.800, 1.02), (0.806, 0.90), (0.808, 0.74), (0.797, 0.58), (0.768, 0.45), (0.715, 0.34), (0.67, 0.27)]
DOOR_DROP = 0.034                                                       # lower door line below the edge of the sill blade
TAIL_LINE = [(1.58, 0.580), (1.70, 0.640), (1.84, 0.712), (1.97, 0.783), (2.078, 0.8395), (2.11, 0.857)]   # quarter to rear bumper (side), ends in the tip of the light band

BAND_TOP = [(-3, 0.8755), (0, 0.8755), (20, 0.873), (38, 0.866), (50, 0.856), (58, 0.845), (62, 0.838)]
BAND_LOW = [(-3, 0.786), (0, 0.786), (20, 0.788), (38, 0.796), (50, 0.811), (58, 0.830), (61.5, 0.8405)]
GATE = [(0.4725, 1.70), (0.4800, 1.85), (0.5150, 2.02), (0.5620, 2.17), (0.6000, 2.283)]   # the same line beside the tailgate (top)

INTAKE_LOW = [(0.0, 0.2035), (0.30, 0.2045), (0.628, 0.2100)]      # main intake: lower edge ...
INTAKE_TOP = [(0.0, 0.3800), (0.25, 0.3828), (0.45, 0.3925), (0.60, 0.4090), (0.724, 0.4370)]      # ... and upper edge, an arc in step with the lamps
SLOT = [(0.738, 0.212), (0.778, 0.226), (0.872, 0.470), (0.848, 0.464)]
PLATE = [(0.0, 0.474), (0.272, 0.474), (0.296, 0.498), (0.288, 0.611), (0.0, 0.615)]
DIFFUSER = [(0.835, 0.2255), (0.765, 0.238), (0.690, 0.328), (0.640, 0.343), (0.0, 0.349)]
MOUTH = (0.3060, 0.3180, 0.3400)                  # opening of the diffuser in the black panel: height, half width at the top and at the bottom

FRONT_LOW = [(-4, 0.150), (0, 0.150), (30, 0.1505), (48, 0.153), (62, 0.161), (74, 0.174), (90, 0.190), (105, 0.200)]   # lower edge of the front bumper (nose)
SILL_LOW = lambda y: 0.1580 + 0.0085 * y           # lower edge of the painted sill
VALANCE_LOW = [(-4, 0.1965), (0, 0.1965), (36, 0.1965), (52, 0.1990), (68, 0.2085), (80, 0.2190), (105, 0.2330)]    # lower edge of the black panel under the rear bumper: runs out towards the wheel
EXHAUST = (0.470, 0.2690, 0.166, 0.070, 0.031)    # tail pipe: middle (x, z), width, height, corner radius
HANDLE = (0.600, 0.752, 0.210, 0.027, 0.035)      # flush door handle: middle (y, z), length, height, slope
FLAP = (1.400, 0.845, 0.150, 0.112)               # fuel flap: middle (y, x), length, width


# -------------------------------------------------------------------- lines
def rounded(points, r, step=0.004, closed=False):
    """Polyline with corners rounded by a conic; r is one radius or one per inner corner."""
    p = np.array(points, float)
    n = len(p)
    out = [] if closed else [p[0]]
    idx = range(n) if closed else range(1, n - 1)
    rs = np.broadcast_to(r, (n,))
    for i in idx:
        a, b, c = p[i - 1], p[i], p[(i + 1) % n]
        u, v = a - b, c - b
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        u, v = u / lu, v / lv
        half = 0.5 * np.arccos(np.clip(u @ v, -1, 1))
        d = min(rs[i] / np.tan(half), 0.48 * lu, 0.48 * lv)
        t = np.linspace(0, 1, 13)[:, None]
        w = np.sin(half)
        k = (1 - t) ** 2, 2 * t * (1 - t) * w, t ** 2
        out.extend((k[0] * (b + u * d) + k[1] * b + k[2] * (b + v * d)) / (k[0] + k[1] + k[2]))
    out.extend([out[0]] if closed else [p[-1]])
    return resample(np.array(out), step)


def side_line(points, n=160):
    q = spline(points, n)
    return on_side(q[:, 0], q[:, 1])


def top_line(points, n=160):
    q = spline(points, n)
    return on_top(q[:, 0], q[:, 1])


def over_line(side, top, n=260):
    """Line that starts on the side of the car and runs over the shoulder to the upper side."""
    a, b = np.array(side, float), np.array(top, float)
    P = spline(np.concatenate([on_side(a[:, 0], a[:, 1]), on_top(b[:, 0], b[:, 1])]), n, 3e-4)
    return S.project(P, steps=8)


def nose_line(points, n=200):
    q = spline(points, n)
    return on_nose(q[:, 0], q[:, 1])


def tail_line(points, n=200):
    q = spline(points, n)
    return on_tail(q[:, 0], q[:, 1])


def across(f, x0, x1, n=120):
    """Line y = f(x) seen from above."""
    x = np.linspace(x0, x1, n)
    return on_top(x, f(x))


def ridge(y, inset, on_glass):
    """Point at a constant distance from the edge between side glass and roof."""
    c = S.Row(y)
    x, z = c.bg.copy(), np.full_like(y, 1.05)
    for _ in range(60):
        h = S.C["pc"](y - c.sw * x * x) - c.cr * x * x
        dz = z - S.Z_WAIST
        g = c.bg - S.TUMBLE * dz - 0.5 * S.GLASS_CURVE * dz * dz
        x, z = (g, h - inset) if on_glass else (g - inset, h)
    return x, z


def rail(y0=-0.66, y1=1.42, n=520):
    """One continuous line beside windscreen, roof, rear window and tailgate, over the lip and down to the light band."""
    y = np.linspace(y0, y1, 60)
    q = np.concatenate([np.stack([ridge(y, RAIL(y), False)[0], y], 1), np.array(GATE)])
    q = spline(q, n, 2e-6)
    P = on_top(q[:, 0], q[:, 1])
    last = P[-1]
    d0 = np.degrees(np.arctan2(last[0], last[1] - 1.60))
    z = np.linspace(last[2] - 0.004, 0.852, 40)
    return np.concatenate([P, on_tail(np.linspace(d0 + 0.05, d0 + 0.4, 40), z)])


def window_top(y0=-0.60, y1=1.20, n=300):
    """Upper edge of the side windows, from the foot of the pillar to the tip at the back."""
    y = np.linspace(y0, y1, n)
    _, z = ridge(y, DLO_TOP(y), True)
    return on_side(y, z)


def belt(y0=-0.66, y1=1.20, n=260, out=BELT):
    """Paint edge at the waist: beside the foot of the side glass."""
    y = np.linspace(y0, y1, n)
    c = S.Row(y)
    x = c.bg.copy()
    for _ in range(30):
        dz = S.shoulder(x, c) - S.Z_WAIST
        x = c.bg - S.TUMBLE * dz - 0.5 * S.GLASS_CURVE * dz * dz + out
    return on_top(x, y)


def arch(which):
    """Wheel arch: a circle above the hub, almost straight below it."""
    y0, z0, r = (S.YF, S.ZF, S.ARCH_F) if which == "front" else (S.YR, S.ZR, S.ARCH_R)
    a = np.radians(np.linspace(180, 0, 140))
    circle = np.stack([y0 + r * np.cos(a), z0 + r * np.sin(a)], 1)
    t = np.linspace(0, 1, 30)[:, None]
    zl = 0.115
    drop = lambda s: np.concatenate([y0 + s * (r + 0.012 * t ** 2), z0 + (zl - z0) * t], 1)
    q = np.concatenate([drop(-1)[:0:-1], circle, drop(1)[1:]])
    return on_side(q[:, 0], q[:, 1])


def corner(A, B, r):
    """Joins two polylines, A ending where B begins, with a conic of about radius r."""
    la, lb = lengths(A), lengths(B)
    at = lambda P, L, d: np.stack([np.interp(d, L, P[:, k]) for k in range(P.shape[1])])
    p = 0.5 * (A[-1] + B[0])
    u, v = at(A, la, la[-1] - r) - p, at(B, lb, r) - p
    half = 0.5 * np.arccos(np.clip(u @ v / np.linalg.norm(u) / np.linalg.norm(v), -1, 1))
    d = r / np.tan(half)
    a, b = at(A, la, la[-1] - d), at(B, lb, d)
    t, w = np.linspace(0, 1, 15)[:, None], np.sin(half)
    k = (1 - t) ** 2, 2 * t * (1 - t) * w, t ** 2
    return np.concatenate([A[la < la[-1] - d - 1e-6], (k[0] * a + k[1] * p + k[2] * b) / (k[0] + k[1] + k[2]), B[lb > d + 1e-6]])


def intake():
    low, top = spline(INTAKE_LOW, 120), spline(INTAKE_TOP, 160)[::-1]
    q = corner(corner(low, np.array([low[-1], top[0]]), 0.026), top, 0.015)
    q = np.concatenate([[[-0.01, q[0, 1]]], q, [[-0.01, q[-1, 1]]]])
    return on_front(q[:, 0], q[:, 1])


def slot():
    q = rounded(SLOT, [0.009, 0.009, 0.007, 0.007], 0.003, closed=True)
    return on_front(q[:, 0], q[:, 1])


def plate():
    q = rounded(PLATE, [0, 0.018, 0.018, 0.018, 0])
    q = np.concatenate([[[-0.01, q[0, 1]]], q, [[-0.01, q[-1, 1]]]])
    return on_rear(q[:, 0], q[:, 1])


def diffuser():
    """Lower edge of the painted rear bumper, from the centre to the wheel."""
    q = rounded(DIFFUSER, [0, 0.10, 0.05, 0.05, 0])
    P = on_rear(np.append(q[:, 0], -0.01), np.append(q[:, 1], q[-1, 1]))
    d0 = np.degrees(np.arctan2(P[0, 0], P[0, 1] - 1.60))
    deg = np.linspace(100, d0, 80, endpoint=False)
    return np.concatenate([on_tail(deg, 0 * deg + q[0, 1]), P])


def valance_low():
    """Lower edge of the black panel under the rear bumper: around the mouth of the diffuser, then out to the wheel."""
    low = spline(VALANCE_LOW, 300)
    z0 = low[0, 1]
    q = rounded([(-0.01, MOUTH[0]), (MOUTH[1], MOUTH[0]), (MOUTH[2], z0), (0.40, z0)], [0, 0.018, 0.012, 0])
    P = on_rear(np.abs(q[:, 0]), q[:, 1])
    P[:, 0] = q[:, 0]
    d0 = np.degrees(np.arctan2(P[-1, 0], P[-1, 1] - 1.60))
    low = low[low[:, 0] > d0 + 0.3]
    return np.concatenate([P, on_tail(low[:, 0], low[:, 1])])


def exhaust(grow=0.0, step=0.003):
    """Outline of the tail pipe on the rear skin, `grow` larger."""
    x, z, w, h, r = EXHAUST
    a, b = w / 2 + grow, h / 2 + grow
    q = rounded([(x - a, z - b), (x + a, z - b), (x + a, z + b), (x - a, z + b)], max(r + grow, 0.001), step, closed=True)
    return on_rear(q[:, 0], q[:, 1])


def front_low():
    q = spline(FRONT_LOW, 200)
    return on_nose(q[:, 0], q[:, 1])


def skirt_top(y0=-1.06, y1=1.06, n=240):
    y = np.linspace(y0, y1, n)
    return on_side(y, S.C["zb"](y) - DOOR_DROP)


def skirt_low(y0=-1.06, y1=1.06, n=200):
    y = np.linspace(y0, y1, n)
    return on_side(y, SILL_LOW(y))


def middle(v0, v1, view, n=60):
    """Centre line of the body: v is y seen from above, z seen from the front or the rear."""
    v = np.linspace(v0, v1, n)
    return {"top": on_top, "front": on_front, "rear": on_rear}[view](0 * v, v)


def on_plane(centre, along, points):
    """Flat outline laid on the body: u runs along the car, v up (or inwards) on the surface."""
    n = S.gradient(centre[None])[0][0]
    t = along - n * (along @ n)
    t /= np.linalg.norm(t)
    return S.project(centre + points[:, :1] * t + points[:, 1:] * np.cross(t, n), steps=10)


def handle(grow=0.0):
    """Outline of the flush door handle, parallel to the shoulder line."""
    y, z, l, h, slope = HANDLE
    a, b = l / 2 + grow, h / 2 + grow
    return on_plane(on_side(y, z)[0], np.array([0, 1.0, slope]), rounded([(-a, -b), (a, -b), (a, b), (-a, b)], b * 0.98, 0.003, closed=True))


def flap(grow=0.0):
    y, x, l, w = FLAP
    a, b = l / 2 + grow, w / 2 + grow
    return on_plane(on_top(x, y)[0], np.array([S.C["ws"].d(y), 1.0, 0]), rounded([(-a, -b), (a, -b), (a, b), (-a, b)], 0.026 + grow, 0.003, closed=True))


def pillar_b(shift=0.0, n=60):
    """Line between door glass and quarter glass."""
    z = np.linspace(0.86, 1.24, n)
    y = 0.792 + shift - 0.16 * (z - 0.92)
    c = S.Row(y)
    dz = z - S.Z_WAIST
    x = c.bg - S.TUMBLE * dz - 0.5 * S.GLASS_CURVE * dz * dz
    return np.stack([x, y, z], 1)


def all_lines():
    """Every line once, by name."""
    return dict(
        nose=nose_line(NOSE_LINE), lamp_low=nose_line(LAMP_LOW), lamp_in=nose_line(LAMP_IN), front_low=front_low(), intake=intake(), slot=slot(),
        bonnet_side=top_line(BONNET_SIDE), bonnet_back=across(BONNET_BACK, -0.01, 0.80), cowl=across(COWL, -0.01, 0.80), wing=side_line(WING_LINE),
        arch_f=arch("front"), arch_r=arch("rear"), door_front=over_line(DOOR_FRONT, DOOR_FRONT_TOP), door_back=side_line(DOOR_BACK), skirt=skirt_top(), skirt_low=skirt_low(),
        belt=belt(), window_top=window_top(), rail=rail(), header=across(HEADER, -0.01, 0.74), rear_top=across(REAR_TOP, -0.01, 0.62), rear_low=across(REAR_LOW, -0.01, 0.62),
        band_top=tail_line(BAND_TOP), band_low=tail_line(BAND_LOW), tail=side_line(TAIL_LINE), diffuser=diffuser(), plate=plate(),
        handle=handle(), flap=flap(), exhaust=exhaust(), valance_low=valance_low(),
    )
