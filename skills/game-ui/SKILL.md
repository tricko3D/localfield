---
name: game-ui
description: Design and build a game's HUD, menus, icons and touch controls so they fit its world and stay readable while playing. Use for health bars, ability buttons, inventory, pause, win and lose screens.
metadata:
  title: "Game screens"
  group: "Games"
  about: "Health bars, menus and icons that look like part of your game and stay out of the way while you play."
  example: "Design the HUD and pause menu for my pirate game."
---

# Game screens

A game screen is not a website. The player looks at the game and catches the rest from the corner of an eye.

## 1. Start from one the person likes
Ask for a screenshot of a game screen they enjoy. Write down **why** it works: where things sit, how big they are, what moves, what stays hidden. Use that structure. Make your own art, shapes and icons.

## 2. List every state
Playing, paused, settings, lost, won, loading, empty, error, and touch if it runs on a phone. Most unfinished games only have the first.

Sort what the player needs:
1. Staying alive: health, danger, ability ready.
2. The goal and how far it is.
3. What just happened: points, pickups.
4. Everything else. Hide it until it is needed.

## 3. Make the look
1. `generate_image`: one picture of the whole screen in the game's style, with empty panels. Make a few and let the person pick.
2. Take the motif from the game's world: riveted brass, torn paper, carved bone. Use it for frames, dividers and buttons.
3. Make the pieces one at a time with `edit_image`, using the chosen picture as the reference: frame, bar end, button, icon base. Then `remove_background`.
4. Make icons as a set, with the same angle, light and outline. Check them at their real size, in grey. Change any two that look alike.
5. Never put words in a picture. The game writes all text with a real font, so it stays sharp and can be translated.

`enlarge_image` helps when a piece is too small. Straight lines, bars and simple icons are cleaner drawn in code or as SVG.

## 4. Build it
- Follow the usual places unless there is a reason: goal top left, score and pause top right, abilities at the bottom, short messages top center. Keep the middle clear.
- Give numbers a fixed width, so nothing jumps when 99 becomes 100.
- One color for danger, one for reward, one for ready. Never use color alone: add a shape or an icon.
- Stretch only the middle of a frame, not its corners.
- Every button needs normal, focused, pressed and disabled looks, and works with a controller or keyboard.
- The screen reads the game's values. It never keeps its own copy, or it will be wrong after a restart.

**Movement.** Health drops at once, with a paler bar catching up behind it. Cooldowns fill and give one small flash when ready. Points count up fast. Keep each under a third of a second, and never make the player wait.

**Touch.** Buttons at least 44 points wide with space between them, away from notches and the home bar. Let go of every button when a finger slides off or the app loses focus.

## 5. Check
- Pause on a busy fight. Can you tell health and ability state within a second?
- Does anything cover an enemy, a pickup or the hero? Look at health bars above heads too. They often hide the weapon.
- Try the longest name, the biggest number, and phone, laptop and wide screens.
- Play a full round, lose, restart. Is every value fresh?

## Credit
Based on Lucca Cerf's advice to [rebuild a screen you like step by step](https://x.com/luccacerf/status/2097320904900395073), and on the MIT-licensed [Three.js game skills](https://github.com/majidmanzarpour/threejs-game-skills) by Majid Manzarpour for screen states and touch. Written in our own words. Neither of them reviewed it.
