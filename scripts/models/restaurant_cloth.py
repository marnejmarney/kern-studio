"""
Linen for the NOIR tables, dropped onto them with Blender's cloth simulation.
Results are kept as .npz next to the other scratch output, so that the slow
part runs only once:

  blender -b --factory-startup -P scripts/models/restaurant_cloth.py -- <out dir> [name ...]

Every file holds P[a, b, 3]: the cloth as a regular sheet of points, origin on
the floor below the middle of the table.
"""
import math
import os
import sys
import time

import numpy as np

TOP = 0.742  # table top without cloth

CLOTHS = {
    # name: sheet, size in metres, points per side, table, frames
    "round": dict(kind="square", size=1.50, n=125, table=("disc", 0.43), frames=130, seed=3, bend=7.0, mass=0.45),
    "square": dict(kind="square", size=1.34, n=113, table=("box", 0.40, 0.40), frames=110, seed=8, bend=1.1, mass=0.22),
    "square2": dict(kind="square", size=1.34, n=113, table=("box", 0.40, 0.40), frames=110, seed=21, bend=1.1, mass=0.22),
    "large": dict(kind="disc", size=2.92, n=160, rings=50, table=("disc", 0.74), frames=120, seed=5, bend=5.0, mass=0.45, iron=7),
}


def sheet(spec):
    rng = np.random.default_rng(spec["seed"])
    if spec["kind"] == "square":
        s = np.linspace(-0.5, 0.5, spec["n"]) * spec["size"]
        x, y = np.meshgrid(s, s, indexing="ij")
    else:
        r = np.linspace(0.012, 0.5, spec["rings"]) * spec["size"]
        a = np.linspace(0, math.tau, spec["n"], endpoint=False)
        x, y = np.cos(a)[:, None] * r, np.sin(a)[:, None] * r
    z = np.zeros_like(x)
    for _ in range(14):  # nobody spreads a cloth perfectly flat
        k = rng.normal(0, 4.5, 2)
        z += 0.0012 * np.sin(x * k[0] + y * k[1] + rng.uniform(0, 6.28))
    turn = rng.normal(0, 0.035)
    shift = rng.normal(0, 0.006, 2)
    c, s = math.cos(turn), math.sin(turn)
    z = TOP + 0.012 + z
    if spec["kind"] == "disc":  # lies flat on the table from the start
        z[:, r < spec["table"][1] - 0.03] = TOP + 0.0045
    return np.stack([x * c - y * s + shift[0], x * s + y * c + shift[1], z], axis=2), turn, shift


def simulate(name, out):
    import bpy

    spec = CLOTHS[name]
    started = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    P, _, _ = sheet(spec)
    a, b, _ = P.shape
    loop = spec["kind"] == "disc"
    idx = lambda i, j: (i % a) * b + j
    faces = [(idx(i, j), idx(i + 1, j), idx(i + 1, j + 1), idx(i, j + 1)) for i in range(a if loop else a - 1) for j in range(b - 1)]
    if loop:
        faces.append(tuple(idx(i, 0) for i in range(a))[::-1])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(P.reshape(-1, 3).tolist(), [], faces)
    cloth = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(cloth)

    table = spec["table"]
    if table[0] == "disc":
        bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=table[1], depth=0.03, location=(0, 0, TOP - 0.015))
    else:
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, TOP - 0.015))
        bpy.context.object.scale = (table[1] * 2, table[2] * 2, 0.03)
    top = bpy.context.object
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = top.modifiers.new("edge", "BEVEL")
    bevel.width, bevel.segments = 0.009, 3
    bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0))
    ground = bpy.context.object
    for obj in (top, ground):
        obj.modifiers.new("hit", "COLLISION")
        obj.collision.thickness_outer = 0.003
        obj.collision.cloth_friction = 12

    mod = cloth.modifiers.new("cloth", "CLOTH")
    s = mod.settings
    s.quality = 12
    s.mass = spec.get("mass", 0.3)
    s.tension_stiffness = s.compression_stiffness = 28
    s.shear_stiffness = 9
    s.bending_stiffness = spec.get("bend", 3.0)
    s.bending_damping = 0.6
    s.tension_damping = s.compression_damping = 12
    s.air_damping = 1.6
    if loop:
        group = cloth.vertex_groups.new(name="pin")
        flat = np.linspace(0.012, 0.5, spec["rings"]) * spec["size"] < spec["table"][1] - 0.03
        group.add([int(i) for i in np.flatnonzero(np.tile(flat, a))], 1.0, "REPLACE")
        s.vertex_group_mass = "pin"
    c = mod.collision_settings
    c.collision_quality = 4
    c.distance_min = 0.003
    c.use_self_collision = True
    c.self_distance_min = 0.003
    mod.point_cache.frame_end = spec["frames"]
    scene.frame_start, scene.frame_end = 1, spec["frames"]
    for frame in range(1, spec["frames"] + 1):
        scene.frame_set(frame)
    graph = bpy.context.evaluated_depsgraph_get()
    done = cloth.evaluated_get(graph).to_mesh()
    co = np.empty(len(done.vertices) * 3)
    done.vertices.foreach_get("co", co)
    P = co.reshape(a, b, 3)
    # A light smoothing removes the last trembling of the simulation.
    for _ in range(3):
        Q = P.copy()
        if loop:
            Q[:, 1:-1] = 0.5 * P[:, 1:-1] + 0.125 * (P[:, :-2] + P[:, 2:] + np.roll(P, 1, 0)[:, 1:-1] + np.roll(P, -1, 0)[:, 1:-1])
        else:
            Q[1:-1, 1:-1] = 0.5 * P[1:-1, 1:-1] + 0.125 * (P[:-2, 1:-1] + P[2:, 1:-1] + P[1:-1, :-2] + P[1:-1, 2:])
        P = Q
    path = os.path.join(out, f"cloth-{name}.npz")
    np.savez_compressed(path, P=P.astype(np.float32), size=spec["size"], loop=loop)
    print(f"KERN cloth {name}: z {P[..., 2].min():.3f} .. {P[..., 2].max():.3f} in {time.time() - started:.1f}s", flush=True)


def ironed(P, loop, passes):
    """Takes out the fine crumple of the simulation; the hem keeps its line but loses sharp corners."""
    for _ in range(passes):
        Q = P.copy()
        if loop:
            Q[:, 1:-1] = 0.5 * P[:, 1:-1] + 0.125 * (P[:, :-2] + P[:, 2:] + np.roll(P, 1, 0)[:, 1:-1] + np.roll(P, -1, 0)[:, 1:-1])
            Q[:, -1] = 0.5 * P[:, -1] + 0.25 * (np.roll(P, 1, 0)[:, -1] + np.roll(P, -1, 0)[:, -1])
        else:
            Q[1:-1, 1:-1] = 0.5 * P[1:-1, 1:-1] + 0.125 * (P[:-2, 1:-1] + P[2:, 1:-1] + P[1:-1, :-2] + P[1:-1, 2:])
            for edge in ((0, slice(None)), (-1, slice(None)), (slice(None), 0), (slice(None), -1)):
                line = P[edge]
                Q[edge][1:-1] = 0.5 * line[1:-1] + 0.25 * (line[:-2] + line[2:])
        P = Q
    return P


def lookup(P, a, b, loop):
    """Smooth (Catmull-Rom) reading of a sheet of points between its cells."""
    na, nb = P.shape[:2]
    ia = np.floor(a).astype(int)
    ia = ia if loop else np.clip(ia, 0, na - 2)
    ib = np.clip(np.floor(b).astype(int), 0, nb - 2)
    weights = lambda t: ((-t + 2 * t**2 - t**3) / 2, (2 - 5 * t**2 + 3 * t**3) / 2, (t + 4 * t**2 - 3 * t**3) / 2, (t**3 - t**2) / 2)
    wa, wb = weights(a - ia), weights(b - ib)
    out = np.zeros((*a.shape, 3))
    for i in range(4):
        ka = (ia + i - 1) % na if loop else np.clip(ia + i - 1, 0, na - 1)
        for j in range(4):
            out += (wa[i] * wb[j])[..., None] * P[ka, np.clip(ib + j - 1, 0, nb - 1)]
    return out


def between(lines):
    """The same lines with one more in the middle of every gap."""
    lines = np.asarray(lines, dtype=float)
    return np.sort(np.concatenate([lines, (lines[1:] + lines[:-1]) / 2]))


RIM = np.array([-0.024, -0.013, -0.007, -0.002, 0.004, 0.010, 0.017, 0.028, 0.045])  # rows across the edge of the table


def drape(name, out, turns=112, hang=11):
    """
    The simulated cloth on a mesh that follows the edge of its table, so that
    the edge is one clean line. Returns points[a, b, 3], sheet coordinates in
    metres and whether a closes; twice as fine as needed, every second point counts.
    """
    spec = CLOTHS[name]
    data = np.load(os.path.join(out, f"cloth-{name}.npz"))
    raw, loop, size = data["P"].astype(float), bool(data["loop"]), spec["size"]
    crisp, soft, calm = (ironed(raw, loop, n) for n in (1, spec.get("iron", 4), 22))
    _, turn, shift = sheet(spec)
    c, s = math.cos(turn), math.sin(turn)
    table = spec["table"]

    def at(x, y):
        """Cloth above the spot x, y of the unfolded sheet, in table coordinates."""
        u, v = c * (x - shift[0]) + s * (y - shift[1]), -s * (x - shift[0]) + c * (y - shift[1])
        if loop:
            a = np.arctan2(v, u) / math.tau * raw.shape[0]
            b = (np.hypot(u, v) / size - 0.012) / (0.5 - 0.012) * (raw.shape[1] - 1)
        else:
            a, b = ((k / size + 0.5) * (raw.shape[0] - 1) for k in (u, v))
        if table[0] == "disc":
            away = np.abs(np.hypot(x, y) - table[1])
        else:
            dx, dy = np.abs(x) - table[1], np.abs(y) - table[2]
            away = np.where((dx > 0) & (dy > 0), np.hypot(dx, dy), np.abs(np.maximum(dx, dy)))
        ease = lambda t: (np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1)))[..., None]
        w = ease((away - 0.012) / 0.05)
        P = lookup(crisp, a, b, loop) * (1 - w) + lookup(soft, a, b, loop) * w
        if table[0] == "box":  # the hanging corners crumple most
            w = ease((np.minimum(dx, dy) - 0.01) / 0.07)
            P = P * (1 - w) + lookup(calm, a, b, loop) * w
        return P, np.stack([u, v], axis=-1)

    if table[0] == "box":
        half = table[1]
        inner = np.array([0.0, 0.14, 0.27])
        near = between(np.concatenate([inner, half + RIM]))
        far = between(np.linspace(0, 1, 7))[1:]
        k = np.concatenate([near, half + RIM[-1] + far])  # the part behind the last RIM row runs from 0 to 1
        k = np.concatenate([-k[:0:-1], k])
        I, J = np.meshgrid(k, k, indexing="ij")
        last = half + RIM[-1]

        def line(K, other, axis, sign):
            # Where the border of the (slightly turned) sheet crosses this row.
            edge = sign * size / 2
            border = (edge - s * (other - shift[1])) / c + shift[0] if axis == 0 else (edge + s * (other - shift[0])) / c + shift[1]
            return np.where(np.abs(K) > last, np.sign(K) * last + (np.abs(K) - last) * (border - np.sign(K) * last), K)

        X, Y = I.copy(), J.copy()
        for _ in range(4):
            X, Y = line(I, Y, 0, np.sign(I)), line(J, X, 1, np.sign(J))
        P, uv = at(X, Y)
        return P, uv, False

    r0 = table[1]
    if loop:
        angle = np.linspace(0, math.tau, 2 * turns, endpoint=False)
    else:  # corners of the sheet lie exactly on a line
        corner = np.array([math.atan2(s * x + c * y + shift[1], c * x - s * y + shift[0]) for x, y in ((1, 1), (-1, 1), (-1, -1), (1, -1))])
        corner = np.unwrap(corner)
        corner = np.append(corner, corner[0] + math.tau)
        angle = np.concatenate([np.linspace(corner[i], corner[i + 1], turns // 2, endpoint=False) for i in range(4)])
    d = np.stack([np.cos(angle), np.sin(angle)], axis=1)
    o = np.array([-c * shift[0] - s * shift[1], s * shift[0] - c * shift[1]])
    e = np.stack([c * d[:, 0] + s * d[:, 1], -s * d[:, 0] + c * d[:, 1]], axis=1)
    if loop:
        b = e @ o
        border = -b + np.sqrt(b * b - (o @ o) + (size / 2) ** 2)
    else:
        with np.errstate(divide="ignore"):
            hits = np.concatenate([(size / 2 - o) / e, (-size / 2 - o) / e], axis=1)
        border = np.where(hits > 0, hits, np.inf).min(axis=1)
    inner = np.array([0.012, 0.3 * r0, 0.6 * r0, 0.82 * r0])
    near = between(np.concatenate([inner, r0 + RIM]))
    far = between(np.linspace(0, 1, hang))[1:]
    last = r0 + RIM[-1]
    R = np.concatenate([np.tile(near, (len(angle), 1)), last + far[None] * (border[:, None] - last)], axis=1)
    P, uv = at(R * d[:, :1], R * d[:, 1:])
    # Around the table edge only the big folds may show; further down everything may.
    wave = np.fft.rfft(P, axis=0)
    n = np.arange(wave.shape[0])[:, None]
    over = np.clip((R.mean(axis=0) - r0 + 0.02) / 0.10, 0, 1)
    limit = 7 + 60 * over**1.5
    keep = np.where(over < 1, np.exp(-((n / limit) ** 2)), 1.0)
    P = np.fft.irfft(wave * keep[..., None], n=len(angle), axis=0)
    return P, uv, True


def load(name, out):
    data = np.load(os.path.join(out, f"cloth-{name}.npz"))
    loop = bool(data["loop"])
    return ironed(data["P"].astype(float), loop, CLOTHS[name].get("iron", 4)), float(data["size"]), loop


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1 :]
    for item in args[1:] or CLOTHS:
        simulate(item, args[0])
