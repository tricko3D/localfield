---
name: gate-3d-workflow
description: Start here for any 3D asset. Says when to use the gate's image-to-3D, when to use Python CAD and Blender, and how to combine them.
metadata:
  title: "3D from start to finish"
  group: "3D"
  about: "Picks the right way to make a 3D object: from a picture, from exact geometry, or both together."
  example: "Make a treasure chest I can use in my game."
---

# LocalField, CAD and Blender together

The gate runs on a friend's graphics card and makes pictures, 3D models and speech. CAD and Blender run on the person's own computer and make or fix shapes exactly. Use each for what it is good at.

| What they want | Use |
|---|---|
| Characters, creatures, plants, rocks, food, statues | Gate: picture, then `image-to-3d-draft`. Then the `roblox-mesh-cleanup` skill. |
| Weapons (such as "a sci-fi AK-47"), vehicles, machines, crates, doors, anything with straight edges or moving parts | The `hard-surface-cad` skill. Use a gate picture as the reference. |
| A character that has to move, or a whole game | The `game-characters` or `make-a-game` skill. |
| Both, such as a robot with a plant on it | Make each part its own way, then join them in Blender. |

Not sure? Try a draft from the gate first. It takes about a minute. If edges look melted, switch to CAD.

## The gate route
1. `submit_job` with `txt2img`. Ask for one object, whole object visible, soft even light, plain white background. Strong shadows get baked into the model.
2. Show the picture and let the person pick or change it before making 3D.
3. `submit_job` with `image-to-3d-draft` and the picture as `job:<job id>/<filename>`. Only use `image-to-3d-high` once the draft is right.
4. Download the `.glb`, then follow `roblox-mesh-cleanup`.

## The CAD route
1. Make one or two reference pictures with the gate: side view, plain background. They guide the design. Never paste them onto the model.
2. AI pictures contain parts that make no sense. Fix those in the design and say what you changed.
3. Follow `hard-surface-cad`.

### Example: "I want to make a sci-fi AK-47"
Do not send this to image-to-3D. It would melt the barrel, magazine and rails into one lump, and nothing could move. Say in one line that you are using CAD and Blender because it is a hard-edged prop with moving parts, then:

1. **Look.** Make two or three side-view pictures with the gate ("sci-fi rifle game prop inspired by an AK-47, side view, plain white background, no text or logos"). Let the person pick one.
2. **Parts.** List them before modeling: receiver, barrel, handguard, stock, grip, curved magazine, trigger, charging handle, sight, glowing energy cell. For each, note what it touches and whether it moves. It is a game prop, so design for looks and animation only.
3. **Size.** Measure the hand of the character that will hold it, and scale the grip to fit.
4. **Model.** One function per part with `hard-surface-cad`. Leave real gaps between panels, and round the edges last.
5. **Check movement.** Slide the magazine and charging handle through their travel and run the collision test.
6. **Materials.** Two or three clean ones, such as dark metal, painted panels and one glow color.
7. **Export.** A coarser mesh under 20,000 triangles, moving parts kept separate, then FBX.

Show a render after steps 4 and 6, so the person can change direction early.

## Keep one look
Use the same style words in every prompt, and reuse the same few colors and materials in Blender, so gate models and CAD models look like one game.

## Before you say it is done
Render front, back, side and three-quarter views and look at them. Report the triangle count, and say plainly what you did not test, such as Roblox Studio.
