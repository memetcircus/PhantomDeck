# Halloween design language

## Key images

- Each key image is 144x144 px. Source icons in `assets/icons/` are 472x472 px. The build step downscales them. Originals are never edited.
- Style: glossy dark-purple tile with a central motif, framed by bones, thorny vines, slime or cobweb, with neon accents.
- Reference: `stop.png` is a red glass tile with a bone frame, cracked glass, a tombstone with crossed bones, and dripping "Stop" lettering. Go! is green slime (owner description; no finished Go! art was checked).
- Labels are part of the artwork. The Stop label is baked into the icon. Keep labels to two lines at most and legible at key size.
- The BACK key is an up-pointing arrow at row 0, column 0 (top-left) in every drawer. It never moves.
- A key without finished art gets a generated placeholder: a dark-purple tile with a centered text label.

## Mood scenes

- `assets/normal` has 6 frames, `assets/worried` has 5, and `assets/onfire` has 6.
- Each frame is roughly 1024x573 px. Sizes vary by a few pixels. Frames have 1-2 px dark border artifacts and slightly different purple backgrounds.
- Story: a white glowing ghost flees from left to right across the deck, with motion streaks, while an orange pumpkin chases it on a purple background (checked in `normal_1.png`). In worried, the ghost sweats. In onfire, the pumpkin is flaming (owner description; not checked here).
- Build steps, in order:
  1. Trim the dark border on every edge.
  2. Normalize every frame to one size at the deck ratio, 720x432 px. Source frames are wider than 5:3, so the build must crop or letterbox them. This choice is open.
  3. Correct the background colour so all frames in one scene match. Otherwise the loop flickers.
  4. Slice each frame into 15 tiles of 144x144 px, one per key. Tile index is `row * 5 + column`.
  5. Write the output to a generated folder, not into `assets/`.
- Originals in `assets/normal`, `assets/worried` and `assets/onfire` are never edited.

## Open questions

1. Crop or letterbox the 1024-wide frames to reach 5:3.
2. Resolved (owner decision 2026-11-18): the CLI waiting-approval and error moods get no scenes.
3. Final Go! art and art for the rest of the keys.
