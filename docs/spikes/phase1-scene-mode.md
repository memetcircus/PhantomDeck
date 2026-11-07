# Phase 1: scene frame mode (task 7.6)

Date: 2026-11-07
Spec: phantomdeck-core, requirement 13.3

## Decision

`cover`: crop the wider source frames to 5:3 (720x432 px), centered.

## Reason

Cover fills the whole deck, so every key shows scene art and no bars appear. The edges of the wider frames are cropped.

## Alternative

`letterbox`: scale the frame to fit and fill the bars with the frame's sampled background color. Rejected because the bars leave keys without scene content.

## Implementation

- `DEFAULT_SCENE_MODE` in `packages/streamdeck-plugin/scripts/scenes/normalize.ts` is `"cover"`. `build-assets.ts` and `normalizeFrame` use it as their default.
- The build still writes both contact sheets: `packages/streamdeck-plugin/imgs/generated/scenes/contact-sheet-cover.png` and `contact-sheet-letterbox.png`. They are generated and not committed.
- Test: `packages/streamdeck-plugin/test/build-scenes.test.ts`.
