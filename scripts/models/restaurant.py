"""
The NOIR restaurant: builds the room, renders previews, bakes the light and
exports the models. Run restaurant_cloth.py and restaurant_street.py once
before (same out dir).

  blender -b --factory-startup -P scripts/models/restaurant.py -- <out dir> preview hero,table [samples] [WxH]
  blender -b --factory-startup -P scripts/models/restaurant.py -- <out dir> bake [pixels] [samples]
  blender -b --factory-startup -P scripts/models/restaurant.py -- <out dir> export [pixels]
  node scripts/models/restaurant-pack.mjs <out dir>

The light map layout depends on `pixels`, so bake and export need the same number.
"""
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy
import numpy as np

import kern_blender as k
import restaurant_cloth as cloth
import restaurant_kit as kit
import restaurant_layout as layout
import restaurant_props as props
import restaurant_room as room
from restaurant_kit import grid, merge, place, rotation

# Linear colours. Light colours are balanced for a camera set to about 3400 K.
COLORS = {
    "Plaster": ((0.105, 0.088, 0.073), 0.72),
    "Panel": ((0.060, 0.052, 0.046), 0.42),
    "Ceiling": ((0.040, 0.034, 0.030), 0.60),
    "Oak": ((0.070, 0.040, 0.024), 0.38),
    "Reeds": ((0.070, 0.040, 0.024), 0.36),
    "Floor": ((0.150, 0.088, 0.050), 0.30),
    "Leather": ((0.200, 0.086, 0.038), 0.40),
    "Marble": ((0.020, 0.022, 0.021), 0.12),
    "Steel": ((0.012, 0.012, 0.013), 0.42),
    "Curtain": ((0.330, 0.285, 0.235), 0.85),
    "Linen": ((0.760, 0.715, 0.640), 0.85),
    "Porcelain": ((0.034, 0.032, 0.031), 0.16),  # dark glaze
    "Card": ((0.030, 0.028, 0.026), 0.7),
    "Ceramic": ((0.030, 0.028, 0.027), 0.38),
    "Bark": ((0.045, 0.030, 0.022), 0.8),
    "Petal": ((0.820, 0.760, 0.700), 0.6),
    "Wax": ((0.80, 0.70, 0.55), 0.5),
}
WARM = (1.0, 0.725, 0.460)
STRIP = (1.0, 0.640, 0.350)
AMBER = (1.0, 0.500, 0.165)
FLAME = (1.0, 0.560, 0.230)
NIGHT = (0.62, 0.74, 1.0)

POWER = dict(bulb=420.0, strip=95.0, back=1.0, flame=1100.0, night=0.10, spot=130.0, counter=26.0, slot=7.0, wash=16.0)


def surface(name):
    color, rough = COLORS[name]
    return k.material(name, color, rough)


def nodes_of(mat):
    if mat.node_tree is None:
        mat.use_nodes = True
    return mat.node_tree


def emitter(name, color, strength, one_sided=False):
    mat = bpy.data.materials.new(name)
    tree = nodes_of(mat)
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    e = tree.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = (*color, 1)
    e.inputs["Strength"].default_value = strength
    tree.links.new(e.outputs[0], out.inputs[0])
    return mat


def backlight(name, color, strength):
    """Frosted panel behind the bottles: a light strip under every shelf shines up it."""
    mat = emitter(name, color, strength)
    tree = mat.node_tree
    n, l = tree.nodes, tree.links
    emission = next(x for x in n if x.type == "EMISSION")
    geo = n.new("ShaderNodeNewGeometry")
    xyz = n.new("ShaderNodeSeparateXYZ")
    l.new(geo.outputs["Position"], xyz.inputs[0])
    step = n.new("ShaderNodeMath")
    step.operation = "SUBTRACT"
    step.inputs[1].default_value = room.SHELVES[0]
    l.new(xyz.outputs["Z"], step.inputs[0])
    frac = n.new("ShaderNodeMath")
    frac.operation = "MODULO"
    frac.inputs[1].default_value = room.SHELVES[1] - room.SHELVES[0]
    l.new(step.outputs[0], frac.inputs[0])
    fall = n.new("ShaderNodeMath")
    fall.operation = "MULTIPLY"
    fall.inputs[1].default_value = -5.5
    l.new(frac.outputs[0], fall.inputs[0])
    power = n.new("ShaderNodeMath")
    power.operation = "EXPONENT"
    l.new(fall.outputs[0], power.inputs[0])
    level = n.new("ShaderNodeMapRange")
    level.inputs["To Min"].default_value = 0.30 * strength
    level.inputs["To Max"].default_value = 1.55 * strength
    l.new(power.outputs[0], level.inputs["Value"])
    l.new(level.outputs[0], emission.inputs["Strength"])
    return mat


def spot(name, power, position, target, angle, blend, size=0.035):
    """A small ceiling light."""
    from mathutils import Vector

    lamp = bpy.data.objects.new(name, bpy.data.lights.new(name, "SPOT"))
    lamp.data.energy = power
    lamp.data.color = WARM
    lamp.data.spot_size = math.radians(angle)
    lamp.data.spot_blend = blend
    lamp.data.shadow_soft_size = size
    lamp.location = position
    lamp.rotation_euler = (Vector(target) - lamp.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(lamp)
    return lamp


def spots():
    """One on the branches, one brushing down every curtain."""
    x, y = layout.CONSOLE
    out = [spot("Branches", POWER["spot"], (x - 0.25, y - 0.55, room.HEIGHT - 0.03), (x, y, 1.3), 58, 0.75)]
    for i, c in enumerate(room.PIERS):
        out.append(spot(f"Wash{i}", POWER["wash"], (room.HALF_X - 0.42, c, room.HEIGHT - 0.03), (room.HALF_X - 0.14, c, 1.5), 74, 0.9, 0.03))
    return out


def thin_glass(name="Glass", tint=(0.97, 0.97, 0.965), edge=0.55):
    """Clear in the middle, denser towards the rim, sharp reflections; casts a light, detailed shadow."""
    mat = bpy.data.materials.new(name)
    tree = nodes_of(mat)
    tree.nodes.clear()
    n, l = tree.nodes, tree.links
    out = n.new("ShaderNodeOutputMaterial")
    facing = n.new("ShaderNodeLayerWeight")
    facing.inputs["Blend"].default_value = 0.35
    clear = n.new("ShaderNodeBsdfTransparent")
    ramp = n.new("ShaderNodeMix")
    ramp.data_type = "RGBA"
    ramp.inputs["A"].default_value = (*tint, 1)
    ramp.inputs["B"].default_value = (edge, edge, edge, 1)
    power = n.new("ShaderNodeMath")
    power.operation = "POWER"
    power.inputs[1].default_value = 3.0
    l.new(facing.outputs["Facing"], power.inputs[0])
    l.new(power.outputs[0], ramp.inputs["Factor"])
    l.new(ramp.outputs["Result"], clear.inputs["Color"])
    gloss = n.new("ShaderNodeBsdfGlossy")
    gloss.inputs["Roughness"].default_value = 0.02
    fresnel = n.new("ShaderNodeFresnel")
    fresnel.inputs["IOR"].default_value = 1.5
    mix = n.new("ShaderNodeMixShader")
    l.new(fresnel.outputs[0], mix.inputs[0])
    l.new(clear.outputs[0], mix.inputs[1])
    l.new(gloss.outputs[0], mix.inputs[2])
    l.new(mix.outputs[0], out.inputs[0])
    return mat


def metal(name, color, rough):
    return k.material(name, color, rough, 1.0)


def vertex_material(name, rough=0.7):
    """Chairs: colour and finish come from the vertices."""
    mat = k.material(name, (0.8, 0.8, 0.8), rough)
    tree = mat.node_tree
    attr = tree.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Color"
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    tree.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    metal = tree.nodes.new("ShaderNodeMath")
    metal.operation = "GREATER_THAN"
    metal.inputs[1].default_value = 0.75
    tree.links.new(attr.outputs["Alpha"], metal.inputs[0])
    tree.links.new(metal.outputs[0], bsdf.inputs["Metallic"])
    return mat


MODEL = {"plate-small": "plate"}  # same model, smaller
CLOTH_DETAIL = {"round": dict(turns=128, hang=11), "large": dict(turns=120, hang=9)}


class Build:
    def __init__(self, out):
        self.out = out
        self.mats = {name: surface(name) for name in COLORS}
        self.mats["Brass"] = metal("Brass", (0.72, 0.50, 0.24), 0.26)
        self.mats["ShadeInside"] = metal("ShadeInside", (0.86, 0.64, 0.34), 0.42)
        self.mats["Silver"] = metal("Silver", (0.82, 0.80, 0.76), 0.16)
        self.mats["Glass"] = thin_glass()
        self.mats["Smoke"] = thin_glass("Smoke", (0.80, 0.74, 0.66), 0.35)
        self.mats["Bottle"] = thin_glass("Bottle", (0.30, 0.22, 0.12), 0.05)
        self.mats["Seat"] = vertex_material("Seat")
        self.mats["Bulb"] = emitter("Bulb", WARM, POWER["bulb"])
        self.mats["Strip"] = emitter("Strip", STRIP, POWER["strip"])
        self.mats["Counter"] = emitter("Counter", STRIP, POWER["counter"])
        self.mats["Slot"] = emitter("Slot", STRIP, POWER["slot"])
        self.mats["Backlight"] = backlight("Backlight", AMBER, POWER["back"])
        self.mats["Night"] = emitter("Night", NIGHT, POWER["night"])
        for g in range(3):
            self.mats[f"Flame{g}"] = emitter(f"Flame{g}", FLAME, POWER["flame"])
        self.meshes = {}
        self.objects = []
        self.items = layout.build()

    # Models ------------------------------------------------------------------

    def part(self, kind):
        """The model of a repeated thing as {material: Part}."""
        if kind.startswith("cloth-"):
            return {"Linen": cloth_part(*cloth.drape(kind[6:], self.out, **CLOTH_DETAIL.get(kind[6:], {})))}
        if kind.startswith("bottle-"):
            return {"Bottle": props.bottle(kind[7:], 14)}
        if kind == "pendant":
            shade, inside, bulb = props.pendant()
            rod = kit.tube([(0, 0, 0.225), (0, 0, 0.260)], 0.005, 8)
            return {"Brass": merge([shade, rod]), "ShadeInside": inside, "Bulb": bulb}
        makers = {
            "chair": lambda: {"Seat": props.chair()},
            "stool": lambda: {"Seat": props.stool()},
            "pedestal": lambda: {"Seat": props.pedestal()},
            "plate": lambda: {"Porcelain": props.plate()},
            "napkin": lambda: {"Linen": props.napkin()},
            "fork": lambda: {"Silver": props.fork()},
            "knife": lambda: {"Silver": props.knife()},
            "spoon": lambda: {"Silver": props.spoon()},
            "wine": lambda: {"Glass": props.wine_glass()},
            "water": lambda: {"Glass": props.water_glass()},
            "menu": lambda: {"Card": props.menu_card()},
        }
        return makers[kind]()

    def mesh(self, kind):
        kind = MODEL.get(kind, kind)
        if kind not in self.meshes:
            made = []
            for mat, part in self.part(kind).items():
                obj = kit.to_object(part, f"{kind}:{mat}", self.mats[mat], colors=mat == "Seat")
                bpy.context.scene.collection.objects.unlink(obj)
                made.append((mat, obj.data))
            self.meshes[kind] = made
        return self.meshes[kind]

    def instance(self, item):
        from mathutils import Matrix

        out = []
        for mat, mesh in self.mesh(item["kind"]):
            obj = bpy.data.objects.new(item["kind"], mesh)
            obj.matrix_world = Matrix(item["m"].tolist())
            bpy.context.scene.collection.objects.link(obj)
            out.append(obj)
        return out

    # Scene -------------------------------------------------------------------

    def fixed(self):
        """The room itself, one object per material."""
        parts = room.build()
        x, y = layout.CONSOLE
        self.console(parts, x, y)
        for item in self.items:
            if item["kind"] == "pendant":
                parts["Steel"] += self.cord(item)
        return {name: merge(list_) for name, list_ in parts.items()}

    def console(self, parts, x, y):
        top = 0.74
        parts["Marble"].append(kit.lathe([[(0.0, top - 0.03), (0.345, top - 0.03)], [(0.345, top - 0.03), (0.352, top - 0.022), (0.352, top - 0.008), (0.345, top)], [(0.345, top), (0.0, top)]], 48).at(x, y))
        parts["Oak"].append(kit.lathe([[(0.26, 0.0), (0.26, 0.018)], [(0.26, 0.018), (0.23, 0.04), (0.10, 0.10), (0.07, 0.20), (0.062, 0.36), (0.075, 0.50), (0.14, 0.62), (0.24, 0.70), (0.28, 0.71)]], 32).at(x, y))
        for name in ("Marble", "Oak"):
            part = parts[name][-1]
            if ((part.v - [x, y, 0.4]) * part.n).sum() < 0:
                part.f, part.n = part.f[:, ::-1], -part.n
        parts["Ceramic"].append(props.vase().at(x, y, top))
        wood, flowers = props.branches()
        parts["Bark"].append(wood.at(x, y, top).weight(0.4))
        bloom = props.blossom()
        parts["Petal"].append(merge([bloom.matrix(place(x, y, top) @ props.aim(p, d, s, i * 1.7)) for i, (p, d, s) in enumerate(flowers)]))
        self.flowers = flowers

    def scene(self):
        for name, part in self.fixed().items():
            self.objects.append(kit.to_object(part, name, self.mats[name]))
        for item in self.items:
            self.objects += self.candle(item) if item["kind"] == "candle" else self.instance(item)
        self.night()
        self.objects += spots()

    def candle(self, item):
        glass, wax = props.candle(item["wax"])
        m = item["m"]
        objs = [kit.to_object(glass.matrix(m), "candle-glass", self.mats["Smoke"]), kit.to_object(wax.matrix(m), "candle-wax", self.mats["Wax"])]
        h = 0.026
        body = props.outward(kit.lathe([[(0.0, 0.0), (0.0034, 0.004), (0.0042, 0.009), (0.0030, 0.017), (0.0, h)]], 10))
        body.v[:, 2] += item["wax"] + 0.002
        objs.append(kit.to_object(body.matrix(m), "flame", self.mats[f"Flame{item['group']}"]))
        return objs

    def cord(self, item):
        """Cable and ceiling rose of one lamp."""
        x, y, z = item["m"][:3, 3]
        s = item["m"][2, 2]
        line = kit.tube([(x, y, z + 0.255 * s), (x, y, room.HEIGHT)], 0.0028, 5)
        rose = props.outward(kit.lathe([[(0.0, -0.022), (0.030, -0.022), (0.046, -0.012), (0.050, 0.0)]], 20)).at(x, y, room.HEIGHT)
        return [line, rose]

    def night(self):
        """Faint blue light from outside, one panel per window."""
        w = room.WINDOW
        for c in room.BAYS:
            x = room.HALF_X + w["reveal"] + 0.02
            q = np.array([(x, c - w["half"], w["sill"]), (x, c + w["half"], w["sill"]), (x, c + w["half"], w["head"]), (x, c - w["half"], w["head"])])
            self.objects.append(kit.to_object(room.facing_fix(kit.Part(q, [[0, 1, 2], [0, 2, 3]], np.tile([-1.0, 0, 0], (4, 1)))), "night", self.mats["Night"]))


def cloth_part(P, uv, loop):
    """Tablecloth with normals from the fine mesh, built from every second of its points."""
    full = grid(P, close_u=loop)
    b = P.shape[1]
    rows = P.shape[0] + (1 if loop else 0)
    ia, ib = np.arange(0, rows, 2), np.arange(0, b, 2)
    pick = (ia[:, None] * b + ib[None]).ravel()
    Q = np.concatenate([P, P[:1]]) if loop else P
    flat = np.concatenate([uv, uv[:1]]) if loop else uv
    part = grid(Q.reshape(-1, 3)[pick].reshape(len(ia), len(ib), 3))
    part.n = full.n[pick]
    if part.n[:, 2].sum() < 0:
        part.n = -part.n
        part.f = part.f[:, ::-1]
    part.uv = flat.reshape(-1, 2)[pick]
    part.lm = part.uv.copy()
    if loop:  # close the small hole in the middle
        first = np.arange(len(ia) - 1) * len(ib)
        centre = len(part.v)
        part = kit.Part(
            np.vstack([part.v, Q[:, 0].mean(0)]),
            np.vstack([part.f, [[centre, i, j] for i, j in zip(first, np.roll(first, -1))]]),
            np.vstack([part.n, [0, 0, 1.0]]),
            np.vstack([part.uv, part.uv[first].mean(0)]),
            np.vstack([part.lm, part.uv[first].mean(0)]),
        )
        # The seam between last and first column shares its place in the maps.
    return part


# Light maps --------------------------------------------------------------------

# What receives baked light. Metal, glass and lamps live from reflections alone.
ROOM_LIT = ["Plaster", "Panel", "Ceiling", "Oak", "Reeds", "Floor", "Leather", "Marble", "Curtain", "Ceramic", "Bark"]
# Pixels of one instance in the furniture map; the table in the foreground gets more.
TILES = {"chair": 128, "stool": 88, "cloth-round": 416, "cloth-square": 248, "cloth-square2": 248, "cloth-large": 480, "plate": 72, "plate-small": 40, "napkin": 72, "menu": 32, "pedestal": 48}
CLOSE = {"chair": 216, "plate": 136, "plate-small": 72, "napkin": 128, "menu": 56, "cloth-square": 304, "cloth-square2": 304}
ATLAS = (2048, 1024)
PAD = 2
PAD_ROOM = 4  # the small version of the map has half the pixels


def tile_size(item):
    return (CLOSE if item.get("table") == "two" or item.get("close") else TILES).get(item["kind"], TILES.get(item["kind"]))  # multiples of 8


def place_tiles(items):
    """Packs the square tiles, largest first, each into the first gap that is left. Gives every lit item its (x, y, size)."""
    cell = 8
    taken = np.zeros((ATLAS[1] // cell, ATLAS[0] // cell), dtype=np.int32)
    lit = sorted((i for i in items if i["kind"] in TILES), key=lambda i: -tile_size(i))
    for item in lit:
        s = tile_size(item) // cell
        total = np.pad(taken, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
        free = np.argwhere(total[s:, s:] - total[:-s, s:] - total[s:, :-s] + total[:-s, :-s] == 0)
        if not len(free):
            raise RuntimeError("furniture tiles do not fit")
        y, x = free[0]
        taken[y : y + s, x : x + s] = 1
        item["tile"] = (int(x) * cell, int(y) * cell, s * cell)
    print(f"KERN furniture tiles use {taken.mean():.0%} of the map", flush=True)
    return lit


def atlas_part(base, item):
    """A model in its place, light map coordinates moved to its tile."""
    out = base.matrix(item["m"])
    x, y, s = item["tile"]
    out.lm = (base.lm * s + [x, y]) / ATLAS
    return out


def bake_pass(obj, size, samples, kind, **settings):
    """One pass of the baker: colours and the texels it reached, first row on top."""
    k.use_gpu(samples)
    w, h = size
    image = bpy.data.images.new("bake", w, h, alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Linear Rec.709"
    nodes = []
    for mat in {slot.material for slot in obj.material_slots}:
        tree = mat.node_tree
        node = tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        for other in tree.nodes:
            other.select = other == node
        tree.nodes.active = node
        nodes.append((tree, node))
    obj.data.uv_layers.active = obj.data.uv_layers["Lightmap"]
    k.select([obj])
    bpy.ops.object.bake(type=kind, margin=0, use_clear=True, **settings)
    for tree, node in nodes:
        tree.nodes.remove(node)
    px = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    bpy.data.images.remove(image)
    px = px.reshape(h, w, 4)[::-1]
    return px[:, :, :3].copy(), px[:, :, 3] > 0.5


def spread(rgb, hit, rounds=6):
    """
    Carries the light over the borders of the islands, so that filtering and
    compression find sensible neighbours; what is left gets a smooth filling.
    """
    rgb, hit = rgb * hit[..., None], hit.copy()
    for _ in range(rounds):
        total, count = np.zeros_like(rgb), np.zeros(hit.shape, dtype=np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy or dx:
                    total += np.roll(rgb, (dy, dx), (0, 1))
                    count += np.roll(hit, (dy, dx), (0, 1))
        fresh = ~hit & (count > 0)
        rgb[fresh] = total[fresh] / count[fresh][:, None]
        hit |= fresh
    levels = [(rgb * hit[..., None], hit.astype(np.float32))]
    while min(levels[-1][1].shape) > 2:
        c, n = levels[-1]
        box = lambda a: (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
        levels.append((box(c), box(n)))
    c, n = levels[-1]
    fill = c / np.maximum(n, 1e-6)[..., None]
    for c, n in levels[-2::-1]:
        fill = fill.repeat(2, 0).repeat(2, 1)
        w = np.minimum(n, 1)[..., None]
        fill = c / np.maximum(n, 1e-6)[..., None] * w + fill * (1 - w)
    return np.where(hit[..., None], rgb, fill)


GUIDES = {}


def guide(obj, size):
    """A colour for every island and the normals: the denoiser then never blends neighbours in the map."""
    key = (obj.name, size)
    if key in GUIDES:
        return GUIDES[key]
    mesh = obj.data
    faces = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", faces)
    ids = kit.islands(faces.reshape(-1, 3), len(mesh.vertices))
    tint = np.random.default_rng(5).uniform(0.05, 0.95, (ids.max() + 1, 3))
    colors = np.ones((len(ids), 4), dtype=np.float32)
    colors[:, :3] = tint[ids]
    mesh.color_attributes.new(name="Island", type="FLOAT_COLOR", domain="POINT").data.foreach_set("color", colors.ravel())
    kept = [slot.material for slot in obj.material_slots]
    out = []
    for kind in ("island", "normal"):
        mat = emitter(kind, (1, 1, 1), 1)
        tree = mat.node_tree
        emission = next(n for n in tree.nodes if n.type == "EMISSION")
        if kind == "island":
            node = tree.nodes.new("ShaderNodeVertexColor")
            node.layer_name = "Island"
            tree.links.new(node.outputs["Color"], emission.inputs["Color"])
        else:
            node = tree.nodes.new("ShaderNodeNewGeometry")
            half = tree.nodes.new("ShaderNodeVectorMath")
            half.operation = "MULTIPLY_ADD"
            half.inputs[1].default_value = half.inputs[2].default_value = (0.5, 0.5, 0.5)
            tree.links.new(node.outputs["Normal"], half.inputs[0])
            tree.links.new(half.outputs[0], emission.inputs["Color"])
        for slot in obj.material_slots:
            slot.material = mat
        rgb, hit = bake_pass(obj, size, 1, "EMIT")
        out.append(rgb if kind == "island" else (rgb * 2 - 1) * hit[..., None])
    for slot, mat in zip(obj.material_slots, kept):
        slot.material = mat
    GUIDES[key] = out
    return out


def denoise(rgb, albedo, normal):
    """Open Image Denoise with guides, through Blender's compositor in an empty scene."""
    import tempfile

    h, w, _ = rgb.shape
    images = []
    for name, data in (("Image", rgb), ("Albedo", albedo), ("Normal", normal)):
        image = bpy.data.images.new(name, w, h, alpha=False, float_buffer=True)
        image.colorspace_settings.name = "Non-Color"
        rgba = np.ones((h, w, 4), dtype=np.float32)
        rgba[:, :, :3] = data[::-1]
        image.pixels.foreach_set(rgba.ravel())
        image.update()
        images.append(image)
    scene = bpy.data.scenes.new("Denoise")
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"
    scene.render.use_compositing = True
    cam = bpy.data.objects.new("DenoiseCam", bpy.data.cameras.new("DenoiseCam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    tree = bpy.data.node_groups.new("Denoise", "CompositorNodeTree")
    scene.compositing_node_group = tree
    tree.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    clean = tree.nodes.new("CompositorNodeDenoise")
    for image in images:
        node = tree.nodes.new("CompositorNodeImage")
        node.image = image
        tree.links.new(node.outputs["Image"], clean.inputs[image.name.split(".")[0]])
    result = tree.nodes.new("NodeGroupOutput")
    tree.links.new(clean.outputs["Image"], result.inputs[0])
    path = os.path.join(tempfile.mkdtemp(prefix="noir-"), "clean.exr")
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=scene.name)
    loaded = bpy.data.images.load(path)
    loaded.colorspace_settings.name = "Non-Color"
    data = np.empty(w * h * 4, dtype=np.float32)
    loaded.pixels.foreach_get(data)
    for image in (loaded, *images):
        bpy.data.images.remove(image)
    bpy.data.scenes.remove(scene)
    bpy.data.node_groups.remove(tree)
    os.remove(path)
    return np.maximum(data.reshape(h, w, 4)[::-1, :, :3], 0)


def bake(obj, size, samples):
    """Diffuse light without surface colour as a float image, first row on top."""
    started = time.time()
    albedo, normal = guide(obj, size)
    scene = k.use_gpu(samples)
    scene.cycles.transparent_max_bounces = 16
    scene.cycles.sample_clamp_indirect = 20
    rgb, hit = bake_pass(obj, size, samples, "DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})
    rgb = np.where(hit[..., None], denoise(np.maximum(rgb, 0), albedo, normal), 0)
    print(f"KERN bake {size[0]}x{size[1]} {samples}spp, {hit.mean():.0%} used, in {time.time() - started:.1f}s", flush=True)
    return spread(rgb.astype(np.float32), hit)


def encode(rgb, path, percentile=99.9):
    """
    Stores (light / peak) ^ (1/3): a room at night has most of its detail in the
    lowest hundredth of the range, and 8 bits have to last for it.
    """
    peak = float(np.percentile(rgb.max(axis=2), percentile))
    x = np.cbrt(np.clip(rgb / peak, 0, 1))
    noise = np.random.default_rng(1).random(x.shape, dtype=np.float32) - 0.5
    k.save_png(np.clip(x * 255 + noise * 0.8 + 0.5, 0, 255).astype(np.uint8), path)
    print(f"KERN light {os.path.basename(path)} peak={peak:.4f}", flush=True)
    return peak


def room_part(b, pixels):
    """All lit surfaces of the room in one part with its light map layout, plus the rest."""
    fixed = b.fixed()
    lit = merge([with_material(fixed[name], i) for i, name in enumerate(ROOM_LIT)])
    density = kit.pack(lit, pixels, PAD_ROOM)
    print(f"KERN room map: {density:.1f} px/m, {lit.triangles} triangles, {len(lit.v)} vertices", flush=True)
    return fixed, lit


def item_parts(b):
    """Lit models with their light map layout inside one tile: model -> (material, part)."""
    bases = {}
    for item in place_tiles(b.items):
        kind = MODEL.get(item["kind"], item["kind"])
        if kind not in bases:
            (mat, part), = b.part(kind).items()
            kit.pack(part, TILES[kind], PAD)
            bases[kind] = (mat, part)
    return bases


def bake_all(b, pixels, samples):
    fixed, lit = room_part(b, pixels)
    room_obj = kit.to_object(lit, "Room", None)
    set_materials(room_obj, lit, [b.mats[n] for n in ROOM_LIT])
    for name in fixed:
        if name not in ROOM_LIT:
            kit.to_object(fixed[name], name, b.mats[name])

    bases = item_parts(b)
    chunks = {"Linen": [], "Porcelain": [], "Seat": [], "Card": []}
    for item in b.items:
        if "tile" in item:
            mat, part = bases[MODEL.get(item["kind"], item["kind"])]
            chunks[mat].append(atlas_part(part, item))
    names = [n for n in chunks if chunks[n]]
    furniture = merge([with_material(merge(chunks[n]), i) for i, n in enumerate(names)])
    furniture_obj = kit.to_object(furniture, "Furniture", None, colors=True)
    set_materials(furniture_obj, furniture, [b.mats[n] for n in names])

    flames = []
    for item in b.items:
        if item["kind"] == "candle":
            flames.append(b.candle(item))
        elif item["kind"] not in TILES:
            b.instance(item)
    b.night()
    lamps = spots()

    # Everything but the candles.
    for g in range(3):
        strength(b.mats[f"Flame{g}"], 0)
    meta = {}
    big = (pixels, pixels)
    meta["room"] = encode(bake(room_obj, big, samples), os.path.join(b.out, "room-light.png"))
    meta["items"] = encode(bake(furniture_obj, ATLAS, samples), os.path.join(b.out, "items-light.png"))
    # Candles in three independent groups, one per colour channel.
    for name in ("Bulb", "Strip", "Night", "Counter", "Slot"):
        strength(b.mats[name], 0)
    for link in b.mats["Backlight"].node_tree.links:
        if link.to_socket.name == "Strength":
            b.mats["Backlight"].node_tree.links.remove(link)
            break
    strength(b.mats["Backlight"], 0)
    for lamp in lamps:
        lamp.data.energy = 0
    tint = np.array(FLAME) / np.dot(FLAME, [0.2126, 0.7152, 0.0722])
    meta["flame"] = tint.tolist()
    for name, obj, size in (("room", room_obj, (pixels // 2, pixels // 2)), ("items", furniture_obj, (ATLAS[0] // 2, ATLAS[1] // 2))):
        groups = []
        for g in range(3):
            for other in range(3):
                strength(b.mats[f"Flame{other}"], POWER["flame"] if other == g else 0)
            groups.append(bake(obj, size, max(64, samples // 2)) @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32))
        meta[f"{name}Candle"] = encode(np.stack(groups, axis=2), os.path.join(b.out, f"{name}-candle.png"))
    with open(os.path.join(b.out, "light.json"), "w") as f:
        json.dump(meta, f)


# Export ------------------------------------------------------------------------

UV_RANGE = 16.0  # metres that the material coordinates may span


def centred(part):
    """Material coordinates with far-off islands moved back to the middle."""
    uv = part.uv.copy()
    if np.abs(uv).max() <= UV_RANGE / 2:
        return uv
    ids = kit.islands(part.f, len(uv))
    lo, hi = np.full((ids.max() + 1, 2), np.inf), np.full((ids.max() + 1, 2), -np.inf)
    np.minimum.at(lo, ids, uv)
    np.maximum.at(hi, ids, uv)
    uv -= np.round((lo + hi) / 2)[ids]
    if np.abs(uv).max() > UV_RANGE / 2:
        raise RuntimeError("material coordinates are out of range")
    return uv


def write_glb(parts, path):
    """
    Minimal glTF writer. Parts are vertex buffers already, so nothing is split
    or merged on the way. Room (x, y, z) becomes (x, z, -y).
    """
    import struct

    blob = bytearray()
    doc = dict(asset=dict(version="2.0", generator="restaurant.py"), scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], materials=[], accessors=[], bufferViews=[])

    def accessor(data, kind, component, target, normalized=False, bounds=False):
        while len(blob) % 4:
            blob.append(0)
        raw = data.tobytes()
        doc["bufferViews"].append(dict(buffer=0, byteOffset=len(blob), byteLength=len(raw), target=target))
        blob.extend(raw)
        entry = dict(bufferView=len(doc["bufferViews"]) - 1, componentType=component, count=len(data), type=kind)
        if normalized:
            entry["normalized"] = True
        if bounds:
            entry["min"], entry["max"] = data.min(0).tolist(), data.max(0).tolist()
        doc["accessors"].append(entry)
        return len(doc["accessors"]) - 1

    turn = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], axis=1).astype(np.float32)
    for name, part, colors in parts:
        uv = centred(part) / UV_RANGE + 0.5
        flip = lambda a: np.stack([a[:, 0], 1 - a[:, 1]], axis=1).astype(np.float32)
        attributes = dict(
            POSITION=accessor(turn(part.v), "VEC3", 5126, 34962, bounds=True),
            NORMAL=accessor(turn(part.n), "VEC3", 5126, 34962),
            TEXCOORD_0=accessor(flip(uv), "VEC2", 5126, 34962),
            TEXCOORD_1=accessor(flip(np.clip(part.lm, 0, 1)), "VEC2", 5126, 34962),
        )
        if colors:  # finish and shade only; the colours live in the shader
            c = np.zeros((len(part.v), 4))
            c[:, 0] = part.c[:, 3]
            c[:, 1] = part.w
            c[:, 3] = 1
            attributes["COLOR_0"] = accessor(np.round(np.clip(c, 0, 1) * 255).astype(np.uint8), "VEC4", 5121, 34962, normalized=True)
        indices = accessor(part.f.astype(np.uint32).ravel(), "SCALAR", 5125, 34963)
        doc["materials"].append(dict(name=name))
        doc["meshes"].append(dict(name=name, primitives=[dict(attributes=attributes, indices=indices, material=len(doc["materials"]) - 1)]))
        doc["nodes"].append(dict(name=name, mesh=len(doc["meshes"]) - 1))
        doc["scenes"][0]["nodes"].append(len(doc["nodes"]) - 1)
    while len(blob) % 4:
        blob.append(0)
    doc["buffers"] = [dict(byteLength=len(blob))]
    head = json.dumps(doc).encode()
    head += b" " * (-len(head) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(head) + len(blob)))
        f.write(struct.pack("<II", len(head), 0x4E4F534A) + head)
        f.write(struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
    print(f"KERN wrote {os.path.basename(path)}: {', '.join(f'{n} {p.triangles}' for n, p, _ in parts)}", flush=True)


def export(b, pixels):
    fixed, lit = room_part(b, pixels)
    start = 0
    rooms = []
    for name in ROOM_LIT:
        part = fixed[name]
        part.lm = lit.lm[start : start + len(part.v)]
        start += len(part.v)
        rooms.append((name, part, False))
    rooms += [(name, fixed[name], False) for name in fixed if name not in ROOM_LIT + ["Petal"]]
    write_glb(rooms, os.path.join(b.out, "room.glb"))

    models = [(kind, part, mat == "Seat") for kind, (mat, part) in item_parts(b).items()]
    for kind in ("fork", "knife", "spoon", "wine", "water"):
        models.append((kind, next(iter(b.part(kind).values())), False))
    for mat, part in b.part("pendant").items():
        models.append((f"pendant-{mat}", part, False))
    # Thin shells and thin metal do not survive automatic thinning, so their coarse versions are built anew.
    for mat, part in zip(("Brass", "ShadeInside", "Bulb"), props.pendant(18)):
        models.append((f"pendant-{mat}@1", part, False))
    for kind in ("fork", "knife", "spoon"):
        models.append((f"{kind}@1", getattr(props, kind)(False), False))
    glass, _ = props.candle(0.05)
    _, wax = props.candle(0.045)
    models += [("candle-glass", glass, False), ("candle-wax", wax, False)]
    for name in props.BOTTLES:
        models.append((f"bottle-{name}", props.bottle(name, 16), False))
    write_glb(models, os.path.join(b.out, "items.glb"))

    # Placements: x, y, z, turn, scale in three.js space, then the tile, then extras.
    ids = {t["id"]: i for i, t in enumerate(layout.TABLES)}
    out = {}
    r = lambda v, n=4: round(float(v), n)
    for item in b.items:
        m = item["m"]
        scale = float(np.linalg.norm(m[:3, 0]))
        row = [r(m[0, 3]), r(m[2, 3]), r(-m[1, 3]), r(math.atan2(m[1, 0], m[0, 0])), r(scale)]
        if "tile" in item:
            x, y, s = item["tile"]
            row += [x, ATLAS[1] - y - s, s]
        if item["kind"] == "candle":
            row += [r(item["wax"]), item["group"]]
        if item["kind"].startswith("bottle"):
            row += [item["tint"], r(item["fill"], 2)]
        out.setdefault(item["kind"], []).append(row)
    lamps = [[t["x"], t["lamp"][1], -t["y"], r(0.178 * t["lamp"][0])] for t in layout.TABLES]
    # Blossoms as whole numbers: position in mm, direction in hundredths, size in percent.
    x, y = layout.CONSOLE
    blossoms = [[round(1000 * v) for v in (x + p[0], 0.74 + p[2], -y - p[1])] + [round(100 * v) for v in (d[0], d[2], -d[1], s)] for p, d, s in b.flowers]
    with open(os.path.join(b.out, "city.json")) as f:
        street = json.load(f)
    with open(os.path.join(b.out, "layout.json"), "w") as f:
        json.dump(dict(atlas=ATLAS, tables=ids, lamps=lamps, items=out, blossoms=blossoms, street=street), f, separators=(",", ":"))


def strength(mat, value):
    next(n for n in mat.node_tree.nodes if n.type == "EMISSION").inputs["Strength"].default_value = value


def with_material(part, index):
    part = part.copy()
    part.slot = np.full(len(part.f), index)
    return part


def set_materials(obj, part, mats):
    for mat in mats:
        obj.data.materials.append(mat)
    obj.data.polygons.foreach_set("material_index", part.slot.astype(np.int32))
    obj.data.update()


# Cameras in room coordinates: position, target, vertical angle, shift (as in CameraRig).
VIEWS = {
    "hero": ((1.15, -6.70, 1.36), (0.75, 0.0, 1.36), 40, (0.0, 0.13)),
    "overview": ((0.95, -5.2, 1.60), (-0.1, 2.0, 1.25), 44, (0.0, 0.0)),
    "two": ((-0.15, -4.45, 1.20), (-1.0, 0.0, 1.05), 42, (0.0, 0.0)),
    "window": ((3.18, -2.68, 1.20), (2.7, 2.5, 1.06), 42, (0.0, 0.0)),
    "bar": ((0.62, 4.25, 1.36), (0.0, 7.0, 1.42), 42, (0.0, 0.0)),
    "niche": ((-3.98, 0.65, 1.18), (3.0, 0.3, 1.06), 42, (0.0, 0.0)),
    "middle": ((0.60, -0.42, 1.20), (-0.8, 4.0, 1.12), 42, (0.0, 0.0)),
    "arcade": ((1.6, -3.0, 1.45), (-4.5, 1.2, 1.35), 42, (0.0, 0.0)),
    "top": ((0.0, -0.01, 16.5), (0.0, 0.0, 0.0), 50, (0.0, 0.0)),
}


def render(name, out, samples, size, exposure=0.0, stop=2.8):
    from mathutils import Vector

    pos, look, fov, shift = VIEWS[name]
    scene = k.use_gpu(samples)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
    cam.location = pos
    cam.rotation_euler = (Vector(look) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    cam.data.sensor_fit = "VERTICAL"
    cam.data.angle = math.radians(fov)
    cam.data.shift_x, cam.data.shift_y = -shift[0], -shift[1]
    if name != "top":
        cam.data.dof.use_dof = True
        cam.data.dof.focus_distance = 3.0 if stop < 8 else (Vector(look) - Vector(pos)).length
        cam.data.dof.aperture_fstop = stop
    else:
        cam.data.clip_start = 13.2
    scene.camera = cam
    scene.cycles.transparent_max_bounces = 24
    scene.cycles.max_bounces = 10
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 90
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = exposure
    scene.render.filepath = os.path.join(out, f"ref-{name}.jpg")
    started = time.time()
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)
    print(f"KERN render {name} in {time.time() - started:.1f}s", flush=True)


def studio(b, kinds, out, samples=64):
    """One model at a time under soft light, to judge shape and proportions."""
    from mathutils import Vector

    scene = bpy.context.scene
    ground = k.material("Ground", (0.35, 0.34, 0.33), 0.8)
    bpy.ops.mesh.primitive_plane_add(size=40)
    bpy.context.object.data.materials.append(ground)
    for loc, size, power in (((2.4, -1.6, 2.6), 1.6, 90), ((-2.8, -1.0, 1.8), 2.2, 28), ((0.4, 3.0, 2.2), 1.8, 60)):
        lamp = bpy.data.objects.new("Area", bpy.data.lights.new("Area", "AREA"))
        lamp.data.energy, lamp.data.size = power, size
        lamp.location = loc
        lamp.rotation_euler = (Vector((0, 0, 0.4)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lamp)
    for item in kinds:
        kind, _, turn = item.partition("@")
        objs = b.instance(dict(kind=kind, m=np.eye(4)))
        pts = np.array([list(o.matrix_world @ Vector(c)) for o in objs for c in o.bound_box])
        mid, r = (pts.max(0) + pts.min(0)) / 2, np.linalg.norm(pts.max(0) - pts.min(0)) / 2
        a = math.radians(float(turn or 35))
        dist = r / math.sin(math.radians(15)) * 0.98
        pos = mid + dist * np.array([math.sin(a) * 0.93, -math.cos(a) * 0.93, 0.37])
        VIEWS["_"] = (tuple(pos), tuple(mid), 30, (0, 0))
        render("_", out, samples, (900, 800), 0.4, stop=16)
        os.replace(os.path.join(out, "ref-_.jpg"), os.path.join(out, f"model-{kind}{'-' + turn if turn else ''}.jpg"))
        for o in objs:
            bpy.data.objects.remove(o)


def main():
    args = k.argv()
    out, task = args[0], args[1]
    started = time.time()
    k.reset()
    b = Build(out)
    if task == "preview":
        b.scene()
        print(f"KERN built {len(b.items)} items in {time.time() - started:.1f}s", flush=True)
        samples = int(args[3]) if len(args) > 3 else 64
        size = tuple(int(v) for v in args[4].split("x")) if len(args) > 4 else (1440, 900)
        exposure = float(args[5]) if len(args) > 5 else 0.0
        for name in args[2].split(","):
            render(name, out, samples, size, exposure)
    if task == "model":
        studio(b, args[2].split(","), out)
    if task == "bake":
        bake_all(b, int(args[2]) if len(args) > 2 else 2048, int(args[3]) if len(args) > 3 else 512)
    if task == "export":
        export(b, int(args[2]) if len(args) > 2 else 2048)
    print(f"KERN {task} done in {time.time() - started:.1f}s", flush=True)


if __name__ == "__main__":
    main()
