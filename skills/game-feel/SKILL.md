---
name: game-feel
description: Make a game feel good to play, with fast controls, weighty hits, camera shake, short freezes and well-mixed sound. Use when a game works but feels flat, floaty, weak or slow.
metadata:
  title: "Hits that feel good"
  group: "Games"
  about: "Fast controls, weighty hits, camera shake and sound, tuned so every action feels satisfying."
  example: "My sword hits feel weak. Make them feel heavy."
---

# Hits that feel good

Work in this order. Shake and sparks can't hide slow controls.

## 1. Controls
Something visible happens within 0.1 seconds of a press. Remember a press made slightly too early and use it when possible. Decide which moment of each move can be cancelled into a dodge. Never make the player wait for an effect to finish.

## 2. The hit
These all happen on the **same frame**, the one where the weapon touches:

| Layer | Start with | On a kill |
|---|---|---|
| Freeze attacker and victim | 0.06 seconds | 0.13 seconds |
| Camera shake, turning only | 0.4 to 0.9 degrees, gone in about 0.2 seconds | 1.5 degrees |
| Zoom punch | 1 degree of field of view | 2 degrees |
| Flash on the victim | 2 to 4 frames | Longer, plus a burst |
| Spark, slash trail | At the point of contact | Bigger |
| Sound | Sharp start, no silence before it | Add a low layer |
| Victim | Turns and slides away from the blow | Falls in the direction of the blow |

These suit a camera that sees the whole fight. A close camera can take more. Tune by playing, one value at a time.

- The freeze stops the fighters. Camera, sparks and menus keep running on real time.
- Two hits at once don't add their freezes together.
- A spell freezes only its target, when it lands. The caster let go long before.
- Small hits get small answers. If everything shakes, nothing feels strong.

The contact pose must read by itself first. If it doesn't, use `game-animation`. For the visual layers, use `game-effects`.

## 3. Rhythm of a move
Check that each attack has all of these: wind-up, fast strike, contact, freeze, reaction, follow-through, recovery. A flat attack is nearly always missing one, or its strike is too slow.

## 4. Sound
LocalField has **no local tool for sound effects or music**. `speak` makes voice lines only. Use sounds the person recorded, has bought, or that are free to use. Keep a list with the source and licence of each one. A paid generator is the person's choice, so ask first.

Before looking, write one line for each sound: "Heavy iron door: latch click, long low groan, dull stone thud." Get three to five versions of any sound that repeats often.

Prepare the files:
- Keep the originals. Cut silence at the start, so sound and hit match.
- Remove everything under about 35 Hz.
- Bring action sounds to a similar level: about -16 dBFS on average while they sound, with no peak above -3 dBFS.

In the game:
- Load every combat sound before the fight.
- Limit it to about 16 sounds at once, with a limit for each type. Boss, danger and reward sounds always get through.
- Vary pitch by up to 6 percent, but not on warnings the player must recognize.
- Lower music and fighting sounds briefly under important ones.
- Keep the player's own weapon in the center. Place enemies left or right of the camera.

You can measure levels, but you can't hear them. Make a page or scene that plays each sound alone, ask the person to listen on headphones and speakers, and say it hasn't been listened to until they have.

## 5. Check
1. Film one hit and step through it frame by frame. Is the frozen frame the contact pose? Do all layers start there?
2. Turn each layer off and on. Remove any that nobody misses.
3. Fight a crowd for two minutes. Is it still readable, and still pleasant?
4. Add settings for less shake and less flashing, and keep the game fun with both on.

## Credit
Based on Lucca Cerf's [feel-first slice](https://x.com/luccacerf/status/2082153000437522623), the timings in the MIT-licensed [character factory](https://github.com/luccacerfz/character-factory-skills), and the approach in this [sound review](https://github.com/luccacerfz/BIPX/blob/HEAD/docs/audio-review.md). The controls-first order comes from the MIT-licensed [Three.js game skills](https://github.com/majidmanzarpour/threejs-game-skills) by Majid Manzarpour. Written in our own words. Neither of them reviewed it.
