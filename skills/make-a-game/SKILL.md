---
name: make-a-game
description: Start here for a game, or a big part of one. Plans a small playable piece first, then says which skill to use for characters, animation, effects, places, screens, impact and review.
metadata:
  title: "Make a game"
  group: "Games"
  about: "Starts with 30 seconds that are fun to play, then builds the characters, places, effects and screens around them."
  example: "Plan a small arena game about a lighthouse keeper fighting sea monsters."
---

# Make a game

Build the most satisfying 30 seconds first. A long game made of dull moments stays dull.

## 1. Agree on the small piece
Ask only what you can't guess, then write one page:
- **Move.** The one thing the player does all the time, such as a sword swing or a dash.
- **Camera.** Its angle, and how tall the hero is on screen in pixels. Every later check uses these two numbers.
- **Look.** Two or three games or artists the person likes, and what to take from each: pace, color, shape or impact. Take the principle, not the design.
- **Engine.** Use the one they have. If they have none, suggest one and say why.
- **Stop.** A round limit and a time or cost limit.

## 2. Make it fun in grey
Boxes and capsules, no art. Get moving, attacking, hitting and dying right with `game-feel`. Let the person play it before you make any art.

## 3. Settle the look once
Use `generate_image` for two or three pictures of real gameplay, seen from the game camera. Let the person pick one. Write down its shapes, three or four main colors, one accent color and the light. Every later prompt uses these same words.

## 4. Split the work
Keep four folders, so each task reads only what it needs:

| Part | Holds | Skill |
|---|---|---|
| Characters | Models, skeletons, moves | `game-characters`, then `game-animation` |
| Places | Terrain, buildings, props | `game-environments` |
| Engine | Controls, combat, effects, sound, screens | `game-feel`, `game-effects`, `game-ui` |
| Game | Rules, levels and joining the parts | This one |

Make one hero, one enemy and one place first, all the way into the game. The second of each is much faster, because the problems are known.

## 5. Build a test room
One plain scene with a button for each thing: spawn, walk, attack, get hit, die, slow motion, next frame, silhouette view. Every new asset goes there first, to check its size, direction, moves and collisions.

## 6. Improve, don't add
Once it plays well, run `critic-loop`. In each round, make what exists better. New features wait until the person asks.

## Keep notes
Save a `state.json` for each character or place: what is done, the measured numbers, and what is next. Another session can then carry on.

## Good to know
- Everyone shares the gate, and jobs wait in line. Make a draft, show it, and only then make the high quality one.
- There is no local tool for music or sound effects, and none that rigs a character by itself. The other skills say what to do instead.

## Credit
Based on what Lucca Cerf (@luccacerf) shares about making games with AI: [the 30-second slice](https://x.com/luccacerf/status/2082153000437522623) and [splitting a project in four](https://x.com/luccacerf/status/2121407922395619381). Written in our own words for LocalField. Lucca did not review it.
