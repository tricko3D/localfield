---
name: critic-loop
description: Improve a piece of work in rounds, with measured checks and a separate critic that only sees the result. Use when someone asks to polish, score or keep improving a character, animation, effect, level, screen, film or picture.
metadata:
  title: "Polish in rounds"
  group: "Games"
  about: "A second AI that never saw the making of it scores your work, then the biggest problems get fixed, round by round."
  example: "Polish my knight's attack until it looks as good as this video. Five rounds at most."
---

# Polish in rounds

The maker sees what they meant to make. A critic who only sees the result sees what is there.

## Before you start
Agree with the person on:
- **The target.** A picture, video or game to compare with. Without one, scores drift.
- **The stop.** A round limit and a time or cost limit. If they don't say, use three rounds, then ask.
- **Who decides.** They do. If they say it's good, stop, whatever the score.

Every round costs their AI plan's usage, and often graphics card time. Say so before a long run. "Go on until 9.5" can run all night and never get there.

## One round
1. **Measure.** Run every check that gives a number, such as `check_motion.py` from `game-animation`, triangle counts, frame time or loudness. Fix failures first. A critic's time is wasted on a broken file.
2. **Collect evidence.** The result as the player sees it: game camera, real size, full speed. Then front, side and back, the key frames, and the black silhouette. Add the target at the same angle and moment. Compare moving things as strips of matching frames.
3. **Ask the critic.** Start a **new** agent for each round. Give it the brief below, the evidence and the target. Leave out your notes, your excuses and the last score.
4. **Check what it says.** Critics are often wrong about color and size. Measure each claim before acting on it, and note which were true.
5. **Fix the top three.** Largest effect first: shape and pose, then timing, then color, then detail. Change one thing at a time when you want to know what helped.
6. **Measure everything again.** Fixes break other things.
7. **Write it down** in `loop.json`: round, score per row, what changed, what was wrong, what is next.

## The brief
> Look at the target, then at the work, before you read any numbers. You may only read. Don't change files or run the project. Score each row from 0 to 10. 8 is solid with weak spots. 9.5 means it could ship in a top game with no notes. For each problem, say where (frame or view), what the target shows, what the work shows, how you know, and one concrete fix. List the three that matter most first. Say what you could not see, and don't score it. If text and picture disagree, trust the picture.

If your app can't start a second agent, open a new chat and give it the same things.

## Rows and weights

| Work | Rows |
|---|---|
| Animation | Principles such as wind-up, weight and timing 40, how the body moves 35, technical quality 25 |
| Model | Silhouette and proportions 25, shape of the parts 25, painting 15, materials and light 15, color 10, movement and errors 10 |
| Anything else | Pick three to five rows with the person. Give what the player notices first the most weight |

**Blind test.** Show a critic only the small black shapes, mixed with other characters, with no names. Ask who each one is and what it is doing. A wrong answer is a serious problem, whatever the other scores say.

## When to stop
- The person says it's good.
- The target score is reached **and** every measured check passes.
- Two rounds in a row gain less than 0.3. This method has reached its limit. Show the person what is left, and suggest a different approach.
- The round, time or cost limit is reached.

Report the real score, the open problems and what was never checked. Never make up a score for a round that no critic saw.

## Credit
Based on Lucca Cerf's review steps in the MIT-licensed [character factory](https://github.com/luccacerfz/character-factory-skills) and [code-built character](https://github.com/luccacerfz/code-built-character-skill). Their own logs are honest about the limits: one character stopped near 6.6 with a target of 8.5, and another took 15 rounds before Lucca approved it. Written in our own words. Lucca did not review it.
