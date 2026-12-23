"""Ambient occlusion per vertex (COLOR_0), by casting rays inside Blender."""
import numpy as np

SKIP = {"Paint", "Glass", "LampLens", "LampFront", "LampRear", "Dark", "Mirror"}     # stay as they are
CLEAR = {"Glass", "LampLens"}                                                        # let light through
CABIN = {"Interior", "InteriorAccent"}


def directions(n):
    """Evenly spread directions around +z, denser towards the middle (cosine)."""
    i = np.arange(n) + 0.5
    r, a = np.sqrt(i / n), i * np.pi * (3 - np.sqrt(5))
    return np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], 1)


def light(tree, P, N, dirs, reach):
    """Share of the sky each point sees; things further away than `reach` count less and less."""
    h = np.where(np.abs(N[:, 2:]) > 0.9, [[1.0, 0, 0]], [[0, 0, 1.0]])
    U = np.cross(h, N)
    U /= np.linalg.norm(U, axis=1, keepdims=True)
    V = np.cross(N, U)
    out = np.empty(len(P))
    cast = tree.ray_cast
    for k in range(len(P)):
        o = P[k] + N[k] * 0.0015
        D = dirs[:, :1] * U[k] + dirs[:, 1:2] * V[k] + dirs[:, 2:] * N[k]
        s = 0.0
        for d in D.tolist():
            t = cast(o, d, reach)[3]
            s += 1.0 if t is None else (t / reach) ** 2
        out[k] = s / len(dirs)
    return out


def occlusion(nodes, rays=40):
    """nodes: as for mesh.write_glb; changes the ao arrays. The wheels shade themselves, the body also sees the tyres."""
    from mathutils.bvhtree import BVHTree

    def tree(items):
        P, T, o = [], [], 0
        for V, F in items:
            P.append(V)
            T.append(F + o)
            o += len(V)
        return BVHTree.FromPolygons(np.concatenate(P).tolist(), np.concatenate(T).tolist(), all_triangles=True)

    solid = lambda g: [(P, T) for m, (P, N, T, A) in g.items() if m not in CLEAR]
    dirs = directions(rays)
    done = set()
    for name, at, turn, key, g in nodes:
        if key in done:
            continue
        done.add(key)
        items = solid(g)
        if name == "Body":
            for other, pos, half, _, w in nodes:
                if other.startswith("Wheel"):
                    items += [(P * ([-1, -1, 1] if half else 1) + pos, T) for P, T in solid({k: v for k, v in w.items() if k == "Rubber"})]
        elif name.startswith("Caliper"):
            wheel = next(n for n in nodes if n[0] == name.replace("Caliper", "Wheel").replace("R", "L", 0))
            items += [(P * ([-1, 1, 1] if wheel[2] else 1), T) for P, T in solid({k: v for k, v in wheel[4].items() if k in ("Disc", "Metal")})]
        bvh = tree(items)
        for m, (P, N, T, A) in list(g.items()):
            if m in SKIP:
                continue
            used = np.unique(T)
            key3 = np.round(np.concatenate([P[used] * 5000, N[used] * 40], 1)).astype(np.int64)
            _, first, back = np.unique(key3, axis=0, return_index=True, return_inverse=True)
            i = used[first]
            v = light(bvh, P[i], N[i], dirs, 1.6 if m in CABIN else 0.30)
            v = np.clip(0.10 + 1.7 * v, 0, 1) if m in CABIN else np.clip(0.04 + 1.12 * v, 0, 1)
            a = A.copy()
            a[used] = np.minimum(A[used], v[back.reshape(-1)])
            g[m] = (P, N, T, a)
