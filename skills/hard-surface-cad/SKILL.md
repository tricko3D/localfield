---
name: hard-surface-cad
description: Use when building a hard-edged 3D object (weapon, vehicle, machine, crate, building part) as exact geometry with Python CAD (build123d) and Blender, from an idea or a gate picture to a game-ready file.
metadata:
  title: "Hard-edged 3D"
  group: "3D"
  about: "Builds weapons, vehicles, machines and crates as clean, exact geometry with Python CAD and Blender."
  example: "Build a sci-fi supply crate with beveled edges and a lid that opens."
---

# Hard-surface game props with build123d and Blender

Build the prop as real parts that fit and move, not as a shape that matches one picture. Exact CAD solids give clean cuts, true rounded edges and perfect shading. Blender does materials, renders, texture bakes, rig and export. Everything is free and runs without a screen.

## Rules that decide quality

1. **Function first.** Before any shape, write down what each part does, what it touches and how far it moves. Let that decide the shapes. A reference guides the design; it isn't the goal.
2. **Real geometry only.** Never project or overlay the reference on the model. Never skew a shape to match one camera angle. Make new materials.
3. **Fix what makes no sense.** AI-generated references contain impossible details. Correct them, leave out logos and lettering, and tell the user what you changed.
4. **Cuts first, rounded edges last.** Every visible edge gets a small radius, because that is what catches light.
5. **Look at it often.** Render from the front, back, both sides, top, bottom, three-quarter and close up. Fix what you see before going on.
6. **Report honestly.** Say what was tested and what wasn't, such as the game engine or a character's hands.

## Setup

```bash
python3 -m venv venv && venv/bin/pip install bpy build123d==0.15.0 pillow numpy
```

Windows: `py -m venv venv`, then `venv\Scripts\pip install bpy build123d==0.15.0 pillow numpy`. It is a large download, so ask the person first. The Blender app is not needed; `bpy` is Blender as a Python package.

Tested with Python 3.13, bpy 5.3.1 and build123d 0.15.0. If `bpy` has no build for the installed Python, use the Python version that its PyPI page lists. build123d 0.15 is built on `nanocct`; older versions use `OCP`, so the low-level imports below differ there.

## Workflow

### 1. Plan
- Ask only what changes the result: what to leave out, the target engine, and who or what holds the prop.
- List the parts. For each one note its job, material, pivot, direction and travel.
- Find the real size. Measure the character's hand or the socket it must fit, then scale the prop to that.

### 2. Measure the reference, if there is one
- Find the picture's direction for "along the prop" and "up". If parallel edges stay nearly parallel, the view is close to flat, and one affine transform removes the camera angle.
- Warp the picture into a straight side view with a millimetre grid (`PIL.Image.transform` with `AFFINE`). Read coordinates off the grid. Use this picture for measuring only.
- Check proportions against known sizes. If a grip or handle is too small, change it and tell the user.
- Design the hidden side yourself so that it makes mechanical sense.

### 3. Model
- Pick axes once, in millimetres. Example: X along the prop, Z up, left side is -Y.
- Write one function per group of parts. Each one registers solids as `add(part, material, solid)` and a pivot per moving part.
- Useful shapes: an outline seen from the side, extruded across (`prism_y`); a cross-section extruded along (`prism_x`); a revolved outline for round parts (`lathe`).
- **Panel seams:** build a slightly smaller core, then lay separate plates on it with a 1.2 mm gap. Real gaps look better than engraved lines.
- **Curved grip with inlays:** make the same body twice, one inset by 1 to 2 mm. Use the difference to cut grooves and pads of even depth.
- **Repeated teeth or slots:** make separate small solids instead of cutting many slots from one long solid.
- **Inside:** model the mechanism where it can be seen or where it proves the design. A cutaway render (cut every solid with a half-space box) shows whether it fits.

### 4. Test the movement
Move each part through its travel and test its triangles against all other parts with `BVHTree.overlap`. Compare with the result at rest, so parts that touch on purpose don't hide new hits. Exact CAD intersections are far too slow for this.

### 5. Materials
Build them from nodes, one per real material. For each one:
- **Edge wear:** compare the true normal with a Bevel node's normal (radius about 1 mm). Multiply by two noises, so wear breaks up, and use it to blend to bare metal.
- **Dirt:** ambient occlusion with a short distance (about 6 mm) darkens and roughens recesses.
- **Scratches:** stretched noise at two or three angles, faint and rare. In the Mapping node use type `TEXTURE`, so it turns before it stretches. Otherwise all scratches run the same way.
- Keep large-scale tone noise within 6 percent. More looks like camouflage.
- Dark props need strong side and rim lights and a mid-dark background.

### 6. Game version
1. Re-triangulate the same solids more coarsely instead of decimating the detailed mesh. The rounded edges stay.
2. Remove faces that can't be seen from any direction, also with moving parts taken away. Test large faces at many points, or you'll delete ones that show through narrow gaps.
3. Split the faces into two to four texture sets by material. Unwrap each set as its own object, so each fills its texture.
4. Bake color, normal and a packed map (red = ambient occlusion, green = roughness, blue = metallic). For color and the packed map, feed the values into an Emission node and bake `EMIT`. Try 512 pixels first, then 4K. Use a GPU if there is one.
5. Rig with one bone per moving part at its pivot, plus bones named `SOCKET_...` for attach points. Weight each part fully to its bone.
6. Lighter levels: Decimate the baked mesh, then smooth by angle and add a Weighted Normal modifier.
7. Export FBX without leaf bones. Import the file again, move the bones and render it. That render is the real check.

For Unreal: Blender's normal maps are OpenGL style, so turn on Flip Green Channel. Turn sRGB off for the packed map.

### 7. Deliver
Give the user renders from both sides plus close-ups, the detailed `.blend`, a STEP file, the FBX files with textures, and a short note with sizes, bones, travel and import settings.

## Problems you will meet

| Problem | Fix |
|---|---|
| Rounding an edge crashes Python with no message | Run each part in its own process (`ProcessPoolExecutor`, which reports a crash; `multiprocessing.Pool` hangs). Drop the radius on the cut that crashed. |
| "Sharp edge left" notes | Lower the radius, or move the cut off a nearby edge. Never let a cut end exactly on an existing edge. |
| All detail levels come out identical | Old triangles are cached. Clean the shape before each mesh pass, as `mesh()` does. |
| Dark smears on flat faces | Use the exact surface normals from `mesh()` as custom normals. |
| A solid is reported invalid | Lower the radius or simplify that part. Don't ship it. |
| `mathutils` fails to import | Import `bpy` first. |

### For Roblox
Keep each mesh under 20,000 triangles and export FBX. Set the color, normal, roughness and metalness pictures on a `SurfaceAppearance`. Roblox takes them as separate pictures, so split the packed map.

## Files
Get these with `get_skill` and save them unchanged in one folder: `hs_cad.py` (shapes, rounded edges, exact meshes), `hs_blender.py` (materials, lights, renders, collision test), `example.py`. Run `example.py` first: it writes `latch.png` and tests a sliding latch. If that works, build on it.
