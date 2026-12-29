"""Turns a dense AI-made .glb into a light, clean model for Roblox. Runs in Blender without a window.

    blender -b --factory-startup -P cleanup.py -- model.glb out_folder [--tris 8000] [--tex 1024]

Writes <name>.fbx, <name>_Color/_Normal/_Roughness/_Metalness.png, before.png, after.png.
"""
import argparse
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

ap = argparse.ArgumentParser()
ap.add_argument("model")
ap.add_argument("out")
ap.add_argument("--tris", type=int, default=8000)
ap.add_argument("--tex", type=int, default=1024)
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
out = Path(args.out).resolve()
out.mkdir(parents=True, exist_ok=True)
name = Path(args.model).stem


def only(*others, active):
    bpy.ops.object.select_all(action="DESELECT")
    for o in (*others, active):
        o.select_set(True)
    bpy.context.view_layer.objects.active = active


def triangles(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def apply(obj, kind, **settings):
    mod = obj.modifiers.new("m", kind)
    for key, value in settings.items():
        setattr(mod, key, value)
    only(active=obj)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def shoot(path):
    scene = bpy.context.scene
    meshes = [o for o in scene.objects if o.type == "MESH" and not o.hide_render]
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    centre = sum(pts, Vector()) / len(pts)
    radius = max((p - centre).length for p in pts)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    direction = Vector((-0.6, -1.0, 0.65)).normalized()
    cam.data.type, cam.data.ortho_scale = "ORTHO", radius * 2.1
    cam.location = centre + direction * radius * 6
    cam.rotation_euler = direction.to_track_quat("Z", "Y").to_euler()
    scene.camera = cam
    scene.render.resolution_x = scene.render.resolution_y = 900
    scene.cycles.samples = 24
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)


# ---------- load ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.world = bpy.data.worlds.new("w")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.78, 0.82, 1)
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 2.0
sun.rotation_euler = (math.radians(45), 0, math.radians(-30))
scene.collection.objects.link(sun)

bpy.ops.import_scene.gltf(filepath=str(Path(args.model).resolve()))
parts = [o for o in scene.objects if o.type == "MESH"]
only(*parts[1:], active=parts[0])
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
if len(parts) > 1:
    bpy.ops.object.join()
high = bpy.context.object
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
before = triangles(high)
shoot(out / "before.png")

# ---------- light copy: weld, remesh, then reduce (reducing raw AI meshes directly looks worse) ----------
low = high.copy()
low.data = high.data.copy()
low.name = name
scene.collection.objects.link(low)
high.hide_render = False
bm = bmesh.new()
bm.from_mesh(low.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=max(high.dimensions) * 1e-5)
bm.to_mesh(low.data)
bm.free()
apply(low, "REMESH", mode="VOXEL", voxel_size=max(high.dimensions) / 300, adaptivity=0.0)
if triangles(low) > args.tris:
    apply(low, "DECIMATE", ratio=args.tris / triangles(low), use_collapse_triangulate=True)
low.data.materials.clear()
only(active=low)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004)
bpy.ops.object.mode_set(mode="OBJECT")
for poly in low.data.polygons:
    poly.use_smooth = True

# ---------- bake the dense model onto the light one ----------
target = bpy.data.materials.new(name)
target.use_nodes = True
tex = target.node_tree.nodes.new("ShaderNodeTexImage")
target.node_tree.nodes.active = tex
low.data.materials.append(target)


def emit_input(socket_name):
    """Make every material of the dense model glow with one of its inputs, so it bakes without lighting."""
    for mat in high.data.materials:
        tree = mat.node_tree
        bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
        output = next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL")
        emit = tree.nodes.new("ShaderNodeEmission")
        source = bsdf.inputs[socket_name]
        if source.is_linked:
            tree.links.new(source.links[0].from_socket, emit.inputs["Color"])
        else:
            v = source.default_value
            emit.inputs["Color"].default_value = tuple(v) if hasattr(v, "__len__") else (v, v, v, 1)
        tree.links.new(emit.outputs[0], output.inputs["Surface"])


size = max(high.dimensions)
bake = scene.render.bake
bake.use_selected_to_active = True
bake.cage_extrusion = size * 0.015
bake.max_ray_distance = size * 0.05
bake.margin = 8
scene.cycles.samples = 4
maps = {}
# Normal first: it needs the original materials, the others replace them.
for channel, socket, kind in [("Normal", None, "NORMAL"), ("Color", "Base Color", "EMIT"),
                              ("Roughness", "Roughness", "EMIT"), ("Metalness", "Metallic", "EMIT")]:
    image = bpy.data.images.new(f"{name}_{channel}", args.tex, args.tex, alpha=False)
    if channel != "Color":
        image.colorspace_settings.name = "Non-Color"
    tex.image = image
    if socket:
        emit_input(socket)
    only(high, active=low)
    bpy.ops.object.bake(type=kind)
    maps[channel] = image


for channel, image in maps.items():
    image.filepath_raw = str(out / f"{name}_{channel}.png")
    image.file_format = "PNG"
    image.save()

# ---------- hook the maps up, render, export ----------
tree = target.node_tree
bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
for channel, socket in [("Color", "Base Color"), ("Roughness", "Roughness"), ("Metalness", "Metallic"), ("Normal", None)]:
    node = tree.nodes.new("ShaderNodeTexImage")
    node.image = maps[channel]
    if socket:
        tree.links.new(node.outputs["Color"], bsdf.inputs[socket])
    else:
        normal = tree.nodes.new("ShaderNodeNormalMap")
        tree.links.new(node.outputs["Color"], normal.inputs["Color"])
        tree.links.new(normal.outputs[0], bsdf.inputs["Normal"])
high.hide_render = True
shoot(out / "after.png")
only(active=low)
bpy.ops.export_scene.fbx(filepath=str(out / f"{name}.fbx"), use_selection=True, object_types={"MESH"},
                         path_mode="COPY", embed_textures=True, mesh_smooth_type="FACE", bake_anim=False)
print(f"CLEANUP_OK triangles {before} -> {triangles(low)}, textures {args.tex}px, files in {out}")
