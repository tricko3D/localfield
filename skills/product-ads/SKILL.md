---
name: product-ads
description: Make a set of product pictures and short ad clips from one product photo, with labels and shape kept correct.
metadata:
  title: "Product ads"
  group: "Films"
  about: "Pictures and short clips for a whole campaign from one product photo, with the label and shape kept right."
  example: "Turn this product photo into five ads for Instagram."
---

# Product ads

1. Ask for one sharp product photo, who it is for, and where the ads will run. Upload it with `upload_picture`.
2. Run `remove_background` if the photo is busy, and use the result from then on.
3. Make a first set with `run_app`: two `product-photo` options, one `billboard`, one `giant-product`. Use 9:16 for phone feeds, 1:1 for shops, 16:9 for banners.
4. **Check every label against the original photo.** Small text can come out wrong. Redo with `edit_image`, original photo as a reference, or drop the picture.
5. Offer three headlines with different angles: the problem, the result, the detail. Put the chosen one on with the `poster` app.
6. Animate the best still with `generate_video`: Slow push in, or Orbit.
7. Add a line with `speak` if they want a voice.

Never invent reviews, prices, awards or claims. Ask for the facts.
