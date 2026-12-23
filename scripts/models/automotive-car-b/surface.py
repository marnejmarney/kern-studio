"""
The body of the VANTA coupé as one smooth function: body(x, y, z) < 0 inside.
Blender axes in metres: x to the left, y to the rear (nose is -y), z up,
origin on the ground in the middle between the axles.

Everything that shapes the car is in the tables below.
"""
import numpy as np

from curves import Curve, calm, ease, hyp, lse, lsemin, soft

# ------------------------------------------------------------------ package
WB = 2.74
YF, YR = -WB / 2, WB / 2          # axles
NOSE, TAIL = -2.25, 2.37
ZF, ZR = 0.355, 0.365             # hub heights
TYRE_F, TYRE_R = (0.355, 0.265), (0.365, 0.315)   # radius, width
FACE_F, FACE_R = 0.951, 0.979     # outer face of the tyres (x)
ARCH_F, ARCH_R = 0.387, 0.397     # wheel arch radius


def K(points, stiff=0.05):
    """Sharpness and helper curves: constant outside the given points."""
    return Curve(points, stiff, hold=True)


# ------------------------------------------------------------ design curves
C = {
    # --- shoulder line (the theme curve of the car): plan, side view, sharpness
    "ws": Curve([(-2.25, 0.770), (-2.0, 0.880), (-1.75, 0.943), (-1.37, 0.958), (-1.0, 0.949), (-0.45, 0.917), (0.05, 0.907),
                 (0.5, 0.923), (0.95, 0.968), (1.37, 0.987), (1.75, 0.981), (2.1, 0.940), (2.37, 0.890)], 0.05),
    "zs": Curve([(-2.25, 0.560), (-2.0, 0.652), (-1.7, 0.735), (-1.37, 0.785), (-0.9, 0.807), (-0.3, 0.813), (0.3, 0.820),
                 (0.9, 0.836), (1.37, 0.850), (1.8, 0.857), (2.37, 0.852)], 0.05),
    "kt": K([(-2.3, 0.028), (-1.95, 0.024), (-1.37, 0.015), (-0.8, 0.008), (0.0, 0.006), (0.7, 0.007), (1.37, 0.010), (1.9, 0.011), (2.2, 0.008), (2.37, 0.006)], 0.02),
    # crest of the wings above it: height, distance from the line, curvature towards the middle
    "zcr": Curve([(-2.25, 0.580), (-2.0, 0.688), (-1.7, 0.777), (-1.37, 0.831), (-0.95, 0.862), (-0.5, 0.884), (0.0, 0.902), (0.5, 0.916),
                  (1.0, 0.934), (1.45, 0.943), (1.9, 0.926), (2.37, 0.896)], 0.05),
    "ec": K([(-2.25, 0.15), (-1.37, 0.165), (-0.9, 0.150), (-0.5, 0.128), (0.0, 0.118), (0.5, 0.130), (1.0, 0.200), (1.45, 0.270), (1.9, 0.30), (2.37, 0.30)]),
    "ci": K([(-2.25, 1.6), (-1.7, 2.0), (-1.2, 1.7), (-0.8, 0.8), (-0.5, 0.2), (0.0, 0.1), (1.0, 0.3), (1.6, 0.6), (2.0, 0.7), (2.37, 0.6)]),
    # --- side below the line: how far it tucks in at sill height
    "tuck": Curve([(-2.25, 0.130), (-2.0, 0.080), (-1.72, 0.022), (-1.37, 0.0), (-1.0, 0.014), (-0.6, 0.066), (-0.1, 0.106), (0.35, 0.102), (0.72, 0.062), (0.99, 0.014),
                   (1.37, 0.0), (1.75, 0.022), (2.05, 0.080), (2.37, 0.140)], 0.02),
    # sill blade between the wheels: height of its edge, outer position (it withdraws into the body inside the wheel arches)
    "zb": K([(-1.1, 0.262), (-0.7, 0.272), (-0.2, 0.294), (0.3, 0.328), (0.7, 0.368), (1.0, 0.408)]),
    "xb": K([(-2.2, 0.55), (-1.8, 0.66), (-1.4, 0.80), (-1.0, 0.895), (-0.7, 0.907), (-0.2, 0.908), (0.3, 0.914), (0.7, 0.928), (1.0, 0.940), (1.4, 0.88), (1.8, 0.74), (2.3, 0.58)]),
    # --- bonnet: centre line, crown, crease position, extra fall outside the crease
    "hb": Curve([(-2.25, 0.553), (-2.0, 0.653), (-1.7, 0.742), (-1.37, 0.804), (-1.0, 0.853), (-0.6, 0.892), (-0.2, 0.92)], 0.02),
    "cb": K([(-2.25, 0.09), (-1.7, 0.065), (-1.37, 0.055), (-0.6, 0.040), (0, 0.040)]),
    "xc": K([(-2.25, 0.26), (-1.9, 0.31), (-1.37, 0.395), (-0.6, 0.50), (0, 0.55)]),
    "tb": K([(-2.3, 0.02), (-2.0, 0.06), (-1.37, 0.12), (-0.9, 0.11), (-0.6, 0.07), (0, 0.05)]),
    "kb": K([(-2.3, 0.05), (-1.9, 0.030), (-1.37, 0.014), (-0.6, 0.012), (0, 0.012)]),
    # --- cabin: centre line, sweep of the glass in plan, crown, side glass
    "pc": Curve([(-2.4, -0.06), (-1.8, 0.26), (-1.3, 0.535), (-0.86, 0.779), (-0.62, 0.908), (-0.30, 1.081), (-0.03, 1.211), (0.06, 1.2455),
                 (0.19, 1.2690), (0.45, 1.2625), (0.85, 1.2170), (1.2, 1.145), (1.6, 1.036), (1.9, 0.960), (2.12, 0.927), (2.33, 0.934)], 0.002),
    "sw": K([(-0.9, 0.30), (-0.4, 0.29), (0.0, 0.20), (0.4, 0.06), (0.9, -0.05), (1.5, -0.10), (2.3, -0.06)]),
    "cr": K([(-0.9, 0.02), (0.0, 0.075), (0.4, 0.105), (0.9, 0.13), (1.5, 0.12), (2.0, 0.07), (2.37, 0.045)]),
    "bg": K([(-0.9, 0.790), (-0.45, 0.803), (0.0, 0.808), (0.4, 0.799), (0.8, 0.768), (1.2, 0.713), (1.6, 0.645), (2.0, 0.57), (2.37, 0.51)], 0.02),
    "kc": K([(-0.9, 0.010), (-0.4, 0.013), (0.1, 0.022), (0.6, 0.028), (1.1, 0.036), (1.6, 0.05), (2.3, 0.05)]),
    "ku": K([(-0.9, 0.005), (0.3, 0.005), (0.7, 0.008), (1.05, 0.022), (1.4, 0.042), (1.9, 0.030), (2.37, 0.016)], 0.02),
}
TUMBLE = 0.395                    # lean of the side glass at the waist (tan of the angle)
GLASS_CURVE = 0.55                # curvature of the side glass
Z_WAIST = 0.92

# section of the side below the shoulder line, t = 0 at the line, 1 at z = 0.17
SIDE = Curve([(-1.0, -0.90), (-0.3, -0.20), (0.0, 0.0), (0.18, 0.105), (0.34, 0.10), (0.55, -0.10), (0.78, -0.50), (1.0, -1.0), (1.3, -1.85)], 0.001, -1.2, 1.6, 28)
BLADE_UP, BLADE_DOWN, K_BLADE, K_BLADE_ROOT = 1.10, 0.16, 0.0045, 0.013

# front face: y of the centre line over z, sweep in plan over x
FACE = Curve([(0.0, -2.090), (0.12, -2.140), (0.22, -2.184), (0.34, -2.226), (0.46, -2.254), (0.54, -2.262), (0.64, -2.225), (0.80, -2.10)], 0.001, -0.2, 1.4, 40)
SWEEP = Curve([(-0.4, 0.043), (0.0, 0.0, 0.0), (0.4, 0.043), (0.62, 0.118), (0.80, 0.215), (1.0, 0.36)], 0.001, -0.6, 1.3, 40)
K_FRONT = Curve([(0.1, 0.024), (0.3, 0.027), (0.5, 0.045), (0.65, 0.060), (0.9, 0.07)], 0.01, -0.2, 1.4, 20, hold=True)
BREAK = (0.4560, 0.070, 0.0165, 0.036)             # soft break across the nose: height in the middle, rise to the sides, how far the bumper steps forward below it, height of that step
# tail face
SHELF = Curve([(0.40, 2.500), (0.55, 2.4310), (0.66, 2.3735), (0.755, 2.3190), (0.83, 2.292), (0.89, 2.306), (0.94, 2.336), (1.0, 2.37)], 0.0005, -0.2, 1.4, 48)   # above the crease
LOWER = Curve([(0.0, 2.10), (0.16, 2.210), (0.30, 2.294), (0.45, 2.346), (0.58, 2.3660), (0.66, 2.3715), (0.75, 2.374), (1.0, 2.372)], 0.0005, -0.2, 1.4, 48)      # below it
BSWEEP = Curve([(-0.4, 0.028), (0.0, 0.0, 0.0), (0.4, 0.028), (0.65, 0.082), (0.85, 0.160), (1.0, 0.24)], 0.001, -0.6, 1.3, 40)
K_BACK = Curve([(0.1, 0.026), (0.30, 0.017), (0.55, 0.012), (0.70, 0.013), (0.80, 0.022), (0.90, 0.040), (1.0, 0.045)], 0.001, -0.2, 1.4, 24, hold=True)

# flares: axle, hub, arch radius, outer face at the arch lip, lean, run-out of the swelling into the side, extra run-out towards the door (and its direction)
FLARES = ((YF, ZF, ARCH_F, 0.961, 0.075, 0.25, 0.17, 1), (YR, ZR, ARCH_R, 0.989, 0.075, 0.27, 0.17, -1))


class Row:
    """All curves that depend on y, evaluated once."""

    def __init__(self, y):
        self._y = y
        self._c = {}

    def __getattr__(self, name):
        v = self._c.get(name)
        if v is None:
            v = self._c[name] = C[name](self._y)
        return v


def side(y, z, c):
    """Half width of the lower body, without the ends."""
    t = (c.zs - z) / (c.zs - 0.17)
    w = c.ws + c.tuck * SIDE(t)
    # sill blade: a wedge with a crisp edge that grows out of the tucked-in side
    u = z - c.zb
    blade = c.xb - lse(u * BLADE_UP, -u * BLADE_DOWN, K_BLADE)
    w = lse(w, blade, K_BLADE_ROOT)
    for yw, zw, ra, lip, lean, run, more, way in FLARES:
        e = np.sqrt((y - yw) ** 2 + (z - zw) ** 2 + 1e-6) - ra
        w = w + (1 - calm(-0.03, run + more * calm(-0.1, 0.6, way * (y - yw)), e)) * (lip - lean * e - w)
    return w


def shoulder(x, c):
    """Wing: rises from the shoulder line to its crest, then falls slowly towards the middle."""
    e = c.ws - x
    d = c.zcr - c.zs
    g = d / (c.ec * c.ec)
    return c.zs + 2 * d * e / c.ec - g * e * e + (g - 0.5 * c.ci) * soft(e - c.ec, 0.03) ** 2


def bonnet(x, c):
    return c.hb - c.cb * x * x - c.tb * soft(np.abs(x) - c.xc, c.kb)


def cabin_parts(x, y, z, c):
    """Distance outside the side glass and distance above screen, roof and rear window."""
    h = C["pc"](y - c.sw * x * x) - c.cr * x * x
    dz = z - Z_WAIST
    g = c.bg - TUMBLE * dz - 0.5 * GLASS_CURVE * dz * dz
    return x - g, z - h


def cabin(x, y, z, c):
    a, b = cabin_parts(x, y, z, c)
    return lse(a * 0.93, b * 0.93, c.kc)


def upper(x, y, z, c):
    """Everything seen from above: bonnet, wings, shoulders, cabin, tail deck."""
    low = z - lse(shoulder(x, c), bonnet(x, c), 0.012)
    return lsemin(low * 0.9, cabin(x, y, z, c), c.ku)


def crease_front(x):
    """Lower, tighter edge of the break across the nose."""
    return BREAK[0] + BREAK[1] * x * x - 0.72 * BREAK[3]


def shelf(x, z):
    """Below a line from slot to slot the bumper steps forward: a narrow shelf that catches the light from above."""
    z0, rise, depth, high = BREAK
    return -depth * (1 - calm(0.56, 0.86, x)) * calm(0, high, z0 + rise * x * x - z)


def back(x, z):
    """Tail: a shelf that carries the light, a crisp edge, and the undercut bumper below."""
    return lsemin(SHELF(z), LOWER(z), 0.0016 + 0.030 * ease(0.60, 0.92, x))


def around(x, y, z, c):
    """Everything seen from the side, front and rear."""
    a = x - side(y, z, c)
    f = (FACE(z) + SWEEP(x) + shelf(x, z) - y) * 0.95
    r = (y - back(x, z) + BSWEEP(x)) * 0.97
    a = hyp(a, f, 2 * K_FRONT(z))
    return hyp(a, r, 2 * K_BACK(z))


def body(x, y, z):
    x = np.abs(x)
    c = Row(y)
    return lse(around(x, y, z, c), upper(x, y, z, c), c.kt)


def gradient(p, f=body, h=2e-4):
    """Unit normals (N, 3) and gradient length."""
    g = np.empty_like(p)
    for i in range(3):
        a, b = p.copy(), p.copy()
        a[:, i] += h
        b[:, i] -= h
        g[:, i] = (f(a[:, 0], a[:, 1], a[:, 2]) - f(b[:, 0], b[:, 1], b[:, 2])) / (2 * h)
    n = np.linalg.norm(g, axis=1, keepdims=True)
    return g / n, n[:, 0]


def project(p, f=body, steps=6, limit=0.02):
    """Moves points onto the surface along the gradient."""
    p = p.copy()
    for _ in range(steps):
        n, l = gradient(p, f)
        d = np.clip(f(p[:, 0], p[:, 1], p[:, 2]) / l, -limit, limit)
        p -= n * d[:, None]
    return p
