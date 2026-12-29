import bpy
from mathutils import Matrix
from hs_cad import *
import hs_blender as hb

plate = cut(soften(box(-60, 60, -30, 30, -8, 0), 1.2), prism_z(octagon(-40, 40, -12, 12, 4), -3, 5), 0.8, "pocket")
latch = soften(prism_z(octagon(-25, 5, -11, 11, 3), -2.9, 6), 1.0, name="latch")
parts = {"plate": [("paint", *mesh(plate, .025, .16))], "latch": [("steel", *mesh(latch, .025, .16))]}

bpy.ops.wm.read_factory_settings(use_empty=True)
mats = {"paint": hb.worn_material("paint", (.04, .045, .04), .7, .42), "steel": hb.worn_material("steel", (.2, .2, .2), 1, .34, .4)}
for name, solids in parts.items():
    hb.to_object(name, solids, (0, 0, 0), mats)
flat = {k: [(k, v, t) for _, v, t, _ in s] for k, s in parts.items()}
for x in (0, 15, 30, 40):
    print("slide", x, "mm:", hb.collisions(flat["latch"], flat["plate"], Matrix.Translation((x, 0, 0))) or "clear")
hb.studio(.12)
hb.shoot("latch.png", (-.6, -1, .9), width=.17)
print("notes:", warnings)
