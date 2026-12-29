---
name: game-environments
description: Build a game level or world from one painting per area, a grey test version and reusable 3D pieces. Use for arenas, dungeons, towns, landscapes and rooms.
metadata:
  title: "Game worlds"
  group: "Games"
  about: "Turns one painting per area into a playable place, built from pieces you can use again."
  example: "Build a flooded library arena for my top-down game."
---

# Game worlds

## 1. One painting per area
Before any model, use `generate_image` to paint each area **from the game camera**. Make a few, and let the person pick. Then decide from the painting:
- The one landmark people will remember.
- The main light: direction, color, and what it points at.
- Three or four colors, and which one means danger or reward.
- How this area differs from the last. Change shape and light, not only color.

`relight` and `new-angle` let you try ideas without starting over.

## 2. Play it in grey
Build the area from plain boxes at real size, with a person-sized capsule in it. Walk and fight there. Check:
- Can you fight without the camera hitting a wall or something hiding the hero?
- Is the way forward clear without a marker?
- Does the pace change: fight, reward, rest, bigger fight?

Get the person's yes here. Moving a box is free. Moving finished art is not.

## 3. List the pieces
Write a table before making anything: name, size in meters, how often it repeats, how it is made. Decide how finely to cut. One whole house can't be reused. Every brick alone is too much work. A wall section, a corner, a door and a roof edge is about right.

| Piece | Make it with |
|---|---|
| Walls, floors, stairs, corners, doors, pipes | `hard-surface-cad`, on a fixed grid such as 2 meters, so they snap together |
| Statues, rocks, trees, furniture, the landmark | `make_3d`, one object per picture |
| Ground, plaster, bark | `generate_image`, flat from above with even light. Fix the edges so it repeats, and test it in a 3 by 3 tile |
| Far background | A picture. Use `expand` to make it wider |

For the `make_3d` pictures, use `edit_image` with the area's painting as a reference, so everything belongs together. Ask for even light with no shadow.

Keep places apart from characters: other folders, other tasks. Give each piece its simple collision shape right away, and put its origin on the floor.

## 4. Put it together
1. Replace the grey boxes one by one. Keep the layout that played well.
2. Place the landmark first, then big shapes, then small props in groups of three or five. Leave empty space where people fight.
3. Light it before adding more props. Good light fixes more than detail does.
4. Turn, scale and tint repeated pieces a little.
5. Add small movement: dust, water, cloth, a swinging lamp, leaves.
6. For random levels, place pieces from a saved seed number, so the same level can come back. Keep the order of room types designed by hand.

## 5. Check
- **Reading.** Take a picture at the game camera and turn it grey. Hero and enemies must stand out from the floor. If not, make the floor calmer.
- **Match.** Put it next to the painting. List the three biggest differences and fix those first.
- **Walking.** Follow every wall and corner. No gaps, no getting stuck.
- **Speed.** Draw repeated pieces as instances, share materials, and measure the frame time in the busiest spot.

## Credit
Based on Lucca Cerf's posts: [maps from modular pieces](https://x.com/luccacerf/status/2110075132462977181), [one painting per zone](https://x.com/luccacerf/status/2130316523051069738) and [grey box to finished hall](https://x.com/luccacerf/status/2131196313026920475). Written in our own words. Lucca did not review it.
