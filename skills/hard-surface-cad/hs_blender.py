from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def to_object(name, solids, pivot, materials):
    """solids: list of (material name, V, T, N) in mm. The object's origin sits at the pivot, in metres."""
    pivot, slots = np.array(pivot, float), []
    V, T, N, M, base = [], [], [], [], 0
    for mat, v, t, n in solids:
        u, inv = np.unique(np.round(v, 4), axis=0, return_inverse=True)  # weld the seams between CAD faces
        t = inv.reshape(-1)[t]
        keep = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])
        if mat not in slots:
            slots.append(mat)
        V.append(u - pivot), T.append(t[keep] + base), N.append(n[keep])
        M.append(np.full(keep.sum(), slots.index(mat), np.int32))
        base += len(u)
    me = bpy.data.meshes.new(name)
    me.from_pydata((np.concatenate(V) * .001).tolist(), [], np.concatenate(T).tolist())
    me.polygons.foreach_set("material_index", np.concatenate(M))
    me.shade_smooth()
    me.normals_split_custom_set(np.concatenate(N).reshape(-1, 3).tolist())
    for m in slots:
        me.materials.append(materials[m])
    ob = bpy.data.objects.new(name, me)
    ob.location = pivot * .001
    bpy.context.scene.collection.objects.link(ob)
    return ob


def worn_material(name, colour, metallic, roughness, wear=.8, bare=(.4, .4, .4)):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, link = m.node_tree.nodes, m.node_tree.links.new
    b = next(x for x in n if x.type == "BSDF_PRINCIPLED")

    def calc(op, a, c, clamp=False):
        x = n.new("ShaderNodeMath")
        x.operation, x.use_clamp = op, clamp
        for i, v in enumerate((a, c)):
            if isinstance(v, (int, float)):
                x.inputs[i].default_value = v
            else:
                link(v, x.inputs[i])
        return x.outputs[0]

    def ramp(v, lo, hi):
        x = n.new("ShaderNodeMapRange")
        x.interpolation_type = "SMOOTHSTEP"
        x.inputs["From Min"].default_value, x.inputs["From Max"].default_value = lo, hi
        link(v, x.inputs["Value"])
        return x.outputs[0]

    def noise(scale, detail):
        x = n.new("ShaderNodeTexNoise")
        x.inputs["Scale"].default_value, x.inputs["Detail"].default_value = scale, detail
        link(coord, x.inputs["Vector"])
        return next(o for o in x.outputs if o.enabled and o.type == "VALUE")

    def mix(f, a, c):
        x = n.new("ShaderNodeMix")
        x.data_type = "RGBA"
        link(f, x.inputs[0])
        for s, v in zip([i for i in x.inputs if i.type == "RGBA"], (a, c)):
            if isinstance(v, tuple):
                s.default_value = (*v, 1)
            else:
                link(v, s)
        return next(o for o in x.outputs if o.type == "RGBA")

    coord = n.new("ShaderNodeTexCoord").outputs["Object"]
    geo, bevel, dot = n.new("ShaderNodeNewGeometry"), n.new("ShaderNodeBevel"), n.new("ShaderNodeVectorMath")
    bevel.samples, bevel.inputs["Radius"].default_value = 6, .0011
    dot.operation = "DOT_PRODUCT"
    link(geo.outputs["True Normal"], dot.inputs[0]), link(bevel.outputs[0], dot.inputs[1])
    edge = ramp(calc("SUBTRACT", 1, dot.outputs["Value"]), .015, .16)
    ao = n.new("ShaderNodeAmbientOcclusion")
    ao.samples, ao.inputs["Distance"].default_value = 6, .006
    clear = ramp(ao.outputs["AO"], .45, .95)
    breakup = calc("MULTIPLY", ramp(noise(55, 6), .40, .62), ramp(noise(520, 3), .40, .56))
    worn = calc("MULTIPLY", calc("MULTIPLY", edge, breakup), calc("MULTIPLY", clear, wear))
    dust = calc("MULTIPLY", calc("SUBTRACT", 1, clear), .38)
    tone = mix(ramp(noise(28, 5), .3, .7), tuple(c * .93 for c in colour), tuple(min(1, c * 1.06) for c in colour))
    dirty = mix(dust, tone, tuple(c * .35 + d for c, d in zip(colour, (.016, .013, .009))))
    link(mix(worn, dirty, bare), b.inputs["Base Color"])
    rough = calc("ADD", calc("ADD", roughness - .03, calc("MULTIPLY", noise(38, 8), .055)), calc("MULTIPLY", dust, .5))
    link(calc("SUBTRACT", rough, calc("MULTIPLY", worn, max(0, roughness - .32)), True), b.inputs["Roughness"])
    link(calc("MAXIMUM", metallic, calc("MULTIPLY", worn, .85 if metallic else 0)), b.inputs["Metallic"])
    bump = n.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = .1, .00025
    link(noise(2500, 2), bump.inputs["Height"]), link(bump.outputs[0], b.inputs["Normal"])
    return m


def studio(size, samples=24, width=1600):
    """Lights and render settings for a prop about `size` metres long, centred on the origin."""
    sc = bpy.context.scene
    sc.world = bpy.data.worlds.new("studio")
    sc.world.use_nodes = True
    bg = next(x for x in sc.world.node_tree.nodes if x.type == "BACKGROUND")
    bg.inputs[0].default_value, bg.inputs[1].default_value = (.09, .11, .13, 1), 1
    for side in (-1, 1):
        for loc, w, h, watts, col in (((-.35, 1.1, 1.0), 1.1, .45, 27, (1, .95, .88)), ((.9, .55, .55), .3, .9, 22, (.72, .85, 1)),
                                      ((-.7, .9, -.5), 1.0, .25, 9, (.8, .88, 1))):
            lamp = bpy.data.lights.new("lamp", "AREA")
            lamp.shape, lamp.size, lamp.size_y = "RECTANGLE", w * size, h * size
            lamp.energy, lamp.color = watts * size * size, col
            o = bpy.data.objects.new("lamp", lamp)
            o.location = Vector((loc[0], loc[1] * side, loc[2])) * size
            o.rotation_euler = (-o.location).to_track_quat("-Z", "Y").to_euler()
            sc.collection.objects.link(o)
    sc.render.engine = "CYCLES"
    sc.cycles.samples, sc.cycles.use_denoising = samples, True
    sc.render.resolution_x, sc.render.resolution_y = width, width * 9 // 16
    sc.view_settings.view_transform = "AgX"


def shoot(path, direction, target=(0, 0, 0), width=1.0, lens=80):
    """Render from `direction`, with `width` metres in frame."""
    sc = bpy.context.scene
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    d = Vector(direction).normalized()
    cam.data.lens, cam.data.clip_start = lens, .005
    cam.location = Vector(target) + d * width * lens / 36
    cam.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    sc.camera, sc.render.filepath = cam, str(Path(path).resolve())
    bpy.ops.render.render(write_still=True)


def collisions(moving, others, matrix):
    """moving and others: lists of (label, V, T) in mm. Returns the pairs whose surfaces cross."""
    m, hits = np.array(matrix), []
    trees = [(q, BVHTree.FromPolygons(v.tolist(), t.tolist())) for q, v, t in others]
    for p, v, t in moving:
        a = BVHTree.FromPolygons((v @ m[:3, :3].T + m[:3, 3]).tolist(), t.tolist())
        hits += [(p, q) for q, b in trees if a.overlap(b)]
    return hits
