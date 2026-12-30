---
name: bloodshot-character-pipeline
description: End-to-end code-first 3D character production pipeline using Bloodshot (Blood 0.0.23), SDF/loft/sweep sculpting, 100% procedural 2048 px PBR texture rasterization (no image projection), rigging and skinning with FBX or glTF export for any engine, and OpenCV/SciPy measured visual QA with locked cameras, silhouette IoU, contour distance, Lab ΔE heatmaps, normal/depth passes, defect crops, and held-back final views. Use when building, rebuilding, painting, rigging, or visually verifying any 3D character in Bloodshot that has to match a design.
metadata:
  title: "Characters built in code"
  group: "3D"
  about: "Turns a character design into a rigged, game-ready 3D model with Bloodshot and Blender, with painted textures and measured checks against the design."
  example: "Build this character sheet as a rigged 3D character in Bloodshot."
---

# Bloodshot Character Pipeline & Measured Visual QA

A complete, deterministic workflow for turning 2D character design sheets into game-ready, rigged, quad-clean 3D characters for any engine using **Bloodshot 0.1.1 / Blood 0.0.23**, **Blender 5.3+**, and **OpenCV + NumPy + SciPy** measured visual QA.

## Before you start

**This skill needs the [Bloodshot skill](https://github.com/anomalyco/bloodshot/blob/v0.1.1/skills/bloodshot/SKILL.md) from [Anomaly](https://github.com/anomalyco/bloodshot)** (MIT license). That one teaches Bloodshot itself, and this one adds the character steps. Its guides point to files in the Bloodshot repo, so get the whole repo. Ask the person before you install anything.

```sh
git clone --branch v0.1.1 https://github.com/anomalyco/bloodshot
cd bloodshot
./scripts/bloodshot setup
```

Then read `skills/bloodshot/SKILL.md` there. For what each system needs, see its [setup guide](https://github.com/anomalyco/bloodshot/blob/v0.1.1/docs/setup.md). Windows support is experimental.

---

## 1. Core Rules & Hard Constraints

1. **Read-only upstream repos**: Never modify the Bloodshot repo or the folders with the designs. Copy only `workspace.blood`, `pkg/`, and `src/` (~24 MB) once into `<work_root>/_ws/`, remove `"tools"` from `workspace.blood`, keep `copper_relay.blood` and `celadon.blood` in `_ws/src/examples/flagship/`, and set `BLOOD_CACHE_DIR=<work_root>/_cache` (strictly *outside* `_ws/`).
2. **Never cheat the match**:
   - **Painting**: Never project, sample, or copy pixels from reference PNGs onto the mesh. Every gradient, crevice warmth, vein, pore, stitch, weave, and pattern must be pure procedural math in 3D/UV space.
   - **QA**: Never raise a score by moving a locked camera, changing focal length/lighting, cropping, editing reference masks, or hiding a defect.
   - **Honesty**: Never claim something was checked if you did not inspect the render or measure the number. If metrics improve while the picture looks worse, trust the picture and revert.
3. **Heat & disk space**: Run **one** heavy build or render at a time. Keep working stills ~700 px; don't render video unless the person asks for it. Delete compiled binaries (`*.bin`) and scratch `model.glb` / temp PNGs after each character finishes.
4. **Local files only**: Deliver the model (FBX or GLB), 2048 px textures, and `joints.json`. Do not open the game engine or upload anything unless the user asks.
5. **100% design fidelity**: Match proportions, silhouette, colors, clothing folds, muscles, fingers, toes, and expression. Add nothing (no invented noses/props), leave nothing out, redesign nothing. No baked directional shadows or highlights in `Color.png`.

---

## 2. Coordinate System & Isolated Build Command

- **Bloodshot**: Right-handed, `1 unit = 1 m`, `+Y` up, `+Z` front, `+X` character-left (viewer-right in front view).
- **Blender (after glTF import)**: Automatic `+90°` X-rotation maps `(x, y, z)_blood -> (x, -z, y)_blender` (`-Y` front, `+Z` up, `+X` character-left, `det = +1`, winding preserved).
- **Target engine**: Look up its up axis, front axis, and unit before exporting. Convert once, at export, and never by hand in the middle of the pipeline.
- **Scale**: Fixed distances in this guide, such as `0.008` and `1e-4`, were tuned on characters several units tall. Scale them down for a smaller one.

Compile in the isolated workspace (cold compile ~35s, incremental ~8s):

```sh
BS_TC=/path/to/bloodshot-0.1.1/.toolchain/blood-0.0.23-f3fc22cb0
cd <work_root>/_ws
BLOOD_CACHE_DIR=<work_root>/_cache \
BLOOD_STD_STORE="$BS_TC/bin/std-store" \
  "$BS_TC/bin/blood" build bloodshot.<film>.main -o <char_dir>/<film>.bin
```

Expose `FilmParams` (`yaw`, `zoom`, `lift`, `spp`, `export`) so camera previews need no rebuild and `--export-glb model.glb --at f0 --set export=1` exports strictly the deterministic character meshes (`part_0 .. part_N`) without studio backdrop or lights.

---

## 3. Code-First 3D Sculpting in Blood (`<film>.blood`)

### Step 1 — Look & Measure
- Open the front design (**this decides**), then the three-quarter view, the face close-up, and any other views you have. Use an older model or render only for back/side proportions, never for broken faces.
- Agree on the skeleton now: joint positions, bone names, and pose. Save them in `joints.json`, so the sculpt is built on the real joints.
- Write a parts list in `notes.md`: every piece, color, roughness family, and proportions as shares of total height / head width.

### Step 2 — Build Order & Geometry Choices
Build in order: torso/body core → limbs + hands/feet on exact `joints.json` joints → head/face → crown/hair → clothes → small hard parts (glasses, brows, straps, buttons, drawstrings, chains).

| Feature | Recommended Bloodshot Builder | Key Rules |
|---|---|---|
| **Arms + hands + fingers** | `SdfGrid` (`SdfMesher.SurfaceNets`, `sdf_smin_cubic`) | **Never** glue sphere palms + tube fingers onto a cylinder. Blend shoulder → forearm → wrist → cupped palm → thumb webbing → curved tapered fingers into one seamless watertight SDF mesh. |
| **Legs + ankles + feet + toes** | `SdfGrid` (`SdfMesher.SurfaceNets`, `sdf_smin_cubic`) | Blend calf → ankle → arched instep → heel → forefoot → graduated toes into one seamless mesh. Keep floor contact strictly `Y >= 0.0`. |
| **Straps / organic joints / folds** | `SdfGrid` (`SurfaceNets`) or sculpted loft | Hug straps tightly to the foot/body with zero floating side loops. |
| **Torso / head core** | Custom parametric lathe grid (`Mesh3D`) | Sculpt mouth groove + subtle forward lip/pout protrusion directly into vertices; weld UV-seam normals. |
| **Repeated scales / studs / feathers** | One closed `append_scale(...)` helper on staggered grid | Conform to analytical `body_point(theta, y)` and outward `body_normal = p_t.cross(p_y)`. |
| **Leaves / hair locks / ribbons** | `mesh_loft(rings, LoftSpec { closed_u: true, cap: true })` | Cup cross-sections gently; always run signed-volume `ensure_outward`. |
| **Glasses rims / collars / belts** | `mesh_loft(..., LoftSpec { closed_u: true, closed_v: true })` | Avoids closed-sweep non-manifold cap welding. |
| **Eyeballs** | Custom front-projected UV sphere (`>= 24 × 14`) | Avoids polar pinching; clean planar UV on front hemisphere for crisp mipmaps. |
| **Small spheres** | Custom `globe(r, around, stacks)` lathe | **Never** use `Mesh3D.sphere(r, 1)` (960 tris) or `subdiv=2` (3,840 tris). |

### Critical Blood / SDF Gotchas
- **SDF bounding box**: Keep the zero isosurface strictly inside `grid.min .. grid.max` by `>= 2` voxel steps on all 6 faces, or `SurfaceNets` leaves open boundary edges on the clipped wall. Recompute smooth analytic normals with `bloodshot.sdf_recompute_normals(field, mut m, 0.008)`.
- **Mirroring**: `mesh_transform(mut m, (Transform3D {}).scaled(-1.0, 1.0, 1.0))` automatically flips triangle winding when `det < 0`.
- **Blood 0.0.23 syntax**: No `let mut` (pass `mut x` at call site); no Rust `|x|` closures (use `priv fn` or `{ x => ... }`); structs holding `Material3D` cannot derive `Copy` (store `MeshId`/`Map3D` in the rig struct and build `Material3D` inside `expose()`).
- **Studio preview**: Rotate cyclorama backdrop and 3-point lights by `yaw` so back/3/4 renders are never occluded.
- **Triangle budget**: Set it from the target engine and how close the camera gets. For a hero character, ~26k–34k tris in Bloodshot leaves room to stay `< 36,000` after packaging. Check whether the engine also limits triangles per mesh.

---

## 4. 100% Procedural 2048 px PBR Atlas (`finish.py`)

Never settle for 1-pixel flat color swatches on hero characters.

1. **Non-overlapping 2048 × 2048 UV layout** (`>= 20–24 px` dilated gutters):
   - **Eyes (Left & Right)**: dedicated `>= 384 × 384 px` islands each (at `128 px` mip, each eye is still `>= 24 × 24 px`, keeping irises and pupils razor-sharp).
   - **Patterned garments & face core**: large cylindrical/planar regions (`~1200 × 560` / `~776 × 560`) with safe seam-wrap handling (never let shifted seam UVs overflow into adjacent tiles).
   - **All other parts** (scales, crown/hair, limbs, shoes, glasses, brows, lids, straps, accessories): dedicated rectangular tiles unwrapped via `bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.04)`.
2. **3D Texel Rasterizer (pure NumPy)**:
   - Rasterize every triangle onto `2048 × 2048` buffers via barycentric interpolation: `pos_map` (3D world coords), `norm_map` (unit normal), `part_map` (part ID), `uv_local`, and `painted` mask.
   - Evaluate vectorized procedural rules per part:
     - **Color (`sRGB`)**: botanical/anatomical gradients (e.g., leaf base forest → sunny lime tip; upper face sunny gold → warm lower honey), crevice vs. crest pigment variation (pure pigment, no directional shadows), 3D FBM micro-grain/pores, and crisp anti-aliased SDF patterns (palm fronds, stripes, stars, flames, stitch grooves).
     - **Roughness (`Non-Color` linear)**: eyes/wet/lenses/metal `0.06–0.16`, polymer/rubber/leather `0.34–0.52`, stylized skin/waxy leaves `0.42–0.58`, matte cloth/fur/brows/rope `0.64–0.82`, with subtle `±0.03–0.06` procedural breakup.
     - **Normal (`Non-Color`, neutral `(0.5, 0.5, 1.0)`)**: compute scalar procedural `height_map` per part (pores, leaf veins, woven cloth, waistband/hem stitch grooves, braided cord, footbed grip), differentiate `dh/dx`, `dh/dy` strictly masked inside `painted` pixels of the same part (zero seam spikes), normalize `(-dh/dx, -dh/dy, 1.0) * 0.5 + 0.5`.
     - **Metalness (`Non-Color`)**: `0.0` dielectrics, `1.0` bare metal only.
     - **Emissive (`sRGB`)**: only if parts glow in the design.
3. **Gutter dilation**: Run `24–32` iterations of 4-neighbor dilation on `Color`, `Roughness`, and `Metalness` (keep `Normal` flat blue outside islands) to prevent black mipmap bleeding at `256` and `128 px`.

---

## 5. Rigging, Quads & Export (`finish.py`)

1. **Cleanup & quads (`>= 90%`)**: For each character solid in the GLB (skip backdrop and lights), apply `matrix_world`, run `remove_doubles(1e-4)` + `dissolve_degenerate(1e-5)`, ensure outward winding, assert `0` non-manifold edges, then run UV-preserving `bmesh.ops.join_triangles(bm, faces=bm.faces, angle_face_threshold=1.2, angle_shape_threshold=3.1)`.
2. **Skeleton**: Build the armature from `joints.json`. Use the bone names, hierarchy, and rest pose the target engine or its animations expect.
3. **Weights (`<= 4` bones/vertex)**:
   - Start from Blender's automatic weights, or transfer them from an already rigged character with similar proportions. **Warning**: Check the joint heights first. On compact characters the head joint can sit below the upper arms, so tag rigid head parts by part ID rather than a blind height cutoff.
   - **Armpits & hands**: Blend deep shoulder roots smoothly with the nearest torso vertex; lock hands cleanly to the hand bones.
   - **Shins & feet**: Lock shoes + feet below the ankle to the foot bones; give the shin between ankle and knee a real lower-leg weight peak, so knees and ankles bend in the right place.
   - **Rigid loose solids**: Group each disconnected accessory (scales, buttons, buckles, glasses, drawstring) via `connected_components` and assign ONE uniform weight from its anchor vertex on the underlying body/cloth mesh.
   - **Draped cloth & hems**: Let shorts/skirts/jackets and the limbs underneath share one smooth weight field, so nothing pokes through when the character runs.
   - Prune to top 4 weights, zero `< 0.02`, normalize rows to `1.0`.
4. **Split only if the engine needs it**: If the character must be several meshes, cut along the joints. Both sides of a cut keep identical positions, normals, and weights, or a seam opens when it bends.
5. **Export & checks**:
   - Export FBX or GLB in the engine's scale and axes, and write `joints.json` next to it.
   - Render `bend_check.jpg` (idle, walk, run, and sprint, or extreme test poses if there are no animations, across 5 angles) and `mip_check.jpg` (`2048`, `256`, `128 px`).
   - **Seam check**: Vertices that share a position across a cut have the same weights (largest gap `0.0`), and no vertex uses more than 4 bones.
   - **Read-back**: Import the exported file into an empty scene and compare mesh count, bone count, UV layers, and vertex positions (`most_moved <= 1e-5` after undoing the export scale).

---

## 6. Measured Visual QA Loop (OpenCV + NumPy + SciPy)

Install once: `python3 -m pip install --user --break-system-packages opencv-python numpy scipy`.

### The two scripts
This skill doesn't include them. Write both in `<char_dir>/qa/` before Round 00, then keep them unchanged for all rounds so the numbers stay comparable:
- `qa_render.py <round> [--held-back]` runs in Blender. It loads the exported model with its textures and renders the views in `cameras.json`, plus the normal, depth, and isolated-part passes. It renders the held-back views only with `--held-back`.
- `qa_analyze.py <round> [<previous round>]` runs in Python. It compares the renders with `refs_frozen/`, then writes `metrics.json`, `diagnostic_sheet.jpg`, and `defect_crops.jpg`, with the change since the previous round.

### Setup & Locking (Round 00 — Before Any Edits)
1. Save every round in `<char_dir>/qa/round_NN/`: `renders/`, `diagnostic_sheet.jpg`, `defect_crops.jpg`, `metrics.json`, `mesh_check.json`, and `note.md`.
2. **Reference angle inventory**: List the exact angle of each reference (`front`, `tq`, optional `face`). Only score renders against references from the **same angle**. For angles with no reference (`side`, `back`), set `"reference": null` and check only for regressions against the previous round.
3. **Freeze `qa/cameras.json` & `qa/refs_frozen/`**:
   - Match working camera distance, focal length (fit it for each reference, since two views of the same design can need different lenses), yaw, elevation, resolution, and neutral 3-point lighting to the references once on Round 00, then freeze them.
   - **Mask gotcha**: When filling holes on a black-background reference where the character touches top/bottom borders, pad the inverted mask by `1 px` before `cv2.floodFill` so border-trapped background is never filled as foreground. For light-gray studio references, floodfill from all 4 borders in Lab space and exclude desaturated floor shadow pixels near the bottom.
   - Define **3 held-back views** with different angles and lighting (e.g., low warm 3/4, elevated cool-rim back 3/4, raking-light macro face). **Never render them during iteration.**

### Seven Diagnostics Per Round
1. **Silhouette**: Binary masks → **IoU** and symmetric **contour distance** (`mean`, `p95`, `max` px via `scipy.ndimage.distance_transform_edt`), plus 2 px outline overlay (green = ref, magenta = render).
2. **Difference heatmap**: Aligned Lab ΔE (`cv2.COLORMAP_TURBO`) + per-region mean ΔE. Confirm shape vs. lighting/albedo before editing.
3. **Geometry passes**: World-space **Normal** pass (`front` + `face_zoom`) and **Depth** pass (`front`) to reveal dents, lumps, and mouth/lip relief hidden by textures.
4. **Isolated parts**: Render head, torso, arms/hands, and legs/feet separately to catch hidden intersections or broken inner caps.
5. **Defect crops**: Enlarged side-by-side `REF | REN | DIFF` crops of the worst zones (face/mouth, hand, foot/shoe, crown/hair, outfit/waist).
6. **Turnaround sheet**: Front, 3/4, side, and back together so fixing one angle never quietly breaks another.
7. **Mesh check (`mesh_check.json`)**: Triangles, quad share, welded open/non-manifold edges, degenerate faces, bounding box, and center depth profile.

### Iteration Loop
1. Run **Round 00** on the current model and list ranked errors before changing anything.
2. Each round (`round_01` .. `round_08`):
   - Name the 1–2 largest measured errors with location and pixel size.
   - Work **large to small**: proportions → silhouette → main forms & limbs → face/mouth/eyes → accessories & seams → surface detail & materials.
   - Fix the 3D cause, re-package, re-render with locked cameras, and run `qa_analyze.py <round_N> <round_N-1>`.
   - Inspect **only** the 2 combined sheets (`diagnostic_sheet.jpg`, `defect_crops.jpg`) + `metrics.json`.
   - Keep the edit **only** if the target error improved and no other angle got clearly worse; otherwise revert.
   - **Stop** after **8 rounds**, or after **2 consecutive rounds with no real improvement**, and report what is blocking it.
3. **FINISH**:
   - Render the **3 held-back views for the first time** (`--held-back`). Inspect all 3 and report any newly exposed defects honestly as findings/failures.
   - Regenerate final `sheet.jpg`, `bend_check.jpg`, and `mip_check.jpg` from the packaged PBR asset.

---

## 7. Acceptance Checklist & Handoff

Must be true before a character counts as done:
- Triangles within the agreed budget (total and per mesh), `>= 90%` quads, `0` welded open edges, `0` welded non-manifold edges, `Y >= 0.0`
- Bone names, joints, scale, and mesh split match what the target engine expects, `<= 4` weights/vertex
- Single UV layer, `2048 × 2048` `Color`, `Normal`, `Roughness`, `Metalness` (+ `Emissive` if glowing), zero baked shadows
- Mesh check, seam check, and read-back pass; `bend_check.jpg` shows zero tears/clipping in every pose; `mip_check.jpg` keeps eyes sharp at `256` and `128 px`
- Measured QA loop completed (`qa/round_00`..`round_NN`) + 3 held-back views inspected
- Scratch `*.bin` and `model.glb` deleted; `notes.md` and `STATUS.md` updated

**Deliver per character in `<work_root>/<character>/`**:
`export/` (FBX or GLB, textures, `joints.json`), `<film>.blood`, `finish.py`, `sheet.jpg`, `bend_check.jpg`, `mip_check.jpg`, `notes.md`, and `qa/` (`cameras.json`, `qa_render.py`, `qa_analyze.py`, `round_00`..`round_FINAL`).

**Batch orchestration**: Share one `_ws/` + `_cache/`, track progress in `STATUS.md`, build **one character at a time**, pause for user OK after the first hero character, then run the rest sequentially and produce a final overview sheet.
