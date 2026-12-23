"""
Shared helpers for the Blender scripts that make the website's 3D models.
Run a model script headless (Blender 5.2):

  "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup -P scripts/models/<scene>.py -- <out dir>

Conventions: 1 unit = 1 metre, Z up in Blender (the exporter turns it into
Y up for three.js). UV layer 0 = material, UV layer 1 = "Lightmap".
"""
import atexit
import os
import sys
import tempfile
import time

import bpy
import numpy as np


def argv():
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    return scene


def use_gpu(samples=256):
    """Cycles on the RTX card (OptiX) with denoising."""
    gpu_slot()
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == "OPTIX"
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 5
    scene.cycles.sample_clamp_indirect = 8
    return scene


_slot = None


def gpu_slot(slots=2, wait=240):
    """Waits for a free place, so that at most `slots` Blender jobs load the graphics card at once."""
    global _slot
    if _slot:
        return
    folder = os.path.join(tempfile.gettempdir(), "kern-gpu")
    os.makedirs(folder, exist_ok=True)
    start = time.time()
    while time.time() - start < wait:
        for i in range(slots):
            path = os.path.join(folder, f"slot-{i}")
            try:
                if time.time() - os.path.getmtime(path) > 300:
                    os.remove(path)  # left behind by a job that crashed
            except OSError:
                pass
            try:
                os.close(os.open(path, os.O_CREAT | os.O_EXCL))
            except OSError:
                continue
            _slot = path
            atexit.register(lambda: os.path.exists(path) and os.remove(path))
            if time.time() - start > 1:
                print(f"KERN waited {time.time() - start:.0f}s for the graphics card")
            return
        time.sleep(0.5)
    print("KERN no free graphics slot, going on anyway")


def material(name, color=(0.8, 0.8, 0.8), roughness=0.5, metallic=0.0, emission=None, strength=0.0, **inputs):
    """Principled material. Extra inputs by name, e.g. **{"Coat Weight": 1}."""
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color[:3], 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission[:3], 1)
        bsdf.inputs["Emission Strength"].default_value = strength
    for key, value in inputs.items():
        bsdf.inputs[key].default_value = value
    return mat


def select(objects, active=None):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = active or objects[0]


def apply_modifiers(objects):
    for obj in objects:
        select([obj])
        bpy.ops.object.convert(target="MESH")


def join(objects, name):
    apply_modifiers(objects)
    select(objects)
    if len(objects) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


def lightmap_uv(objects, margin=0.004, angle=66):
    """Unwraps all objects together into one shared, non-overlapping atlas on UV layer 1."""
    for obj in objects:
        layers = obj.data.uv_layers
        if len(layers) == 0:
            layers.new(name="UVMap")
        if "Lightmap" not in layers:
            layers.new(name="Lightmap")
        layers.active = layers["Lightmap"]
    select(objects)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=np.radians(angle), island_margin=margin, area_weight=0.6, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=margin, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_light(objects, out, size=2048, samples=512, margin=12, kind="light", peak=None, percentile=99.7, clean=True):
    """
    Bakes direct and indirect diffuse light (without surface colour) of all
    objects into one atlas and saves it as an sRGB PNG divided by `peak`.
    Returns peak; pass it to applyLightmap(material, texture, peak) in three.js.
    kind="ao" bakes ambient occlusion instead (peak is 1). The result is denoised
    unless clean=False. Join static objects first: Cycles bakes object by object,
    and one joined mesh is many times faster than a hundred small ones.
    """
    started = time.time()
    scene = use_gpu(samples)
    image = bpy.data.images.new("bake", size, size, alpha=False, float_buffer=True)
    image.colorspace_settings.name = "Non-Color" if kind == "ao" else "Linear Rec.709"
    nodes = []
    for mat in {slot.material for obj in objects for slot in obj.material_slots if slot.material}:
        tree = mat.node_tree
        node = tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        tree.nodes.active = node
        for other in tree.nodes:
            other.select = other == node
        nodes.append((tree, node))
    for obj in objects:
        obj.data.uv_layers.active = obj.data.uv_layers["Lightmap"]
    select(objects)
    settings = scene.render.bake
    settings.margin = margin
    settings.use_clear = True
    if kind == "ao":
        bpy.ops.object.bake(type="AO", margin=margin, use_clear=True)
    else:
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=margin, use_clear=True)
    for tree, node in nodes:
        tree.nodes.remove(node)
    pixels = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    rgb = np.maximum(pixels.reshape(size, size, 4)[::-1, :, :3], 0)
    if clean:
        rgb = denoise(rgb)
    if kind == "ao":
        peak = 1.0
        encoded = np.clip(rgb, 0, 1)
    else:
        if peak is None:
            peak = float(np.percentile(rgb.max(axis=2), percentile))
        x = np.clip(rgb / peak, 0, 1)
        encoded = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)
    # Ordered noise of half a step hides banding in dark gradients.
    noise = np.random.default_rng(1).random(encoded.shape, dtype=np.float32) - 0.5
    data = np.clip(encoded * 255 + noise * 0.9 + 0.5, 0, 255).astype(np.uint8)
    save_png(data, out)
    bpy.data.images.remove(image)
    print(f"KERN bake {os.path.basename(out)} {size}px {samples}spp peak={peak:.4f} in {time.time() - started:.1f}s", flush=True)
    return peak


def denoise(rgb):
    """Runs Intel Open Image Denoise (built into Blender) over a float (h, w, 3) image."""
    import tempfile

    h, w, _ = rgb.shape
    source = bpy.data.images.new("noisy", w, h, alpha=False, float_buffer=True)
    source.colorspace_settings.name = "Linear Rec.709"
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = rgb[::-1]
    source.pixels.foreach_set(rgba.ravel())
    source.update()

    # A separate empty scene, so that nothing else is rendered or changed.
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
    image = tree.nodes.new("CompositorNodeImage")
    image.image = source
    clean = tree.nodes.new("CompositorNodeDenoise")
    result = tree.nodes.new("NodeGroupOutput")
    tree.links.new(image.outputs["Image"], clean.inputs["Image"])
    tree.links.new(clean.outputs["Image"], result.inputs[0])
    path = os.path.join(tempfile.mkdtemp(prefix="kern-"), "clean.exr")
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=scene.name)

    loaded = bpy.data.images.load(path)
    loaded.colorspace_settings.name = "Non-Color"
    data = np.empty(w * h * 4, dtype=np.float32)
    loaded.pixels.foreach_get(data)
    for item in (loaded, source):
        bpy.data.images.remove(item)
    bpy.data.scenes.remove(scene)
    bpy.data.node_groups.remove(tree)
    os.remove(path)
    return np.maximum(data.reshape(h, w, 4)[::-1, :, :3], 0)


def save_png(rgb, path):
    """Writes an (h, w, 3) uint8 array without any colour management."""
    import struct
    import zlib

    h, w, _ = rgb.shape
    raw = np.zeros((h, w * 3 + 1), dtype=np.uint8)
    raw[:, 1:] = rgb.reshape(h, w * 3)
    chunk = lambda tag, body: struct.pack(">I", len(body)) + tag + body + struct.pack(">I", zlib.crc32(tag + body))
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw.tobytes(), 6)) + chunk(b"IEND", b""))


def export_glb(objects, path, images=False):
    select(objects)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_extras=True,
        export_materials="EXPORT",
        export_image_format="AUTO" if images else "NONE",
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )
    tris = sum(len(o.data.loop_triangles) if o.data.calc_loop_triangles() is None else 0 for o in objects if o.type == "MESH")
    print(f"KERN export {os.path.basename(path)} {os.path.getsize(path) / 1024:.0f} kB, {len(objects)} objects, {tris} triangles", flush=True)


def render_preview(path, pos, look, fov=35, size=(1280, 800), samples=64, exposure=0.0):
    """Quick Cycles render, as a reference of how the lighting should look."""
    from mathutils import Vector

    scene = use_gpu(samples)
    cam = bpy.data.objects.new("PreviewCam", bpy.data.cameras.new("PreviewCam"))
    scene.collection.objects.link(cam)
    cam.location = pos
    cam.rotation_euler = (Vector(look) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    cam.data.sensor_fit = "VERTICAL"
    cam.data.angle = np.radians(fov)
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 88
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = exposure
    scene.render.filepath = path
    started = time.time()
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)
    print(f"KERN render {os.path.basename(path)} in {time.time() - started:.1f}s", flush=True)
