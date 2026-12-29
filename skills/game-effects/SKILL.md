---
name: game-effects
description: Design game effects such as slashes, spells, explosions and trails from a short video, then rebuild them as real-time shaders and particles. Use for any visual effect that has to run inside a game.
metadata:
  title: "Game effects"
  group: "Games"
  about: "Pictures a slash, spell or explosion as a two-second video, then rebuilds it to run live in your game."
  example: "Make a frost slash for my sword and rebuild it for Unity."
---

# Game effects

The video is a target, not the effect. Playing a video in the game looks flat and can't react. Rebuild what it shows with shaders and particles.

## 1. Describe it in beats
One effect, one short line for each:
- **Build-up.** Where it gathers and how the player sees it coming.
- **Peak.** The one bright frame, on the hit.
- **Aftermath.** What drifts, cools or fades.

Name material, color, direction and speed: "Pale blue frost races from the hilt to the tip, then breaks into slow falling flakes." Give each element one main color, so players learn what it means.

## 2. Make the reference
1. `generate_image`: the weapon or caster at the start, side view, dark plain background.
2. `generate_video` with that picture, `seconds` at its shortest, `quality: "draft"`. Ask for a still camera and one effect. Make a few and let the person pick.
3. Take out the frames, for example with `ffmpeg -i clip.mp4 frames/%03d.png`, or in Blender if ffmpeg is missing.
4. Write a timing table: frame, what appears, size next to the body, color, brightness.

The local video model is small. It is good for color, flow and mood, but it often bends the weapon. Ignore those parts. No clip good enough? Draw the beats as three pictures with `edit_image`.

## 3. Rebuild it in layers
Build one layer at a time, each with an on and off switch:

| Layer | How |
|---|---|
| Glow running along a blade | Give the blade a value `h` from 0 at the hilt to 1 at the tip. Move `front` from 0 to 1. Brightness is `exp(-90 * abs(h - front))`. A smaller number than 90 makes a wider band |
| Slash or trail | A ribbon through the last positions of the hilt and the tip, fading with age |
| Orbiting bits | Turn them around the crystal or hand itself, not the middle of the character |
| Flash | One star or disc, at full size on the hit frame, gone in about 4 frames |
| Sparks, smoke, flakes | Particles with drag and gravity. A few large ones read better than many tiny ones |
| Mark on the ground | A flat decal that cracks or glows, then fades |

Attach each layer to a bone or a point on the weapon, never to a fixed place in the world. Dust and smoke then stay behind in the world.

Need a texture? `generate_image` on a black background for glowing things, or `remove_background` for leaves and debris. Need a solid piece, such as an ice shard? Use `make_3d`, or a few flat faces in Blender, which often look cleaner.

## 4. Time it to the move
- The brightest frame is the `hit` frame of the animation, exactly.
- For a big spell, use three beats: call, strike, rain of small impacts.
- A flash can't save a weak pose. If the hit doesn't read with effects off, fix it in `game-animation`.

## 5. Check
1. Put reference and game side by side at the same moments: build-up, peak, aftermath.
2. Look at the real game camera and size. Is the target still visible? Does pale color wash out to white on bright ground? Use a stronger color, not more brightness.
3. Fire it ten times at once. Watch the frame time, and cap the particles.
4. Interrupt it: the caster dies, the target dies, the scene restarts. Nothing may stay behind.
5. Offer a setting with less flashing. Avoid more than three flashes a second.

## Credit
Based on Lucca Cerf's [video to real-time effects](https://x.com/luccacerf/status/2134288885513633902) and [side-by-side comparisons](https://x.com/luccacerf/status/2134857200317469080). Lucca uses paid video models, which follow a prompt more closely than the local one. Written in our own words. Lucca did not review it.
