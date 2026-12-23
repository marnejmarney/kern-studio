"""
Modelling and light-baking kit for the FORMA villa (used by real-estate.py).

Everything is built from grid patches. A patch is a small (m x n) sheet of quads
that maps to exactly one rectangle of the light atlas, aligned to its texels:
no slanted islands, no visible seams, and an atlas that compresses well.
"""
import math
import os
import time
from contextlib import contextmanager

import bpy
import numpy as np

import kern_blender as kb

V = lambda *a: np.array(a, dtype=np.float64)


def unit(v):
    v = np.asarray(v, dtype=np.float64)
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.where(n < 1e-12, 1, n)


class Patch:
    __slots__ = ("P", "N", "mat", "dens", "col", "w", "h", "rect", "tag", "cells", "on")

    def __init__(self, P, mat, N=None, dens=1.0, col=None, tag="", cells=None):
        self.P = np.asarray(P, dtype=np.float64)
        self.N = N
        self.mat = mat
        self.dens = dens
        self.col = col
        self.tag = tag
        self.cells = cells  # which cells of the sheet exist; None means all
        self.on = None  # (sheet, corners) of a decal, see Model.decal
        self.w = max(np.linalg.norm(np.diff(self.P, axis=0), axis=2).sum(axis=0).max(), 1e-4)
        self.h = max(np.linalg.norm(np.diff(self.P, axis=1), axis=2).sum(axis=1).max(), 1e-4)
        self.rect = None


class Model:
    def __init__(self):
        self.patches = []
        self.tag = ""
        self.dens = 1.0
        self.frames = []  # (rotation, offset) of nested local coordinate systems

    @contextmanager
    def at(self, x=0.0, y=0.0, z=0.0, rot=0.0):
        """Local coordinate system: turned by rot degrees around z, then moved."""
        a = math.radians(rot)
        self.frames.append((np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]]), V(x, y, z)))
        yield self
        self.frames.pop()

    # -- primitives --------------------------------------------------------

    def patch(self, P, mat, N=None, dens=1.0, col=None, smooth=False, cells=None):
        P = np.asarray(P, dtype=np.float64)
        if smooth and N is None:
            du = np.gradient(P, axis=0)
            dv = np.gradient(P, axis=1)
            N = unit(np.cross(du, dv))
        for R, offset in reversed(self.frames):
            P = P @ R.T + offset
            if N is not None:
                N = np.asarray(N) @ R.T
        patch = Patch(P, mat, N, dens * self.dens, col, self.tag, cells)
        self.patches.append(patch)
        return patch

    def decal(self, sheet, corners, col, lift=0.004):
        """A flat shape on a flat sheet, for instance a field of colour on a canvas; corners as fractions of the
        sheet, anticlockwise. It takes its light from the sheet and is not baked, so it cannot darken what it covers."""
        o, u, v = sheet.P[0, 0], sheet.P[-1, 0] - sheet.P[0, 0], sheet.P[0, -1] - sheet.P[0, 0]
        a, b, c, d = corners
        st = np.array([[a, d], [b, c]], dtype=np.float64)
        patch = Patch(o + st[..., :1] * u + st[..., 1:] * v + unit(np.cross(u, v)) * lift, sheet.mat, None, sheet.dens, col, sheet.tag)
        patch.on = (sheet, st)
        self.patches.append(patch)
        return patch

    def quad(self, o, u, v, mat, dens=1.0, col=None):
        """Origin and two edge vectors; the front faces towards u x v."""
        o, u, v = V(*o), V(*u), V(*v)
        return self.patch([[o, o + v], [o + u, o + u + v]], mat, dens=dens, col=col)

    def box(self, x0, x1, y0, y1, z0, z1, mat, faces="xXyYzZ", dens=1.0, col=None, bevel=0.0):
        if bevel > 0:
            return self.rbox((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, bevel, 1, mat, faces=faces, dens=dens, col=col)
        a, b, c = x1 - x0, y1 - y0, z1 - z0
        sides = {
            "X": ((x1, y0, z0), (0, b, 0), (0, 0, c)),
            "x": ((x0, y1, z0), (0, -b, 0), (0, 0, c)),
            "Y": ((x1, y1, z0), (-a, 0, 0), (0, 0, c)),
            "y": ((x0, y0, z0), (a, 0, 0), (0, 0, c)),
            "Z": ((x0, y0, z1), (a, 0, 0), (0, b, 0)),
            "z": ((x0, y1, z0), (a, 0, 0), (0, -b, 0)),
        }
        for key in faces:
            self.quad(*sides[key], mat, dens=dens, col=col)

    def rbox(self, cx, cy, cz, sx, sy, sz, r, k, mat, faces="xXyYzZ", dens=1.0, col=None, puff=0.0, mid=1, rot=0.0, tilt=0.0):
        """Rounded box: r radius, k segments per corner, puff bulges the faces like a cushion.
        rot turns around z, tilt leans around the local x axis (degrees)."""
        r = min(r, sx / 2 - 1e-4, sy / 2 - 1e-4, sz / 2 - 1e-4)
        half = V(sx / 2, sy / 2, sz / 2)
        inner = half - r
        angle = np.linspace(-45, 0, k + 1)

        def lines(length):
            a = np.concatenate([angle, np.zeros(mid - 1), -angle[::-1]])
            base = np.concatenate([np.full(k + 1, -length), np.linspace(-length, length, mid + 1)[1:-1], np.full(k + 1, length)])
            return np.tan(np.radians(a)), base

        axes = {"X": (1, 2, 0, 1), "x": (1, 2, 0, -1), "Y": (0, 2, 1, 1), "y": (0, 2, 1, -1), "Z": (0, 1, 2, 1), "z": (0, 1, 2, -1)}
        ca, sa = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        ct, st = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
        R = np.array([[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]]) @ np.array([[1, 0, 0], [0, ct, -st], [0, st, ct]])
        for key in faces:
            iu, iv, iw, sign = axes[key]
            tu, bu = lines(inner[iu])
            tv, bv = lines(inner[iv])
            n = np.zeros((len(tu), len(tv), 3))
            p = np.zeros_like(n)
            n[..., iu] = tu[:, None]
            n[..., iv] = tv[None, :]
            n[..., iw] = sign
            n = unit(n)
            p[..., iu] = bu[:, None]
            p[..., iv] = bv[None, :]
            p[..., iw] = sign * inner[iw]
            p = p + n * r
            if puff:
                # exactly nothing at the seams, where the neighbouring face begins, corners included
                U, W = bu + r * tu / np.sqrt(1 + tu**2), bv + r * tv / np.sqrt(1 + tv**2)
                fall = (1 - (U / np.abs(U).max()) ** 2)[:, None] * (1 - (W / np.abs(W).max()) ** 2)[None, :]
                p[..., iw] += sign * puff * np.clip(fall, 0, 1)
                g = np.cross(np.gradient(p, axis=0), np.gradient(p, axis=1))
                g = unit(g * np.where((g * n).sum(axis=-1, keepdims=True) < 0, -1, 1))
                w = np.clip(fall * 3, 0, 1)[..., None]
                n = unit(n * (1 - w) + g * w)
            # keep the winding outward
            order = np.cross(np.eye(3)[iu], np.eye(3)[iv])[iw] * sign
            if order < 0:
                p, n = p[::-1], n[::-1]
            p = p @ R.T + V(cx, cy, cz)
            n = n @ R.T
            self.patch(p, mat, N=n, dens=dens, col=col)

    def lathe(self, cx, cy, profile, seg, mat, dens=1.0, col=None, smooth=True, start=0.0, sweep=360.0):
        """profile: [(radius, z), ...] from bottom to top, outside visible."""
        a = np.radians(np.linspace(start, start + sweep, seg + 1))
        prof = np.asarray(profile, dtype=np.float64)
        P = np.stack(
            [
                cx + np.cos(a)[:, None] * prof[None, :, 0],
                cy + np.sin(a)[:, None] * prof[None, :, 0],
                np.broadcast_to(prof[None, :, 1], (seg + 1, len(prof))),
            ],
            axis=2,
        )
        N = None
        if smooth:
            d = np.gradient(prof, axis=0)
            nr, nz = d[:, 1], -d[:, 0]
            N = unit(np.stack([np.cos(a)[:, None] * nr, np.sin(a)[:, None] * nr, np.broadcast_to(nz[None, :], (seg + 1, len(prof)))], axis=2))
        return self.patch(P, mat, N=N, dens=dens, col=col)

    def cyl(self, cx, cy, z0, z1, r, seg, mat, caps="Z", dens=1.0, col=None):
        a = np.radians(np.linspace(0, 360, seg + 1))
        ring = np.stack([np.cos(a), np.sin(a)], axis=1)
        side = np.zeros((seg + 1, 2, 3))
        side[:, :, 0] = cx + r * ring[:, None, 0]
        side[:, :, 1] = cy + r * ring[:, None, 1]
        side[:, 0, 2], side[:, 1, 2] = z0, z1
        N = np.zeros_like(side)
        N[:, :, :2] = ring[:, None, :]
        self.patch(side, mat, N=N, dens=dens, col=col)
        for cap in caps:
            z, turn = (z1, 1) if cap == "Z" else (z0, -1)
            disc = np.zeros((seg + 1, 2, 3))
            disc[:, 0, :2] = V(cx, cy) + r * ring[::turn]
            disc[:, 1, :2] = (cx, cy)
            disc[:, :, 2] = z
            self.patch(disc, mat, dens=dens, col=col)

    def disc(self, cx, cy, z, r, mat, dens=1.0, col=None, n=8, puff=0.0):
        """Round surface facing up, made from a square sheet: no point in the middle where all texels meet.
        Its rim has the same 4 n corners as a lathe with 4 n segments; puff lifts the middle."""
        u = np.linspace(-1, 1, n + 1)
        a, b = np.meshgrid(u, u, indexing="ij")
        wide = np.abs(a) > np.abs(b)
        s = np.where(wide, a, b)
        with np.errstate(divide="ignore", invalid="ignore"):
            f = np.where(wide, math.pi / 4 * b / a, math.pi / 2 - math.pi / 4 * a / b)
        f = np.where(s == 0, 0, f)
        P = np.stack([cx + r * s * np.cos(f), cy + r * s * np.sin(f), z + puff * (1 - s * s)], axis=2)
        N = np.stack([2 * puff / r * s * np.cos(f), 2 * puff / r * s * np.sin(f), np.ones_like(s)], axis=2)
        return self.patch(P, mat, N=unit(N), dens=dens, col=col)

    def cushion(self, cx, cy, z, r, h, mat, dens=1.0, col=None):
        """Round seat cushion with a soft edge."""
        e = h * 0.42
        a = np.radians(np.linspace(-60, 78, 6))
        side = [(r - e + e * math.cos(t), z + h / 2 + (h / 2) * math.sin(t)) for t in a]
        self.lathe(cx, cy, side, 32, mat, dens, col)
        self.disc(cx, cy, side[-1][1], side[-1][0], mat, dens, col, puff=h * 0.13)

    def tube(self, points, r, seg, mat, dens=1.0, col=None):
        """Round bar along a polyline; r may be one radius or one per point."""
        pts = np.asarray(points, dtype=np.float64)
        rad = np.broadcast_to(np.asarray(r, dtype=np.float64), (len(pts),))
        d = unit(np.gradient(pts, axis=0))
        up = V(0, 0, 1) if abs(d[0][2]) < 0.9 else V(1, 0, 0)
        side = unit(np.cross(d, up))
        for i in range(1, len(pts)):
            s = side[i - 1] - d[i] * np.dot(side[i - 1], d[i])
            side[i] = unit(s)
        top = np.cross(side, d)
        a = np.radians(np.linspace(0, 360, seg + 1))
        N = np.cos(a)[:, None, None] * side[None] + np.sin(a)[:, None, None] * top[None]
        P = pts[None] + N * rad[None, :, None]
        P, N = P[::-1], N[::-1]
        return self.patch(P, mat, N=N, dens=dens, col=col)

    # -- atlas -------------------------------------------------------------

    def pack(self, size, gutter=2, fill=None):
        """Finds the highest texel density at which every patch fits into size x size."""
        patches = [p for p in self.patches if p.on is None]
        lo, hi, best = 2.0, 200.0, None
        for _ in range(11):
            d = math.sqrt(lo * hi)
            rects = self._try(patches, size, d, gutter)
            if rects is None:
                hi = d
            else:
                lo, best = d, (d, rects)
        d, rects = best
        for patch, rect in zip(patches, rects):
            patch.rect = rect
        used = sum(r[2] * r[3] for r in rects) / size**2
        print(f"KERN atlas {size}px, {len(patches)} patches, {d:.1f} texels/m, {used * 100:.0f} % used", flush=True)
        return d

    def _try(self, patches, size, d, gutter):
        dims = []
        for p in patches:
            w = max(2, int(round(p.w * p.dens * d)) + 1)
            h = max(2, int(round(p.h * p.dens * d)) + 1)
            # even sizes at odd places: halving the picture then never mixes two patches
            w, h = w + w % 2, h + h % 2
            w, h = min(w, size - gutter), min(h, size - gutter)
            turn = h > w
            dims.append((h, w, True) if turn else (w, h, False))
        area = sum((w + gutter) * (h + gutter) for w, h, _ in dims)
        if area > size * size * 0.985:
            return None
        order = sorted(range(len(dims)), key=lambda i: (-dims[i][1], -dims[i][0]))
        # skyline as a list of (x, y, width)
        sky = [(0, 0, size)]
        out = [None] * len(dims)
        for i in order:
            w, h, turn = dims[i]
            gw, gh = w + gutter, h + gutter
            best = None
            for s in range(len(sky)):
                x = sky[s][0]
                if x + gw > size:
                    break
                y, left, j = 0, gw, s
                while left > 0:
                    y = max(y, sky[j][1])
                    left -= sky[j][2]
                    j += 1
                if y + gh > size:
                    continue
                if best is None or (y, x) < best[:2]:
                    best = (y, x, s)
            if best is None:
                return None
            y, x, s = best
            out[i] = (x + gutter // 2, y + gutter // 2, w, h, turn)
            end = x + gw
            new = [(x, y + gh, gw)]
            j = s
            while j < len(sky) and sky[j][0] + sky[j][2] <= end:
                j += 1
            if j < len(sky) and sky[j][0] < end:
                sx, sy, sw = sky[j]
                new.append((end, sy, sx + sw - end))
                j += 1
            sky[s:j] = new
            merged = [sky[0]]
            for seg in sky[1:]:
                if seg[1] == merged[-1][1]:
                    merged[-1] = (merged[-1][0], seg[1], merged[-1][2] + seg[2])
                else:
                    merged.append(seg)
            sky = merged
        return out

    # -- mesh --------------------------------------------------------------

    def mesh(self, name, size, inset=0.2, skip=(), tags=None, only=None, colors=True, decals=True):
        """One Blender mesh with a material slot per material and the atlas as its UV layer.
        For baking the outermost texel centres sit a little inside the patch (inset, in texels).
        decals: True with, False without, None nothing else."""
        verts, normals, uvs, cols, faces, mats = [], [], [], [], [], []
        chosen = [p for p in self.patches if p.mat not in skip and (tags is None or p.tag in tags) and (only is None or p.mat in only)]
        chosen = [p for p in chosen if decals or (decals is None) == (p.on is not None)]
        names = sorted({p.mat for p in chosen})
        base = 0
        for p in chosen:
            m, n = p.P.shape[0] - 1, p.P.shape[1] - 1
            s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p.P, axis=0), axis=2).max(axis=1))])
            t = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p.P, axis=1), axis=2).max(axis=0))])
            s, t = s / max(s[-1], 1e-9), t / max(t[-1], 1e-9)
            S, T = np.meshgrid(s, t, indexing="ij")
            rect = p.rect
            if p.on:
                rect, S, T = p.on[0].rect, p.on[1][..., 0], p.on[1][..., 1]
            if rect:
                x, y, w, h, turn = rect
                if turn:
                    S, T = T, S
                u = (x + 0.5 - inset + S * (w - 1 + 2 * inset)) / size
                v = (y + 0.5 - inset + T * (h - 1 + 2 * inset)) / size
            else:
                u, v = S, T
            idx = base + np.arange((m + 1) * (n + 1)).reshape(m + 1, n + 1)
            quads = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], axis=2)
            quads = quads.reshape(-1, 4) if p.cells is None else quads[p.cells]
            verts.append(p.P.reshape(-1, 3))
            if p.N is None:
                q = p.P
                fn = unit(np.cross(q[1:, :-1] - q[:-1, :-1], q[:-1, 1:] - q[:-1, :-1]))
                flat = m == 1 and n == 1
                nn = np.broadcast_to(fn[0, 0], (m + 1, n + 1, 3)) if flat else None
                if nn is None:
                    nn = unit(np.cross(np.gradient(q, axis=0), np.gradient(q, axis=1)))
                    bad = np.linalg.norm(nn, axis=2) < 0.5
                    if bad.any():
                        mean = unit(fn.reshape(-1, 3).sum(axis=0))
                        nn[bad] = mean
                normals.append(nn.reshape(-1, 3))
            else:
                normals.append(np.asarray(p.N).reshape(-1, 3))
            uvs.append(np.stack([u, v], axis=2).reshape(-1, 2))
            c = p.col if p.col is not None else (1, 1, 1, 1)
            cols.append(np.broadcast_to(np.array(c if len(c) == 4 else (*c, 1), dtype=np.float32), (len(verts[-1]), 4)))
            faces.append(quads)
            mats.append(np.full(len(quads), names.index(p.mat)))
            base += len(verts[-1])
        verts = np.concatenate(verts)
        normals = np.concatenate(normals)
        uvs = np.concatenate(uvs)
        cols = np.concatenate(cols)
        faces = np.concatenate(faces)
        mats = np.concatenate(mats)
        return assemble(name, verts, faces, normals, uvs, cols if colors else None, mats, names)


def assemble(name, verts, faces, normals, uvs, cols, mats, names):
    """Quads with two corners in the same place become triangles; empty ones are dropped."""
    a, b, c, d = (verts[faces[:, i]] for i in range(4))
    same = lambda p, q: np.linalg.norm(p - q, axis=1) < 1e-6
    ab, bc, cd, da = same(a, b), same(b, c), same(c, d), same(d, a)
    count = ab.astype(int) + bc + cd + da
    polys, slots = [], []
    for i in np.nonzero(count < 2)[0]:
        f = faces[i]
        if ab[i]:
            f = f[[1, 2, 3]]
        elif bc[i]:
            f = f[[0, 2, 3]]
        elif cd[i]:
            f = f[[0, 1, 3]]
        elif da[i]:
            f = f[[0, 1, 2]]
        polys.append([int(k) for k in f])
        slots.append(int(mats[i]))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts.tolist(), [], polys)
    loops = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", loops)
    layer = mesh.uv_layers.new(name="Lightmap")
    layer.data.foreach_set("uv", uvs[loops].astype(np.float32).ravel())
    if cols is not None:
        attr = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
        attr.data.foreach_set("color", cols[loops].astype(np.float32).ravel())
    for n in names:
        mesh.materials.append(bpy.data.materials.get(n) or kb.material(n))
    mesh.polygons.foreach_set("material_index", np.array(slots, dtype=np.int32))
    mesh.polygons.foreach_set("use_smooth", np.ones(len(polys), dtype=bool))
    mesh.normals_split_custom_set(normals[loops].tolist())
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


# -- light -----------------------------------------------------------------


def bake(obj, size, samples, margin=8):
    """Direct and indirect diffuse light of one object as a float array (rows from the top)."""
    started = time.time()
    scene = kb.use_gpu(samples)
    scene.cycles.use_denoising = False
    image = bpy.data.images.new("bake", size, size, alpha=False, float_buffer=True)
    image.colorspace_settings.name = "Linear Rec.709"
    nodes = []
    for slot in obj.material_slots:
        tree = slot.material.node_tree
        node = tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        tree.nodes.active = node
        for other in tree.nodes:
            other.select = other == node
        nodes.append((tree, node))
    obj.data.uv_layers.active = obj.data.uv_layers["Lightmap"]
    kb.select([obj])
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=margin, use_clear=True)
    for tree, node in nodes:
        tree.nodes.remove(node)
    px = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    bpy.data.images.remove(image)
    rgb = np.maximum(px.reshape(size, size, 4)[:, :, :3], 0)
    print(f"KERN bake {obj.name} {size}px {samples}spp in {time.time() - started:.1f}s, mean {rgb.mean():.4f}, max {rgb.max():.2f}", flush=True)
    return rgb  # row 0 is v = 0


def extend(rgb, patches, reach=1):
    """Repeats the border texels of every patch into the gutter around it."""
    out = rgb.copy()
    size = rgb.shape[0]
    for p in patches:
        if not p.rect:
            continue
        x, y, w, h, _ = p.rect
        x0, x1, y0, y1 = max(0, x - reach), min(size, x + w + reach), max(0, y - reach), min(size, y + h + reach)
        ys = np.clip(np.arange(y0, y1), y, y + h - 1)
        xs = np.clip(np.arange(x0, x1), x, x + w - 1)
        out[y0:y1, x0:x1] = rgb[np.ix_(ys, xs)]
    return out


def denoise(rgb):
    """Open Image Denoise from the shared helpers, applied to the square root of the light (keeps dark areas clean)."""
    return kb.denoise(np.sqrt(np.maximum(rgb, 0)).astype(np.float32)) ** 2


def dither(x):
    noise = np.random.default_rng(3).random(x.shape, dtype=np.float32) - 0.5
    return np.clip(x * 255 + noise * 0.8 + 0.5, 0, 255).astype(np.uint8)


def save(x, path):
    """x: (h, w) or (h, w, 3) in 0..1 with row 0 at v = 0. The glTF exporter flips v, so the image is flipped too."""
    if x.ndim == 2:
        x = np.repeat(x[:, :, None], 3, axis=2)
    kb.save_png(dither(x)[::-1], path)
    print(f"KERN saved {os.path.basename(path)} {os.path.getsize(path) / 1024:.0f} kB", flush=True)
