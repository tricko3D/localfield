---
name: game-characters
description: Design a game character that reads at a glance, then build it from separate parts, a body plus each piece of clothing and gear, ready to rig. Use for heroes, enemies, bosses and creatures.
metadata:
  title: "Game characters"
  group: "Games"
  about: "Designs a hero or monster you recognize at a glance, then builds the body, clothes and gear as separate parts."
  example: "Design a beetle knight for my top-down game and make the 3D parts."
---

# Game characters

A mistake here costs minutes. The same mistake found after animating costs days. Finish each step before the next.

## 1. Brief
One page, before any picture:
- **Who.** One or two traits, each an adjective and a verb: "stubborn, charges head first". More than two won't be seen.
- **Shape.** One simple shape for the whole body: block for a brute, triangle for a caster, wide V for a hero. No two characters in the same game share one.
- **Signature.** One big prop or feature, at least a third of the body's height, that sticks out of the outline.
- **Colors.** Three or four, plus one accent. Neighboring areas differ clearly in brightness, and the body stands out from the ground.
- **Loose parts.** One to three things that swing, such as a cape, tail or beard. Draw each as one thick mass.

For a stylized game, push it: head a quarter to a third of the height, hands about 1.3 times real size, thick straps, no thin bits.

## 2. Concept picture
1. `generate_image` with the project's style words. Make a few and let the person pick.
2. **Silhouette test.** Shrink the picture to the hero's height on screen, or 64 pixels if unknown. Fill the character with black. Can you still tell who it is, next to the other characters? If not, change the shape. More detail won't help.
3. Detail smaller than two pixels at that size does not exist in the game. Make it bigger or remove it.
4. With a camera from above, the player sees head, shoulders, back and weapon. Put the identity there. The face is for close-ups.

## 3. Build pictures
Use `edit_image` on the chosen concept.
- **Body.** T-pose, arms straight out, fingers apart, hands empty, plain tight underlayer, no armor or loose clothes, even light, white background. Open the mouth a little if the character will bite or shout.
- **Views.** Run `character-sheet` for front, side and back. Add a top view with `edit_image`. Count the fingers and check that marks stay on the same side.
- **Each part alone.** Helmet, chest, skirt, boots, weapon, shield: one picture each, one object, no person inside. For a pair, make one and mirror it.

Ask for matte surfaces with no painted shine. Highlights in the picture stay in the texture.

### Check the design can move
- The arms reach past the top of the head, if anything is swung overhead.
- Horns and helmets are narrower than the gap between the raised arms.
- Handles are thinner than the wrist. Cuffs end 3 to 4 cm before it.
- Shoulders stay clear of the head. Skirt hems stay above the feet.

If a rule breaks on purpose, write down which move the character will never do.

## 4. Make the 3D parts
1. `make_3d` with `detail: "draft"` for each part. Make about three of the important ones, using different pictures, and let the person pick.
2. `make_3d` with `detail: "high"` only for the picks.
3. For hard-edged weapons and armor, use `hard-surface-cad` instead. It keeps edges straight.
4. Clean each part in Blender: join doubled points, remove loose bits, close holes, and check that no surface is inside out. `roblox-mesh-cleanup` does most of this.

`make_3d` reads **one** picture, so it guesses the back. Compare it with the back view and fix it in Blender. It also makes triangles, not neat quads, so elbows and knees may need new edge loops.

| Part | Good size for a game |
|---|---|
| Body | About 20,000 triangles or less |
| Weapon or large armor | 3,000 to 6,000 |
| Small piece | 1,000 to 2,000 |
| Texture | 2K at most. 1K is often enough from far away |

A character on a phone, or in a crowd, needs far fewer.

## 5. Put it together
In Blender, fit every part to the body at the right size. Keep them as separate objects, named by part. The outfit can then change later, and armor can stay stiff. Delete skin that is always hidden.

Render front, side, back, top and the game camera. Show the person, and wait for their yes before `game-animation`.

## Credit
Based on Lucca Cerf's work: [the full pipeline](https://x.com/luccacerf/status/2110075132462977181), [body and clothes apart](https://x.com/luccacerf/status/2132920916200112317) and the MIT-licensed [character factory](https://github.com/luccacerfz/character-factory-skills), which goes much deeper. Lucca uses the paid tool Tripo for 3D. These steps use the local one. Written in our own words. Lucca did not review it.
