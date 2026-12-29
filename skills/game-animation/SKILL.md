---
name: game-animation
description: Rig a game character in Blender and make its moves, such as idle, walk, attack, hit and death, with a script that measures sliding feet, bad loops and torn skin. Use after game-characters, or to fix a move that looks wrong.
metadata:
  title: "Rig and animate"
  group: "Games"
  about: "Gives a character a skeleton and weighty moves, then measures them for sliding feet, bad loops and torn skin."
  example: "Rig my beetle knight and give it an idle, a walk and a heavy attack."
---

# Rig and animate

Everything here runs in Blender on the person's computer. Work at 30 frames per second, in meters.

## 1. Skeleton
1. Check directions first: which way is up, and which way the character faces, in Blender and in the engine. Many "broken" imports are only turned.
2. Use Rigify, which comes free with Blender. Set every deforming bone to **one** B-Bone segment, because engines don't bend bones.
3. Export a plain game skeleton that follows the Rigify one, without the control bones.
4. Stay at 50 deforming bones or fewer, and four bones per point. From far away, a hand needs a thumb and one block of fingers.
5. Add a bone only for something that visibly moves, such as a jaw, cape or tail.

**Weights.** Helmets, plates and weapons follow one bone, at full weight. Skin blends over a wide, smooth area. A held item gets its own bone, so the character can drop it.

**Pose test.** Raise the arms, crouch, twist and make a fist. Look closely at shoulders, elbows and hips. Fix weights now, before any animation.

## 2. Get a reference
Moves copied from a moving reference look far better than moves imagined from text. In order of choice:
1. A video the person filmed or may use.
2. `generate_video` with a picture of this character as the first frame. Ask for one action, a camera that doesn't move and the whole body in view. Two seconds is enough. It often gets hands and weapons wrong, so use it for timing and big poses only.
3. Mocap, such as Mixamo. It is free but needs an Adobe account.

Write down the frame of each main pose: start, wind-up, contact, settle, end. Put the frames beside the 3D view while you work.

## 3. Make the moves
Start with **idle**. Its first frame is the home pose. Every single move starts there and returns there, except death.

| Move | What makes it work |
|---|---|
| Idle | The chest breathes, weight shifts, the eyes or head look around. Parts don't all stop on the same frame |
| Walk | Planted feet stay still on the ground. Hips dip and turn. A heavy body takes slower steps |
| Attack | Clear wind-up, very short strike, held contact, visible settle |
| Hit | The biggest movement is on the first frame. Getting back takes longer |
| Death | Bigger than a hit. The body falls faster and faster, then lands and settles |

**Attack timing at 30 frames per second:**
- Pull the weapon back at least a third of the body's height.
- Wind-up to contact: up to 4 frames for a light character, up to 9 for a heavy one. Contact comes within about 0.8 seconds.
- The strike is the fastest thing in the move. The tip covers at least half its path in the last 3 frames before contact.
- Hold contact for 2 to 3 frames, with the weapon outside the body's outline. Mark this frame as the `hit` event.
- Then settle: the body sinks, the head follows, the weapon bounces a little.

**Weight.** Hips start 2 to 3 frames before the arms. Loose parts follow late. Move in curves. In the air, height follows gravity.

**Too many keys** make motion stutter. Key the main poses, smooth between them, and delete keys that only pass through.

**Crowds.** Make 2 or 3 walks for enemies that come in groups. In the engine, vary speed by 0.92 to 1.08 and size by 0.95 to 1.05. Scale movement speed by both, or feet will slide.

## 4. Measure
Export a `.glb` with one track per move, then run the script next to this file:

```
blender -b --factory-startup --python-exit-code 1 -P check_motion.py -- hero.glb --loops idle,walk --speed walk=1.4 --hold death
```

`--speed` is how fast the game moves the character, in meters per second. The script prints each result and fails on:

| Check | Limit |
|---|---|
| Planted foot slides | 1 mm per frame |
| Loop doesn't close | 2 mm |
| Single move doesn't start, or end, in the idle pose | 1 mm |
| Anything under the floor | 5 mm |
| Deforming bones, bones per point | 50, 4 |

It also warns about stretched skin. It can't see an arm going through the body or a weapon leaving the hand. For those, render the contact frame and two frames either side, from the front, side and back.

Don't raise a limit to pass. If you have to, say so and why.

## 5. Judge it like a player
Watch at the game camera, at game size and full speed. Then look at the wind-up, contact and fallen poses as black shapes. If a pose turns into a blob, change the pose, not the timing. Use `critic-loop` for a second opinion, then import into the test room and check it all again. Add impact with `game-feel`.

## Credit
Based on Lucca Cerf's work: [a reference video beside the rig](https://x.com/luccacerf/status/2120305718939021566) and the MIT-licensed [character factory](https://github.com/luccacerfz/character-factory-skills) and [code-built character](https://github.com/luccacerfz/code-built-character-skill), where most of these limits come from. Those go much deeper. The script and text here are our own. Lucca did not review them.
