---
name: short-film
description: Turn an idea or script into a short film with the same characters in every shot, clips, narration and an edit plan.
metadata:
  title: "Short film"
  group: "Films"
  about: "From an idea or a script to a finished film: the same characters in every shot, clips, narration and a plan for the edit."
  example: "Make a 20-second short film about a lost umbrella, with the same character in every shot."
---

# Short film

1. **Agree on the story.** Write one sentence per shot, 4 to 8 shots, each 2 to 5 seconds. Show the list with framing, camera move and spoken line, and get a yes before generating.
2. **Fix the cast.** For each recurring person, make one clear front picture with `generate_image` (4:5, plain background, Studio light). Let the person choose, then `save_character` with a `look` line for hair and clothes.
3. **Make one still per shot** with `generate_image`, the `character` and one shared `cinema` setting for camera, light and color. Change only framing and angle between shots. For a scene with two people, use `edit_image` with both pictures as references.
4. **Show all stills together.** Redo weak ones now, because clips cost much more time than stills.
5. **Animate** each approved still with `generate_video` as the first frame, in draft. Describe one action and choose one `motion`. Redo only approved drafts in full quality.
6. **Narrate** with `speak`, one sentence per job, so lines can be timed and retaken.
7. **Edit.** Download everything. If ffmpeg is installed, join the clips and lay the narration over them. Otherwise hand over the files numbered, with a cut list.

Clips are silent, have no lip sync, and are at most 5 seconds. Plan narration over the picture instead of people talking to camera.
