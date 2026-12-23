"""
Builds the VANTA coupé.

  blender -b --factory-startup -P scripts/models/automotive-car-b/build.py -- <raw.glb> [low] [ao=48] [cache=<folder>]
  node scripts/models/automotive-car-b/pack.mjs <raw.glb> src/assets/models/automotive/car-b.glb        (with "low": car-b-low.glb)
"""
import os
import sys
import time

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
sys.dont_write_bytecode = True

import numpy as np

import cabin
import mesh
import parts
import shell
import surface as S
import wheels

args = sys.argv[sys.argv.index("--") + 1:]
opt = dict(a.split("=", 1) for a in args if "=" in a)
mesh.CACHE = opt.get("cache")
detail = mesh.LOW if "low" in args else mesh.HIGH
t = time.time()

DISC_F, DISC_R = 0.200, 0.192
DISH_F, DISH_R = 0.046, 0.064


def car():
    b = mesh.Bin()
    skin = shell.Skin(detail)
    skin.painted(b)
    skin.gaps(b)
    skin.black(b)
    skin.glass(b)
    parts.Parts(b, skin).all()
    cabin.Cabin(b, skin).all()
    nodes = [["Body", None, None, "Body", b.merged("Body")]]
    half_turn = (0.0, 1.0, 0.0, 0.0)
    m = np.array([-1.0, 1, 1])
    for ax, y, z, (r, w), face, dish, disc, mid, pistons in (("F", S.YF, S.ZF, S.TYRE_F, S.FACE_F, DISH_F, DISC_F, 72, 3), ("R", S.YR, S.ZR, S.TYRE_R, S.FACE_R, DISH_R, DISC_R, -72, 2)):
        W = wheels.Wheel(r, w, dish, disc, detail)
        g = W.build()
        x = face - w / 2
        nodes.append([f"Wheel_{ax}L", (x, y, z), None, f"Wheel_{ax}", g])
        nodes.append([f"Wheel_{ax}R", (-x, y, z), half_turn, f"Wheel_{ax}", g])
        nodes.append([f"Caliper_{ax}L", (x, y, z), None, f"Caliper_{ax}L", wheels.caliper(disc, W.x, w, mid, detail, pistons, 1)])
        c = wheels.caliper(disc, W.x, w, mid, detail, pistons, -1)
        nodes.append([f"Caliper_{ax}R", (-x, y, z), None, f"Caliper_{ax}R", {k: (P * m, N * m, T[:, ::-1], A) for k, (P, N, T, A) in c.items()}])
    return nodes


nodes = car()
print("KERN built", round(time.time() - t, 1))
if opt.get("ao"):
    import shade
    shade.occlusion(nodes, int(opt["ao"]))
    print("KERN shaded", round(time.time() - t, 1))
total, by = 0, {}
for name, _, _, _, g in nodes:
    for k, (P, N, T, A) in g.items():
        by[(name, k)] = len(T)
        total += len(T)
for name in dict.fromkeys(n for n, _ in by):
    print("KERN", name, sum(v for (n, _), v in by.items() if n == name), {m: v for (n, m), v in by.items() if n == name})
print("KERN triangles", total)
mesh.write_glb(args[0], nodes)
print("KERN done", round(time.time() - t, 1))
