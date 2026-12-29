"""Measures the moves of a rigged .glb: sliding feet, loops, start and end pose, floor, bones and stretched skin.

    blender -b --factory-startup --python-exit-code 1 -P check_motion.py -- hero.glb --loops idle,walk --speed walk=1.4 --hold death

Runs without a window and changes nothing. Prints one line per result, then a line of JSON. The exit code is 1 if a check fails.
"""
import argparse
import json
import os
import re
import sys

import bpy
import numpy as np
from mathutils import Matrix

ap = argparse.ArgumentParser(prog="check_motion.py")
ap.add_argument("model")
ap.add_argument("--home", default="idle", help="the move whose first frame is the home pose")
ap.add_argument("--loops", default="idle", help="moves that repeat, separated by commas")
ap.add_argument("--hold", default="death", help="moves that may end in another pose")
ap.add_argument("--speed", default="", help="meters per second for moves made on the spot, such as walk=1.4,run=4")
ap.add_argument("--feet", default="", help="foot bones, separated by commas. Default: every bone with 'foot' in its name")
ap.add_argument("--forward", default="0,-1", help="the way the character faces in Blender, as x,y")
ap.add_argument("--fps", type=int, default=30)
ap.add_argument("--max-bones", type=int, default=50)
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])

SLIDE, SEAM, HOME, FLOOR, TOUCH = 0.001, 0.002, 0.001, 0.005, 0.01  # meters
results = []


def report(ok, move, check, text):
    ok = None if ok is None else bool(ok)  # NumPy has its own bool
    results.append({"ok": ok, "move": move, "check": check, "text": text})
    print(f"{'PASS' if ok else 'WARN' if ok is None else 'FAIL'}  {move:<12} {check}: {text}")


def names(text):
    return [part.strip() for part in text.split(",") if part.strip()]


def finish():
    failed = sum(r["ok"] is False for r in results)
    print(json.dumps({"status": "fail" if failed else "ok", "failed": failed, "results": results}))
    sys.stdout.flush()
    os._exit(1 if failed else 0)  # Blender hides the exit code of a script otherwise


def stop(text):
    report(False, "-", "file", text)
    finish()


if not os.path.isfile(args.model):
    stop(f"no such file: {args.model}")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = args.fps  # set before importing, so keys land on whole frames
bpy.ops.import_scene.gltf(filepath=os.path.abspath(args.model))
rigs = [o for o in scene.objects if o.type == "ARMATURE"]
if len(rigs) != 1:
    stop(f"expected one skeleton, found {len(rigs)}")
rig = rigs[0]
skins = [o for o in scene.objects if o.type == "MESH" and any(m.type == "ARMATURE" and m.object == rig for m in o.modifiers)]
if not skins:
    stop("no mesh follows the skeleton")

# Weights. Bones that hold no skin don't count.
used, most, loose = set(), 0, 0
owner = []  # the strongest bone of every point, over all meshes
for obj in skins:
    groups = {g.index: g.name for g in obj.vertex_groups}
    for v in obj.data.vertices:
        held = sorted(((g.weight, groups[g.group]) for g in v.groups if g.weight > 1e-4 and groups[g.group] in rig.data.bones), reverse=True)
        used.update(name for _, name in held)
        most = max(most, len(held))
        loose += not held
        owner.append(held[0][1] if held else "")
report(len(used) <= args.max_bones, "-", "bones", f"{len(used)} hold skin (limit {args.max_bones})")
report(most <= 4, "-", "bones per point", f"{most} (limit 4)")
report(loose == 0, "-", "points without a bone", str(loose))

# The importer puts every move on its own track, on each object that moves.
tracks = {}
for obj in bpy.data.objects:
    if obj.animation_data:
        obj.animation_data.action = None
        for track in obj.animation_data.nla_tracks:
            track.mute = True
            if track.strips:
                tracks.setdefault(track.name, []).append((obj, track.strips[0]))
if not tracks:
    stop("the file has no moves")


def points():
    """Every skinned point in the world, at the current frame."""
    deps = bpy.context.evaluated_depsgraph_get()
    out = []
    for obj in skins:
        ev = obj.evaluated_get(deps)
        mesh = ev.to_mesh()
        co = np.empty(len(mesh.vertices) * 3)
        mesh.vertices.foreach_get("co", co)
        m = np.array(ev.matrix_world)
        out.append(co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])
        ev.to_mesh_clear()
    return np.concatenate(out)


def play(move):
    """The points of each frame of one move."""
    for obj in {obj for group in tracks.values() for obj, _ in group}:
        obj.animation_data.action = None
    for bone in rig.pose.bones:
        bone.matrix_basis = Matrix()  # or a bone without keys keeps its pose from the last move
    for obj, strip in tracks[move]:
        obj.animation_data.action = strip.action
        obj.animation_data.action_slot = strip.action_slot
    first = round(min(s.action_frame_start for _, s in tracks[move]))
    last = round(max(s.action_frame_end for _, s in tracks[move]))
    frames = []
    for frame in range(first, last + 1):
        scene.frame_set(frame)
        frames.append(points())
    return np.array(frames)


edges, start = [], 0
for obj in skins:
    pairs = np.empty(len(obj.data.edges) * 2, dtype=np.int64)
    obj.data.edges.foreach_get("vertices", pairs)
    edges.append(pairs.reshape(-1, 2) + start)
    start += len(obj.data.vertices)
edges = np.concatenate(edges)
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
rest = points()
rig.data.pose_position = "POSE"


def lengths(p):
    return np.linalg.norm(p[edges[:, 0]] - p[edges[:, 1]], axis=1)


def family(name):
    return {name, *(b.name for b in rig.data.bones[name].children_recursive)}


feet = names(args.feet) or [b.name for b in rig.data.bones if re.search("foot", b.name, re.I) and not (b.parent and re.search("foot", b.parent.name, re.I))]
for name in feet:
    if name not in rig.data.bones:
        stop(f"no bone called {name}. Bones: {', '.join(b.name for b in rig.data.bones)}")
soles = {name: np.array([o in family(name) for o in owner]) for name in feet}
speeds = {k.strip(): float(v) for k, v in (part.split("=") for part in names(args.speed))}
forward = np.array([float(n) for n in args.forward.split(",")])
forward /= np.linalg.norm(forward)
loops, hold = names(args.loops), names(args.hold)
for name in {args.home, *speeds, *loops} - set(tracks):
    if name != args.home or len(tracks) > 1:
        report(False, name, "file", f"no move with this name. Moves: {', '.join(tracks)}")

mm = lambda meters: f"{meters * 1000:.1f} mm"
gap = lambda a, b: float(np.linalg.norm(a - b, axis=1).max())
home = play(args.home)[0] if args.home in tracks else None
normal = lengths(rest)
for move in tracks:
    frames = play(move)
    low = frames[:, :, 2].min(axis=1)
    report(low.min() >= -FLOOR, move, "floor", f"lowest point {mm(low.min())} at frame {int(low.argmin())} (limit {mm(-FLOOR)})")
    if move in loops:
        seam = gap(frames[0], frames[-1])
        report(seam <= SEAM, move, "loop", f"first and last frame differ by {mm(seam)} (limit {mm(SEAM)})")
    elif home is not None:
        away = gap(frames[0], home)
        report(away <= HOME, move, "start", f"{mm(away)} from the home pose (limit {mm(HOME)})")
        if move not in hold:
            away = gap(frames[-1], home)
            report(away <= HOME, move, "end", f"{mm(away)} from the home pose (limit {mm(HOME)})")
    if move in speeds:
        # A foot that rolls from heel to toe still has one point at rest, so the calmest touching point counts.
        ground = np.append(forward * speeds[move] / args.fps, 0)
        for name, sole in soles.items():
            worst, planted = (0.0, 0), 0
            for i in range(len(frames) - 1):
                a, b = frames[i][sole], frames[i + 1][sole]
                down = (a[:, 2] < TOUCH) & (b[:, 2] < TOUCH)
                if down.any():
                    planted += 1
                    worst = max(worst, (float(np.linalg.norm((b - a + ground)[down][:, :2], axis=1).min()), i))
            if planted:
                report(worst[0] <= SLIDE, move, f"slide of {name}", f"{mm(worst[0])} per frame at frame {worst[1]}, down for {planted} frames (limit {mm(SLIDE)})")
            else:
                report(False, move, f"slide of {name}", "never touches the floor")
        if not soles:
            report(False, move, "slide", "no foot bone found. Name them with --feet")
    longest = [(lambda now: int(((now > normal * 2.2) & (now > normal + 0.015)).sum()))(lengths(p)) for p in frames]
    if max(longest):
        report(None, move, "skin", f"{max(longest)} edges stretch a lot at frame {int(np.argmax(longest))}. Look at it closely")
finish()
