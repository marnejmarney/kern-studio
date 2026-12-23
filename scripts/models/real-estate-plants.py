"""
Planting for the FORMA villa: multi-stem trees grown by space colonisation,
clipped hedges, clumps of tall grass and boulders.

The tree wood is exported as a mesh; leaves are described by their twig points
only and are hung on at run time (src/three/real-estate/plants.ts), so a tree
costs a few kilobytes. For the light bake the same leaves are built here.
"""
import math

import bpy
import numpy as np

V = lambda *a: np.array(a, dtype=np.float64)


def grow(seed, height, spread, stems, clear, points=900, step=0.16, reach=1.3, kill=0.36, lean=0.32):
    """Grows a multi-stem skeleton. Returns nodes (n, 3), parents (n,) and the order they appeared in."""
    rng = np.random.default_rng(seed)
    # crown: an upright, slightly lopsided egg made of a few lobes, hollow in the middle
    cloud = []
    lobes = [(V(rng.normal(0, spread * 0.42), rng.normal(0, spread * 0.42), clear + (height - clear) * (0.3 + 0.62 * rng.random())), spread * (0.45 + 0.3 * rng.random())) for _ in range(9)]
    lobes.append((V(0, 0, clear + (height - clear) * 0.62), spread * 0.72))
    while len(cloud) < points:
        c, r = lobes[int(rng.integers(len(lobes)))]
        p = rng.normal(size=3)
        p = p / np.linalg.norm(p) * r * (0.55 + 0.45 * rng.random())
        p[2] *= 0.8
        p = c + p
        if clear * 0.8 < p[2] < height and math.hypot(p[0], p[1]) < spread * 1.15:
            cloud.append(p)
    cloud = np.array(cloud)
    nodes, parent, heading = [], [], []
    for s in range(stems):
        a = 2 * math.pi * (s + 0.35 * rng.random()) / stems
        p = V(math.cos(a) * 0.12, math.sin(a) * 0.12, -0.15)
        tilt = lean * (0.55 + 0.7 * rng.random())
        d = V(math.cos(a) * tilt, math.sin(a) * tilt, 1.0)
        last = -1
        top = clear * (0.75 + 0.5 * rng.random())
        while p[2] < top:
            nodes.append(p.copy())
            parent.append(last)
            last = len(nodes) - 1
            bend = V(rng.normal(0, 0.07), rng.normal(0, 0.07), 0.05)
            d = d + bend
            d[:2] *= 0.985
            d = d / np.linalg.norm(d)
            heading.append(d.copy())
            p = p + d * step
    alive = np.ones(len(cloud), dtype=bool)
    for _ in range(170):
        N = np.array(nodes)
        A = cloud[alive]
        if len(A) == 0:
            break
        dist = np.linalg.norm(A[:, None] - N[None], axis=2)
        near = dist.argmin(axis=1)
        ok = dist[np.arange(len(A)), near] < reach
        pull = {}
        for i in np.nonzero(ok)[0]:
            v = A[i] - N[near[i]]
            pull.setdefault(int(near[i]), []).append(v / np.linalg.norm(v))
        if not pull:
            reach *= 1.25
            if reach > 4:
                break
            continue
        fresh = []
        for i, vs in pull.items():
            d = np.sum(vs, axis=0) / len(vs) + 0.35 * heading[i] + V(0, 0, 0.05) + rng.normal(0, 0.12, 3)
            d = d / np.linalg.norm(d)
            p = N[i] + d * step
            if np.min(np.linalg.norm(N - p, axis=1)) < step * 0.45:
                continue
            fresh.append((i, p, d))
        if not fresh:
            break
        for i, p, d in fresh:
            nodes.append(p)
            parent.append(i)
            heading.append(d)
        gap = np.linalg.norm(cloud[:, None] - np.array([p for _, p, _ in fresh])[None], axis=2).min(axis=1)
        alive &= gap > kill
    return np.array(nodes), np.array(parent)


def radii(nodes, parent, tip=0.0035, power=2.35):
    r = np.zeros(len(nodes))
    kids = np.bincount(parent[parent >= 0], minlength=len(nodes))
    r[kids == 0] = tip**power
    for i in range(len(nodes) - 1, -1, -1):  # children always follow their parent
        if parent[i] >= 0:
            r[parent[i]] += r[i]
    return r ** (1 / power), kids


def wood(nodes, parent, r, kids, cut=0.0065):
    """Tapered tubes along every branch; twigs thinner than `cut` are left to the leaves."""
    children = [[] for _ in nodes]
    for i, p in enumerate(parent):
        if p >= 0:
            children[p].append(i)
    verts, normals, faces = [], [], []

    def ring(center, d, side, radius, seg):
        up = np.cross(side, d)
        a = np.linspace(0, 2 * math.pi, seg, endpoint=False)
        n = np.cos(a)[:, None] * side + np.sin(a)[:, None] * up
        verts.extend(center + n * radius)
        normals.extend(n)

    def tube(chain):
        pts = nodes[chain].copy()
        rad = r[chain].copy()
        for _ in range(2):
            pts[1:-1] = pts[1:-1] * 0.5 + (pts[:-2] + pts[2:]) * 0.25
        # fewer rings where the branch is thin
        keep = [0]
        for i in range(1, len(pts)):
            if i == len(pts) - 1 or np.linalg.norm(pts[i] - pts[keep[-1]]) > max(0.2, rad[i] * 7):
                keep.append(i)
        pts, rad = pts[keep], rad[keep]
        if len(pts) < 2:
            return
        seg = 8 if rad[0] > 0.035 else 6 if rad[0] > 0.02 else 4 if rad[0] > 0.011 else 3
        d = np.gradient(pts, axis=0)
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        side = np.cross(d[0], V(0.3, 0.9, 0.1))
        side /= np.linalg.norm(side)
        start = len(verts)
        for i in range(len(pts)):
            side = side - d[i] * np.dot(side, d[i])
            side /= np.linalg.norm(side)
            ring(pts[i], d[i], side, rad[i], seg)
        for i in range(len(pts) - 1):
            for k in range(seg):
                a, b = start + i * seg + k, start + i * seg + (k + 1) % seg
                faces.append((a, b, b + seg, a + seg))

    stack = [[i] for i, p in enumerate(parent) if p < 0]
    while stack:
        chain = stack.pop()
        while True:
            options = [c for c in children[chain[-1]] if r[c] >= cut]
            if not options:
                break
            options.sort(key=lambda c: -r[c])
            for other in options[1:]:
                stack.append([chain[-1], other])
            chain.append(options[0])
        if len(chain) > 1:
            tube(chain)
    return np.array(verts), np.array(normals), faces


class Tree:
    def __init__(self, seed, **shape):
        self.nodes, self.parent = grow(seed, **shape)
        self.r, self.kids = radii(self.nodes, self.parent)
        self.verts, self.normals, self.faces = wood(self.nodes, self.parent, self.r, self.kids)
        # twig points: where leaves hang, thinned evenly
        thin = np.nonzero(self.r < 0.0095)[0]
        self.twigs = self.nodes[thin]
        d = self.nodes[thin] - self.nodes[np.maximum(self.parent[thin], 0)]
        self.dirs = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6)

    def leaves(self, per_twig=12, seed=1, length=0.1, width=0.06):
        """(n, 4, 3) corners of folded rhombic leaves, as at run time."""
        rng = np.random.default_rng(seed)
        n = len(self.twigs) * per_twig
        base = np.repeat(self.twigs, per_twig, axis=0) + rng.normal(0, 0.12, (n, 3))
        along = np.repeat(self.dirs, per_twig, axis=0) * 0.5 + rng.normal(0, 0.6, (n, 3)) + V(0, 0, -0.12)
        along /= np.linalg.norm(along, axis=1, keepdims=True)
        up = V(0, 0, 1) + rng.normal(0, 0.55, (n, 3))
        side = np.cross(along, up)
        side /= np.linalg.norm(side, axis=1, keepdims=True)
        normal = np.cross(side, along)
        s = (0.75 + 0.5 * rng.random((n, 1)))
        L, W = length * s, width * s
        mid = base + along * L * 0.45
        return np.stack([base, mid + side * W * 0.5 + normal * W * 0.12, base + along * L, mid - side * W * 0.5 + normal * W * 0.12], axis=1)


def mesh_object(name, verts, faces, material, normals=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], [tuple(int(i) for i in f) for f in faces])
    mesh.materials.append(material)
    mesh.polygons.foreach_set("use_smooth", np.ones(len(mesh.polygons), dtype=bool))
    if normals is not None:
        mesh.normals_split_custom_set_from_vertices([tuple(n) for n in normals])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def leaf_object(name, corners, material):
    n = len(corners)
    idx = np.arange(n * 4).reshape(n, 4)
    return mesh_object(name, corners.reshape(-1, 3), idx, material)


def boulder(m, x, y, z, sx, sy, sz, seed, mat="Boulder", dens=0.8, k=7):
    """A weathered rock: a cube sphere pushed around by a few broad noises and flattened facets."""
    rng = np.random.default_rng(seed)
    planes = [(lambda n: (n / np.linalg.norm(n), 0.72 + 0.2 * rng.random()))(rng.normal(size=3)) for _ in range(9)]
    waves = [(rng.normal(size=3) * 1.7, rng.random() * 6.28, 0.06) for _ in range(5)] + [(rng.normal(size=3) * 4.2, rng.random() * 6.28, 0.022) for _ in range(6)]
    turn = rng.random() * 360

    def shape(d):
        r = np.ones(d.shape[:-1])
        for f, p, a in waves:
            r = r + a * np.sin(d @ f + p)
        for n, c in planes:
            dot = d @ n
            r = np.where(dot > 1e-3, np.minimum(r, c / np.maximum(dot, 1e-3)), r)
        return d * r[..., None] * V(sx, sy, sz)

    a = np.tan(np.radians(np.linspace(-45, 45, k + 1)))
    A, B = np.meshgrid(a, a, indexing="ij")
    one = np.ones_like(A)
    sides = [np.stack(s, axis=-1) for s in ((one, A, B), (-one, -A, B), (-A, one, B), (A, -one, B), (A, B, one))]
    with m.at(x, y, z, turn):
        for d in sides:
            d = d / np.linalg.norm(d, axis=-1, keepdims=True)
            P = shape(d)
            e = 1e-3
            t1 = np.cross(d, V(0.31, 0.52, 0.79))
            t1 /= np.linalg.norm(t1, axis=-1, keepdims=True)
            t2 = np.cross(d, t1)
            q = lambda t: shape((d + t * e) / np.linalg.norm(d + t * e, axis=-1, keepdims=True))
            N = np.cross(q(t1) - P, q(t2) - P)
            N /= np.linalg.norm(N, axis=-1, keepdims=True)
            N *= np.sign(np.sum(N * d, axis=-1, keepdims=True))
            m.patch(P, mat, N=N, dens=dens)
