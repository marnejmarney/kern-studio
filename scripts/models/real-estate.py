"""
FORMA, "the house on the slope": models, light bakes and reference renders.

  blender -b --factory-startup -P scripts/models/real-estate.py -- <out dir> [steps]

Steps (default: build): build, look:<name>, bake[:size:samples], ground[:size:samples], volume, export
Blender axes: x along the facade (to the right when seen from the garden), y into
the slope, z up. The terrace is z = 0, the forecourt z = -3.2.
"""
import importlib.util
import json
import math
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import kern_blender as kb  # noqa: E402


def part(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), os.path.join(HERE, name + ".py"))
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


kit = part("real-estate-kit")
plants = part("real-estate-plants")
V = kit.V

# -- levels and outlines (metres) -------------------------------------------

LOW, TER, SOF, UP, CEIL2, ROOF = -3.2, 0.0, 3.0, 3.42, 6.16, 6.62
BX0, BX1, FRONT = -13.0, 12.6, -9.0  # base
PX0, PX1, PY0, PY1, WATER = -7.0, 5.0, -8.75, -5.3, -0.02  # pool, 12 m long
SX0, SX1 = 6.6, 10.6  # garden steps
UX0, UX1, UY0, UY1 = -5.2, 11.6, -4.0, 5.2  # floating upper floor
LX0, LX1, LY1 = -3.0, 10.0, 8.0  # living level behind the glass
CX0, CX1, CY0, CY1 = 12.6, 19.2, -9.2, -2.4  # carport


def srgb(code):
    c = np.array([int(code[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return tuple(np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4))


COLORS = {
    "Travertine": ("#d6cab6", 0.6),
    "Paving": ("#cbc1b0", 0.65),
    "Concrete": ("#cbc8c1", 0.75),
    "Timber": ("#b07f52", 0.5),
    "Slats": ("#a4744a", 0.55),
    "Bronze": ("#2b2825", 0.4),
    "PoolStone": ("#5d6f69", 0.4),
    "WetStone": ("#4a5752", 0.3),
    "Gravel": ("#cdc2ae", 0.9),
    "Curtain": ("#e6e0d5", 0.95),
    "Glow": ("#fff1dd", 0.5),
    "Hedge": ("#3d4d27", 0.8),
    "Boulder": ("#a49b8d", 0.85),
}


def materials():
    for name, (code, rough) in COLORS.items():
        kb.material(name, srgb(code), rough)
    # lamp shades must not shade the lamps inside them
    tree = bpy.data.materials["Glow"].node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    end = next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL")
    mix, path, clear = (tree.nodes.new(t) for t in ("ShaderNodeMixShader", "ShaderNodeLightPath", "ShaderNodeBsdfTransparent"))
    tree.links.new(path.outputs["Is Shadow Ray"], mix.inputs[0])
    tree.links.new(bsdf.outputs[0], mix.inputs[1])
    tree.links.new(clear.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], end.inputs[0])
    # plain things carry their colour in the mesh
    mat = kb.material("Plain", (0.8, 0.8, 0.8), 0.6)
    tree = mat.node_tree
    node = tree.nodes.new("ShaderNodeVertexColor")
    node.layer_name = "Color"
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    tree.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])


# plain colours: linear rgb plus a surface code in alpha (0 matt paint, 0.25 fabric, 0.5 wood, 0.75 glossy)
def plain(code, kind=0.0):
    return (*srgb(code), kind)


PLASTER = plain("#ebe6dc")
WALL = plain("#ddd6ca")
OAK = plain("#b3895c", 0.5)
WALNUT = plain("#6b4a32", 0.5)
DARKOAK = plain("#43352a", 0.5)
LINEN = plain("#cfc5b4", 0.25)
WOOL = plain("#a79c8b", 0.25)
OCHRE = plain("#b57b43", 0.25)
RUST = plain("#8f4a2f", 0.25)
STONEWARE = plain("#d9d2c4", 0.75)
BLACK = plain("#1c1a18", 0.75)
WHITE = plain("#f1ede5", 0.75)
RUG = plain("#c9bda9", 0.25)

GLASS = []  # panes: origin, u, v, kind
LAMPS = []  # light sources for the bake
GLOWS = []


def lamp(kind, pos, power, group, size=0.1, to=None, spot=60, color=(1.0, 0.63, 0.33)):
    LAMPS.append(dict(kind=kind, pos=pos, power=power, group=group, size=size, to=to, spot=spot, color=color))


# -- building parts ---------------------------------------------------------


def wall_y(m, y, x0, x1, z0, z1, mat, holes=(), out=-1, reveal=0.0, reveal_mat=None, dens=1.0, col=None):
    """Wall in the xz plane with rectangular openings (sorted by x); out = -1 faces the garden."""

    def face(a, b, c, d):
        if b - a < 1e-6 or d - c < 1e-6:
            return
        if out < 0:
            m.quad((a, y, c), (b - a, 0, 0), (0, 0, d - c), mat, dens, col)
        else:
            m.quad((b, y, c), (a - b, 0, 0), (0, 0, d - c), mat, dens, col)

    x = x0
    for hx0, hx1, hz0, hz1 in holes:
        face(x, hx0, z0, z1)
        face(hx0, hx1, z0, hz0)
        face(hx0, hx1, hz1, z1)
        if reveal:
            r = -out * reveal
            rm = reveal_mat or mat
            sill = lambda *q: m.quad(*q, rm, dens, col)
            w, h = hx1 - hx0, hz1 - hz0
            if out < 0:
                sill((hx0, y, hz0), (w, 0, 0), (0, r, 0))
                sill((hx0, y + r, hz1), (w, 0, 0), (0, -r, 0))
                sill((hx0, y, hz0), (0, r, 0), (0, 0, h))
                sill((hx1, y + r, hz0), (0, -r, 0), (0, 0, h))
        x = hx1
    face(x, x1, z0, z1)


def glazing_y(m, y, x0, x1, z0, z1, n, out=-1, depth=0.09, open_=None, kind=0, bar=0.045, top=0.06, base=0.035):
    """Floor-to-ceiling glass in slim bronze frames, in the xz plane."""
    a, b = (y, y + depth) if out < 0 else (y - depth, y)
    m.box(x0, x1, a, b, z1 - top, z1, "Bronze", "yYz", dens=0.5)
    m.box(x0, x1, a, b, z0, z0 + base, "Bronze", "yYZ", dens=0.5)
    xs = np.linspace(x0, x1, n + 1)
    mid = (a + b) / 2
    for i, x in enumerate(xs):
        w = bar if 0 < i < n else bar * 1.2
        cx = min(max(x, x0 + w / 2), x1 - w / 2)
        m.box(cx - w / 2, cx + w / 2, a, b, z0 + base, z1 - top, "Bronze", "xXyY", dens=0.5)
    for i in range(n):
        p0, p1 = xs[i] + bar / 2, xs[i + 1] - bar / 2
        shift = 0.0
        if open_ is not None and i == open_:
            p0, p1 = xs[i + 1] + bar / 2, xs[i + 2] - bar / 2
            shift = depth * 0.8
            w = 0.05
            for q in (p0, p1 - w):
                m.box(q, q + w, mid + shift - 0.02, mid + shift + 0.02, z0 + base, z1 - top, "Bronze", "xXyY", dens=0.5)
        o = (p0, mid + shift, z0 + base) if out < 0 else (p1, mid + shift, z0 + base)
        GLASS.append((o, ((p1 - p0) * (1 if out < 0 else -1), 0, 0), (0, 0, z1 - top - z0 - base), kind))


def glazing_x(m, x, y0, y1, z0, z1, n, out=1, depth=0.09, kind=0, bar=0.045, top=0.06, base=0.035):
    a, b = (x - depth, x) if out > 0 else (x, x + depth)
    m.box(a, b, y0, y1, z1 - top, z1, "Bronze", "xXz", dens=0.5)
    m.box(a, b, y0, y1, z0, z0 + base, "Bronze", "xXZ", dens=0.5)
    ys = np.linspace(y0, y1, n + 1)
    mid = (a + b) / 2
    for i, y in enumerate(ys):
        w = bar if 0 < i < n else bar * 1.2
        cy = min(max(y, y0 + w / 2), y1 - w / 2)
        m.box(a, b, cy - w / 2, cy + w / 2, z0 + base, z1 - top, "Bronze", "xXyY", dens=0.5)
    for i in range(n):
        p0, p1 = ys[i] + bar / 2, ys[i + 1] - bar / 2
        o = (mid, p0, z0 + base) if out > 0 else (mid, p1, z0 + base)
        GLASS.append((o, (0, (p1 - p0) * (1 if out > 0 else -1), 0), (0, 0, z1 - top - z0 - base), kind))


def balustrade(m, points, z, h=1.05, module=1.5, rail="core"):
    """Frameless glass on a slim base rail with a bronze handrail. As a detail the handrail is not
    mirrored in the pool, where such a thin line would look like a cable in the water."""
    tag = m.tag
    for (xa, ya), (xb, yb) in zip(points[:-1], points[1:]):
        along_x = abs(xb - xa) > abs(yb - ya)
        x0, x1, y0, y1 = min(xa, xb), max(xa, xb), min(ya, yb), max(ya, yb)
        t = 0.022
        if along_x:
            m.box(x0, x1, y0 - t, y0 + t, z, z + 0.05, "Bronze", "xXyYZ", dens=0.4)
            m.tag = rail
            m.box(x0, x1, y0 - t, y0 + t, z + h - 0.02, z + h, "Bronze", "xXyYzZ", dens=0.4)
        else:
            m.box(x0 - t, x0 + t, y0, y1, z, z + 0.05, "Bronze", "xXyYZ", dens=0.4)
            m.tag = rail
            m.box(x0 - t, x0 + t, y0, y1, z + h - 0.02, z + h, "Bronze", "xXyYzZ", dens=0.4)
        m.tag = tag
        length = (x1 - x0) if along_x else (y1 - y0)
        n = max(1, round(length / module))
        for i in range(n):
            a = i * length / n + 0.006
            w = length / n - 0.012
            if along_x:
                GLASS.append(((x0 + a, y0, z + 0.05), (w, 0, 0), (0, 0, h - 0.07), 1))
            else:
                GLASS.append(((x0, y0 + a, z + 0.05), (0, w, 0), (0, 0, h - 0.07), 1))


def curtain(m, x0, x1, y, z0, z1, waves=None, amp=0.055, axis="x", col=None):
    """Falling folds; a little deeper at the hem than at the rail."""
    waves = waves or max(2, round(abs(x1 - x0) / 0.15))
    n = waves * 6
    t = np.linspace(0, 1, n + 1)
    rows = [0.0, 0.5, 1.0]
    P = np.zeros((n + 1, len(rows), 3))
    for j, v in enumerate(rows):
        a = amp * (1.15 - 0.95 * v)  # gathered at the rail
        wob = 0.25 * np.sin(t * 5.1 + 1.0) + 0.2 * np.sin(t * 11.3)
        off = a * np.sin(t * waves * 2 * math.pi + wob * (1 - 0.6 * v))
        run = x0 + (x1 - x0) * t
        P[:, j, 0] = run if axis == "x" else y + off
        P[:, j, 1] = y + off if axis == "x" else run
        P[:, j, 2] = z0 + (z1 - z0) * v
    m.patch(P, "Curtain", smooth=True, dens=0.6, col=col)


# -- the house --------------------------------------------------------------


def base(m):
    m.tag = "core"
    T = "Travertine"
    # Garden wall of the lower level, with a long slot window.
    wall_y(m, FRONT, BX0, SX0, -6.4, -0.04, T, holes=[(-5.2, 2.4, -2.45, -1.75)], reveal=0.3, reveal_mat="Bronze")
    glazing_y(m, FRONT + 0.3, -5.2, 2.4, -2.45, -1.75, 5, depth=0.06, bar=0.035, top=0.03, base=0.03)
    # what is behind the slot: the wine cellar, a warm wall with racks
    m.quad((-5.2, FRONT + 1.6, -2.9), (7.6, 0, 0), (0, 0, 1.6), "Plain", 0.5, WALL)
    m.quad((-5.2, FRONT + 1.6, -1.55), (7.6, 0, 0), (0, -1.3, 0), "Plain", 0.4, PLASTER)
    m.quad((-5.2, FRONT + 0.3, -2.9), (7.6, 0, 0), (0, 1.3, 0), "Plain", 0.3, WALL)
    m.quad((-5.2, FRONT + 0.3, -2.9), (0, 1.3, 0), (0, 0, 1.4), "Plain", 0.4, WALL)
    m.quad((2.4, FRONT + 1.6, -2.9), (0, -1.3, 0), (0, 0, 1.4), "Plain", 0.4, WALL)
    for i in range(16):
        x = -5.0 + i * 0.47
        m.box(x, x + 0.03, FRONT + 1.3, FRONT + 1.6, -2.9, -1.6, "Plain", "xXy", 0.4, OAK)
    m.box(-5.2, 2.4, FRONT + 1.3, FRONT + 1.6, -2.2, -2.17, "Plain", "yzZ", 0.4, OAK)
    m.quad((BX0, 9, -6.4), (0, -18, 0), (0, 0, 6.36), T, 0.6)
    # terrace edge: a slab 4 cm thick with a drip edge
    for x0, x1 in ((BX0 - 0.03, PX0 - 0.35), (PX1 + 0.35, SX0)):
        m.quad((x0, FRONT - 0.03, -0.04), (x1 - x0, 0, 0), (0, 0, 0.04), "Paving")
        m.quad((x0, FRONT, -0.04), (x1 - x0, 0, 0), (0, -0.03, 0), "Paving", 0.5)
    for x0, x1 in ((PX0 - 0.35, PX0), (PX1, PX1 + 0.35)):  # and the ends of the coping next to the weir
        m.quad((x0, FRONT - 0.03, -0.045), (x1 - x0, 0, 0), (0, 0, 0.045), T, 0.8)
        m.quad((x0, FRONT, -0.045), (x1 - x0, 0, 0), (0, -0.03, 0), T, 0.5)
    m.quad((BX0 - 0.03, -0.8, -0.04), (0, FRONT - 0.03 + 0.8, 0), (0, 0, 0.04), "Paving", 0.6)

    # terrace floor around the pool
    f = lambda x0, x1, y0, y1, d=1.0: m.quad((x0, y0, 0), (x1 - x0, 0, 0), (0, y1 - y0, 0), "Paving", d)
    f(BX0 - 0.03, PX0 - 0.35, FRONT - 0.03, -0.8)
    f(PX0 - 0.35, PX1 + 0.35, PY1 + 0.35, 0.0)
    f(PX1 + 0.35, BX1, FRONT - 0.03, 0.0)
    f(LX1, BX1, 0.0, 8.0, 0.6)
    # pool coping: one stone wide, with a slot gutter towards the water
    g = 0.03
    for x0, x1, y0, y1 in ((PX0 - 0.35, PX1 + 0.35, PY1 + g, PY1 + 0.35), (PX0 - 0.35, PX0 - g, FRONT - 0.03, PY1 + g), (PX1 + g, PX1 + 0.35, FRONT - 0.03, PY1 + g)):
        m.quad((x0, y0, 0), (x1 - x0, 0, 0), (0, y1 - y0, 0), T)
    m.quad((PX0 - g, PY1 + g, -0.12), (PX1 - PX0 + 2 * g, 0, 0), (0, 0, 0.12), "PoolStone", 0.4)
    m.quad((PX0 - g, PY0, -0.12), (0, PY1 + g - PY0, 0), (0, 0, 0.12), "PoolStone", 0.4)
    m.quad((PX1 + g, PY1 + g, -0.12), (0, PY0 - PY1 - g, 0), (0, 0, 0.12), "PoolStone", 0.4)
    # basin
    P, d = "PoolStone", -1.5
    m.quad((PX0, PY0, d), (PX1 - PX0, 0, 0), (0, PY1 - PY0, 0), P, 0.6)
    m.quad((PX0, PY1, d), (PX1 - PX0, 0, 0), (0, 0, -d - 0.06), P, 0.6)
    m.quad((PX1, PY0, d), (PX0 - PX1, 0, 0), (0, 0, -d - 0.05), P, 0.5)
    m.quad((PX0, PY0, d), (0, PY1 - PY0, 0), (0, 0, -d - 0.06), P, 0.6)
    m.quad((PX1, PY1, d), (0, PY0 - PY1, 0), (0, 0, -d - 0.06), P, 0.6)
    for i in range(4):  # steps into the water
        z = -0.32 - 0.29 * i
        m.box(PX1 - 0.45 * (i + 1), PX1 - 0.45 * i, PY1 - 1.7, PY1, d, z, P, "xyZ", 0.6)
    # infinity edge: weir, wet face and catch channel
    m.quad((PX0, FRONT, -0.035), (PX1 - PX0, 0, 0), (0, PY0 - FRONT, 0), "WetStone", 0.6)
    m.quad((PX0, FRONT - 0.005, -0.6), (PX1 - PX0, 0, 0), (0, 0, 0.565), "WetStone", 0.8)
    m.box(PX0 - 0.12, PX1 + 0.12, FRONT - 0.5, FRONT - 0.38, -0.74, -0.36, T, "xXyYZ")
    m.box(PX0 - 0.12, PX0, FRONT - 0.38, FRONT, -0.74, -0.36, T, "xXZ")
    m.box(PX1, PX1 + 0.12, FRONT - 0.38, FRONT, -0.74, -0.36, T, "xXZ")
    m.quad((PX0 - 0.12, FRONT, -0.74), (PX1 - PX0 + 0.24, 0, 0), (0, -0.5, 0), T, 0.6)
    m.quad((PX0, FRONT - 0.38, -0.56), (PX1 - PX0, 0, 0), (0, 0.38, 0), "WetStone", 0.5)
    for x in (PX0, PX1):  # ends of the weir against the terrace
        s = 1 if x == PX1 else -1
        m.quad((x, FRONT if s < 0 else PY0, -0.12), (0, (PY0 - FRONT) * (1 if s < 0 else -1), 0), (0, 0, 0.12), T, 0.5)

    balustrade(m, [(PX1 + 0.42, FRONT + 0.06), (SX0 - 0.1, FRONT + 0.06)], 0)
    balustrade(m, [(PX0 - 0.42, FRONT + 0.06), (BX0 + 0.06, FRONT + 0.06), (BX0 + 0.06, -0.9)], 0, rail="detail")


def steps(m):
    m.tag = "core"
    rise, tread = 0.16, 0.35
    front = lambda j: (-16.5 + tread * (j - 1)) if j <= 10 else (-12.15 + tread * (j - 11))
    for j in range(1, 21):
        z = LOW + rise * j
        y0 = front(j)
        y1 = front(j + 1) if j < 20 else FRONT
        if j < 20:
            m.quad((SX0, y0 - 0.03, z), (SX1 - SX0, 0, 0), (0, y1 - y0 + 0.03, 0), "Paving")
        m.quad((SX0, y0 - 0.03, z - 0.05), (SX1 - SX0, 0, 0), (0, 0, 0.05), "Paving")
        m.quad((SX0, y0, z - 0.05), (SX1 - SX0, 0, 0), (0, -0.03, 0), "Paving", 0.5)
        m.quad((SX0, y0, z - rise), (SX1 - SX0, 0, 0), (0, 0, rise - 0.05), "Travertine")
        if j < 20:
            m.quad((SX1, y0 - 0.03, z - 0.05), (0, y1 - y0 + 0.03, 0), (0, 0, 0.05), "Paving", 0.6)
    # the side below the steps as one sheet with a stepped outline, so that the light on it has no joints
    ys = np.array([front(j) for j in range(1, 21)])
    zs = np.array([LOW - 0.1] + [LOW + rise * j - 0.05 for j in range(1, 20)])
    sheet = np.stack([np.full((20, 20), SX1), *np.meshgrid(ys, zs, indexing="ij")], axis=2)
    m.patch(sheet, "Travertine", cells=np.arange(19)[:, None] >= np.arange(19)[None, :])
    # cheek walls on the garden side, in two blocks
    m.box(SX0 - 0.4, SX0, -12.6, FRONT, -5.2, 0.0, "Travertine", "xXyZ")
    m.box(SX0 - 0.4, SX0, -17.0, -12.6, -5.4, -1.6, "Travertine", "xXyZ")
    # slim handrail on the open side
    x = SX1 - 0.09
    rail = [(x, -16.6, LOW + 1.0), (x, front(10), LOW + 1.0 + rise * 9.4), (x, -12.2, LOW + 1.0 + rise * 9.6), (x, FRONT - 0.1, 0.98), (x, FRONT + 0.1, 1.0)]
    m.tube(rail, 0.018, 6, "Bronze", 0.3)
    for j in (1, 4, 7, 10, 11, 14, 17, 20):
        y = front(j) + 0.17 if j < 20 else FRONT + 0.05
        top = np.interp(y, [p[1] for p in rail], [p[2] for p in rail])
        m.tube([(x, y, LOW + rise * j), (x, y, top)], 0.011, 5, "Bronze", 0.3)
    balustrade(m, [(SX1 + 0.05, FRONT - 0.1), (CX0, FRONT - 0.1)], 0.0)


def stone_block(m):
    m.tag = "core"
    T = "Travertine"
    top = 3.66
    wall_y(m, -0.8, BX0, LX0, 0, top, T, holes=[(-12.0, -9.7, 0.0, 2.7)], reveal=0.4, reveal_mat="Bronze")
    glazing_y(m, -0.4, -12.0, -9.7, 0.0, 2.7, 1)
    m.quad((LX0, -0.8, 0), (0, 0.8, 0), (0, 0, SOF), T)  # return next to the living glass
    m.quad((LX0, 0, 0), (0, 5.1, 0), (0, 0, SOF), T)  # the same wall goes on inside
    m.quad((BX0, 9, 0), (0, -9.8, 0), (0, 0, top), T, 0.7)
    # parapet and roof
    m.box(BX0 - 0.02, UX0, -0.82, -0.5, top, top + 0.035, "Bronze", "yYZz", 0.4)
    m.box(BX0 - 0.02, BX0 + 0.3, -0.5, 8.4, top, top + 0.035, "Bronze", "xXZz", 0.4)
    m.quad((BX0, -0.8, 3.42), (UX0 - BX0, 0, 0), (0, 9.2, 0), "Concrete", 0.4)
    m.quad((UX0, -0.5, 3.42), (BX0 - UX0, 0, 0), (0, 0, top - 3.42), "Concrete", 0.4)
    # study behind the tall window
    m.quad((-12.4, 3.4, 0), (3.4, 0, 0), (0, 0, 2.9), "Plain", 0.7, OAK)
    m.quad((-12.4, -0.4, 0.0), (3.4, 0, 0), (0, 3.8, 0), "Paving", 0.6)
    m.quad((-12.4, 3.4, 2.9), (3.4, 0, 0), (0, -3.8, 0), "Plain", 0.6, PLASTER)
    m.quad((-12.4, -0.4, 0), (0, 3.8, 0), (0, 0, 2.9), "Plain", 0.6, WALL)
    m.quad((-9.0, 3.4, 0), (0, -3.8, 0), (0, 0, 2.9), "Plain", 0.6, WALL)
    # skylight lantern
    m.box(-12.2, -10.2, 1.0, 3.0, 3.42, 3.72, "Bronze", "xXyZ", 0.4)
    GLASS.append(((-12.16, 1.04, 3.98), (1.92, 0, 0), (0, 1.92, 0), 0))
    for o, u in (((-12.2, 1.0, 3.72), (2, 0, 0)), ((-10.2, 1.0, 3.72), (0, 2, 0))):
        GLASS.append((o, u, (0, 0, 0.26), 0))
    m.box(-12.23, -10.17, 0.97, 3.03, 3.98, 4.01, "Bronze", "xXyz", 0.4)

    # chimney: a free-standing slab of stone with the open fire towards the pool
    x0, x1, y0, y1, h = -8.7, -6.8, -1.55, -0.8, 7.7
    fx0, fx1, fz0, fz1 = -8.4, -7.1, 0.5, 1.08
    wall_y(m, y0, x0, x1, 0, h, T, holes=[(fx0, fx1, fz0, fz1)], reveal=0.5, reveal_mat="Bronze")
    m.quad((fx0, y0 + 0.5, fz0), (fx1 - fx0, 0, 0), (0, 0, fz1 - fz0), "Bronze", 0.8)
    m.quad((x1, y0, 0), (0, y1 - y0, 0), (0, 0, h), T)
    m.quad((x0, y1, 0), (0, y0 - y1, 0), (0, 0, h), T)
    m.quad((x1, y1, top), (x0 - x1, 0, 0), (0, 0, h - top), T, 0.6)
    m.box(x0 - 0.02, x1 + 0.02, y0 - 0.02, y1 + 0.02, h + 0.1, h + 0.14, "Bronze", "xXyYzZ", 0.4)
    m.box(x0 + 0.12, x1 - 0.12, y0 + 0.12, y1 - 0.12, h, h + 0.1, "Bronze", "xXyY", 0.4)
    # hearth: a floating stone bench along the wall
    m.box(-9.5, -3.4, -2.05, y0 + 0.02, 0.34, 0.46, T, "xXyzZ", bevel=0.008)
    m.box(-9.5, -8.7, y0, y1, 0.34, 0.46, T, "xyzZ")
    m.box(-6.8, -3.4, y0, y1, 0.34, 0.46, T, "XyzZ")
    for i, (x, y, r, a) in enumerate(((-7.95, -1.28, 0.05, 8), (-7.6, -1.32, 0.055, -14), (-7.75, -1.22, 0.045, 24))):
        c, s = math.cos(math.radians(a)) * 0.3, math.sin(math.radians(a)) * 0.3
        m.tube([(x - c, y - s * 0.4, 0.55 + i * 0.045), (x + c, y + s * 0.4, 0.56 + i * 0.045)], r, 7, "Plain", 0.6, plain("#3a2a20"))
    # stacked firewood beside the hearth, under the bench
    rng = np.random.default_rng(4)
    for i in range(24):
        x = -5.9 + (i % 12) * 0.115 + (0.057 if i >= 12 else 0)
        m.cyl_y(x, -1.95, -1.6, 0.075 + (i // 12) * 0.1, 0.045 + rng.random() * 0.01, 7, "Plain", 0.5, plain(["#a57c53", "#b48a5e", "#8f6844"][i % 3], 0.5))


def upper_slabs(m):
    """The floating storey: two thin concrete slabs, timber on every underside."""
    m.tag = "core"
    C, r = "Concrete", 0.14
    # floor slab with a drip edge, the soffit set back by 3 cm
    z0 = SOF - 0.03
    m.quad((UX0, UY0, z0), (UX1 - UX0, 0, 0), (0, 0, UP - 0.02 - z0), C)
    m.quad((UX1, UY0, z0), (0, UY1 - UY0, 0), (0, 0, UP - 0.02 - z0), C)
    m.quad((UX0, UY1, z0), (0, UY0 - UY1, 0), (0, 0, UP - 0.02 - z0), C)
    m.quad((UX0, UY0 + r, z0), (UX1 - UX0, 0, 0), (0, -r, 0), C, 0.8)
    m.quad((UX1 - r, UY1, z0), (r, 0, 0), (0, UY0 + r - UY1, 0), C, 0.8)
    m.quad((UX0, -0.8, z0), (r, 0, 0), (0, UY0 + r + 0.8, 0), C, 0.8)
    m.quad((UX1 - r, UY0 + r, z0), (UX0 - UX1 + 2 * r, 0, 0), (0, 0, 0.03), C, 0.4)
    m.quad((UX1 - r, UY1, z0), (0, UY0 + r - UY1, 0), (0, 0, 0.03), C, 0.4)
    # timber soffit; it runs on through the glass as the ceiling of the living room
    m.quad((UX0 + r, 0, SOF), (UX1 - UX0 - 2 * r, 0, 0), (0, UY0 + r, 0), "Timber")
    m.quad((LX1, 5.2, SOF), (UX1 - r - LX1, 0, 0), (0, -5.2, 0), "Timber")
    # roof slab
    z0 = CEIL2 - 0.03
    m.quad((UX0, UY0, z0), (UX1 - UX0, 0, 0), (0, 0, ROOF - z0), C)
    m.quad((UX1, UY0, z0), (0, UY1 - UY0, 0), (0, 0, ROOF - z0), C)
    m.quad((UX0, UY1, z0), (0, UY0 - UY1, 0), (0, 0, ROOF - z0), C)
    m.quad((UX0, UY0 + r, z0), (UX1 - UX0, 0, 0), (0, -r, 0), C, 0.8)
    m.quad((UX1 - r, UY1, z0), (r, 0, 0), (0, UY0 + r - UY1, 0), C, 0.8)
    m.quad((UX1 - r, UY0 + r, z0), (UX0 - UX1 + 2 * r, 0, 0), (0, 0, 0.03), C, 0.4)
    m.quad((UX1 - r, UY1, z0), (0, UY0 + r - UY1, 0), (0, 0, 0.03), C, 0.4)
    m.box(UX0 - 0.015, UX1 + 0.015, UY0 - 0.015, UY0 + 0.3, ROOF, ROOF + 0.035, "Bronze", "xXyYzZ", 0.4)
    m.box(UX1 - 0.3, UX1 + 0.015, UY0 + 0.3, UY1, ROOF, ROOF + 0.035, "Bronze", "xXzZ", 0.4)
    m.box(UX0 - 0.015, UX0 + 0.3, UY0 + 0.3, UY1, ROOF, ROOF + 0.035, "Bronze", "xXzZ", 0.4)
    m.quad((UX0, UY0, ROOF - 0.12), (UX1 - UX0, 0, 0), (0, UY1 - UY0, 0), C, 0.25)


def upper(m):
    m.tag = "core"
    lx, gy, gx = 4.2, -1.6, 9.2  # loggia: west end, glass line facing the garden, glass line facing east
    # west gable
    m.quad((UX0, UY1, UP - 0.02), (0, UY0 - UY1 + 0.2, 0), (0, 0, CEIL2 - UP + 0.02), "Slats")
    m.box(UX0, UX0 + 0.2, UY0 + 0.2, UY0 + 0.22, UP - 0.02, CEIL2 - 0.03, "Slats", "yX", 0.8)
    # glass flush with the slab edge
    glazing_y(m, UY0 + 0.24, UX0 + 0.2, lx, UP, CEIL2, 6)
    # loggia: timber cheek, deck, ceiling, glass set back
    m.quad((lx, UY0 + 0.24, UP), (0, gy - UY0 - 0.24, 0), (0, 0, CEIL2 - UP), "Slats")
    m.quad((lx, UY0, UP), (UX1 - lx, 0, 0), (0, gy - UY0 + 0.1, 0), "Paving")
    m.quad((gx - 0.1, gy + 0.1, UP), (UX1 - gx + 0.1, 0, 0), (0, UY1 - gy - 0.1, 0), "Paving", 0.7)
    m.quad((lx, gy + 0.1, CEIL2), (UX1 - 0.14 - lx, 0, 0), (0, UY0 + 0.14 - gy - 0.1, 0), "Timber")
    m.quad((gx - 0.1, UY1, CEIL2), (UX1 - 0.14 - gx + 0.1, 0, 0), (0, gy + 0.1 - UY1, 0), "Timber", 0.8)
    glazing_y(m, gy, lx, gx, UP, CEIL2, 3)
    glazing_x(m, gx, gy, 3.2, UP, CEIL2, 3)
    m.quad((gx, 3.2, UP), (0, UY1 - 3.2, 0), (0, 0, CEIL2 - UP), "Slats", 0.8)
    balustrade(m, [(lx + 0.02, UY0 + 0.06), (UX1 - 0.06, UY0 + 0.06), (UX1 - 0.06, UY1)], UP, h=1.05)

    # rooms
    f, c = 0.55, UP
    m.quad((UX0 + 0.2, UY0 + 0.3, UP), (lx - UX0 - 0.2, 0, 0), (0, 6.0, 0), "Plain", f, OAK)
    m.quad((lx, gy, UP), (gx - lx, 0, 0), (0, 6.0, 0), "Plain", f, OAK)
    m.quad((UX0 + 0.2, 2.2, CEIL2), (lx - UX0 - 0.2, 0, 0), (0, UY0 + 0.3 - 2.2, 0), "Plain", 0.8, PLASTER)
    m.quad((lx, 4.4, CEIL2), (gx - lx, 0, 0), (0, gy - 4.4, 0), "Plain", 0.8, PLASTER)
    m.quad((UX0 + 0.2, 2.2, UP), (lx - UX0 - 0.2, 0, 0), (0, 0, CEIL2 - UP), "Plain", 0.7, WALL)
    m.quad((lx, 4.4, UP), (gx - lx, 0, 0), (0, 0, CEIL2 - UP), "Plain", 0.7, WALNUT)
    m.quad((UX0 + 0.2, UY0 + 0.3, UP), (0, 6, 0), (0, 0, CEIL2 - UP), "Plain", 0.5, WALL)
    m.quad((lx, 2.2, UP), (0, UY0 + 0.3 - 2.2, 0), (0, 0, CEIL2 - UP), "Plain", 0.5, WALL)
    m.quad((lx + 0.02, gy, UP), (0, 6, 0), (0, 0, CEIL2 - UP), "Plain", 0.5, WALL)
    # a wall between the two rooms in the long part
    m.box(-0.7, -0.58, UY0 + 0.5, 2.2, UP, CEIL2, "Plain", "xXy", 0.5, WALL)
    lamp("area", (-2.8, 2.0, CEIL2 - 0.05), 60, "up", (4.0, 0.08), (-2.8, 2.18, UP))
    lamp("area", (1.8, 2.0, CEIL2 - 0.05), 60, "up", (4.4, 0.08), (1.8, 2.18, UP))
    lamp("area", (6.7, 4.2, CEIL2 - 0.05), 60, "up", (4.6, 0.08), (6.7, 4.38, UP))
    # sheer curtains
    for x0, x1 in ((-4.95, -4.1), (-1.6, -0.8), (-0.45, 0.35), (3.2, 4.1)):
        curtain(m, x0, x1, UY0 + 0.62, UP + 0.02, CEIL2 - 0.02)
    curtain(m, 4.35, 5.2, gy + 0.36, UP + 0.02, CEIL2 - 0.02)
    curtain(m, 2.4, 3.1, gx - 0.36, UP + 0.02, CEIL2 - 0.02, axis="y")

    m.tag = "detail"
    bed(m, 6.7, 2.9, UP)
    with m.at(1.9, 0.6, UP):
        bed_simple(m)
    # reading chair and a lamp behind the flush glass
    with m.at(-3.3, -1.6, UP, rot=150):
        armchair(m, WOOL)
    globe(m, -2.4, -1.3, UP + 1.5, 0.15, "up", stem=UP)
    globe(m, 2.4, -0.6, UP + 2.05, 0.17, "up", cable=CEIL2)
    books(m, -4.7, -1.0, 2.2, UP + 0.05, 5, 0.5)
    # what the evening shows from the garden side: books on the west wall, a painting on the wall between the rooms
    with m.at(UX0 + 0.2, -0.75, 0, rot=90):
        books(m, -1.9, 1.9, 0, UP + 0.05, 5, 0.5)
    with m.at(-0.58, -1.0, UP + 1.55, rot=90):
        painting(m, 1.9, 1.5, "#dfd6c4", [
            (((0.08, 0.10), (0.92, 0.08), (0.91, 0.44), (0.09, 0.47)), "#8c4a2f"),
            (((0.08, 0.53), (0.50, 0.52), (0.49, 0.90), (0.10, 0.91)), "#24332f"),
            (((0.57, 0.55), (0.91, 0.53), (0.91, 0.88), (0.58, 0.90)), "#c39a57"),
        ])
    # a large picture above the bed: three calm fields
    with m.at(1.9, 2.2, UP + 1.85):
        painting(m, 3.0, 1.2, "#e3dccd", [
            ([(0.095, 0.155), (0.483, 0.155), (0.483, 0.845), (0.095, 0.845)], "#35504f"),
            ([(0.399, 0.284), (0.838, 0.284), (0.838, 0.759), (0.399, 0.759)], "#b4683f"),
        ], depth=0.05, rim=0.02)
    m.tag = "core"


def living(m):
    m.tag = "core"
    P = "Plain"
    m.quad((LX0, 0, 0), (LX1 - LX0, 0, 0), (0, LY1, 0), "Paving")
    # the ceiling is one sheet, so that no joint shows in it; the corner behind the stairs is left out
    m.patch([[(x, y, SOF) for y in (LY1, 5.2, 0)] for x in (LX0, 2.4, LX1)], "Timber", cells=np.array([[False, True], [True, True]]))
    glazing_y(m, 0, LX0, LX1, 0, SOF, 5, open_=3, depth=0.12)
    glazing_x(m, LX1, 0, 5.2, 0, SOF, 2, depth=0.12)
    # east wall beyond the glass, stone outside
    m.quad((LX1, 5.2, 0), (0, LY1 - 5.2, 0), (0, 0, SOF), "Travertine", 0.8)
    m.quad((LX1 - 0.12, LY1, 0), (0, 5.2 - LY1, 0), (0, 0, SOF), P, 0.8, WALL)
    # back wall of the kitchen and stairs in dark oak, and its return
    m.quad((LX0, 5.1, 0), (5.4, 0, 0), (0, 0, SOF), P, 1.0, WALNUT)
    m.quad((2.4, 5.1, 0), (0, LY1 - 5.1, 0), (0, 0, SOF), P, 0.8, WALL)
    # living room wall with a window to the courtyard
    wall_y(m, LY1, 2.4, LX1, 0, SOF, P, holes=[(2.7, 4.5, 0.0, 2.6)], col=WALL)
    glazing_y(m, LY1 + 0.05, 2.7, 4.5, 0, 2.6, 1, kind=2)
    h = 2.25  # low enough to show the wood and the sky above it
    m.quad((1.5, 12.4, -0.05), (4.4, 0, 0), (0, 0, h + 0.05), "Travertine", 0.7)
    m.quad((1.5, LY1 + 0.1, -0.05), (0, 4.3, 0), (0, 0, h + 0.05), "Travertine", 0.6)
    m.quad((5.9, 12.4, -0.05), (0, -4.3, 0), (0, 0, h + 0.05), "Travertine", 0.6)
    m.box(1.2, 6.2, 12.37, 12.7, h, h + 0.04, "Paving", "yZ", 0.5)
    m.box(1.2, 1.53, LY1 + 0.1, 12.37, h, h + 0.04, "Paving", "XZ", 0.4)
    m.box(5.87, 6.2, LY1 + 0.1, 12.37, h, h + 0.04, "Paving", "xZ", 0.4)
    m.quad((1.5, LY1 + 0.1, -0.02), (4.4, 0, 0), (0, 4.3, 0), "Paving", 0.4)

    # shelf wall: niches with a warm back light
    x0, x1, y = 6.0, 9.4, LY1
    m.box(x0, x1, y - 0.36, y, 0.0, 0.5, P, "xXyZ", 0.8, DARKOAK)
    for z in (0.95, 1.4, 1.85, 2.3, 2.75):
        m.box(x0, x1, y - 0.34, y, z - 0.03, z, P, "xXyzZ", 0.8, OAK)
    for x in (6.0, 6.85, 8.5, 9.37):
        m.box(x, x + 0.03, y - 0.34, y, 0.5, 2.72, P, "xXy", 0.8, OAK)
    curtain(m, -2.9, -2.1, 0.42, 0.02, SOF - 0.02, col=None)
    curtain(m, 9.0, 9.75, 0.42, 0.02, SOF - 0.02)
    curtain(m, 4.4, 5.1, 9.6, 0.02, SOF - 0.02, axis="y")

    # stairs against the oak wall
    n = 19
    for i in range(n):
        z = (i + 1) * UP / (n + 1)
        x = 2.05 - i * 0.262
        m.box(x - 0.3, x, 4.05, 5.1, z - 0.055, z, P, "xXyzZ", 0.8, OAK)
    m.box(-3.0, 2.2, 3.98, 4.0, 0.0, 0.02, "Bronze", "yZ", 0.2)
    GLASS.append(((2.05, 4.02, 0.06), (-4.9, 0, 0), (0, 0, 2.9), 2))

    # kitchen: island with stools, tall units on the stone wall
    m.box(-2.2, 0.8, 2.0, 2.95, 0.1, 0.86, P, "xXyY", 1.0, DARKOAK)
    m.box(-2.15, 0.75, 2.05, 2.9, 0.0, 0.1, P, "xXy", 0.4, BLACK)
    m.box(-2.26, 0.86, 1.75, 3.0, 0.86, 0.92, P, "xXyYzZ", 1.0, WHITE, bevel=0.006)
    m.box(-3.0, -2.4, 0.9, 3.7, 0.0, 2.5, P, "XyYZ", 0.9, DARKOAK)

    sofa(m, 7.3, 5.4, rot=0)
    with m.at(5.35, 2.4, 0, rot=-38):
        armchair(m, OCHRE)
    with m.at(9.15, 2.2, 0, rot=32):
        armchair(m, WOOL)
    m.box(5.4, 9.3, 2.0, 5.6, 0.004, 0.018, P, "xXyYZ", 0.9, RUG)
    # low table: a thick round of stone and a smaller one in oak
    m.lathe(7.2, 3.35, [(0.34, 0.02), (0.36, 0.04), (0.38, 0.28), (0.56, 0.29), (0.58, 0.31), (0.58, 0.34), (0.56, 0.36)], 32, P, 0.9, plain("#cbbfac", 0.75))
    m.disc(7.2, 3.35, 0.36, 0.56, P, 0.9, plain("#cbbfac", 0.75))
    m.lathe(8.05, 3.75, [(0.03, 0.02), (0.03, 0.42), (0.3, 0.43), (0.31, 0.455), (0.305, 0.46)], 32, P, 0.8, WALNUT)
    m.disc(8.05, 3.75, 0.46, 0.305, P, 0.8, WALNUT)
    dining(m, 2.6, 2.05)
    # a large painting on the wall beside the sofa, a smaller one behind it
    with m.at(2.4, 6.5, 1.58, rot=90):
        painting(m, 2.0, 1.42, "#e4dccb", [
            (((0.06, 0.08), (0.54, 0.06), (0.53, 0.52), (0.08, 0.55)), "#2c423c"),
            (((0.59, 0.29), (0.93, 0.27), (0.94, 0.84), (0.60, 0.87)), "#b5633a"),
            (((0.13, 0.61), (0.47, 0.59), (0.46, 0.92), (0.15, 0.93)), "#cdb889"),
            (((0.61, 0.10), (0.90, 0.09), (0.89, 0.20), (0.62, 0.22)), "#1f1d1b"),
        ])
    with m.at(9.86, 6.6, 1.55, rot=-90):
        painting(m, 1.5, 1.1, "#e3dccd", [
            ([(0.19, 0.17), (0.54, 0.17), (0.54, 0.69), (0.19, 0.69)], "#9c5a3c"),
            ([(0.42, 0.29), (0.75, 0.29), (0.75, 0.83), (0.42, 0.83)], "#38443f"),
        ], depth=0.035, rim=0.02)


def books(m, x0, x1, y, z0, rows, step):
    """Open shelves on a wall that faces the garden, filled with books and a few pots."""
    P = "Plain"
    rng = np.random.default_rng(31)
    top = z0 + rows * step
    m.box(x0, x1, y - 0.3, y, z0 - 0.05, z0, P, "xXyzZ", 0.5, OAK)
    for i in range(1, rows + 1):
        m.box(x0, x1, y - 0.3, y, z0 + i * step - 0.028, z0 + i * step, P, "xXyzZ", 0.5, OAK)
    n = max(2, round((x1 - x0) / 0.95))
    for x in np.linspace(x0, x1 - 0.028, n + 1):
        m.box(x, x + 0.028, y - 0.3, y, z0, top, P, "xXy", 0.5, OAK)
    tones = ["#d8cfbf", "#8c7a66", "#3c4a4a", "#b08a5b", "#e8e2d6", "#6e3f2c", "#50554b", "#c4b49c", "#22211f", "#a8a294"]
    for i in range(rows):
        z = z0 + i * step
        x = x0 + 0.05
        while x < x1 - 0.2:
            for _ in range(int(rng.integers(2, 8))):
                w, h = 0.03 + rng.random() * 0.05, step * (0.5 + rng.random() * 0.3)
                if x + w > x1 - 0.05:
                    break
                m.box(x, x + w, y - 0.26, y - 0.06, z, z + h, P, "xXyZ", 0.4, plain(tones[int(rng.integers(len(tones)))]))
                x += w + 0.003
            x += 0.06 + rng.random() * 0.3


def furniture_detail(m):
    m.tag = "detail"
    P = "Plain"
    rng = np.random.default_rng(11)
    # books and pots on the shelves
    tones = ["#d8cfbf", "#8c7a66", "#3c4a4a", "#b08a5b", "#e8e2d6", "#6e3f2c", "#50554b", "#c4b49c", "#22211f"]
    for z in (0.95, 1.4, 1.85, 2.3):
        for a, b in ((6.06, 6.8), (6.92, 8.45), (8.56, 9.32)):
            x = a + rng.random() * 0.15
            while x < b - 0.12:
                kind = rng.random()
                if kind < 0.62:
                    for _ in range(int(rng.integers(3, 9))):
                        w, h, d = 0.018 + rng.random() * 0.028, 0.2 + rng.random() * 0.12, 0.16 + rng.random() * 0.07
                        if x + w > b:
                            break
                        m.box(x, x + w, LY1 - 0.31, LY1 - 0.31 + d, z, z + h, P, "xXyZ", 0.5, plain(tones[int(rng.integers(len(tones)))]))
                        x += w + 0.002
                    x += 0.05 + rng.random() * 0.12
                elif kind < 0.85:
                    r = 0.05 + rng.random() * 0.05
                    h = 0.12 + rng.random() * 0.18
                    m.lathe(x + r, LY1 - 0.19, [(r * 0.6, z), (r, z + h * 0.4), (r * 0.75, z + h * 0.8), (r * 0.4, z + h), (r * 0.42, z + h * 1.06)], 14, P, 0.6, plain(["#d9d2c4", "#7b6a58", "#2d2b29", "#b8a184"][int(rng.integers(4))], 0.75))
                    x += 2 * r + 0.1
                else:
                    x += 0.2
    # things on tables
    bowl(m, 6.98, 3.3, 0.36, 0.19, 0.07, plain("#3b3530", 0.75))
    for i in range(3):
        m.box(7.35 + i * 0.01, 7.62 - i * 0.01, 3.4, 3.6, 0.36 + i * 0.028, 0.386 + i * 0.028, P, "xXyYZ", 0.5, plain(["#e8e2d6", "#8c3f2a", "#cfc4b0"][i]))
    vase(m, 2.95, 2.1, 0.76, 0.3)
    bowl(m, 1.9, 2.05, 0.76, 0.21, 0.085, STONEWARE)
    fruit(m, 1.9, 2.05, 0.775, 0.21, 6, plain("#d9a62e", 0.75), seed=4)
    bowl(m, -1.4, 2.4, 0.92, 0.19, 0.09, plain("#7f8a78", 0.75))
    m.cyl(0.35, 2.55, 0.92, 1.2, 0.045, 12, P, col=BLACK, dens=0.5)
    m.tube([(-0.55, 2.62, 0.92), (-0.55, 2.62, 1.26), (-0.55, 2.56, 1.31), (-0.55, 2.45, 1.31), (-0.55, 2.41, 1.27)], 0.014, 8, "Bronze", 0.4)
    # floor lamp beside the sofa: slim stem, linen shade
    m.cyl(9.35, 5.7, 0.0, 0.025, 0.15, 20, "Bronze", dens=0.5)
    m.tube([(9.35, 5.7, 0.02), (9.35, 5.7, 1.45)], 0.011, 6, "Bronze", 0.4)
    m.lathe(9.35, 5.7, [(0.24, 1.38), (0.2, 1.72)], 24, "Glow", 0.4, (0.3, 0, 0, 1), smooth=True)
    lamp("point", (9.35, 5.7, 1.52), 26, "in", 0.12)
    # side table with a vase next to the glass
    m.lathe(9.4, 1.38, [(0.13, 0.0), (0.13, 0.42), (0.205, 0.43), (0.21, 0.455), (0.205, 0.46)], 24, P, 0.7, WALNUT)
    m.disc(9.4, 1.38, 0.46, 0.205, P, 0.7, WALNUT, n=6)
    vase(m, 9.43, 1.35, 0.46, 0.24, plain("#cfc4b0", 0.75))


def bed(m, x, y, z):
    P = "Plain"
    with m.at(x, y, z):
        m.box(-1.5, 1.5, 1.36, 1.44, 0, 1.15, P, "xXyZ", 0.7, plain("#b7a990", 0.25))
        m.box(-0.95, 0.95, -0.75, 1.36, 0.12, 0.3, P, "xXy", 0.7, OAK)
        m.rbox(0, 0.3, 0.42, 1.8, 2.1, 0.26, 0.08, 2, P, "xXyZ", 0.8, WHITE)
        m.rbox(0, -0.05, 0.53, 1.92, 1.45, 0.12, 0.05, 2, P, "xXyYZ", 0.8, LINEN)
        for s in (-1, 1):
            m.rbox(s * 0.45, 1.12, 0.68, 0.72, 0.2, 0.44, 0.08, 2, P, "xXyYZ", 0.8, WHITE, puff=0.05, mid=2, tilt=-18)
            m.box(s * 1.25 - 0.22, s * 1.25 + 0.22, 1.0, 1.36, 0.28, 0.42, P, "xXyzZ", 0.6, WALNUT)
        globe(m, -1.25, 1.12, 0.62, 0.11, "up", stem=0.42)
        globe(m, 1.25, 1.12, 0.62, 0.11, "up", stem=0.42)


def bed_simple(m):
    P = "Plain"
    m.box(-0.9, 0.9, -1.0, 1.1, 0.1, 0.3, P, "xXy", 0.6, OAK)
    m.rbox(0, 0.05, 0.42, 1.7, 2.0, 0.24, 0.08, 2, P, "xXyZ", 0.7, WHITE)
    m.box(-1.2, 1.2, 1.1, 1.18, 0, 1.1, P, "xXyZ", 0.6, plain("#9a8a74", 0.25))


def globe(m, x, y, z, r, group, stem=None, cable=None):
    """Opal glass ball, on a stem or on a cable."""
    a = np.linspace(-88, 88, 13 if group == "in" else 9)
    m.lathe(x, y, [(r * math.cos(math.radians(t)), z + r * math.sin(math.radians(t))) for t in a], 28 if group == "in" else 18, "Glow", 0.3, (0.42, {"in": 0.0, "up": 0.5, "out": 1.0}[group], 0, 1))
    if stem is not None:
        m.tube([(x, y, stem), (x, y, z - r)], 0.008, 5, "Bronze", 0.3)
        m.cyl(x, y, stem, stem + 0.015, 0.07, 14, "Bronze", dens=0.3)
    if cable is not None:
        m.tube([(x, y, z + r), (x, y, cable)], 0.004, 4, "Bronze", 0.2)
    pos = V(x, y, z)
    for R, offset in reversed(m.frames):
        pos = R @ pos + offset
    lamp("point", tuple(pos), 16 * (r / 0.12) ** 1.5, group, r)


def sofa(m, x, y, rot=0):
    """Low three-seater facing the view, loose cushions, one throw."""
    P = "Plain"
    with m.at(x, y, 0, rot):
        w, d = 3.1, 1.02
        m.rbox(0, 0, 0.2, w, d, 0.2, 0.03, 2, P, "xXyYZ", 0.8, LINEN)
        for sx in (-1, 1):
            m.box(sx * (w / 2 - 0.12) - 0.02, sx * (w / 2 - 0.12) + 0.02, -0.4, -0.36, 0, 0.1, "Bronze", "xXyY", 0.2)
            m.rbox(sx * (w / 2 - 0.11), 0, 0.38, 0.22, d, 0.4, 0.07, 2, P, "xXyYZ", 0.9, LINEN, puff=0.01)
        m.rbox(0, d / 2 - 0.11, 0.5, w, 0.22, 0.56, 0.07, 2, P, "xXyYZ", 0.9, LINEN, puff=0.01)
        for i in range(3):
            cx = (i - 1) * 0.885
            m.rbox(cx, -0.13, 0.385, 0.875, 0.76, 0.17, 0.06, 2, P, "xXyYZ", 0.9, LINEN, puff=0.025, mid=4)
            m.rbox(cx, 0.24, 0.62, 0.86, 0.2, 0.42, 0.08, 2, P, "xXyYZ", 0.9, LINEN, puff=0.05, mid=4, tilt=-12)
        for cx, cy, c, r, k in ((-1.12, 0.02, OCHRE, 12, 7), (0.8, -0.1, WOOL, -14, 5), (1.17, 0.04, RUST, 8, 5)):
            m.rbox(cx, cy, 0.63, 0.44, 0.15, 0.42, 0.06, k // 2, P, "xXyYZ", 0.8, c, puff=0.05, mid=k, rot=r, tilt=-20)


def armchair(m, col):
    """Low round chair: a padded shell that wraps the seat, on four slim legs."""
    P = "Plain"
    m.cushion(0, 0, 0.29, 0.352, 0.17, P, 0.9, col)
    ends = np.array([0.0, 0.0025, 0.007, 0.0125, 0.0187])
    u = np.concatenate([ends, np.linspace(0.05, 0.95, 31), 1 - ends[::-1]])
    a = np.radians(-28 + 236 * u)
    close = np.clip(np.minimum(u, 1 - u) / 0.0187, 0, 1)
    t = 0.032 * np.sqrt(np.clip(1 - (1 - close) ** 2, 0, 1)) + 1e-4  # both ends are round
    top = 0.6 + 0.15 * np.sin(np.pi * u) ** 1.4 - (0.032 - t) * 0.6
    ring = []
    for d, z in [(1, None), (1, 0.5)] + [(math.cos(f), math.sin(f)) for f in np.linspace(0, math.pi, 7)] + [(-1, 0.5), (-1, None)]:
        r = 0.39 + t * d
        if z is None:
            h = np.full_like(a, 0.25)
        elif abs(d) == 1 and z == 0.5:
            h = 0.25 + (top - 0.25) * 0.55
        else:
            h = top - t + t * z
        ring.append(np.stack([np.cos(a) * r, np.sin(a) * r * 0.95, h], axis=1))
    m.patch(np.stack(ring, axis=1), P, smooth=True, dens=0.9, col=col)
    for sx, sy in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        m.tube([(sx * 0.3, sy * 0.28, 0), (sx * 0.25, sy * 0.24, 0.29)], 0.012, 5, "Bronze", 0.3)


def dining(m, x, y):
    P = "Plain"
    with m.at(x, y, 0):
        m.box(-1.35, 1.35, -0.5, 0.5, 0.715, 0.76, P, "xXyYzZ", 1.0, OAK, bevel=0.008)
        for s in (-1, 1):
            m.box(s * 0.95 - 0.045, s * 0.95 + 0.045, -0.36, 0.36, 0, 0.715, P, "xXyY", 0.6, OAK)
        for i in range(3):
            for s in (-1, 1):
                with m.at((i - 1) * 0.82, s * 0.62, 0, rot=0 if s < 0 else 180):
                    chair(m)
        with m.at(-1.62, 0, 0, rot=-90):
            chair(m)
        with m.at(1.62, 0, 0, rot=90):
            chair(m)
        for i, (dx, dz, r) in enumerate(((-0.7, 1.72, 0.15), (0.02, 1.58, 0.19), (0.72, 1.78, 0.14))):
            globe(m, dx, 0.0, dz, r, "in", cable=SOF)


def chair(m):
    """Faces +y (towards the table); solid seat, round legs, bent back rest."""
    P, c = "Plain", DARKOAK
    m.rbox(0, 0.02, 0.45, 0.46, 0.44, 0.045, 0.018, 1, P, "xXyYzZ", 0.8, LINEN)
    for sx in (-1, 1):
        m.tube([(sx * 0.2, 0.2, 0), (sx * 0.18, 0.18, 0.43)], 0.014, 6, P, 0.4, c)
        m.tube([(sx * 0.22, -0.22, 0), (sx * 0.2, -0.19, 0.44), (sx * 0.22, -0.24, 0.78)], 0.014, 6, P, 0.4, c)
    a = np.radians(np.linspace(200, 340, 9))
    for rr, turn in ((0.26, 1), (0.235, -1)):
        aa = a if turn > 0 else a[::-1]
        ring = lambda z: np.stack([np.cos(aa) * rr, np.sin(aa) * rr * 0.55 - 0.1, np.full_like(aa, z)], axis=1)
        m.patch(np.stack([ring(0.68), ring(0.8)], axis=1), P, smooth=True, dens=0.7, col=c)
    r0 = np.stack([np.cos(a) * 0.26, np.sin(a) * 0.26 * 0.55 - 0.1, np.full_like(a, 0.8)], axis=1)
    r1 = np.stack([np.cos(a) * 0.235, np.sin(a) * 0.235 * 0.55 - 0.1, np.full_like(a, 0.8)], axis=1)
    m.patch(np.stack([r0, r1], axis=1), P, dens=0.5, col=c)


def round_profile(points, n=14):
    """Catmull-Rom curve through a few (radius, height) points."""
    p = np.array([points[0], *points, points[-1]], dtype=np.float64)
    out = []
    for i in range(1, len(p) - 2):
        for f in np.linspace(0, 1, max(2, n // (len(points) - 1)) + 1)[: None if i == len(p) - 3 else -1]:
            a, b, c, d = p[i - 1 : i + 3]
            out.append(0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f**2 + (3 * b - a - 3 * c + d) * f**3))
    return [tuple(q) for q in out]


def vase(m, x, y, z, h, col=None):
    r = h * 0.29
    body = round_profile([(r * 0.55, z), (r * 0.96, z + h * 0.26), (r * 0.94, z + h * 0.52), (r * 0.5, z + h * 0.8), (r * 0.36, z + h * 0.93), (r * 0.44, z + h)], 20)
    m.lathe(x, y, body + [(r * 0.36, z + h * 0.995), (r * 0.28, z + h * 0.9)], 28, "Plain", 0.7, col or plain("#5a5148", 0.75))


def bowl(m, x, y, z, r, h, col, seg=26):
    """Shallow dish: outside, rim and inside in one piece."""
    t = 0.007
    outer = [(r * 0.34, z)] + [(r * (0.36 + 0.64 * math.sin(a)), z + 0.004 + (h - 0.004) * (1 - math.cos(a))) for a in np.linspace(0.1, math.pi / 2 * 0.94, 7)]
    inner = [(max(ro - t, 0.004), zo + t * 0.7) for ro, zo in reversed(outer[1:])]
    m.lathe(x, y, outer + inner + [(0.0005, inner[-1][1])], seg, "Plain", 0.7, col)


def fruit(m, x, y, z, r, n, col, size=0.034, seed=1):
    """A few pieces of fruit lying in a bowl of radius r whose floor is at z."""
    rng = np.random.default_rng(seed)
    for i in range(n):
        a = i * 2.4 + rng.random() * 0.5
        d = 0 if i == n - 1 else r * (0.42 + 0.12 * rng.random())
        s = size * (0.9 + 0.2 * rng.random())
        base = z + s * (1.25 if i == n - 1 else 0.55)
        rings = [(max(0.0005, s * math.cos(t)), base + s * 1.12 * math.sin(t)) for t in np.radians(np.linspace(-86, 86, 7))]
        m.lathe(x + d * math.cos(a), y + d * math.sin(a), rings, 11, "Plain", 0.45, col)


def cup(m, x, y, z, col):
    m.lathe(x, y, [(0.024, z), (0.036, z + 0.012), (0.041, z + 0.07), (0.037, z + 0.071), (0.033, z + 0.016), (0.0005, z + 0.014)], 14, "Plain", 0.5, col)


def painting(m, w, h, ground, fields, depth=0.04, rim=0.016):
    """Hangs on the plane y = 0 and faces -y; its centre is the local origin. Corners of the fields as fractions.
    The canvas lies 6 mm behind the front of its frame, and nothing lies hidden behind it: positions in the file are
    rounded to about 2 mm, so sheets any closer to each other would flicker."""
    P = "Plain"
    a, b = w / 2, h / 2
    m.box(-a, a, -depth, 0, -b, b, P, "xXzZ", 0.6, OAK)
    for z in (-b, b - rim):
        m.quad((-a, -depth, z), (w, 0, 0), (0, 0, rim), P, 0.6, OAK)
    for x in (-a, a - rim):
        m.quad((x, -depth, rim - b), (rim, 0, 0), (0, 0, h - 2 * rim), P, 0.6, OAK)
    canvas = m.quad((rim - a, 0.006 - depth, rim - b), (w - 2 * rim, 0, 0), (0, 0, h - 2 * rim), P, 0.8, plain(ground))
    for i, (corners, col) in enumerate(fields):
        m.decal(canvas, corners, plain(col), 0.004 + 0.004 * (i % 2))


def outdoor(m):
    """Lounge under the overhang and two loungers at the pool."""
    m.tag = "core"
    P = "Plain"
    grey, teak = plain("#b9b2a5", 0.25), plain("#a37b52", 0.5)
    with m.at(-0.6, -1.35, 0, 0):  # long sofa, back to the glass
        m.box(-1.5, 1.5, -0.42, 0.42, 0.14, 0.2, P, "xXyYzZ", 0.8, teak)
        for sx in (-1.44, 1.38):
            m.box(sx, sx + 0.06, -0.4, -0.34, 0, 0.14, P, "xXyY", 0.3, teak)
            m.box(sx, sx + 0.06, 0.34, 0.4, 0, 0.62, P, "xXyY", 0.3, teak)
        m.box(-1.5, 1.5, 0.36, 0.4, 0.56, 0.62, P, "xXyYzZ", 0.6, teak)
        for i in range(3):
            cx = (i - 1) * 0.97
            m.rbox(cx, -0.03, 0.27, 0.95, 0.78, 0.14, 0.05, 2, P, "xXyYZ", 0.8, grey, puff=0.02, mid=2)
            m.rbox(cx, 0.24, 0.52, 0.93, 0.18, 0.4, 0.07, 2, P, "xXyYZ", 0.8, grey, puff=0.04, mid=2, tilt=-12)
        m.rbox(-1.15, 0.05, 0.53, 0.42, 0.14, 0.4, 0.06, 2, P, "xXyYZ", 0.7, RUST, puff=0.05, mid=2, rot=10, tilt=-18)
    with m.at(-0.5, -2.75, 0):
        m.lathe(0, 0, [(0.42, 0.0), (0.42, 0.3), (0.5, 0.31), (0.51, 0.345), (0.505, 0.35)], 32, P, 0.8, plain("#c9bfae", 0.0))
        m.disc(0, 0, 0.35, 0.505, P, 0.8, plain("#c9bfae", 0.0))
        bowl(m, -0.16, 0.12, 0.35, 0.15, 0.06, plain("#4d5a55", 0.75))
        fruit(m, -0.16, 0.12, 0.362, 0.15, 5, plain("#d9a62e", 0.75), seed=9)
        cup(m, 0.2, -0.12, 0.35, plain("#e7e0d3", 0.75))
        cup(m, 0.27, 0.06, 0.35, plain("#e7e0d3", 0.75))
    for x, r in ((-2.75, 62), (1.75, -58)):
        with m.at(x, -2.75, 0, rot=r + 180):
            armchair(m, grey)
    # loungers
    for y in (-7.9, -6.6):
        with m.at(-9.9, y, 0, rot=0):
            m.box(-1.0, 1.0, -0.34, 0.34, 0.2, 0.25, P, "xXyYzZ", 0.8, teak)
            for sx in (-0.9, 0.84):
                for sy in (-0.32, 0.27):
                    m.box(sx, sx + 0.05, sy, sy + 0.05, 0, 0.2, P, "xXyY", 0.3, teak)
            m.rbox(0.28, 0, 0.29, 1.4, 0.64, 0.09, 0.035, 2, P, "xXyYZ", 0.8, plain("#ddd5c6", 0.25))
            if y == -6.6:  # a towel over the foot of the bed
                fold = [(-0.352, 0.13), (-0.35, 0.3), (-0.335, 0.342), (-0.3, 0.35), (0.0, 0.352), (0.3, 0.35), (0.335, 0.342), (0.35, 0.3), (0.352, 0.09)]
                m.patch([[(tx + 0.012 * math.sin(k * 1.9), ty, tz) for k, (ty, tz) in enumerate(fold)] for tx in (0.42, 0.6, 0.8)], P, smooth=True, dens=0.8, col=plain("#b4613c", 0.25))
            with m.at(-0.72, 0, 0.45):
                c, s = math.cos(math.radians(38)), math.sin(math.radians(38))
                L, t = 0.66, 0.09
                quad = lambda o, u, v: m.quad(o, u, v, P, 0.8, plain("#ddd5c6", 0.25))
                quad((-L / 2 * c - t * s * 0.5, -0.32, L / 2 * s - 0.06 + t * c * 0.5), (L * c, 0, -L * s), (0, 0.64, 0))
                quad((-L / 2 * c - t * s * 0.5, -0.32, L / 2 * s - 0.06 - t * c * 0.5), (L * c, 0, -L * s), (0, 0, t))
                quad((L / 2 * c - t * s * 0.5, 0.32, -L / 2 * s - 0.06 - t * c * 0.5), (-L * c, 0, L * s), (0, 0, t))
                quad((-L / 2 * c - t * s * 0.5, 0.32, L / 2 * s - 0.06 - t * c * 0.5), (0, -0.64, 0), (0, 0, t))
    m.cyl(-9.6, -7.25, 0, 0.36, 0.17, 20, P, dens=0.7, col=plain("#cfc5b4"))


def entrance(m):
    m.tag = "core"
    T, x0, x1, back = "Travertine", 10.9, CX0, -7.8
    m.quad((SX1, FRONT, LOW), (x0 - SX1, 0, 0), (0, 0, -LOW - 0.04), T)
    m.quad((x0, FRONT, LOW), (0, back - FRONT, 0), (0, 0, -LOW - 0.4), T)
    m.quad((x1, back, LOW), (0, FRONT - back - 0.2, 0), (0, 0, -LOW - 0.4), T)
    m.quad((x0, back, -0.4), (x1 - x0, 0, 0), (0, FRONT - back - 0.2, 0), "Timber")
    m.quad((SX1, FRONT - 0.2, -0.4), (x1 - SX1, 0, 0), (0, 0, 0.4), "Concrete")
    m.quad((SX1, FRONT - 0.2, 0), (x1 - SX1, 0, 0), (0, 0.17, 0), "Concrete")
    m.quad((SX1, FRONT, -0.4), (x1 - SX1, 0, 0), (0, -0.2, 0), "Concrete", 0.6)
    m.quad((SX1, FRONT - 0.03, -0.4), (0, -0.17, 0), (0, 0, 0.4), "Concrete", 0.6)
    # pivot door: 1.35 x 2.7 m, vertical oak boards, full-height bronze pull
    d0, d1 = x0 + 0.42, x1 - 0.03
    m.box(d0, d1, back - 0.06, back + 0.02, LOW + 0.012, -0.44, "Slats", "xXyZ", 1.4)
    m.box(d0 + 0.13, d0 + 0.16, back - 0.13, back - 0.1, LOW + 0.55, LOW + 2.25, "Bronze", "xXyYzZ", 0.6)
    for z in (LOW + 0.8, LOW + 2.0):
        m.box(d0 + 0.135, d0 + 0.155, back - 0.1, back - 0.06, z, z + 0.02, "Bronze", "xXzZ", 0.3)
    glazing_y(m, back, x0, d0, LOW, -0.4, 1, depth=0.06)
    m.quad((x0, back + 2.6, LOW), (1.7, 0, 0), (0, 0, 2.8), "Plain", 0.6, WALNUT)
    m.quad((x0, back + 0.06, LOW), (0, 2.54, 0), (0, 0, 2.8), "Plain", 0.5, WALL)
    m.quad((x1, back + 2.6, LOW), (0, -2.54, 0), (0, 0, 2.8), "Plain", 0.5, WALL)
    m.quad((x0, back + 0.06, LOW), (1.7, 0, 0), (0, 2.54, 0), "Paving", 0.5)
    m.quad((x0, back + 2.6, -0.4), (1.7, 0, 0), (0, -2.54, 0), "Plain", 0.4, PLASTER)
    m.box(x0 + 0.1, x1 - 0.1, FRONT - 0.15, back - 0.1, LOW, LOW + 0.012, "Plain", "xXyYZ", 0.6, plain("#4c463f"))


def carport(m):
    m.tag = "core"
    T, C = "Travertine", "Concrete"
    m.quad((CX0, CY1, LOW), (CX1 - CX0, 0, 0), (0, 0, -LOW - 0.4), T)
    m.quad((CX0, FRONT, LOW), (0, CY1 - FRONT, 0), (0, 0, -LOW - 0.4), T)
    m.box(CX1 - 0.3, CX1, -8.2, CY1, LOW, -0.4, C, "xXy", 0.9)
    m.quad((CX0, CY1, -0.4), (CX1 - CX0, 0, 0), (0, CY0 - CY1, 0), "Timber")
    # roof slab with a planted top
    m.quad((CX0, CY0, -0.4), (CX1 + 0.1 - CX0, 0, 0), (0, 0, 0.62), C)
    m.quad((CX1 + 0.1, CY0, -0.4), (0, CY1 - CY0, 0), (0, 0, 0.62), C)
    m.quad((CX0, CY0 + 0.16, 0.22), (CX1 + 0.1 - CX0, 0, 0), (0, -0.16, 0), C, 0.6)
    m.quad((CX1 - 0.06, CY1, 0.22), (0.16, 0, 0), (0, CY0 + 0.16 - CY1, 0), C, 0.6)
    m.quad((CX0, CY0, 0), (0.16, 0, 0), (0, 0, 0.0001), C, 0.1)
    m.box(CX0, CX0 + 0.16, CY0 + 0.16, CY1, 0, 0.22, C, "xXZ", 0.6)
    m.quad((CX0 + 0.16, CY0 + 0.16, 0.16), (CX1 - CX0 - 0.22, 0, 0), (0, CY1 - CY0 - 0.16, 0), "Plain", 0.5, plain("#5b4c3c"))
    m.tag = "core"
    m.box(CX1 - 0.16, CX1 - 0.04, -9.05, -8.93, LOW, -0.4, "Bronze", "xXyY", 0.4)
    # wood store on the back wall
    m.tag = "detail"
    rng = np.random.default_rng(8)
    m.box(14.4, 17.6, CY1 - 0.52, CY1, LOW + 0.1, LOW + 0.16, "Bronze", "xXyzZ", 0.4)
    for row in range(11):
        for i in range(27):
            x = 14.47 + i * 0.116 + (0.058 if row % 2 else 0)
            m.cyl_y(x, CY1 - 0.5 - rng.random() * 0.04, CY1 - 0.1, LOW + 0.215 + row * 0.1, 0.05 + rng.random() * 0.007, 6, "Plain", 0.35, plain(["#a9815a", "#b9915f", "#8f6b48", "#c39d70"][int(rng.integers(4))], 0.5))
    m.box(14.4, 14.46, CY1 - 0.52, CY1, LOW + 0.1, LOW + 1.45, "Bronze", "xXyZ", 0.3)
    m.box(17.54, 17.6, CY1 - 0.52, CY1, LOW + 0.1, LOW + 1.45, "Bronze", "xXyZ", 0.3)
    m.tag = "core"


def ground_works(m):
    """Paved forecourt, stepping stones, low walls."""
    m.tag = "core"
    G, P = "Gravel", "Paving"
    x0, x1, xd = SX0 - 0.4, 28.6, CX0
    m.quad((x0, -23.0, LOW), (x1 - x0, 0, 0), (0, 4.6, 0), G, 0.6)
    m.quad((xd, -18.4, LOW), (x1 - xd, 0, 0), (0, 18.4 + CY0, 0), G, 0.7)
    m.quad((CX1, CY0, LOW), (x1 - CX1, 0, 0), (0, CY1 - CY0, 0), G, 0.5)
    # a paved landing at the foot of the steps, a way to the door, the carport floor
    m.quad((x0, -18.4, LOW), (xd - x0, 0, 0), (0, 1.9, 0), P, 0.8)
    m.quad((SX1, -16.5, LOW), (xd - SX1, 0, 0), (0, 16.5 - 7.8, 0), P, 0.8)
    m.quad((CX0, CY0, LOW), (CX1 - CX0, 0, 0), (0, CY1 - CY0, 0), P, 0.8)
    for a, b, c, d in ((x0, xd, -18.4, -18.4), (xd, xd, -18.4, CY0), (CX0, CX1, CY0, CY0), (CX1, CX1, CY0, CY1)):
        e = 0.007
        m.box(a - e, b + e, c - e, d + e, LOW, LOW + 0.012, "Bronze", "xXyYZ", 0.3)
    # garden court beside the living room, on top of the lower level
    m.quad((CX0, CY1, -0.02), (CX1 - CX0, 0, 0), (0, 9.2 - CY1, 0), G, 0.5)
    m.box(CX1 - 0.1, CX1 + 0.2, CY1, 9.4, LOW - 0.4, 0.3, "Travertine", "xXyYZ", 0.6)
    bx = (12.75, 15.3, 0.1, 7.2)
    m.box(*bx, -0.02, 0.03, "Bronze", "xXyY", 0.3)
    m.quad((bx[0], bx[2], 0.02), (bx[1] - bx[0], 0, 0), (0, bx[3] - bx[2], 0), "Plain", 0.6, plain("#54463a"))
    m.box(SX0 - 0.4, 24.0, -23.4, -23.0, LOW - 1.6, LOW + 0.45, "Travertine", "xXyYZ", 0.7)
    # planting bed under the tree on the forecourt, edged in bronze
    bx0, bx1, by0, by1 = 20.0, 23.8, -13.2, -9.6
    m.box(bx0, bx1, by0, by1, LOW, LOW + 0.12, "Bronze", "xXyY", 0.3)
    m.quad((bx0, by0, LOW + 0.1), (bx1 - bx0, 0, 0), (0, by1 - by0, 0), "Plain", 0.7, plain("#54463a"))
    # stepping stones through the lawn, along the foot of the wall
    rng = np.random.default_rng(21)
    for i in range(13):
        x = 5.0 - i * 1.18
        y = -18.2 + 1.7 * math.sin(i * 0.33 + 0.4) + (rng.random() - 0.5) * 0.12
        z = terrain(x, y) + 0.035
        with m.at(x, y, z, rot=(rng.random() - 0.5) * 8 + 8 * math.cos(i * 0.33 + 0.4)):
            m.box(-0.42, 0.42, -0.4, 0.4, -0.12, 0.0, "Paving", "xXyYZ", 0.9)


def lights(m):
    """Everything that glows, and the lamps that light the bake."""
    m.tag = "core"
    warm = (1.0, 0.63, 0.33)
    G = lambda *a, **k: m.box(*a, "Glow", **k)

    def spot(x, y, z, power, group, angle=75, glow=1.0):
        a = np.radians(np.linspace(0, 360, 11))
        disc = np.zeros((11, 2, 3))
        disc[:, 0, 0], disc[:, 0, 1] = x + 0.042 * np.cos(-a), y + 0.042 * np.sin(-a)
        disc[:, 1, 0], disc[:, 1, 1] = x, y
        disc[:, :, 2] = z - 0.004
        m.patch(disc, "Glow", dens=0.2, col=(glow, {"in": 0.0, "up": 0.5, "out": 1.0}[group], 0, 1))
        lamp("spot", (x, y, z - 0.02), power, group, 0.04, (x, y, z - 1), angle)

    for x in np.arange(-4.0, 11.4, 2.17):
        spot(x, -3.1, SOF, 30, "in", 80)
        if x > -3:
            spot(x, -1.0, SOF, 22, "in", 80)
    for x in (-2.4, -0.7, 1.0):
        spot(x, 1.2, SOF, 26, "in", 70)
    for x, y in ((5.6, 1.4), (9.0, 1.4), (5.6, 6.6), (3.4, 6.6)):
        spot(x, y, SOF, 22, "in", 80)
    for x in (5.4, 7.2, 9.0, 10.6):
        spot(x, -2.9, CEIL2, 20, "up", 80)
    spot(10.5, 1.2, CEIL2, 18, "up", 80)
    for x in (-4.0, -2.4, 0.6, 2.6):
        spot(x, -2.6, CEIL2, 18, "up", 85)
    for x in (5.4, 7.8):
        spot(x, 0.4, CEIL2, 18, "up", 85)
    spot(11.75, -8.5, -0.4, 26, "out", 70)
    for x in (14.2, 15.9, 17.6):
        spot(x, -5.6, -0.4, 34, "out", 90)
    # light lines: shelf niches, stairs, under the hearth bench, wine cellar, step nosings
    G(6.05, 9.35, LY1 - 0.35, LY1 - 0.34, 2.72, 2.735, faces="yz", dens=0.2, col=(0.8, 0, 0, 1))
    lamp("area", (7.7, LY1 - 0.4, 2.7), 26, "in", (3.2, 0.05), (7.7, LY1 - 0.1, 0.5))
    for z in (0.92, 1.37, 1.82, 2.27):
        lamp("area", (7.7, LY1 - 0.3, z - 0.02), 5, "in", (3.2, 0.03), (7.7, LY1 - 0.12, z - 1))
    lamp("area", (-0.4, 5.0, 2.9), 26, "in", (4.6, 0.06), (-0.4, 4.6, 0))
    lamp("area", (-6.4, -1.9, 0.32), 12, "in", (5.8, 0.04), (-6.4, -1.9, 0))
    lamp("area", (-10.8, 1.2, 2.86), 32, "in", (1.6, 1.0), (-10.8, 1.2, 0))
    lamp("area", (11.7, -6.4, -0.44), 30, "out", (1.0, 1.0), (11.7, -6.4, -3))
    lamp("area", (-1.4, FRONT + 1.0, -1.6), 26, "out", (7.2, 0.3), (-1.4, FRONT + 1.2, -3))
    lamp("area", (-7.75, -1.35, 0.72), 34, "fire", (1.0, 0.25), (-7.75, -3.0, 0.75), color=(1.0, 0.42, 0.13))
    rise, tread = 0.16, 0.35
    for j in range(1, 21):
        y = ((-16.5 + tread * (j - 1)) if j <= 10 else (-12.15 + tread * (j - 11))) - 0.012
        z = LOW + rise * j - 0.052
        m.quad((SX0 + 0.15, y, z), (SX1 - SX0 - 0.3, 0, 0), (0, -0.012, 0), "Glow", 0.15, (0.42, 1, 0, 1))
        lamp("area", ((SX0 + SX1) / 2, y - 0.004, z - 0.002), 2.1, "out", (SX1 - SX0 - 0.3, 0.012), ((SX0 + SX1) / 2, y - 0.02, z - 1))
    # uplights at the chimney and under the trees
    lamp("spot", (-7.75, -2.35, 0.1), 60, "out", 0.05, (-7.75, -1.4, 6.0), 42)
    for (x, y, z), to in (((20.6, -12.9, LOW + 0.2), (21.3, -11.8, 1.0)), ((-16.6, -5.4, -2.6), (-16.2, -4.0, 1.5)), ((-18.0, -3.0, -2.2), (-18.9, -1.6, 3.0))):
        lamp("spot", (x, y, z), 55, "out", 0.05, to, 70)
    # courtyard: one lamp under the tree, a line of light along the foot of the wall
    lamp("spot", (3.0, 11.7, 0.12), 70, "out", 0.05, (3.8, 10.6, 3.2), 80)
    lamp("area", (3.7, 12.22, 0.05), 20, "out", (3.8, 0.04), (3.7, 12.38, 2.0))
    # pool: three lamps in the long wall, light in the water comes from the water shader
    for x in (-5.0, -1.0, 3.0):
        lamp("area", (x, PY1 - 0.1, -0.75), 30, "pool", (0.4, 0.4), (x, PY0, -0.9), color=(0.62, 0.9, 1.0))


# -- terrain ----------------------------------------------------------------


def soft(x, k=1.0):
    """Smooth version of max(x, 0)."""
    return k * np.log1p(np.exp(np.clip(np.asarray(x, dtype=np.float64) / k, -40, 40)))


def smooth(a, b, x):
    t = np.clip((np.asarray(x, dtype=np.float64) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def terrain(x, y):
    """Height of the garden. The same formula is in src/three/real-estate/garden.ts."""
    x, y = np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64)
    front = -3.25 - 0.075 * soft(5.5 - x, 1.5) - 0.17 * soft(-19.5 - y, 2.0) - 0.0016 * soft(-24 - y, 2.0) ** 2
    front = front + 0.10 * np.sin(x * 0.31 + 0.7) * np.sin(y * 0.27) * smooth(8, 2, x)
    back = 0.05 + 0.26 * soft(y - 11, 2.0) + 0.02 * x * smooth(9, 20, y)
    k = smooth(-10.5, 11, y)
    return front + (back - front) * k


FOOT = [(BX0 + 0.05, SX0, FRONT + 0.05, 9.0), (SX0 - 0.3, SX1, -16.4, 9.0), (SX1, CX1 - 0.05, FRONT - 0.2, 9.0), (SX0 - 0.35, 28.9, -23.35, -9.0), (SX1, 28.9, -23.35, CY1), (1.5, 6.45, 8.0, 12.45)]


def ground(step=0.8):
    """Terrain mesh with a flat top-down light map; the cells under the house are left out."""
    xs = np.arange(-60, 60 + step, step)
    ys = np.arange(-70, 60 + step, step)
    X, Y = np.meshgrid(xs, ys, indexing="ij")
    Z = terrain(X, Y)
    n = len(ys)
    faces = []
    for i in range(len(xs) - 1):
        for j in range(n - 1):
            a, b, c, d = xs[i], xs[i + 1], ys[j], ys[j + 1]
            if any(a >= fx0 and b <= fx1 and c >= fy0 and d <= fy1 for fx0, fx1, fy0, fy1 in FOOT):
                continue
            faces.append((i * n + j, (i + 1) * n + j, (i + 1) * n + j + 1, i * n + j + 1))
    verts = np.stack([X, Y, Z], axis=2).reshape(-1, 3)
    mesh = bpy.data.meshes.new("Ground")
    mesh.from_pydata(verts.tolist(), [], faces)
    loops = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", loops)
    uv = ground_uv(verts[loops, 0], verts[loops, 1])
    mesh.uv_layers.new(name="Lightmap").data.foreach_set("uv", uv.astype(np.float32).ravel())
    mesh.materials.append(kb.material("Lawn", srgb("#5c6b36"), 0.9))
    mesh.polygons.foreach_set("use_smooth", np.ones(len(faces), dtype=bool))
    mesh.update()
    obj = bpy.data.objects.new("Ground", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


GROUND = (-34.0, 34.0, -44.0, 24.0)


def ground_uv(x, y):
    return np.stack([(x - GROUND[0]) / (GROUND[1] - GROUND[0]), (y - GROUND[2]) / (GROUND[3] - GROUND[2])], axis=-1)


# -- planting ---------------------------------------------------------------

# trees: model, x, y, turn, scale (z comes from the ground or is given)
TREES = [
    ("A", -19.0, -1.4, 40, 1.2, None),
    ("B", -16.0, -4.2, 200, 1.0, None),
    ("B", 3.7, 10.7, 80, 0.92, 0.0),
    ("A", 17.4, 2.6, 130, 1.12, 0.0),
    ("B", 21.4, -11.6, 300, 1.05, LOW),
]
# trees that nobody sees: they stand behind the visitor and throw their shade on walls, steps and gravel
SHADE = [("A", -14.5, -27.0, 10, 1.5, -5.0), ("A", 2.5, -31.0, 60, 1.7, -5.0), ("B", 8.5, -29.5, 100, 1.9, -5.0), ("A", 12.0, -31.5, 150, 1.6, -5.0), ("B", 18.0, -31.0, 200, 2.0, -5.0)]
# clipped hedges: x0, x1, y0, y1, top above ground
HEDGES = [
    (-12.6, -7.4, -11.0, -9.9, 1.0),
    (0.6, 5.2, -11.2, -10.0, 1.15),
]
# beds of tall grass: polygon outline (x, y), clumps per square metre, height, kind (0 fountain, 1 upright with plumes), z or None
BEDS = [
    ([(-7.2, -10.9), (0.4, -11.1), (0.4, -9.75), (-7.2, -9.75)], 2.6, 0.95, 1, None),
    ([(-12.9, -9.7), (5.9, -9.7), (5.9, -9.2), (-12.9, -9.2)], 1.6, 0.6, 0, None),
    ([(4.0, -17.6), (6.1, -17.4), (6.1, -11.4), (5.4, -11.4)], 2.4, 1.0, 1, None),
    ([(2.4, -13.6), (5.4, -12.4), (5.4, -11.4), (1.2, -11.6)], 2.2, 0.7, 0, None),
    ([(12.9, -8.9), (19.0, -8.9), (19.0, -7.6), (12.9, -7.6)], 3.0, 0.62, 0, 0.16),
    ([(12.9, -7.6), (14.4, -7.6), (14.4, -2.8), (12.9, -2.8)], 2.6, 0.7, 0, 0.16),
    ([(20.2, -13.0), (23.6, -13.0), (23.6, -9.8), (20.2, -9.8)], 2.6, 0.7, 0, LOW + 0.1),
    ([(-18.0, -8.6), (-13.4, -9.4), (-13.3, -3.0), (-16.5, -2.0)], 1.5, 0.85, 1, None),
    ([(12.8, 0.2), (15.2, 0.2), (15.2, 7.0), (12.8, 7.0)], 1.6, 0.8, 1, 0.0),
]
BOULDERS = [(-4.3, -12.5, 0.72, 0.55, 0.42, 3), (-3.1, -12.9, 0.38, 0.33, 0.24, 5), (-1.6, -12.1, 0.62, 0.5, 0.36, 9), (-14.6, -7.6, 0.85, 0.62, 0.5, 14)]
PATH_LIGHTS = [(4.1, -16.9), (1.7, -17.3), (-0.7, -16.8), (-3.1, -17.4), (-5.5, -18.9), (-7.9, -19.7), (20.3, -14.2), (20.3, -17.4)]


def scatter(seed=5):
    """Clump positions inside the beds: x, y, z, height, kind, number of the bed."""
    rng = np.random.default_rng(seed)
    out = []
    for number, (poly, density, height, kind, z) in enumerate(BEDS):
        P = np.array(poly)
        lo, hi = P.min(axis=0), P.max(axis=0)
        area = 0.5 * abs(np.dot(P[:, 0], np.roll(P[:, 1], 1)) - np.dot(P[:, 1], np.roll(P[:, 0], 1)))
        want, got, tries = int(area * density), [], 0
        while len(got) < want and tries < want * 60:
            tries += 1
            p = lo + rng.random(2) * (hi - lo)
            inside = False
            for (xa, ya), (xb, yb) in zip(P, np.roll(P, 1, axis=0)):
                if (ya > p[1]) != (yb > p[1]) and p[0] < (xb - xa) * (p[1] - ya) / (yb - ya) + xa:
                    inside = not inside
            if not inside or any((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 < 0.16 / density for q in got):
                continue
            got.append((*p, float(terrain(*p)) if z is None else z, height * (0.72 + 0.5 * rng.random()), kind, number))
        out += got
    return out


def garden(m):
    """Boulders, hedge cores and path lights: static, so they belong to the light atlas."""
    m.tag = "core"
    for x, y, sx, sy, sz, seed in BOULDERS:
        plants.boulder(m, x, y, float(terrain(x, y)) + sz * 0.45, sx, sy, sz, seed)
    for x0, x1, y0, y1, h in HEDGES:
        z = min(float(terrain(x0, y0)), float(terrain(x1, y0)), float(terrain(x1, y1)))
        top = max(float(terrain(x0, y0)), float(terrain(x1, y0))) + h
        e = 0.05
        m.box(x0 + e, x1 - e, y0 + e, y1 - e, z - 0.2, top - e, "Hedge", "xXyYZ", 0.5)
    for x, y in PATH_LIGHTS:
        z = LOW if x > 6 else float(terrain(x, y))
        m.cyl(x, y, z - 0.1, z + 0.46, 0.028, 8, "Bronze", caps="", dens=0.4)
        m.cyl(x, y, z + 0.5, z + 0.53, 0.085, 14, "Bronze", caps="Zz", dens=0.4)
        m.cyl(x, y, z + 0.46, z + 0.5, 0.03, 8, "Glow", caps="", dens=0.2, col=(1, 1, 0, 1))
        lamp("spot", (x, y, z + 0.485), 9, "out", 0.03, (x, y, z - 1), 150)


def grow_trees():
    """Wood and leaves of all placed trees, for the bake and the reference renders."""
    global MODELS
    leaf = kb.material("LeafBake", srgb("#5f7038"), 0.6)
    bark = kb.material("Bark", srgb("#8a7f72"), 0.8)
    models = {
        "A": plants.Tree(7, height=6.9, spread=2.25, stems=4, clear=1.9, points=950),
        "B": plants.Tree(23, height=5.4, spread=2.1, stems=5, clear=1.35, points=800),
    }
    objects = []
    for i, (name, x, y, turn, scale, z) in enumerate(TREES + SHADE):
        t = models[name]
        z = float(terrain(x, y)) if z is None else z
        for obj in (plants.mesh_object(f"Wood{i}", t.verts, t.faces, bark), plants.leaf_object(f"Leaves{i}", t.leaves(seed=i + 1), leaf)):
            obj.location = (x, y, z)
            obj.rotation_euler = (0, 0, math.radians(turn))
            obj.scale = (scale,) * 3
            objects.append(obj)
    MODELS = models
    for name, t in models.items():
        print(f"KERN tree {name}: {len(t.nodes)} nodes, {len(t.twigs)} twigs, {sum(len(f) - 2 for f in t.faces)} wood triangles", flush=True)
    return models, objects


def twig_points():
    """World positions of all twigs, tree after tree: here the light in the crowns is measured."""
    out = []
    for name, x, y, turn, scale, z in TREES:
        z = float(terrain(x, y)) if z is None else z
        a = math.radians(turn)
        R = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])
        out.append(MODELS[name].twigs @ R.T * scale + V(x, y, z))
    out.append(np.array([(x, y, z + 0.5 * h) for x, y, z, h, *_ in scatter()]))
    return np.concatenate(out)


def probes(points, facing, size=0.03):
    """One small square per point, each with its own 4 x 4 texels."""
    n = len(points)
    grid = math.ceil(math.sqrt(n))
    d = kit.unit(V(*facing))
    a = kit.unit(np.cross(d, V(0.2, 0.9, 0.35)))
    b = np.cross(d, a)
    corners = np.stack([-a - b, a - b, a + b, -a + b]) * size / 2
    verts = (points[:, None] + corners[None]).reshape(-1, 3)
    mesh = bpy.data.meshes.new("Probes")
    mesh.from_pydata(verts.tolist(), [], np.arange(n * 4).reshape(n, 4).tolist())
    cell = np.stack([np.arange(n) % grid, np.arange(n) // grid], axis=1)
    uv = (cell[:, None] + np.array([[0, 0], [1, 0], [1, 1], [0, 1]])[None]) / grid
    mesh.uv_layers.new(name="Lightmap").data.foreach_set("uv", uv.astype(np.float32).ravel())
    mesh.materials.append(kb.material("Probe", (0.8, 0.8, 0.8), 1.0))
    obj = bpy.data.objects.new("Probes", mesh)
    obj.visible_shadow = obj.visible_diffuse = False
    bpy.context.scene.collection.objects.link(obj)
    return obj, grid


def grass_preview():
    """Clumps as bent blades, only for looking at the composition in Cycles."""
    rng = np.random.default_rng(2)
    quads = []
    for x, y, z, h, kind, _ in scatter():
        for _ in range(34):
            a = rng.random() * 6.28
            r = 0.09 * rng.random()
            lean = (0.15 + 0.35 * rng.random()) if kind else (0.35 + 0.65 * rng.random())
            L = h * (0.7 + 0.4 * rng.random())
            d = V(math.cos(a), math.sin(a), 0)
            s = V(-math.sin(a), math.cos(a), 0) * 0.006
            p0 = V(x, y, z) + d * r
            p1 = p0 + d * L * lean * 0.35 + V(0, 0, L * 0.6)
            p2 = p0 + d * L * lean + V(0, 0, L * (1 - lean * 0.35))
            quads.append([p0 - s, p0 + s, p1 + s, p1 - s])
            quads.append([p1 - s, p1 + s, p2 + s * 0.2, p2 - s * 0.2])
    return plants.leaf_object("GrassPreview", np.array(quads), kb.material("GrassPreview", srgb("#9a8f57"), 0.7))


# -- light rigs --------------------------------------------------------------

SUN_DIR = kit.unit(V(-0.36, -0.86, 0.40))  # towards the morning sun
NOON_SUN = kit.unit(V(-0.22, -0.52, 0.82))  # high over the garden
LOW_SUN = kit.unit(V(-0.93, -0.34, 0.17))  # towards the evening sun, over the valley


def clear_lights():
    for obj in [o for o in bpy.data.objects if o.type == "LIGHT"]:
        bpy.data.objects.remove(obj)


def world(color=(0, 0, 0), strength=0.0, horizon=None):
    w = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    bpy.context.scene.world = w
    if w.node_tree is None:
        w.use_nodes = True
    tree = w.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputWorld")
    bg = tree.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = strength
    tree.links.new(bg.outputs[0], out.inputs[0])
    if horizon is None:
        bg.inputs["Color"].default_value = (*color, 1)
        return
    coord = tree.nodes.new("ShaderNodeTexCoord")
    sep = tree.nodes.new("ShaderNodeSeparateXYZ")
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (*horizon, 1)
    ramp.color_ramp.elements[1].position = 0.55
    ramp.color_ramp.elements[1].color = (*color, 1)
    tree.links.new(coord.outputs["Generated"], sep.inputs[0])
    tree.links.new(sep.outputs["Z"], ramp.inputs[0])
    tree.links.new(ramp.outputs[0], bg.inputs["Color"])


def sun(power=4.0, color=(1, 1, 1), angle=0.9, towards=None):
    from mathutils import Vector

    data = bpy.data.lights.new("Sun", "SUN")
    data.energy = power
    data.color = color
    data.angle = math.radians(angle)
    obj = bpy.data.objects.new("Sun", data)
    obj.rotation_euler = Vector(SUN_DIR if towards is None else towards).to_track_quat("Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(obj)


def lamps(groups, gain=1.0, tint=True):
    from mathutils import Vector

    for i, l in enumerate(LAMPS):
        if l["group"] not in groups:
            continue
        kind = {"point": "POINT", "spot": "SPOT", "area": "AREA"}[l["kind"]]
        data = bpy.data.lights.new(f"Lamp{i}", kind)
        data.energy = l["power"] * gain
        data.color = l["color"] if tint else (1, 1, 1)
        obj = bpy.data.objects.new(f"Lamp{i}", data)
        obj.location = l["pos"]
        if kind == "AREA":
            data.shape = "RECTANGLE"
            data.size, data.size_y = l["size"]
        else:
            data.shadow_soft_size = l["size"]
        if kind == "SPOT":
            data.spot_size = math.radians(l["spot"])
            data.spot_blend = 0.7
        if l["to"] is not None:
            d = Vector(l["to"]) - Vector(l["pos"])
            quat = d.to_track_quat("-Z", "Y")
            obj.rotation_euler = quat.to_euler()
            if kind == "AREA" and l["size"][0] > l["size"][1] * 1.5:
                # long lines run along x: align the local x axis with the world
                z = -d.normalized()
                x = Vector((1, 0, 0))
                x = (x - z * x.dot(z)).normalized()
                y = z.cross(x)
                from mathutils import Matrix

                obj.rotation_euler = Matrix((x, y, z)).transposed().to_euler()
        bpy.context.scene.collection.objects.link(obj)


LAYERS = ("sunm", "sunn", "sune", "sky", "in", "up", "out", "pool", "fire")


def light_layer(name):
    """One lighting situation in neutral white. Colours are added at run time."""
    clear_lights()
    if name == "sky":
        world((0.86, 0.86, 0.86), 1.0, horizon=(1.0, 1.0, 1.0))
        return
    world((0, 0, 0), 0.0)
    if name == "sunm":
        sun(math.pi, angle=0.9)  # a surface facing the sun gets the value 1
    elif name == "sunn":
        sun(math.pi, angle=0.9, towards=NOON_SUN)
    elif name == "sune":
        sun(math.pi, angle=1.2, towards=LOW_SUN)
    else:
        lamps((name,), tint=False)


def bake_all(out, m, house, land, layers, size, samples):
    points = twig_points()
    for name in layers:
        light_layer(name)
        grey = lambda x: np.repeat(x.mean(axis=2, keepdims=True), 3, axis=2)
        raw = grey(kit.bake(house, size, samples, margin=2))
        clean = kit.extend(kit.denoise(kit.extend(raw, m.patches)), m.patches)
        np.save(os.path.join(out, f"house-{name}.npy"), clean[:, :, 0].astype(np.float16))
        if name == "sunn":
            continue  # garden and plants take the sun at noon from how much sky they see
        ground_light = grey(kit.bake(land, 1024, max(64, samples // 2), margin=6))
        np.save(os.path.join(out, f"ground-{name}.npy"), kit.denoise(ground_light)[:, :, 0].astype(np.float16))
        # light in the tree crowns: towards the sun, or from above and below for everything else
        total = 0
        facings = {"sunm": [SUN_DIR], "sune": [LOW_SUN], "sky": [(0, 0, 1), (0, 0, -1)]}.get(name, [(0, 0, 1), (0, 0, -1), (0, 1, 0)])
        for facing in facings:
            obj, grid = probes(points, facing)
            px = kit.bake(obj, grid * 4, 256, margin=0).mean(axis=2).reshape(grid, 4, grid, 4).mean(axis=(1, 3))
            total = total + px.reshape(-1)[: len(points)] / len(facings)
            bpy.data.objects.remove(obj)
        np.save(os.path.join(out, f"probes-{name}.npy"), total.astype(np.float16))


def contact(out, names):
    """Baked layers as small pictures, only for checking them by eye."""
    for n in names:
        x = np.load(os.path.join(out, n + ".npy")).astype(np.float32)
        x = np.sqrt(np.clip(x / max(np.percentile(x, 99.7), 1e-6), 0, 1))
        k = max(1, x.shape[0] // 1024)
        x = x[: x.shape[0] // k * k, : x.shape[1] // k * k].reshape(x.shape[0] // k, k, x.shape[1] // k, k).mean(axis=(1, 3))
        kb.save_png((np.repeat(x[::-1, :, None], 3, axis=2) * 255).astype(np.uint8), os.path.join(out, n + ".png"))


# -- files for the website ----------------------------------------------------


def y_up(p):
    """Blender (x, y, z) to three.js (x, z, -y), rounded to millimetres."""
    return [round(float(p[0]), 3), round(float(p[2]), 3), round(float(-p[1]), 3)]


def save_glb(objects, path):
    kb.select(objects)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_tangents=False, export_materials="EXPORT",
        export_image_format="NONE", export_animations=False, export_vertex_color="ACTIVE", export_all_vertex_colors=False,
    )
    print(f"KERN export {os.path.basename(path)} {os.path.getsize(path) / 1024:.0f} kB", flush=True)


def export(out, m, size):
    """Models without light: house, small things, tree wood; positions of everything else as JSON."""
    tinted = ("Plain", "Glow")  # only these need colours in the mesh
    core = [m.mesh("Core", size, inset=0, tags=("core",), skip=tinted, colors=False), m.mesh("CoreTinted", size, inset=0, tags=("core",), only=tinted)]
    detail = [m.mesh("Detail", size, inset=0, tags=("detail",), skip=tinted, colors=False), m.mesh("DetailTinted", size, inset=0, tags=("detail",), only=tinted)]
    save_glb(core, os.path.join(out, "house.glb"))
    save_glb(detail, os.path.join(out, "detail.glb"))
    wood = []
    for name, t in MODELS.items():
        verts = t.verts
        wood.append(plants.mesh_object(f"Tree{name}", verts, t.faces, bpy.data.materials["Bark"], t.normals))
    kb.export_glb(wood, os.path.join(out, "trees.glb"))
    for obj in (*core, *detail, *wood):
        bpy.data.objects.remove(obj)

    def rect(p):
        x, y, w, h, turn = p.rect
        return [x, y, w, h, int(turn)]

    hedges = []
    for p in m.patches:
        if p.mat == "Hedge":
            o, u, v = p.P[0, 0], p.P[1, 0] - p.P[0, 0], p.P[0, 1] - p.P[0, 0]
            hedges.append(dict(o=y_up(o), u=y_up(u), v=y_up(v), rect=rect(p)))
    layout = dict(
        atlas=size,
        ground=list(GROUND),
        sun=y_up(SUN_DIR),
        noon=y_up(NOON_SUN),
        low=y_up(LOW_SUN),
        glass=[[*y_up(o), *y_up(u), *y_up(v), kind] for o, u, v, kind in GLASS],
        clumps=[[round(x, 2), round(y, 2), round(z, 2), round(h, 2), kind, bed] for x, y, z, h, kind, bed in scatter()],
        beds=[[list(p) for p in poly] for poly, _, _, _, z in BEDS if z is None],
        hedges=hedges,
        trees=[dict(model=name, pos=y_up((x, y, float(terrain(x, y)) if z is None else z)), turn=turn, scale=scale) for name, x, y, turn, scale, z in TREES],
        twigs={name: len(t.twigs) for name, t in MODELS.items()},
        path=[y_up((x, y, (LOW if x > 6 else float(terrain(x, y))) + 0.48)) for x, y in PATH_LIGHTS],
    )
    # twig points of both tree models: position in 1/8 mm steps from -4 m, direction as bytes
    with open(os.path.join(out, "twigs.bin"), "wb") as f:
        for t in MODELS.values():
            p = np.stack([t.twigs[:, 0], t.twigs[:, 2], -t.twigs[:, 1]], axis=1)
            f.write(np.clip((p + 4) * 5000, 0, 65535).astype("<u2").tobytes())
        for t in MODELS.values():
            d = np.stack([t.dirs[:, 0], t.dirs[:, 2], -t.dirs[:, 1]], axis=1)
            f.write((np.clip(d, -1, 1) * 127).astype(np.int8).tobytes())
    with open(os.path.join(out, "layout.json"), "w") as f:
        json.dump(layout, f, separators=(",", ":"))
    print("KERN layout saved", flush=True)


def encode(out, m, size):
    """Turns the baked layers into 8-bit pictures: square root of the light divided by its peak."""
    load = lambda n: np.load(os.path.join(out, n + ".npy")).astype(np.float32)
    peaks = {}

    def curve(x, name, q=99.9):
        peaks[name] = round(float(np.percentile(x[x > 0], q)), 4)
        return np.sqrt(np.clip(x / peaks[name], 0, 1))

    half = lambda x: x.reshape(x.shape[0] // 2, 2, x.shape[1] // 2, 2).mean(axis=(1, 3))
    kit.save(curve(load("house-sunm"), "sunm", 99.95), os.path.join(out, "light-sunm.png"))
    kit.save(curve(load("house-sunn"), "sunn", 99.95), os.path.join(out, "light-sunn.png"))
    kit.save(curve(load("house-sune"), "sune", 99.95), os.path.join(out, "light-sune.png"))
    kit.save(half(curve(load("house-sky"), "sky", 99.95)), os.path.join(out, "light-sky.png"))
    fx, pool = load("house-fire"), load("house-pool")
    share = np.percentile(fx[fx > 0], 99.7) / np.percentile(pool[pool > 0], 99.7)
    for p in m.patches:
        if p.mat == "PoolStone":
            x, y, w, h, _ = p.rect
            fx[y - 1 : y + h + 1, x - 1 : x + w + 1] = pool[y - 1 : y + h + 1, x - 1 : x + w + 1] * share
    lamps_ = [half(curve(x, n, 99.6)) for n, x in (("in", load("house-in")), ("up", load("house-up")), ("out", load("house-out")), ("fx", fx))]
    kit.save(np.block([[lamps_[0], lamps_[1]], [lamps_[2], lamps_[3]]]), os.path.join(out, "light-lamps.png"))
    warm = load("ground-in") + load("ground-up") + load("ground-out")
    land = [curve(x, "g" + n, 99.9) for n, x in (("sunm", load("ground-sunm")), ("sune", load("ground-sune")), ("sky", load("ground-sky")), ("lamps", warm))]
    kit.save(np.block([[land[0], land[1]], [land[2], land[3]]]), os.path.join(out, "light-ground.png"))
    # light in the tree crowns: one byte per twig and layer
    crown = [curve(x, "t" + n, 99.5) for n, x in (("sunm", load("probes-sunm")), ("sune", load("probes-sune")), ("sky", load("probes-sky")), ("lamps", load("probes-in") + load("probes-up") + load("probes-out")))]
    with open(os.path.join(out, "crowns.bin"), "wb") as f:
        f.write((np.stack(crown, axis=1) * 255 + 0.5).astype(np.uint8).tobytes())
    with open(os.path.join(out, "peaks.json"), "w") as f:
        json.dump(peaks, f)
    print("KERN peaks", json.dumps(peaks), flush=True)


# -- pictures for judging the design ------------------------------------------

LOOKS = {
    "hero": dict(pos=(19.5, -22.5, 2.3), to=(0.2, -4.6, 2.3), fov=33, shift=(0.32, -0.06)),
    "arrival": dict(pos=(19.8, -19.4, -1.5), to=(8.0, -8.2, -1.0), fov=46, shift=(0.1, -0.14)),
    "terrace": dict(pos=(11.6, -5.6, 1.6), to=(-6, -2.6, 1.6), fov=48, shift=(0, 0.06)),
    "pool": dict(pos=(-3.5, -13.2, 1.25), to=(2.5, -2.0, 1.9), fov=52, shift=(0, 0.05)),
    "living": dict(pos=(6.3, 0.9, 1.5), to=(2.5, 5.6, 1.4), fov=52, shift=(0, 0)),
    "inside": dict(pos=(9.0, 6.9, 1.5), to=(1.5, -2.0, 1.4), fov=52, shift=(0, 0)),
    "dusk": dict(pos=(13.4, -15.2, 1.6), to=(-3.2, -3.4, 1.9), fov=42, shift=(0.1, 0.0)),
    "front": dict(pos=(0, -42, 3), to=(0, 0, 1.2), fov=26, shift=(0, 0)),
    "top": dict(pos=(26, -34, 24), to=(2, -5, -1), fov=36, shift=(0, 0)),
}


def look(name, path, size=(1280, 760), samples=48, exposure=0.0, view="AgX"):
    from mathutils import Vector

    scene = kb.use_gpu(samples)
    spec = LOOKS[name] if isinstance(name, str) else name
    cam = bpy.data.objects.new("LookCam", bpy.data.cameras.new("LookCam"))
    scene.collection.objects.link(cam)
    cam.location = spec["pos"]
    cam.rotation_euler = (Vector(spec["to"]) - Vector(spec["pos"])).to_track_quat("-Z", "Y").to_euler()
    cam.data.sensor_fit = "VERTICAL"
    cam.data.angle = math.radians(spec["fov"])
    cam.data.clip_end = 5000
    # same meaning as the lens shift in rig.ts: fraction of the picture height, right and up positive
    cam.data.shift_x, cam.data.shift_y = -spec["shift"][0], -spec["shift"][1]
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 90
    scene.view_settings.view_transform = view
    scene.view_settings.exposure = exposure
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)
    print(f"KERN look {os.path.basename(path)}", flush=True)


def glass_preview():
    """Panes for the reference renders only; the bake runs without them."""
    mat = bpy.data.materials.new("GlassPreview")
    if mat.node_tree is None:
        mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    mix = tree.nodes.new("ShaderNodeMixShader")
    fres = tree.nodes.new("ShaderNodeFresnel")
    fres.inputs["IOR"].default_value = 1.6
    clear = tree.nodes.new("ShaderNodeBsdfTransparent")
    clear.inputs["Color"].default_value = (0.86, 0.9, 0.88, 1)
    gloss = tree.nodes.new("ShaderNodeBsdfGlossy")
    gloss.inputs["Roughness"].default_value = 0.0
    tree.links.new(fres.outputs[0], mix.inputs[0])
    tree.links.new(clear.outputs[0], mix.inputs[1])
    tree.links.new(gloss.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], out.inputs[0])
    verts, faces = [], []
    for o, u, v, _ in GLASS:
        o, u, v = V(*o), V(*u), V(*v)
        i = len(verts)
        verts += [o, o + u, o + u + v, o + v]
        faces.append((i, i + 1, i + 2, i + 3))
    mesh = bpy.data.meshes.new("GlassPreview")
    mesh.from_pydata([tuple(p) for p in verts], [], faces)
    mesh.materials.append(mat)
    obj = bpy.data.objects.new("GlassPreview", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def water_preview():
    mat = kb.material("WaterPreview", (0.75, 0.9, 0.9), 0.02, **{"Transmission Weight": 1.0, "IOR": 1.33})
    mesh = bpy.data.meshes.new("Water")
    z = WATER
    mesh.from_pydata([(PX0 - 0.03, FRONT, z), (PX1 + 0.03, FRONT, z), (PX1 + 0.03, PY1 + 0.03, z), (PX0 - 0.03, PY1 + 0.03, z)], [], [(0, 1, 2, 3)])
    mesh.materials.append(mat)
    obj = bpy.data.objects.new("Water", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


# -- main ---------------------------------------------------------------------


def cyl_y(self, x, y0, y1, z, r, seg, mat, dens=1.0, col=None):
    """Short round log along y with its front end visible."""
    a = np.radians(np.linspace(0, 360, seg + 1))
    ring = np.stack([np.cos(a), np.sin(a)], axis=1)
    side = np.zeros((seg + 1, 2, 3))
    side[:, :, 0] = x + r * ring[:, None, 0]
    side[:, :, 2] = z + r * ring[:, None, 1]
    side[:, 0, 1], side[:, 1, 1] = y1, y0
    N = np.zeros_like(side)
    N[:, :, 0], N[:, :, 2] = ring[:, None, 0], ring[:, None, 1]
    self.patch(side, mat, N=N, dens=dens, col=col)
    disc = np.zeros((seg + 1, 2, 3))
    disc[:, 0, 0], disc[:, 0, 2] = x + r * ring[:, 0], z + r * ring[:, 1]
    disc[:, 1, 0], disc[:, 1, 2] = x, z
    disc[:, :, 1] = y0
    self.patch(disc, mat, dens=dens, col=col)


kit.Model.cyl_y = cyl_y


def build():
    kb.reset()
    materials()
    m = kit.Model()
    for make in (base, steps, stone_block, upper_slabs, upper, living, furniture_detail, outdoor, entrance, carport, ground_works, garden, lights):
        first = len(m.patches)
        make(m)
        count = {}
        for p in m.patches[first:]:
            count[p.tag] = count.get(p.tag, 0) + 2 * (p.P.shape[0] - 1) * (p.P.shape[1] - 1)
        print(f"KERN {make.__name__:16s} triangles {count}", flush=True)
    return m


def main():
    out = os.path.abspath(kb.argv()[0])
    steps_ = kb.argv()[1:] or ["build"]
    os.makedirs(out, exist_ok=True)
    m = build()
    size = 2048
    m.pack(size)
    house = m.mesh("House", size, decals=False)
    tris = sum(len(p.vertices) - 2 for p in house.data.polygons)
    print(f"KERN house {tris} triangles, {len(house.data.vertices)} vertices", flush=True)
    land = ground()
    models, trees = grow_trees()
    for step in steps_:
        name, *args = step.split(":")
        if name == "look":
            extras = (glass_preview(), water_preview(), grass_preview(), m.mesh("Decals", size, decals=None))
            for view in args[0].split(","):
                clear_lights()
                mode = args[1] if len(args) > 1 else "day"
                if mode == "day":
                    sun(4.2, (1.0, 0.86, 0.7))
                    world((0.55, 0.68, 0.9), 1.0, horizon=(1.0, 0.95, 0.88))
                    exposure = 0.0
                elif mode == "dusk":
                    world((0.05, 0.09, 0.2), 1.0, horizon=(0.32, 0.26, 0.28))
                    lamps(("in", "up", "out", "pool", "fire"))
                    exposure = 1.2
                else:
                    world((0.01, 0.014, 0.03), 1.0)
                    lamps(("in", "up", "out", "pool", "fire"))
                    exposure = 1.4
                look(view, os.path.join(out, f"look-{view}-{mode}.jpg"), exposure=exposure, samples=int(args[2]) if len(args) > 2 else 48)
            for obj in extras:
                bpy.data.objects.remove(obj)
        elif name == "export":
            export(out, m, size)
        elif name == "encode":
            encode(out, m, size)
        elif name == "bake":
            layers = args[0].split("+") if args and args[0] != "all" else LAYERS
            bake_all(out, m, house, land, layers, int(args[1]) if len(args) > 1 else 1024, int(args[2]) if len(args) > 2 else 128)
            contact(out, [f"{part}-{layer}" for layer in layers for part in ("house", "ground") if part == "house" or layer != "sunn"])
    print("KERN done", flush=True)


if __name__ == "__main__":
    main()
