"""
The street outside the NOIR windows in the blue hour: old houses across a wide street, a side street with a
tower against the evening sky, a café that is still open, a tram stop, wet paving. Rendered once as a wide
panorama and put out of focus like the background of a portrait, because the guests only ever see it behind
their table. Lamps give their light here, but the lamps themselves are drawn by the page as discs (street() in
lights.ts), so that their edges stay clean at any size. Writes city.png and city.json.

  blender -b --factory-startup -P scripts/models/restaurant_street.py -- <out dir> [samples]
  node scripts/models/restaurant-pack.mjs <out dir> city

The picture spans LONGITUDE x LATITUDE degrees around EYE (room coordinates, longitude 0 looks straight
out of the windows, positive towards the entrance). From the tables only latitudes from -19 to 17 show.
"""
import json
import math
import os
import sys
import time
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy
import numpy as np

import kern_blender as k
import restaurant_kit as kit
from restaurant_kit import block, merge, slab

EYE = (2.0, 0.0, 1.35)
LONGITUDE = (-85.0, 85.0)
LATITUDE = (-26.0, 44.0)
WIDTH = 2040
BLUR = 0.80  # radius of the circle of confusion in degrees
PEAK = 3.0
STREET = -0.35
FACE = 52.0  # front of the houses across the street

LAMP = (1.0, 0.50, 0.17)
WALLS = [(0.36, 0.29, 0.20), (0.33, 0.29, 0.25), (0.42, 0.37, 0.28), (0.29, 0.29, 0.28), (0.38, 0.28, 0.21), (0.34, 0.33, 0.28)]

# Lamps that the page draws: longitude, latitude, distance along the ground, radius of the globe, strength of the
# disc. Each stands where a window shows it free of the lamps in the room and their mirror images in the glass.
LAMPS = [
    (-8.3, 6.8, 18.0, 0.18, 0.85),  # table by the window: in front of the evening sky
    (16.5, 4.8, 30.0, 0.16, 0.66),
    (23.5, 3.0, 49.0, 0.16, 0.50),
    (-19.5, 4.4, 38.0, 0.16, 0.60),
    (-36.4, 5.2, 27.0, 0.17, 0.75),
    (-37.1, 2.6, 56.0, 0.16, 0.45),
    (-64.55, 6.1, 25.5, 0.16, 0.90),  # first view: the narrow piece of window beside the headline
    (33.6, 5.4, 26.0, 0.17, 0.80),
    (40.2, 2.5, 59.0, 0.16, 0.45),
    (54.3, 6.0, 24.0, 0.17, 0.85),
    (58.3, 2.7, 55.0, 0.16, 0.50),
    (-6.0, 1.9, 82.0, 0.16, 0.40),  # down the side street
    (-7.25, 1.35, 111.0, 0.16, 0.32),
]


def lamp_at(lon, lat, far):
    """Place in the street, height above the paving."""
    lon = math.radians(lon)
    return EYE[0] + far * math.cos(lon), EYE[1] - far * math.sin(lon), far * math.tan(math.radians(lat)) + EYE[2] - STREET


def glow(name, color, strength, gradient=0.0, fall=0.0):
    """A lit area. gradient: curtains and lamps inside, never even; fall: darker towards the floor."""
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    e = tree.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = (*color, 1)
    e.inputs["Strength"].default_value = strength
    tree.links.new(e.outputs[0], out.inputs[0])
    if gradient:
        noise = tree.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 0.55
        geo = tree.nodes.new("ShaderNodeNewGeometry")
        level = tree.nodes.new("ShaderNodeMapRange")
        level.inputs["From Min"].default_value, level.inputs["From Max"].default_value = 0.34, 0.66
        level.inputs["To Min"].default_value, level.inputs["To Max"].default_value = strength * (1 - gradient), strength * (1 + gradient)
        tree.links.new(geo.outputs["Position"], noise.inputs["Vector"])
        tree.links.new(noise.outputs[0], level.inputs["Value"])
        last = level.outputs[0]
        if fall:
            split = tree.nodes.new("ShaderNodeSeparateXYZ")
            down = tree.nodes.new("ShaderNodeMapRange")
            down.inputs["From Min"].default_value, down.inputs["From Max"].default_value = STREET + 0.4, STREET + 3.2
            down.inputs["To Min"].default_value, down.inputs["To Max"].default_value = 1 - fall, 1.0
            times = tree.nodes.new("ShaderNodeMath")
            times.operation = "MULTIPLY"
            tree.links.new(geo.outputs["Position"], split.inputs[0])
            tree.links.new(split.outputs["Z"], down.inputs["Value"])
            tree.links.new(last, times.inputs[0])
            tree.links.new(down.outputs[0], times.inputs[1])
            last = times.outputs[0]
        tree.links.new(last, e.inputs["Strength"])
    return mat


def person(tall=1.74, wide=1.0):
    return kit.lathe([kit.smooth_profile([(0.0, 0.0), (0.15 * wide, 0.05), (0.19 * wide, 0.80), (0.24 * wide, 1.30), (0.09, 1.48), (0.115, 1.62), (0.0, tall)], 2).tolist()], 8)


def build(seed=11):
    rng = np.random.default_rng(seed)
    parts = defaultdict(list)
    add = lambda name, part: parts[name].append(part)
    PANES = {"D": "Dark", "W": "Warm", "w": "Dim", "a": "Amber", "c": "Cool"}

    def house(a, b, wall, cols, rows, ground=4.4, storey=3.7, face=FACE, deep=13.0, bays=None):
        """One house from y = a to y = b (a < b). rows: one string per floor, from the right (a) to the left."""
        wide, mid = b - a, (a + b) / 2
        floors = len(rows)
        high = ground + floors * storey + 0.5
        add(wall, block((deep, wide - 0.03, high), (face + deep / 2, mid, STREET + high / 2), 0.04, "-z"))
        add("Stone", block((0.70, wide + 0.12, 0.50), (face - 0.22, mid, STREET + high), 0.12, "+x"))
        add("Stone", block((0.34, wide, 0.30), (face - 0.08, mid, STREET + ground), 0.06, "+x"))
        add("Stone", block((0.16, wide, ground), (face - 0.05, mid, STREET + ground / 2), 0.03, "+x-z"))
        add("Roof", block((deep * 0.8, wide, 3.0), (face + deep / 2, mid, STREET + high + 1.2), 1.4, "-z"))
        for _ in range(int(wide / 6)):
            add("Roof", block((0.7, 0.9, 1.6), (face + rng.uniform(3, 7), rng.uniform(a + 1, b - 1), STREET + high + 3.2), 0.05, "-z"))
        ww, wh = 1.28, 2.30
        for f, row in enumerate(rows):
            for i in range(cols):
                wy = a + (i + 0.5) * wide / cols
                wz = STREET + ground + 0.72 + f * storey + wh / 2
                add("Stone", block((0.14, ww + 0.44, wh + 0.46), (face - 0.05, wy, wz + 0.02), 0.03, "+x"))
                add("Stone", block((0.30, ww + 0.60, 0.16), (face - 0.14, wy, wz + wh / 2 + 0.28), 0.03, "+x"))
                add(PANES[row[i]], slab((0.01, ww, wh), (face - 0.13, wy, wz), "+x"))
                add("Frame", slab((0.02, 0.09, wh), (face - 0.14, wy, wz), "+x"))
                add("Frame", slab((0.02, ww, 0.09), (face - 0.14, wy, wz + wh * 0.18), "+x"))
        for by, bw, kind in bays or []:
            add("Frame" if kind == "Door" else kind, slab((0.01, bw, 2.75), (face - 0.14, by, STREET + 1.85), "+x"))
            if kind == "Door":
                add("Dim", slab((0.01, bw * 0.8, 0.5), (face - 0.15, by, STREET + 2.95), "+x"))

    def any_house(a, b):
        cols = max(3, int(round((b - a) / 3.1)))
        rows = ["".join(rng.choice(list("DDDDDDDWwwac"), cols)) for _ in range(int(rng.integers(3, 5)))]
        bays = []
        n = max(2, int((b - a) / 3.6))
        for i in range(n):
            bays.append((a + (i + 0.5) * (b - a) / n, 2.3, str(rng.choice(["Dark", "Dark", "Dark", "Shop", "Dim", "Door"]))))
        house(a, b, f"Wall{int(rng.integers(len(WALLS)))}", cols, rows, rng.uniform(4.2, 4.7), rng.uniform(3.5, 3.8), bays=bays)

    add("Ground", slab((260, 1100, 0.02), (125, 0, STREET - 0.01), "-z"))
    add("Kerb", block((3.4, 500, 0.14), (FACE - 1.7, -251.0, STREET + 0.07), 0.03, "-z"))
    add("Kerb", block((3.4, 500, 0.14), (FACE - 1.7, 260.6, STREET + 0.07), 0.03, "-z"))

    # Corner house with the café, straight across from the table by the window.
    house(-15.0, 1.2, "Wall2", 5, ["wDWDw", "DWDDD", "DDDwD"], bays=[(-13.4, 1.3, "Door")])
    for i, by in enumerate((-10.9, -7.7, -4.5, -1.3)):
        add("Cafe", slab((0.01, 2.70, 2.85), (FACE - 0.14, by, STREET + 1.92), "+x"))
        for dy, high, size in ((-0.75, 2.62, 1.0), (0.55, 2.28, 0.75)) if i % 2 else ((0.30, 2.55, 0.9),):  # lamps over the tables
            bulb = kit.lathe([kit.smooth_profile([(0.0, 0.0), (0.07, 0.03), (0.09, 0.09), (0.0, 0.16)], 2).tolist()], 8)
            add("Bulb", bulb.at(FACE - 0.30, by + dy + rng.uniform(-0.2, 0.2), STREET + high + rng.uniform(-0.08, 0.08), scale=size))
        for _ in range(2):  # guests
            add("Person", person(rng.uniform(1.25, 1.65), 1.2).at(FACE - 0.30, by + rng.uniform(-1.2, 1.2), STREET + 0.10))
    add("Cloth", block((1.5, 13.0, 0.10), (FACE - 0.85, -6.1, STREET + 3.55), 0.03))
    lantern = kit.lathe([kit.smooth_profile([(0.0, 0.0), (0.08, 0.04), (0.10, 0.10), (0.0, 0.20)], 2).tolist()], 8)
    add("Bulb", lantern.at(FACE - 0.40, -13.9, STREET + 2.95, scale=0.85))
    for px, py in ((FACE - 3.2, -5.2), (FACE - 2.8, -8.8), (FACE - 5.4, -13.8)):
        add("Person", person(rng.uniform(1.62, 1.84)).at(px, py, STREET + 0.13))

    # Its neighbours, then whatever comes along the street.
    house(-29.6, -15.0, "Wall3", 4, ["DWDD", "wDDW", "DDaD"], 4.6, 3.8, bays=[(-17.4, 2.2, "Dark"), (-20.9, 2.2, "Dim"), (-24.4, 2.2, "Dark"), (-27.4, 1.4, "Door")])
    house(10.6, 24.2, "Wall0", 4, ["DWDD", "DDwD", "wDDW"], 4.3, 3.6, bays=[(12.8, 2.2, "Dark"), (16.0, 2.2, "Shop"), (19.2, 2.2, "Dark"), (22.4, 1.4, "Door")])
    for i, x in enumerate((FACE + 2.4, FACE + 5.6, FACE + 8.8)):  # windows in the side street
        for f in range(3):
            add("Dim" if (i, f) == (1, 1) else "Dark", slab((1.2, 0.02, 2.2), (x, 10.59, STREET + 6.2 + 3.6 * f), "+y"))
    for start, sign in ((24.2, 1), (-29.6, -1)):
        y = start
        while abs(y) < 480:
            wide = rng.uniform(10.5, 15.5)
            any_house(*sorted((y, y + sign * wide)))
            y += sign * wide

    # The end of the side street, paler with every metre of evening air: garden walls and an old tower.
    for cx, cy, wide, high in ((96, 16, 16, 5.2), (108, -1.0, 13, 6.2), (122, 10.0, 12, 4.8), (130, 24, 18, 6.8)):
        add("Far", block((6, wide, high), (cx, cy, STREET + high / 2), 0.6, "-z"))
    tx, ty = 200.0, 18.6
    tower = [(4.4, 0.0), (4.4, 21.0), (4.9, 21.6), (4.9, 23.4), (3.7, 23.6), (2.3, 30.0), (1.5, 33.5), (0.0, 40.0)]
    add("Haze", kit.lathe([tower], 4, start=math.pi / 4).at(tx, ty, STREET))
    for sx in (-1, 1):
        for sy in (-1, 1):
            add("Haze", kit.lathe([[(0.75, 23.0), (0.75, 25.6), (0.0, 30.0)]], 8).at(tx + 3.1 * sx, ty + 3.1 * sy, STREET))

    # The tram stop on its island: a glass shelter with a lit timetable, two people waiting.
    x, y = 30.0, -11.4
    add("Kerb", block((2.6, 26, 0.20), (x, y - 3, STREET + 0.10), 0.03, "-z"))
    add("Iron", block((1.5, 4.4, 0.12), (x, y, STREET + 2.62), 0.03))
    for dy in (-2.1, 2.1):
        add("Iron", block((0.10, 0.10, 2.5), (x + 0.5, y + dy, STREET + 1.35), 0.01))
    add("Panel", slab((0.02, 0.80, 1.45), (x - 0.62, y + 1.5, STREET + 1.35), "+x"))
    for px, py in ((x - 0.2, y + 0.1), (x - 0.5, y - 1.3)):
        add("Person", person(rng.uniform(1.62, 1.86)).at(px, py, STREET + 0.2))

    # Lamps: those of the page, and the endless row along the street that is small enough for the picture.
    globe = lambda r: kit.lathe([kit.smooth_profile([(0.0, -r), (r * 0.75, -r * 0.7), (r, 0.0), (r * 0.75, r * 0.7), (0.0, r)], 2).tolist()], 10)
    for lon, lat, far, r, _ in LAMPS:
        x, y, high = lamp_at(lon, lat, far)
        add("Iron", block((0.11, 0.11, high - 0.2), (x, y, STREET + (high - 0.2) / 2), 0.02, "-z"))
        add("LampNear", globe(r).at(x, y, STREET + high))
    for x, step in ((47.0, 17.0), (24.0, 24.0)):
        for sign in (1, -1):
            y = sign * 62.0
            while abs(y) < 300:
                py = y + rng.uniform(-1.5, 1.5)
                if 78 < py < 108 and x > 40:  # the first view shows these right below a lamp of the room
                    y += sign * step
                    continue
                add("Iron", block((0.11, 0.11, 4.0), (x, py, STREET + 2.0), 0.02, "-z"))
                add("LampFar", globe(0.16).at(x, py, STREET + 4.25))
                y += sign * step

    # Parked cars, only dark shapes with a sheen.
    for cy in (-88.0, -61.0, -47.2, -33.0, -21.6, 13.2, 19.0, 31.5, 44.0, 70.0, 101.0):
        cy += rng.uniform(-0.6, 0.6)
        x = FACE - 5.2
        add("Car", block((1.75, 4.2, 0.74), (x, cy, STREET + 0.52), 0.24))
        add("Car", block((1.40, 2.3, 0.60), (x, cy + 0.15, STREET + 1.10), 0.27, "-z"))
        add("Iron", slab((1.6, 3.7, 0.2), (x, cy, STREET + 0.10), "-z+z"))
    return {name: merge(list_) for name, list_ in parts.items()}


def materials():
    mats = {f"Wall{i}": k.material(f"Wall{i}", c, 0.9) for i, c in enumerate(WALLS)}
    mats["Stone"] = k.material("Stone", (0.44, 0.40, 0.33), 0.85)
    mats["Roof"] = k.material("Roof", (0.060, 0.040, 0.034), 0.8)
    mats["Frame"] = k.material("Frame", (0.10, 0.09, 0.08), 0.6)
    mats["Iron"] = k.material("Iron", (0.01, 0.01, 0.01), 0.5)
    mats["Cloth"] = k.material("Cloth", (0.16, 0.035, 0.028), 0.9)
    mats["Car"] = k.material("Car", (0.012, 0.013, 0.016), 0.16)
    mats["Person"] = k.material("Person", (0.012, 0.012, 0.014), 0.9)
    mats["Far"] = k.material("Far", (0.050, 0.050, 0.055), 0.95, emission=(0.40, 0.56, 1.0), strength=0.030)
    mats["Haze"] = k.material("Haze", (0.050, 0.050, 0.055), 0.95, emission=(0.42, 0.58, 1.0), strength=0.075)
    mats["Kerb"] = k.material("Kerb", (0.10, 0.095, 0.09), 0.40)
    mats["Dark"] = k.material("Dark", (0.012, 0.015, 0.022), 0.06)
    mats["Dim"] = glow("Dim", (1.0, 0.44, 0.13), 0.26, 0.6)
    mats["Warm"] = glow("Warm", (1.0, 0.49, 0.16), 0.62, 0.45)
    mats["Amber"] = glow("Amber", (1.0, 0.37, 0.09), 0.40, 0.5)
    mats["Cool"] = glow("Cool", (0.62, 0.78, 1.0), 0.22, 0.6)
    mats["Shop"] = glow("Shop", (1.0, 0.50, 0.18), 0.34, 0.5, 0.5)
    mats["Cafe"] = glow("Cafe", (1.0, 0.45, 0.13), 0.90, 0.45, 0.70)
    mats["Bulb"] = glow("Bulb", (1.0, 0.52, 0.18), 24.0)
    mats["Panel"] = glow("Panel", (0.56, 0.80, 1.0), 0.30, 0.25)
    mats["LampNear"] = glow("LampNear", LAMP, 95.0)
    mats["LampFar"] = glow("LampFar", LAMP, 40.0)
    # Wet stones: mostly smooth, with a fine grain that pulls the reflections long, and drier patches.
    ground = k.material("Ground", (0.030, 0.030, 0.031), 0.24)
    tree = ground.node_tree
    geo = tree.nodes.new("ShaderNodeNewGeometry")
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    noise = tree.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 5.0
    noise.inputs["Detail"].default_value = 3.0
    bump = tree.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.45
    bump.inputs["Distance"].default_value = 0.03
    tree.links.new(geo.outputs["Position"], noise.inputs["Vector"])
    tree.links.new(noise.outputs[0], bump.inputs["Height"])
    tree.links.new(bump.outputs[0], bsdf.inputs["Normal"])
    patches = tree.nodes.new("ShaderNodeTexNoise")
    patches.inputs["Scale"].default_value = 0.22
    dry = tree.nodes.new("ShaderNodeMapRange")
    dry.inputs["From Min"].default_value, dry.inputs["From Max"].default_value = 0.38, 0.64
    dry.inputs["To Min"].default_value, dry.inputs["To Max"].default_value = 0.17, 0.42
    tree.links.new(geo.outputs["Position"], patches.inputs["Vector"])
    tree.links.new(patches.outputs[0], dry.inputs["Value"])
    tree.links.new(dry.outputs[0], bsdf.inputs["Roughness"])
    mats["Ground"] = ground
    return mats


def sky():
    """Half an hour after sunset: still light above the roofs, deep blue overhead."""
    world = bpy.data.worlds.new("Dusk")
    bpy.context.scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    tree = world.node_tree
    back = next(n for n in tree.nodes if n.type == "BACKGROUND")
    coord = tree.nodes.new("ShaderNodeTexCoord")
    split = tree.nodes.new("ShaderNodeSeparateXYZ")
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    steps = [(0.0, (0.170, 0.180, 0.235)), (0.09, (0.112, 0.150, 0.250)), (0.24, (0.056, 0.095, 0.200)), (0.60, (0.020, 0.042, 0.115)), (1.0, (0.012, 0.028, 0.085))]
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = steps[0][0], steps[-1][0]
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (*steps[0][1], 1), (*steps[-1][1], 1)
    for at, color in steps[1:-1]:
        ramp.color_ramp.elements.new(at).color = (*color, 1)
    tree.links.new(coord.outputs["Generated"], split.inputs[0])
    tree.links.new(split.outputs["Z"], ramp.inputs[0])
    tree.links.new(ramp.outputs[0], back.inputs["Color"])
    # The walls get more of it than the eye: evening air softens the difference between them.
    path = tree.nodes.new("ShaderNodeLightPath")
    level = tree.nodes.new("ShaderNodeMapRange")
    level.inputs["To Min"].default_value, level.inputs["To Max"].default_value = 1.5, 1.25
    tree.links.new(path.outputs["Is Camera Ray"], level.inputs["Value"])
    tree.links.new(level.outputs[0], back.inputs["Strength"])


def panorama(path, samples):
    scene = k.use_gpu(samples)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.location = EYE
    cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)  # looks along +x, z stays up
    cam.data.type = "PANO"
    cam.data.panorama_type = "EQUIRECTANGULAR"
    # Longitude grows to the right of the picture, which is towards the entrance (-y).
    cam.data.longitude_min, cam.data.longitude_max = (math.radians(v) for v in LONGITUDE)
    cam.data.latitude_min, cam.data.latitude_max = (math.radians(v) for v in LATITUDE)
    cam.data.clip_start = 4.0
    cam.data.clip_end = 400.0
    w = WIDTH
    h = int(round(w * (LATITUDE[1] - LATITUDE[0]) / (LONGITUDE[1] - LONGITUDE[0]) / 2) * 2)
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(path)
    image.colorspace_settings.name = "Non-Color"
    data = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(h, w, 4)[::-1, :, :3].astype(np.float64)


def defocus(img, radius):
    """Lens blur with an even, slightly soft-edged aperture; the picture is mirrored at its borders."""
    pad = int(radius * 3)
    big = np.pad(img, ((pad, pad), (pad, pad), (0, 0)), mode="reflect")
    h, w, _ = big.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    d = np.hypot(np.minimum(yy, h - yy), np.minimum(xx, w - xx))
    kernel = np.clip((radius - d) / (0.30 * radius) + 0.5, 0, 1)
    kernel /= kernel.sum()
    K = np.fft.rfft2(kernel)
    out = np.stack([np.fft.irfft2(np.fft.rfft2(big[..., c]) * K, s=(h, w)) for c in range(3)], axis=2)
    return np.maximum(out[pad:-pad, pad:-pad], 0)


def lights():
    """The lamps as the page needs them: longitude, latitude and radius of the disc in degrees, strength.
    The one of the first view is less blurred: there the lens is set to the middle of the room."""
    return [[lon, lat, round(BLUR * (0.45 if lon < -60 else 1.0) + math.degrees(r / math.hypot(far, lamp_at(lon, lat, far)[2] - 1.7)), 2), gain] for lon, lat, far, r, gain in LAMPS]


def main():
    args = k.argv()
    out, samples = args[0], int(args[1]) if len(args) > 1 else 192
    started = time.time()
    k.reset()
    mats = materials()
    for name, part in build().items():
        obj = kit.to_object(part, name, mats[name])
        if name == "LampNear":
            obj.visible_camera = False  # its light and its reflection stay
    sky()
    img = panorama(os.path.join(out, "city.exr"), samples)
    img = defocus(img, BLUR * WIDTH / (LONGITUDE[1] - LONGITUDE[0]))
    peak = PEAK
    x = np.cbrt(np.clip(img / peak, 0, 1))
    noise = np.random.default_rng(1).random(x.shape) - 0.5
    k.save_png(np.clip(x * 255 + noise * 0.8 + 0.5, 0, 255).astype(np.uint8), os.path.join(out, "city.png"))
    with open(os.path.join(out, "city.json"), "w") as f:
        json.dump(dict(peak=round(peak, 4), eye=EYE, longitude=LONGITUDE, latitude=LATITUDE, lights=lights()), f)
    print(f"KERN street {img.shape[1]}x{img.shape[0]} peak={peak:.3f} mean={img.mean():.4f} in {time.time() - started:.1f}s", flush=True)


if __name__ == "__main__":
    main()
