---
name: roblox-mesh-cleanup
description: Use when a 3D model (.glb from image-to-3D, or any dense mesh) needs fewer triangles, cleaner topology, better paint, or has to fit Roblox. Runs Blender without a window.
metadata:
  title: "Clean up a model for Roblox"
  group: "3D"
  about: "Cuts the triangle count, tidies the surface and paint, and makes the model fit the limits of Roblox."
  example: "Get this .glb ready for Roblox."
---

# Make a 3D model light and clean for Roblox

If you are reading this through LocalField, get `cleanup.py` with `get_skill` and save it unchanged.

Needs [Blender](https://www.blender.org/download/) 4.2 or newer. Ask before installing it.

## 1. Reduce and rebake (start here)

```
blender -b --factory-startup -P cleanup.py -- model.glb cleaned --tris 8000 --tex 1024
```

Windows: `& "C:\Program Files\Blender Foundation\Blender <version>\blender.exe" -b ...`. Mac: `/Applications/Blender.app/Contents/MacOS/Blender -b ...`.

It remeshes first, then reduces, then bakes color, normal, roughness and metal from the original onto the light copy. It writes an `.fbx`, the texture pictures, and `before.png` / `after.png`.

Pick the triangle count by size on screen. Roblox allows 20,000 per mesh.

| Thing | Triangles |
|---|---|
| Small prop (crate, pickup) | 1,000 to 3,000 |
| Medium prop (chest, lamp post) | 4,000 to 8,000 |
| Large or important model | 10,000 to 20,000 |

## 2. Look before you say it worked

Open `before.png` and `after.png` side by side. Thin parts (railings, antennas, ropes) are the first to break or vanish. If they do, raise `--tris`, or remove them and remake them as simple shapes. Look from the back and underneath too. Then tell the person what changed, including what got worse.

## 3. Better paint

Baking keeps the original paint, including its blur and painted-in shadows. To improve it:

- Make a clean material per part (wood, stone, metal) with one flat base color and its own roughness. Let real edges and small bevels make the detail, not painted shading.
- Select faces by part in a Blender script, assign the material, bake the color map again.
- Avoid noise, speckle and large tone patches. They read as dirt or camouflage.
- If the picture used to make the model had strong shadows, make a new picture with flat, even light and generate the model again.

## 4. When to rebuild instead

For hard-edged things (weapons, machines, vehicles, crates), cleanup cannot make AI meshes crisp. Model them as real solids with the `hard-surface-cad` skill. Use image-to-3D plus this cleanup for rocks, plants, creatures and other organic shapes.

- Simplify separate parts separately, giving bigger parts more triangles.
- Delete faces that can never be seen.
- For symmetrical characters, reduce one half and mirror it.
- Characters: at most 4 bones per vertex.

## 5. Into Roblox Studio

File, Import, choose the `.fbx`. Check size and direction, and that the textures show. For PBR, set the four pictures on a `SurfaceAppearance` under the mesh.
