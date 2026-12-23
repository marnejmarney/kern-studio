"""
Geometry kit for the NOIR restaurant. Everything is plain numpy until it
becomes a Blender mesh, which keeps topology, texture coordinates and light map
islands under full control.

A Part holds vertices that are already split where a hard edge or a texture
seam is wanted, exactly like a buffer on the graphics card:
  v  positions      n  normals      f  triangles
  uv material coordinates in metres
  lm light map coordinates in metres; connected triangles form one island
  c  colour (r, g, b, free) for models that carry several finishes
  w  light map resolution of the vertex relative to its surroundings
"""
import math

import numpy as np

TAU = math.tau


def unit(a):
    a = np.asarray(a, dtype=float)
    return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)


class Part:
    def __init__(self, v, f, n=None, uv=None, lm=None, c=None, w=1.0):
        self.v = np.asarray(v, dtype=float).reshape(-1, 3)
        self.f = np.asarray(f, dtype=int).reshape(-1, 3)
        self.n = normals(self.v, self.f) if n is None else np.asarray(n, dtype=float).reshape(-1, 3)
        k = len(self.v)
        self.uv = np.zeros((k, 2)) if uv is None else np.asarray(uv, dtype=float).reshape(-1, 2)
        self.lm = self.uv.copy() if lm is None else np.asarray(lm, dtype=float).reshape(-1, 2)
        self.c = np.ones((k, 4)) if c is None else np.asarray(c, dtype=float).reshape(-1, 4)
        self.w = np.full(k, float(w)) if np.isscalar(w) else np.asarray(w, dtype=float)
        self.slot = None  # material number per triangle, when a part holds several

    def copy(self):
        return Part(self.v.copy(), self.f.copy(), self.n.copy(), self.uv.copy(), self.lm.copy(), self.c.copy(), self.w.copy())

    def matrix(self, m):
        """Rigid transform (or uniform scale) by a 4x4 matrix."""
        out = self.copy()
        m = np.asarray(m, dtype=float)
        out.v = self.v @ m[:3, :3].T + m[:3, 3]
        out.n = unit(self.n @ np.linalg.inv(m[:3, :3]))
        if np.linalg.det(m[:3, :3]) < 0:
            out.f = out.f[:, ::-1]
        return out

    def at(self, x=0.0, y=0.0, z=0.0, rot=0.0, scale=1.0):
        return self.matrix(place(x, y, z, rot, scale))

    def color(self, rgb, a=1.0):
        self.c = np.tile([*rgb, a], (len(self.v), 1))
        return self

    def weight(self, w):
        self.w = np.full(len(self.v), float(w))
        return self

    @property
    def triangles(self):
        return len(self.f)


def place(x=0.0, y=0.0, z=0.0, rot=0.0, scale=1.0):
    c, s = math.cos(rot) * scale, math.sin(rot) * scale
    return np.array([[c, -s, 0, x], [s, c, 0, y], [0, 0, scale, z], [0, 0, 0, 1]], dtype=float)


def rotation(axis, angle):
    """4x4 rotation around x, y or z."""
    c, s = math.cos(angle), math.sin(angle)
    m = np.eye(4)
    i, j = {"x": (1, 2), "y": (2, 0), "z": (0, 1)}[axis]
    m[i, i], m[i, j], m[j, i], m[j, j] = c, -s, s, c
    return m


def merge(parts):
    parts = [p for p in parts if p is not None and len(p.v)]
    offset = np.cumsum([0] + [len(p.v) for p in parts[:-1]])
    out = Part(
        np.concatenate([p.v for p in parts]),
        np.concatenate([p.f + o for p, o in zip(parts, offset)]),
        np.concatenate([p.n for p in parts]),
        np.concatenate([p.uv for p in parts]),
        np.concatenate([p.lm for p in parts]),
        np.concatenate([p.c for p in parts]),
        np.concatenate([p.w for p in parts]),
    )
    if all(p.slot is not None for p in parts):
        out.slot = np.concatenate([p.slot for p in parts])
    return out


def normals(v, f, weld=1e-5):
    """Smooth normals; vertices at the same place share one normal."""
    _, ids = np.unique(np.round(v / weld).astype(np.int64), axis=0, return_inverse=True)
    ids = ids.reshape(-1)
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    fn = np.cross(b - a, c - a)
    total = np.zeros((ids.max() + 1, 3))
    # Weight by corner angle, so that the triangulation does not show.
    for i, j, k in ((0, 1, 2), (1, 2, 0), (2, 0, 1)):
        e1, e2 = unit(v[f[:, j]] - v[f[:, i]]), unit(v[f[:, k]] - v[f[:, i]])
        angle = np.arccos(np.clip((e1 * e2).sum(1), -1, 1))
        np.add.at(total, ids[f[:, i]], unit(fn) * angle[:, None])
    return unit(total)[ids]


def grid(P, close_u=False, close_v=False, flip=False, lm=None, uv=None, w=1.0, keep=1e-12):
    """Smooth surface through points P[a, b]. Normals point along (dP/da x dP/db)."""
    P = np.asarray(P, dtype=float)
    if close_u:
        P = np.concatenate([P, P[:1]], axis=0)
    if close_v:
        P = np.concatenate([P, P[:, :1]], axis=1)
    a, b, _ = P.shape
    du = np.linalg.norm(np.diff(P, axis=0), axis=2).max(axis=1) if a > 1 else np.zeros(0)
    dv = np.linalg.norm(np.diff(P, axis=1), axis=2).max(axis=0) if b > 1 else np.zeros(0)
    U, V = np.meshgrid(np.concatenate([[0], np.cumsum(du)]), np.concatenate([[0], np.cumsum(dv)]), indexing="ij")
    st = np.stack([U, V], axis=2).reshape(-1, 2)
    v = P.reshape(-1, 3)
    i, j = np.meshgrid(np.arange(a - 1), np.arange(b - 1), indexing="ij")
    p = (i * b + j).ravel()
    q = np.stack([p, p + b, p + b + 1, p + 1], axis=1)
    # Split every quad along its shorter diagonal.
    d1 = np.linalg.norm(v[q[:, 0]] - v[q[:, 2]], axis=1)
    d2 = np.linalg.norm(v[q[:, 1]] - v[q[:, 3]], axis=1)
    s = (d1 <= d2 + 1e-9)[:, None]
    t1 = np.where(s, q[:, [0, 1, 2]], q[:, [0, 1, 3]])
    t2 = np.where(s, q[:, [0, 2, 3]], q[:, [1, 2, 3]])
    f = np.stack([t1, t2], axis=1).reshape(-1, 3)
    area = np.linalg.norm(np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]), axis=1)
    f = f[area > keep]
    if flip:
        f = f[:, ::-1]
    return Part(v, f, None, st if uv is None else uv, st if lm is None else lm, None, w)


def lathe(profile, seg=32, lm="side", start=0.0, w=1.0, squash=None):
    """
    Turns profiles around z. `profile` is a list of smooth runs, each a list of
    (radius, z) from the bottom outside to the top; a new run makes a hard edge.
    lm="top" lays the light map out as seen from above (plates).
    squash(angle) -> radius factor makes square bottles and the like.
    """
    runs = profile if isinstance(profile[0][0], (list, tuple, np.ndarray)) else [profile]
    t = start + np.linspace(0, TAU, seg, endpoint=False)
    k = np.ones(seg) if squash is None else np.array([squash(a) for a in t])
    parts = []
    for run in runs:
        run = np.asarray(run, dtype=float)
        P = np.zeros((seg, len(run), 3))
        P[:, :, 0] = np.cos(t)[:, None] * run[:, 0] * k[:, None]
        P[:, :, 1] = np.sin(t)[:, None] * run[:, 0] * k[:, None]
        P[:, :, 2] = run[:, 1]
        part = grid(P, close_u=True, w=w)
        if lm == "top":
            part.lm = part.v[:, :2].copy()
        parts.append(part)
    return merge(parts)


def smooth_profile(points, steps=6):
    """Catmull-Rom curve through (r, z) points, for turned shapes."""
    p = np.asarray(points, dtype=float)
    p = np.concatenate([[2 * p[0] - p[1]], p, [2 * p[-1] - p[-2]]])
    out = []
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, steps, endpoint=False):
            a, b, c, d = p[i - 1], p[i], p[i + 1], p[i + 2]
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    out.append(p[-2])
    return np.array(out)


def block(size, loc=(0, 0, 0), bevel=0.003, skip="", w=1.0):
    """
    Box with softly rounded edges: `loc` is the middle of the box. Each large
    face keeps its flat normal and the narrow bevels blend between them. `skip`
    leaves out faces that nobody sees, e.g. "-z+y".
    """
    h = np.asarray(size, dtype=float) / 2
    b = min(bevel, h.min() * 0.9)
    skipped = {skip[i : i + 2] for i in range(0, len(skip), 2)}
    parts = []
    # Top and bottom own the bevels around them, sides own one upright bevel each.
    faces = [("+z", 2, 1), ("-z", 2, -1), ("+x", 0, 1), ("-x", 0, -1), ("+y", 1, 1), ("-y", 1, -1)]
    for name, axis, sign in faces:
        if name in skipped:
            continue
        ua, va = [(1, 2), (2, 0), (0, 1)][axis]
        hu, hv, hn = h[ua] - b, h[va] - b, h[axis]
        nrm = np.zeros(3)
        nrm[axis] = sign
        v, n, f, uv = [], [], [], []

        def add(u, t, depth, normal):
            p = np.zeros(3)
            p[ua], p[va], p[axis] = u, t, sign * depth
            v.append(p)
            n.append(normal)
            uv.append((u, t))
            return len(v) - 1

        core = [add(-hu, -hv, hn, nrm), add(hu, -hv, hn, nrm), add(hu, hv, hn, nrm), add(-hu, hv, hn, nrm)]
        quads = [core]
        if b > 0:
            sides = [(ua, 1), (ua, -1), (va, 1), (va, -1)] if axis == 2 else ([(ua, 1)] if ua != 2 else [(va, 1)])
            if axis != 2:
                # Upright edges: +x owns the edge to +y, +y the one to -x, -x to -y, -y to +x.
                around = {(0, 1): (1, 1), (1, 1): (0, -1), (0, -1): (1, -1), (1, -1): (0, 1)}[(axis, sign)]
                sides = [around]
            for other, s in sides:
                nn = np.zeros(3)
                nn[other] = s
                if other == ua:
                    a, c = (core[1], core[2]) if s > 0 else (core[3], core[0])
                    e = [add(s * h[ua], -hv if s > 0 else hv, hn - b, nn), add(s * h[ua], hv if s > 0 else -hv, hn - b, nn)]
                else:
                    a, c = (core[2], core[3]) if s > 0 else (core[0], core[1])
                    e = [add(hu if s > 0 else -hu, s * h[va], hn - b, nn), add(-hu if s > 0 else hu, s * h[va], hn - b, nn)]
                quads.append([a, e[0], e[1], c])
        for q in quads:
            f += [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]
        part = Part(v, f, n, uv, uv, None, w)
        fn = np.cross(part.v[part.f[:, 1]] - part.v[part.f[:, 0]], part.v[part.f[:, 2]] - part.v[part.f[:, 0]])
        wrong = (fn * part.n[part.f[:, 0]]).sum(1) < 0
        part.f[wrong] = part.f[wrong][:, ::-1]
        parts.append(part)
    out = merge(parts)
    out.v += np.asarray(loc, dtype=float)
    # Material coordinates follow the room, so that wood grain does not start at every box.
    return out


def slab(size, loc=(0, 0, 0), skip="", w=1.0):
    return block(size, loc, 0.0, skip, w)


def frames(path, up=(0, 0, 1), closed=False):
    """Tangent, side and lift vectors along a path without twist."""
    p = np.asarray(path, dtype=float)
    t = unit(np.roll(p, -1, 0) - np.roll(p, 1, 0)) if closed else unit(np.gradient(p, axis=0))
    side = np.zeros_like(p)
    up = np.asarray(up, dtype=float)
    s = np.cross(t[0], up)
    if np.linalg.norm(s) < 1e-4:
        s = np.cross(t[0], (1.0, 0.0, 0.0))
    side[0] = unit(s)
    for i in range(1, len(p)):
        s = side[i - 1] - t[i] * np.dot(side[i - 1], t[i])
        side[i] = unit(s)
    return t, side, np.cross(side, t)


def tube(path, radius, sides=8, closed=False, w=1.0, caps=False):
    """Round bar along a path. radius may change along it."""
    p = np.asarray(path, dtype=float)
    _, side, lift = frames(p, closed=closed)
    r = np.broadcast_to(np.asarray(radius, dtype=float), (len(p),))
    a = np.linspace(0, TAU, sides, endpoint=False)
    ring = np.cos(a)[None, :, None] * side[:, None] + np.sin(a)[None, :, None] * lift[:, None]
    P = p[:, None] + ring * r[:, None, None]
    if caps:
        P = np.concatenate([np.repeat(p[:1, None], sides, 1), P, np.repeat(p[-1:, None], sides, 1)])
    return grid(P, close_u=closed, close_v=True, flip=False, w=w)


def sweep(path, side, depth, profile, closed=False, w=1.0):
    """
    Moulding along a path: every profile point (s, d) sits s along `side` and d
    along `depth`. `profile` is a list of runs; between runs the edge is hard.
    """
    p = np.asarray(path, dtype=float)
    side = np.broadcast_to(np.asarray(side, dtype=float), p.shape)
    depth = np.broadcast_to(np.asarray(depth, dtype=float), p.shape)
    runs = profile if isinstance(profile[0][0], (list, tuple, np.ndarray)) else [profile]
    parts = []
    for run in runs:
        run = np.asarray(run, dtype=float)
        P = p[:, None] + side[:, None] * run[None, :, :1] + depth[:, None] * run[None, :, 1:]
        parts.append(grid(P, close_u=closed, w=w))
    return merge(parts)


def panel_frame(origin, ex, ey, width, height, profile, w=1.0):
    """
    Mitred moulding around a rectangle. origin is the lower left corner of the
    outside edge; profile runs inwards from it: (distance inwards, height above the wall).
    """
    o, ex, ey = (np.asarray(a, dtype=float) for a in (origin, ex, ey))
    ez = np.cross(ex, ey)
    runs = profile if isinstance(profile[0][0], (list, tuple, np.ndarray)) else [profile]
    corners = [(0, 0, 1, 1), (width, 0, -1, 1), (width, height, -1, -1), (0, height, 1, -1)]
    parts = []
    for run in runs:
        run = np.asarray(run, dtype=float)
        for i in range(4):
            a, b = corners[i], corners[(i + 1) % 4]
            P = np.zeros((2, len(run), 3))
            for k, (cx, cy, sx, sy) in enumerate((a, b)):
                P[k] = o + ex * (cx + sx * run[:, :1]) + ey * (cy + sy * run[:, :1]) + ez * run[:, 1:]
            parts.append(grid(P, w=w))
    out = merge(parts)
    return facing(out, ez)


def facing(part, direction):
    """Turns a part inside out if most of it faces away from `direction`."""
    if (part.n @ np.asarray(direction, dtype=float)).sum() < 0:
        part.f = part.f[:, ::-1]
        part.n = -part.n
    return part


def polygon(points, origin, ex, ey, w=1.0):
    """Flat polygon from 2D points in the plane (origin, ex, ey), facing ex x ey."""
    from mathutils import Vector
    from mathutils.geometry import tessellate_polygon

    pts = np.asarray(points, dtype=float)
    o, ex, ey = (np.asarray(a, dtype=float) for a in (origin, ex, ey))
    tri = tessellate_polygon([[Vector((x, y, 0)) for x, y in pts]])
    v = o + pts[:, :1] * ex + pts[:, 1:] * ey
    ez = np.cross(ex, ey)
    f = np.array(tri, dtype=int)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    f[(fn @ ez) < 0] = f[(fn @ ez) < 0][:, ::-1]
    return Part(v, f, np.tile(ez, (len(v), 1)), pts, pts, None, w)


def box_uv(part, scale=1.0):
    """Material coordinates in room metres, projected along the main direction of each island."""
    ids = islands(part.f, len(part.v))
    out = np.zeros((len(part.v), 2))
    for i in range(ids.max() + 1):
        pick = ids == i
        axis = int(np.abs(part.n[pick]).sum(0).argmax())
        ua, va = [(1, 2), (0, 2), (0, 1)][axis]
        out[pick] = part.v[pick][:, [ua, va]] * scale
    part.uv = out
    return part


def islands(f, count):
    """Label of the connected piece every vertex belongs to."""
    from collections import deque

    label = np.arange(count)
    # Pointer jumping over the edges: quick for the few hundred thousand edges here.
    edges = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    while True:
        low = np.minimum(label[edges[:, 0]], label[edges[:, 1]])
        new = label.copy()
        np.minimum.at(new, edges[:, 0], low)
        np.minimum.at(new, edges[:, 1], low)
        new = new[new]
        if (new == label).all():
            break
        label = new
    _, out = np.unique(label, return_inverse=True)
    return out.reshape(-1)


def pack(part, size, pad=2, density=None, box=None):
    """
    Lays all islands of a part out in one square light map of `size` pixels, or
    in the rectangle box=(x, y, w, h) of it. Returns the texels per metre used.
    Finds the largest density that fits unless one is given.
    """
    x0, y0, W, H = box or (0, 0, size, size)
    ids = islands(part.f, len(part.v))
    count = ids.max() + 1
    lo = np.full((count, 2), np.inf)
    hi = np.full((count, 2), -np.inf)
    np.minimum.at(lo, ids, part.lm)
    np.maximum.at(hi, ids, part.lm)
    weight = np.zeros(count)
    np.maximum.at(weight, ids, part.w)
    extent = (hi - lo) * weight[:, None]
    turn = extent[:, 1] > extent[:, 0]
    long = extent.max(axis=1)
    short = extent.min(axis=1)

    def attempt(d):
        w = np.maximum(np.ceil(long * d).astype(int) + 1, 2) + pad
        h = np.maximum(np.ceil(short * d).astype(int) + 1, 2) + pad
        if (w > W).any():
            return None
        order = np.lexsort((-w, -h))
        # Skyline packing: heights over the width, lowest position first.
        sky = [(0, 0, W)]  # x, y, width
        spots = np.zeros((count, 2), dtype=int)
        for i in order:
            best = None
            for s in range(len(sky)):
                x = sky[s][0]
                if x + w[i] > W:
                    break
                top, left, k = 0, w[i], s
                while left > 0:
                    top = max(top, sky[k][1])
                    left -= sky[k][2]
                    k += 1
                if top + h[i] <= H and (best is None or top < best[1]):
                    best = (x, top, s)
            if best is None:
                return None
            x, y, s = best
            spots[i] = (x, y)
            fresh = [(x, y + h[i], w[i])]
            end = x + w[i]
            rest = []
            for sx, sy, sw in sky[s:]:
                if sx + sw <= end:
                    continue
                if sx < end:
                    rest.append((end, sy, sx + sw - end))
                else:
                    rest.append((sx, sy, sw))
            sky = sky[:s] + fresh + rest
            joined = []
            for seg in sky:
                if joined and joined[-1][1] == seg[1]:
                    joined[-1] = (joined[-1][0], seg[1], joined[-1][2] + seg[2])
                else:
                    joined.append(seg)
            sky = joined
        return spots

    if density is None:
        low, high = 1.0, 2000.0
        for _ in range(14):
            mid = math.sqrt(low * high)
            if attempt(mid) is None:
                high = mid
            else:
                low = mid
        density = low
    spots = attempt(density)
    if spots is None:
        raise RuntimeError("light map islands do not fit")
    # Islands start and end in the middle of a texel, so nothing bleeds in from outside.
    # They reach a touch further, otherwise it is chance whether the bake hits those texels.
    grip = 0.06
    size_px = np.maximum((hi - lo) * weight[:, None] * density, 1e-9)[ids]
    rel = (part.lm - lo[ids]) * weight[ids][:, None] * density
    rel = rel * (size_px + 2 * grip) / size_px - grip
    rel = np.where(turn[ids][:, None], rel[:, ::-1], rel)
    px = spots[ids] + pad / 2 + 0.5 + rel
    part.lm = np.stack([(x0 + px[:, 0]) / size, (y0 + px[:, 1]) / size], axis=1)
    return density


def to_object(part, name, material=None, colors=False, uv_range=None):
    """Creates the Blender object with both texture layers and the exact normals."""
    import bpy

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(part.v.tolist(), [], part.f.tolist())
    loops = part.f.ravel()
    uv = part.uv if uv_range is None else part.uv / uv_range + 0.5
    for layer, data in (("UVMap", uv), ("Lightmap", part.lm)):
        mesh.uv_layers.new(name=layer).data.foreach_set("uv", data[loops].ravel())
    if colors:
        attr = mesh.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
        attr.data.foreach_set("color", part.c.ravel())
    mesh.polygons.foreach_set("use_smooth", np.ones(len(part.f), dtype=bool))
    if material is not None:
        mesh.materials.append(material)
    mesh.update()
    mesh.normals_split_custom_set_from_vertices(part.n.tolist())
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj
