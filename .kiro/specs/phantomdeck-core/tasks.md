# Implementation Plan: phantomdeck-core

**Execution rule: After each task: run its tests; if they pass, make one commit (feat: <task name>) and push to origin main.**

## Overview

This plan implements `requirements.md` and `design.md` in two phases. Phase 1 ends with a working Halloween deck: final home page, reference behaviors, Halloween icons, hook-driven working and idle, and full-deck mood scenes. Phase 2 adds the Sessions drawer, Stats drawer, Kiro CLI stub and the live Sessions key. Tasks run strictly one at a time, so each task is one commit.

## Notes


- A task is a leaf item with a checkbox. Parent items group leaf tasks and are not run on their own.
- "Tests" lists what must pass before the commit. Property tests use fast-check and run with `vitest run`. No test sends a real keystroke or touches the real clipboard.
- Tasks marked **(manual)** need the owner at the Deck or in Kiro. The runner stops at them, asks the owner for the result, records it in `docs/spikes/` (spikes) or `docs/kiro-shortcut-verification.md` (shortcuts), and commits only after the owner confirms.
- Tasks marked **(spike)** answer an open question and may change a later task. The result goes in `docs/spikes/<id>.md`. If a spike changes a requirement or design decision, stop and ask the owner before continuing.
- Decision: the history was scanned; author email and reference paths are accepted. The first push is allowed.
- Add a line to `docs/kiro-usage-journal.md` when a hook, property test, steering file or Kiro CLI run produces a concrete effect. Do not journal anything that did not happen. Run `date` before writing a date.
- Phase 1 ends with a working deck: final home page, reference behaviors, Halloween icons, hook-driven working and idle, full-deck mood scenes. Phase 2 adds the Sessions drawer, Stats drawer, Kiro CLI stub and the live Sessions key.

## Tasks

### Phase 1: Working Halloween deck

- [x] 1. Repository foundation
  - [x] 1.1 Create the npm workspace skeleton
    - Root `package.json` with workspaces `packages/core` and `packages/streamdeck-plugin`, `tsconfig.base.json`, per-package `tsconfig.json`, vitest config, fast-check, rollup config for the plugin, scripts `test` (`vitest run`), `build`, `typecheck`.
    - Add `.gitignore` entries for `imgs/generated/` and build output. Do not touch `.kiro/` rules.
    - Add one smoke test in `packages/core/test/smoke.test.ts`.
    - Tests: `npm test` passes; `npm run typecheck` passes; `npm run build` produces the plugin bundle placeholder.
    - _Requirements: 30.1_
  - [x] 1.2 Add the config module
    - `config/defaults.ts` and `config/config.ts`: load `~/.config/phantomdeck/config.json` (path injectable), validate each field, fall back to the default per invalid field and report which field.
    - Fields: ports, receiver port and token, Dictation shortcut, chat focus strategy, scene interval, work timeout, thresholds, `shippedPhase` constant (default 1).
    - Tests: missing file gives defaults; each invalid field falls back alone; unknown fields are ignored; the file is never written by `load`.
    - _Requirements: 6.2, 12.6, 23.4, 29.5_
  - [x] 1.3 Add the Logger interface and the source hygiene test
    - `Logger` interface (`debug`, `info`, `warn`, `error`) in core; a silent test logger.
    - A test scans `packages/**/src` and fails on `console.` calls, `/tmp` literals and `child_process.exec(` with a template string.
    - Tests: the scan test passes on the current tree and fails on a planted bad file (use a temporary fixture directory).
    - _Requirements: 29.2, 29.5, 29.6, 32.1_
  - [x] 1.4 (spike) S7: profile file format
    - Export a 15-slot profile from the Stream Deck app, inspect its structure, and record in `docs/spikes/S7-profile-format.md` whether it can be generated and how.
    - Result decides task 5.1 (generate or commit).
    - Tests: none (document check); the document states "generate" or "commit" explicitly.
    - _Requirements: 2.1, 2.3_
  - [x] 1.5 (spike, manual) S1: hook formats and session id
    - Install a harmless local listener and test both hook formats (`~/.kiro/hooks/*.json` v1 and `.kiro/hooks/*.kiro.hook`): which the IDE reads from each location, whether stdin carries `session_id`, and whether the id equals the `sess_*` directory name.
    - Record the result in `docs/spikes/S1-hooks.md`.
    - Tests: none (document check); the document answers the three questions.
    - _Requirements: 8.2, 8.5, 8.8, 11.3_
  - [x] 1.6 (spike, manual) S5: chat focus without attaching the file
    - Test by hand in Kiro whether Cmd+Shift+L focuses the chat input without attaching the active file. Record the Kiro version.
    - Record in `docs/spikes/S5-chat-focus.md` and choose the default `chatFocus` strategy.
    - Tests: none (document check).
    - _Requirements: 16.7, 16.8_
  - [x] 1.7 Update the config for the `cmdL` chat focus strategy (follow-up to S5)
    - `config/defaults.ts` and `config/config.ts`: `chatFocus` accepts `cmdL`, `assumeFocused` and `cmdShiftL`; the default is `cmdL`; any other value falls back to `cmdL` and is reported as `chatFocus`.
    - Tests: update the existing config tests; missing file gives `cmdL`; each of the three values is accepted; an invalid value falls back alone and is reported; `load` still never writes the file.
    - _Requirements: 6.2, 16.7_

- [x] 2. Layout as data
  - [x] 2.1 Layout types, helpers and validator
    - `layout/types.ts` (`Pos`, `KeyDef`, `Page`, `Layout`, `DrawerId`, `ActionId`) and builder helpers (`action`, `opener`, `back`, `empty`).
    - `validateLayout(layout, { iconsDir, flowIds })`: 15 entries per page, unique ids, BACK at index 0 of each drawer only, known `opens`, existing `art`, every `action` has a flow id, exactly two `excludeFromAnimation` keys.
    - Tests: LY-2 (generated broken layouts always fail and name the key); example tests for each rule.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.7_
  - [x] 2.2 Declare the real layout
    - `layout/deck-layout.ts` with the home page and all eight drawers exactly as in the requirement tables, `availableFrom` 1 or 2, art names from the icon list, `excludeFromAnimation` on Sessions and Stop.
    - Tests: LY-1 (real layout validates); example test compares every position with the requirement tables; test lists keys with art versus placeholders and matches the two lists in R3.
    - _Requirements: 1.5, 1.6, 3.7_
  - [x] 2.3 Drawer registry
    - `DrawerRegistry.contribute(id, page)` (validated with the same rules) and `setAutoClose(id, predicate)`. Contributions are applied before the store starts and the result is frozen.
    - Tests: valid contribution replaces the stub; a page without BACK at index 0 or with wrong length is rejected; an auto-close predicate can be registered and read back.
    - _Requirements: 4.9, 4.10, 27.4_

- [x] 3. Navigation router
  - [x] 3.1 Router reducer
    - `router/router.ts`: `route(state, event, layout, phase) -> [state, effect]` with the transition rules of the design (events `PRESS`, `WORK_START`, `WORK_END`, `KEYS_LOST`, `AUTO_CLOSE`).
    - Tests: RT-1 invariants, RT-2 BACK, RT-3 work override, RT-4 non-live ignored, RT-5 work end, RT-7 repeated work start, RT-9 empty and unavailable keys, RT-10 determinism.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.10, 5.12_
  - [x] 3.2 Router view
    - `router/view.ts`: `resolveView(state, layout, phase)` returning 15 cells (`key` or `scene`).
    - Tests: RT-8 (scene cell iff working, no drawer, key not an available excluded key); drawer views have no scene cell; Phase 1 shows a scene tile at the Sessions position, Phase 2 shows the Sessions key.
    - _Requirements: 4.3, 5.7, 9.2, 9.3_
  - [x] 3.3 Router round-trip property
    - Property test RT-6: home, open drawer, work start, open Sessions (phase 2 layout fixture), BACK, work end ends in `{idle, null}` with no lost or duplicated state.
    - Tests: RT-6 passes for phase 1 and phase 2 fixtures.
    - _Requirements: 5.8, 5.9, 5.11, 30.3_

- [x] 4. Work state
  - [x] 4.1 Session id validator
    - `work/session-id.ts`: `isValidSessionId` (`/^[A-Za-z0-9_-]{1,128}$/`) and `candidateDirNames(id)` returning `[id, 'sess_' + id]` without duplicates.
    - Tests: HL-4 (no accepted id can leave the sessions directory when joined); examples with `..`, `/`, `\`, NUL, empty and over-long ids.
    - _Requirements: 6.9, 11.3_
  - [x] 4.2 WorkTracker
    - `work/work-tracker.ts` pure state with events `SUBMIT`, `STOP_HOOK`, `STOP_KEY`, `ACTIVITY`, `TICK` and derived `workActive` and `healthSession`.
    - Tests: WT-1 to WT-5.
    - _Requirements: 7.1, 7.3, 7.4, 7.5, 7.6, 10.1, 10.2, 10.3, 10.4, 10.6_
  - [x] 4.3 PromptGuard
    - `ActionRunner`-owned guard: arm after a `submitsPrompt` flow sends, drop further `submitsPrompt` flows while armed, disarm on `SUBMIT` or after 4000 ms, log one warning on timeout.
    - Tests: injected clock; armed drops, disarm on submit, disarm on timeout with exactly one warning, no screen state change.
    - _Requirements: 7.2, 7.7, 7.8_

- [x] 5. Profile and manifest
  - [x] 5.1 Manifest and profile generation
    - Depends on spike 1.4. `generate-profile.ts` writes the manifest `Profiles` entry and the profile (or the committed profile is used if the spike says so). One action `com.phantomdeck.deck.slot` at all 15 positions, DeviceType 0, profile name `PhantomDeck`. Manifest: SDKVersion 2, Node 24, macOS 13+, `ApplicationsToMonitor.mac` = `dev.kiro.desktop`, no Windows entry.
    - Tests: manifest validates against the Elgato schema if available offline, otherwise structural test.
    - _Requirements: 2.1, 2.3, 2.5, 28.1_
  - [x] 5.2 `check-layout` script and profile comparison test
    - `check-layout.ts` runs `validateLayout`, reads the generated or committed profile back and compares position count, action UUID, device type and profile name. Add it to `npm test`.
    - Tests: LY-3 passes; a mutated profile fixture (missing position, wrong UUID, wrong device type) fails; changing the Layout without regenerating fails.
    - _Requirements: 2.2, 2.4, 30.8_

- [x] 6. Images
  - [x] 6.1 Text wrap
    - `images/text-wrap.ts`: split a label into at most two lines minimizing the longer line, shrink font size in steps 28, 24, 20, 17, 14, truncate with an ellipsis as a last resort, estimated width limit 124 px.
    - Tests: TX-1 for labels of 1 to 24 printable characters; examples for "Don't Code Yet", "Understand Workspace", "Resolve Conflicts".
    - _Requirements: 3.3_
  - [x] 6.2 Placeholder and empty tile SVG
    - `images/placeholder.ts`: `placeholderSvg(label)`, `emptyTileSvg()`, and a reduced-contrast variant for unavailable keys. Dark-purple gradient, neon frame, centered label.
    - Tests: output is valid SVG with width and height 144; label text appears escaped (a label with `&` and `<` does not break the markup); empty tile contains no text.
    - _Requirements: 3.3, 3.4, 3.6_
  - [x] 6.3 Key icon build step
    - `build-assets.ts` part 1: for each icon the Layout references, `resize(144, 144, lanczos3)` into `imgs/generated/keys/<name>.png` with fixed PNG settings. Warn on unreferenced icons. Never write into `assets/`.
    - Tests: output is 144x144 PNG for every referenced icon; `assets/` is byte-identical before and after (hash compare); two runs give identical bytes.
    - _Requirements: 3.1, 13.6, 13.7_
  - [x] 6.4 Key image resolver
    - `imageFor(key, availability)` returning the art data URI (cached), gauge SVG for `stat` keys (placeholder gauge until task 27.1), empty tile, or placeholder SVG. Title is always cleared.
    - Tests: art key returns the cached art; art file is read once per key; art-less key returns a placeholder; unavailable key returns the dimmed variant; `empty` returns the empty tile; BACK uses `back`.
    - _Requirements: 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 7. Scene asset build
  - [x] 7.1 Border trim
    - `scenes/trim.ts`: per edge, move inward up to 6 px while the mean luminance of the line is below 24, cut that many pixels, per frame.
    - Tests: synthetic image with a 1 px and a 2 px dark border is trimmed exactly; a dark scene region wider than the cap is not eaten; an image with no border is unchanged.
    - _Requirements: 13.1_
  - [x] 7.2 Normalize to 720x432
    - `scenes/normalize.ts` with `cover` (default) and `letterbox` modes. Letterbox bars use the frame's sampled background color.
    - Tests: output is exactly 720x432 for inputs of several sizes in both modes; aspect ratio of content is preserved.
    - _Requirements: 13.1, 13.3_
  - [x] 7.3 Background drift correction
    - `scenes/background.ts`: four 24x24 corner patches per frame, median as frame background, per-scene per-channel median target, per-channel offset with `linear(1, offset)`, re-measure and fail above tolerance 2/255.
    - Tests: synthetic frames with known drift end within tolerance; a patch containing foreground content is rejected by the median; a scene that cannot be corrected makes the step fail with an error.
    - _Requirements: 13.4_
  - [x] 7.4 Slicer
    - `scenes/slice.ts`: extract 15 tiles of 144x144, tile index `row * 5 + col`.
    - Tests: SL-1 slice then stitch equals the original for random images; tile naming `frame-FF-tile-TT.png`.
    - _Requirements: 13.5, 13.8, 30.9_
  - [x] 7.5 Scene pipeline script
    - `build-assets.ts` part 2: run trim, normalize, correct, slice for `assets/normal`, `assets/worried` and `assets/onfire`; write tiles and `scenes.json` (frame counts from the source file count); write a contact sheet of all frames in both modes; fail on zero frames.
    - Tests: with fixture folders of 1, 3 and 7 frames the output has the right counts; zero frames fails; two runs are byte-identical; `assets/` is untouched; real run produces 6, 5 and 6 frames with 15 tiles each.
    - _Requirements: 13.1, 13.2, 13.5, 13.6, 13.7_
  - [x] 7.6 (manual) Choose crop or letterbox
    - Owner views the contact sheet from 7.5 and picks `cover` or `letterbox`. Set the build default and record the decision.
    - Tests: build with the chosen default succeeds and writes the tiles.
    - _Requirements: 13.3_

- [ ] 8. Scene player
  - [x] 8.1 Scene library
    - `scene/library.ts`: read `scenes.json`, lazily load tiles as data URIs, cache each once, `frameCount(mood)`, `tile(mood, row, col, frame)` with `sceneFrame` wrap, preload for all moods.
    - Tests: SC-1 wrap for any frame count of at least 1 and negative frames; each file read once (fake reader counts); missing tile returns `undefined`.
    - _Requirements: 14.1, 14.7_
  - [x] 8.2 Scene scheduler
    - `scene/scheduler.ts` with injected clock, library, deck and view source: tick rules, skip when writes are pending, same frame counter across mood changes, epoch check before each `setImage`.
    - Tests: SC-2 one image per scene cell and none for excluded or off-grid cells; SC-5 mood switch never blanks; SC-6 skip rule; missing tile keeps the current image and logs once.
    - _Requirements: 14.2, 14.3, 14.4, 14.5, 14.6, 14.8_
  - [x] 8.3 Key registry and renderer
    - `KeyRegistry` (id to position and action) and `Renderer.applyView` / `renderPosition`: bump epoch, draw key cells, start or stop the scheduler from the presence of scene cells, restore on stop, handle keys that appear later.
    - Tests: SC-3 restore equals Resting image for the current state; SC-4 no image after stop; SC-7 no scene image after a drawer opens; SC-8 late appearance during and after a scene.
    - _Requirements: 4.2, 4.3, 4.5, 4.7, 14.9, 14.10_
  - [x] 8.4 Scene constants and the alternating loop in the asset build
    - `scene/constants.ts` exports K = 2 (`SCENE_INBETWEEN_FRAMES`), the source step 400 ms (`SCENE_SOURCE_STEP_MS`), `loopLength(s, k)` and `frameIntervalMs(step, k)`. The build and the player both import it; no other file repeats these numbers.
    - In `build-assets.ts` add the mirror pass (horizontal flip of the normalized, background-corrected frames) and the K cross-dissolve in-between frames between every pair of consecutive loop frames, including the forward-to-mirrored junction and the wrap-around from the last frame to the first. Compute them on full 720x432 frames before slicing. `scenes.json` stores the total frame count N per mood.
    - Tests: loop length equals S x 2 x (K+1) for fixtures of 1, 3 and 7 frames and for the real assets (36, 30, 36); mirror twice equals the original (LP-1); a dissolve of two identical frames equals the frame (LP-2); K = 0 gives 2 x S frames; two builds are byte-identical; `assets/` is untouched; the output of the real run has 15 tiles per frame.
    - _Requirements: 13.2, 13.9, 13.10, 13.11, 13.12, 13.13, 13.14_
  - [x] 8.5 Scene library and interval for the alternating loop
    - The library uses the N from `scenes.json` as `frameCount` and wraps with `sceneFrame`. It preloads the current mood first, then the other moods in the background, without blocking the event loop or the scene start.
    - In `config/defaults.ts` the `sceneFrameIntervalMs` default becomes `frameIntervalMs()` (133) from the shared constants. Update the existing config tests. The scheduler logic itself is unchanged.
    - Tests: SC-9 (every loop index, including both junctions and the wrap-around, maps to a present tile and never a blank); the config default equals 133 and an invalid value falls back to it; a mood change does not issue a blank image; the frame counter continues after a mood change.
    - _Requirements: 14.1, 14.12, 14.13_
  - [x] 8.6 Motion-compensated in-between frames
    - `scripts/scenes/motion.ts` exports `estimateShift` (horizontal shift dx between two consecutive frames, searched over -DX_MAX to +DX_MAX by sum of absolute differences, ties toward the smaller |dx|, then the negative one), `warpHorizontal` (translate a frame, fill uncovered columns with that frame's own background color) and `interpolate` (in-between frame i of K from the two translated frames with the integer blend of the design). `DX_MAX` and the SAD margin live in one place in the motion module.
    - In `buildLoop`, use `interpolate` instead of the plain cross-dissolve for every in-between frame, including the forward-to-mirrored junction and the wrap-around. If the best dx is 0, or the SAD gain over dx = 0 is below the margin, fall back to the cross-dissolve for that pair.
    - In `scene/constants.ts` change the source step `SCENE_SOURCE_STEP_MS` from 400 to 250 and update every dependent test.
    - Tests: LP-6 (dx = 0 equals the plain cross-dissolve); LP-7 (a synthetic block moved by a known shift appears at the interpolated position within 1 px, in both directions, for K = 1, 2 and 3); determinism (two builds are byte-identical); ties choose the smaller |dx|; the small-gain pair uses the cross-dissolve; the real assets still produce F = 36, 30 and 36 stored frames with 15 tiles each; `assets/` is untouched.
    - _Requirements: 13.10, 13.14, 13.15, 13.16, 13.17, 14.12_
  - [x] 8.7 Hold frames and the position map
    - In `scene/constants.ts` add `SCENE_PAUSE_MS = 800` and `holdFrames(pauseMs, intervalMs)`. The build writes F (stored frames), H (hold positions per pass end) and N = F + 2H plus the hold positions into `scenes.json`; hold frames add no files.
    - `SceneLibrary` validates F + 2H = N for each mood (refuses the mood otherwise) and maps each loop position to a stored frame, so held positions show the end-of-pass frame. With K = 2 the position counts are N = 56, 50 and 56. The junction after a hold is a dissolve or shift to the first frame of the next pass. The scheduler logic is unchanged except that it asks for positions up to N, and the held ticks use the same skip, epoch and restore rules.
    - In `config/defaults.ts` the `sceneFrameIntervalMs` default becomes 83 through the shared constants. Update the existing config tests.
    - Tests: LP-8 (hold frames add no files; N = F + 2H; held positions map to the end-of-pass frame; the junction after the hold goes to the first frame of the next pass); SC-9 updated for positions (no blank at any position, including both junctions and the wrap-around); the library refuses a mood when F + 2H != N; the config default is 83 and an invalid value falls back to it.
    - _Requirements: 13.12, 13.18, 13.19, 14.1, 14.12, 14.15_
  - [x] 8.8 Constant-speed in-between counts
    - In `scripts/scenes/motion.ts` (or the constants module, wherever the design places it) add `pairInBetweens(dx)` and the constants `PX_PER_FRAME = 55` and `K0 = 2`. Each pair gets `k_n` in-between frames so the displacement per displayed image stays near PX_PER_FRAME. Pairs with no usable shift (dx = 0 or below the SAD margin) and the junction pairs use `K0`.
    - `buildLoop` calls `pairInBetweens` per pair instead of one global K. `scenes.json` stores F computed from the real counts. The scene library is unchanged.
    - In `scene/constants.ts` set a fixed `SCENE_FRAME_INTERVAL_MS = 83`. Remove the 250 ms source step (`SCENE_SOURCE_STEP_MS`) and `frameIntervalMs(step, k)`. The `sceneFrameIntervalMs` config default derives from `SCENE_FRAME_INTERVAL_MS`.
    - Tests: LP-9 (displacement per displayed image is within 0.5x to 1.5x PX_PER_FRAME when |dx| >= PX_PER_FRAME); LP-3 rewritten (F = sum over pairs of (1 + k_n)); LP-6 and LP-7 still pass; determinism (two builds are byte-identical); the real assets build with the new counts and the build prints F and N per mood; update the constants, config, loop and library tests that assumed the old formula; `assets/` is untouched.
    - _Requirements: 13.10, 13.11, 13.12, 14.12_
  - [x] 8.9 Clean pause frame
    - The build creates one clean frame per scene: 720x432, solid color equal to the scene's corrected background target. It inserts that frame after the last frame of each pass (forward and mirrored), with `K0` cross-dissolve junction pairs on both sides of it. `scenes.json` records `holdAfter` as the stored indices of the clean frames, and the hold shows the clean frame.
    - The library validates the `holdAfter` entries and refuses a mood with an inconsistent entry. The scheduler logic is unchanged.
    - Tests: LP-10 (the clean frame is uniform and equals the background target); LP-8 updated (held positions map to the clean frame, and the stored frame before the hold is a dissolve toward it); SC-9 updated for the intentional clean frame (no blank position other than the clean frame itself); the library refuses an inconsistent entry; two builds are byte-identical; `assets/` is untouched; the real build prints F and N per mood.
    - _Requirements: 13.12, 13.18, 13.19, 14.15_
  - [x] 8.10 Blank start and slide-in entry
    - In the build, rotate the base sequence to: clean frame, mirrored frames, clean frame, forward frames. `holdAfter` = [0, index of the second clean frame].
    - Replace the cross-dissolve junction clean frame -> first frame of a pass by a slide-in of that frame from fully off the deck. The slide-in is a pure function in the motion module. The start shift comes from the foreground bounding box of the frame; its threshold lives in one place. The entry moves at constant speed `PX_PER_FRAME`. Keep last frame -> clean frame as the `K0` cross-dissolve.
    - The player always starts at loop position 0 (library and scheduler start), so every scene opens on the clean frame.
    - Tests: LP-11 (the first stored frame is the clean frame and is uniform; loop position 0 maps to it); LP-12 (the first image after the first hold has no foreground pixel inside the deck); LP-13 (entry displacement per image is within 0.5x to 1.5x `PX_PER_FRAME`); LP-3, LP-8 and SC-9 updated for the rotated sequence; two builds are byte-identical; `assets/` is untouched; the real build prints per mood F, H, N, `holdAfter`, and per pass the entry shift D and the in-between count.
    - _Requirements: 13.9, 13.11, 13.15, 13.18, 13.19, 13.20, 14.1_
  - [x] 8.11 Higher image rate
    - In `scene/constants.ts` only: `SCENE_FRAME_INTERVAL_MS` 83 -> 66 and `PX_PER_FRAME` 55 -> 44. H becomes 12. The `sceneFrameIntervalMs` config default becomes 66 through the constant. Update every test that hard-codes 83, 55 or 10.
    - Tests: the config default equals 66 and an invalid value falls back to it; `holdFrames(800, 66)` = 12; the LP-9 and LP-13 bounds still hold with the new constant; the real build prints F and N per mood, the scenes folder size and the file count.
    - _Requirements: 13.11, 13.18, 14.12, 14.14_
  - [x] 8.12 Substitute shift for rejected in-pass pairs
    - Add a pure `substituteShifts(shifts)` to the motion module. For each in-pass pair whose estimated shift was rejected (0), use the integer mean of the nearest earlier and the nearest later usable in-pass pair of the same pass, rounded half away from zero. If only one side has a usable pair, use that one.
    - `buildLoopDetailed` calls it for the mirrored pass and the forward pass separately, junction pairs excluded, before k and the in-between frames are computed. A pass with no usable pair keeps the cross-dissolve.
    - The real build prints per pass the estimated and the substituted shifts. It also writes a review strip per mood to `/tmp/phantomdeck-shots/pass-<mood>.png` (not committed) with the stored frames of the first pass at small size.
    - Tests: LP-14 (examples `[-103,-162,-207,0,-184]` gives `[-103,-162,-207,-196,-184]`, `[0,0,0]` is unchanged, `[0,100,0]` gives `[100,100,100]`; property: usable entries are unchanged, no zero in the output when any input is non-zero, determinism); a synthetic three-frame pass with a rejected middle pair interpolates with the substitute shift; LP-3, LP-9 and the determinism test still hold; `assets/` is untouched; on the real assets the rejected pair of the normal scene gets a non-zero shift.
    - _Requirements: 13.11, 13.14, 13.15, 13.17_
  - [x] 8.13 Exhaustive shift search
    - Replace the coarse 4x search in `estimateShift` by an exhaustive full-resolution search over -DX_MAX..+DX_MAX. SAD is taken over every 4th row and all columns. Columns that a shift leaves uncovered are filled with the corner background color. Keep the same tie rule (smaller |dx|, then the negative one) and the 5 percent margin over dx = 0.
    - Remove the coarse stage and the helpers that become unused. The build prints the measured estimation time.
    - Tests: LP-15 (the result equals an independent brute-force minimum on random two-block pairs with different shifts; regression for the failure mode: a large faint object plus a small high-contrast object); LP-6, LP-7, LP-9, LP-14 and the determinism test still hold.
    - Real-asset regression: normal mirrored estimates within 2 px of [-104,-162,-206,-128,-88]; worried within 2 px of [-139,-234,-106] followed by a pair with no usable shift; onfire within 2 px of [-118,-80,-146,-168,-260].
    - Update the tests that assumed the old estimates (for example the normal scene's substituted -196). The real build prints per pass the estimated, substituted and final shifts, and F, H, N, `holdAfter` and the estimation time.
    - _Requirements: 13.14, 13.15_
  - [x] 8.14 Narrow-window blend for motion-compensated in-betweens
    - Add a pure `blendWeight(i, m)` to the motion module. It returns the weight of the later frame B as an integer from 0 to 256, with a window `HALF_WINDOW` = 1/8 around the middle of the pair (0 for t <= 3/8, 256 for t >= 5/8, linear in between, 128 at t = 1/2, where t = i / m). It uses integer arithmetic only. `HALF_WINDOW` lives in one place in the motion module.
    - `interpolate` uses `blendWeight` instead of the linear weight when dx != 0. K0 cross-dissolve pairs (dx = 0, junctions) and slide-ins are unchanged.
    - Fix the existing review-strip script: its composite crops the frames wrongly. It must place tile t at left `(t % 5) * 144` and top `floor(t / 5) * 144`, and the sheet must not clip.
    - The real build prints per mood F, H and N, and writes a review strip of the exit pair of each mood to `/tmp/phantomdeck-shots` (not committed), built with the corrected stitch.
    - Tests: LP-16 (`blendWeight` is monotonic, 0 at t <= 3/8, 256 at t >= 5/8, 128 at t = 1/2, symmetric); LP-6 (dx = 0 still equals the plain cross-dissolve) and LP-7 (a block moved by a known shift appears at the interpolated position within 1 px) still pass; a synthetic block that leaves the deck keeps its exact colour before the middle of the pair and is absent after it; determinism (two builds are byte-identical); `assets/` is untouched; stitching the 15 tiles of a stored frame equals a known synthetic frame.
    - _Requirements: 13.14, 13.16_
  - [x] 8.15 Coverage-aware compositing for in-between frames
    - In `scripts/scenes/motion.ts` add a pure `coverage(width, shift, guard)` that returns, for a frame of `width` columns translated by `shift`, which output columns the translated frame covers; columns within `guard` columns of an uncovered strip that lies inside the deck count as uncovered. Add `BOUNDARY_GUARD = 2` in one place in the motion module.
    - `interpolate` uses the coverage of the translated A and the translated B per pixel: both covered, blend with `blendWeight`; only one covered, take that frame's pixel unchanged (no blend, no background fill); none covered, use the background color. If the guard would leave a pixel uncovered by both frames, ignore the guard for that pixel. Slide-in entries and K0 cross-dissolve pairs (dx = 0, junctions) are unchanged.
    - The real build writes review strips of the exit pairs of all three moods (normal, worried, onfire), for the forward and the mirrored pass, to `/tmp/phantomdeck-shots` (not committed), using the existing review script.
    - Tests: LP-17 (coverage ranges for both signs of the shift; a synthetic block that leaves the deck on the right and on the left, for K = 1, 2 and 3, never has its cut inside the deck in any in-between frame, so its rightmost or leftmost block column is the last or first deck column or the block lies fully inside the deck; a block inside both frames is unchanged, with positions within 1 px as in LP-7); LP-6 and LP-16 still pass; determinism (two builds are byte-identical); `assets/` is untouched.
    - Real-asset check: for every in-between frame of the real exit pairs of normal, worried and onfire, in both passes, no foreground column box touches an interior column boundary created by a translation. Preferred assertion: the foreground rightmost column of the box is either the last deck column or at least 8 px away from any foreground-free vertical strip edge. If that generic assertion is hard to state, assert on the exit pairs only: for each in-between frame the foreground column nearest the leaving edge (the rightmost column for a pass that leaves on the right, the leftmost for a pass that leaves on the left) is the deck edge column, or the frame has no foreground.
    - _Requirements: 13.14, 13.16_
  - [x] 8.16 Foreground priority in the both-covered columns
    - Move `FOREGROUND_THRESHOLD = 48` to `packages/core/src/scene/constants.ts` (shared by `slideIn` and `interpolate`); `motion.ts` imports it.
    - In `scripts/scenes/motion.ts`, in `interpolate`, for dx != 0 and columns covered by both translated frames: a pixel is foreground in a frame if the summed absolute R, G, B difference to that frame's own background color exceeds `FOREGROUND_THRESHOLD`. If exactly one of the two pixels is foreground, use that pixel unchanged; otherwise use the `blendWeight` weight. K0 cross-dissolve pairs (dx = 0, junctions) and slide-ins are unchanged. Only-one-covered and none-covered columns are unchanged (task 8.15).
    - Rebuild the real assets and run `npm run review:scenes`; the worker reports what the exit-pair strips (`/tmp/phantomdeck-shots/exit-*.png`, `pass-*.png`) show for normal, worried and onfire, in both passes, and states whether any creature is still cut by a vertical edge inside the deck. Strips are not committed.
    - Tests: LP-18 (per-pixel rule: exactly-one-foreground picks that pixel; both or neither foreground uses the weight; the threshold boundary 48 versus 49; a synthetic block present in only one frame and straddling the seam keeps its full width in every in-between frame for K = 1, 2 and 3, no vertical cut inside the deck; a misaligned sprite present in both frames gets the union silhouette; dx = 0 is not affected; symmetric and deterministic); LP-6, LP-7, LP-16, LP-17 still pass (update LP-7 for the new leaving-block behaviour as described in design.md); determinism (two builds are byte-identical); `assets/` is untouched.
    - Real-asset check: for every in-between frame of the real exit and entry pairs of normal, worried and onfire, in both passes, no foreground block that is present in only one of the two frames has a vertical cut edge at an interior column of the deck (the foreground column nearest the leaving edge is the deck edge column, or the block is fully inside the deck).
    - _Requirements: 13.14, 13.16_
  - [x] 8.17 Baseline fixture for the accepted moods (record first)
    - Run this task before any other task of the onfire amendment (8.17 to 8.25) changes the build. Verify first that `git diff 5d475f6 HEAD -- packages` is empty, so the fixture is recorded from the unchanged build.
    - Add `packages/streamdeck-plugin/scripts/record-scene-baseline.ts` and the package script `record:scene-baseline` (same `vite-node` pattern as `review:scenes`). The script builds `normal` and `worried` from `assets/` with the current code into a temporary folder (never into `assets/`) and writes `packages/streamdeck-plugin/test/fixtures/scene-baseline.json`.
    - The fixture records the commit hash it ran at, the installed `sharp` version, for every stored frame the sha256 of the concatenated bytes of its 15 tile files and the sha256 of its decoded pixels, and the `scenes.json` entries (F, H, N, holdAfter) of both moods. It contains no absolute or personal paths.
    - Run the script once, commit the generated fixture together with the script.
    - Add the RA-1 test to `test/build-scenes.test.ts`: for `normal` and `worried`, every stored frame digest and the `scenes.json` entry equal the fixture. On a mismatch the message says whether only the PNG bytes changed (encoder or `sharp` change) or the decoded pixels changed (a real regression). The test is skipped with a visible message when the `assets/` frames are absent, like LP-15(c).
    - Tests: RA-1 passes against the unchanged build; the recorder is deterministic (two runs write byte-identical fixtures); the fixture holds one digest pair per stored frame, 74 for `normal` and 72 for `worried` (the current F values); `assets/` is untouched.
    - Gate: run `npx vitest run` and `npm run typecheck`; commit only when both pass.
    - _Requirements: 13.23, 30.11_
  - [x] 8.18 Scene look constants and limits
    - In `packages/core/src/scene/constants.ts` export `SCENE_SCALE` (`Record<Mood, number>`: normal 1.0, worried 1.0, onfire 0.90), `SOFT_SEAM_ENABLED` (`Record<Mood, boolean>`: normal false, worried false, onfire true), `EDGE_BAND_PX = 40` and `FAINT_FLOOR = 12`. Mark `EDGE_BAND_PX` and `FAINT_FLOOR` with a `// proposal` comment. The player never imports them and `scenes.json` does not carry them.
    - Create `packages/streamdeck-plugin/scripts/scenes/limits.ts` exporting `TOP_CLEARANCE_PX = 8`, `EDGE_CUT_TOLERANCE = 8`, `EDGE_CUT_RUN_MIN = 24`, `SEAM_STEP_FACTOR = 2.0`, `SEAM_STEP_FLOOR = 6`, `GROUP_FOREGROUND_THRESHOLD = 120` and `GROUP_HEIGHT_TOLERANCE_PERCENT = 10`. The proposals carry a `// proposal` comment.
    - Add a pure `scenePerMille(scale)` (in `scripts/scenes/scale.ts` or `limits.ts`, one place) that returns `p = round(1000 s)` and throws unless `0 < s <= 1` and `s` has at most three decimals, so no float reaches the geometry.
    - The constants are read by the later tasks; this task wires nothing into the build, so the output stays unchanged.
    - Tests: constants have the specified values and types; the scale validator accepts 0.001, 0.8 and 1, and rejects 0, negative values, values above 1, `NaN` and values with more than three decimals; a source scan finds no other file that declares these numbers as scene settings; RA-1 still passes.
    - Gate: run `npx vitest run` and `npm run typecheck`; commit only when both pass.
    - _Requirements: 13.21, 13.24, 13.25, 13.26_
  - [x] 8.19 Scene scale (`scripts/scenes/scale.ts`)
    - Pure module on raw RGBA `Frame`, no `sharp` import: `sceneGeometry(scale, frameWidth = 720, frameHeight = 432)` (picture size `roundDiv(720 p, 1000)` by `roundDiv(432 p, 1000)`, `left = floor((720 - w') / 2)`, `rightMargin`, `top = 432 - h'`; identity geometry for `p = 1000`), `resampleArea` (exact-area integer average, one rounding half up, alpha 255), `marginFill` (each channel rounded half up) and `scaleFrame(frame, geo, fill)` (resample, paste at `(left, top)`, margins equal `fill`).
    - Add the thin async wrapper `scaleSceneFrame(png, scale)` using the existing `toFrame` and `fromFrame` helpers; for `p = 1000` it returns the input Buffer itself with no decode and no encode.
    - Do not call the module from `build-assets.ts` yet; the build output stays unchanged.
    - Tests: LP-19 (a) to (h) in `test/scale.test.ts`, including the exact example `[10, 20, 30, 40, 50]` to `[12, 24, 36, 48]`, geometry at 1.0 and 0.90 (p = 900: picture 648 x 389, left 36, right margin 36, top 43), weight sums, anchor and centering, margin color, scale 1.0 returning the same Buffer (`===`) and determinism; RA-1 still passes.
    - Gate: run `npx vitest run` and `npm run typecheck`; commit only when both pass.
    - _Requirements: 13.21, 13.22, 13.23, 30.11_
  - [x] 8.20 Edge fade (`scripts/scenes/scale.ts`)
    - Add `edgeFadeWeight(e, band)` (integer 0..256, `min(256, roundDiv(256 e, band))`) and `fadeEdges(frame, geo, fill, band)`: per channel `(wq x src + (256 - wq) x fill + 128) >> 8` for picture columns within `band` columns of an edge that lies inside the deck (left edge when `left >= 1`, right edge when `rightMargin >= 1`), where `e` is the distance to the nearest such edge. Margins and columns at `e >= band` are unchanged, and the identity geometry returns the input unchanged. The function throws when the picture is narrower than `2 x band`.
    - Add `foregroundRows`, `groupHeight` (threshold `GROUP_FOREGROUND_THRESHOLD`, 0 without foreground) and a `medianGroupHeight` helper (even count: `roundDiv` mean of the two middle values) for the later report.
    - Do not call the module from `build-assets.ts` yet.
    - Tests: LP-20 (a) to (e) and (g) in `test/scale.test.ts`: weight example row for band 40 (0, 6, 32, 64, 128, 192, 250, 256), never farther from the fill than the source, pixels equal to the fill unchanged, only edges inside the deck fade, a block touching the picture edge ends within `EDGE_CUT_TOLERANCE` of the fill with no mismatch run of `EDGE_CUT_RUN_MIN` rows (the control without the fade shows the run), mirror symmetry, determinism; examples for `groupHeight`; RA-1 still passes.
    - Gate: run `npx vitest run` and `npm run typecheck`; commit only when both pass.
    - _Requirements: 13.25, 13.24, 30.11_
  - [x] 8.21 Wire scale and edge fade into the scene build; reports and real-asset checks
    - In `build-assets.ts` `buildScenes`, run `scaleSceneFrame` and `fadeEdges` per frame after the background correction and before the clean frame, the shift search, the in-between frames, the slide-in entries and the slicing, using `SCENE_SCALE[mood]` and `EDGE_BAND_PX`. Add optional `scale?: Record<string, number>` to `BuildScenesOptions` so tests can override it. `scenes.json` keeps its current shape.
    - Add the top clearance assertion: for a mood with `top >= 1`, `foregroundRows(frame, fill, FOREGROUND_THRESHOLD).minY >= top + TOP_CLEARANCE_PX` for every scaled, faded frame; otherwise the build fails with the mood, the frame index, the row and the picture top row. Do not skip or weaken the check; if it fires on the real frames, stop and report.
    - Make `buildLoopDetailed` return, for each stored frame, the list of horizontal translations of the pictures that contribute to it (`[]` clean frame, `[0]` source frame, `[0, 0]` K0 dissolve, `[sA, sB]` motion-compensated in-between, `[s]` slide-in in-between).
    - Split `estimateShift` into `estimateShiftDetailed` (returns `{ dx, sad0, sadBest }`) and `estimateShift` (calls it, result unchanged). The build prints, per mood: scale, picture size and margins, the median group height, the lowest foreground row and whether the soft seam is on (still off in this task); and for every in-pass pair: `dx`, the SAD gain over `dx = 0` in percent and the mean absolute residual after the shift.
    - Keep the commit green: tests that build synthetic moods named `onfire` and assert counts or bytes pass `scale: { onfire: 1 }` unless they test the scale. The existing real-asset LP-15(c) onfire expectation (`[-118, -80, -146, -168, -260]`) keeps its values and runs on an unscaled onfire build through the `scale` override, so it still asserts what it asserted. Task 8.24 replaces it with RA-6.
    - Rebuild the assets with `npm run build:keys` (generated output stays out of git).
    - Note: the first implementation run of this task (uncommitted) stopped because RA-2 failed at scale 0.80 with the old figures. The scale is now 0.90 and RA-2 uses the corrected measure (all source frames, cover fit). At 0.90 read the alignment report again, in particular any pair whose shift equals `DX_MAX` (360), which means the search hit its boundary. Report such a pair; do not change `DX_MAX`.
    - Tests: RA-1 (normal and worried tiles and `scenes.json` entries identical to the fixture); RA-2 (median group height over all source frames, cover fit, threshold `GROUP_FOREGROUND_THRESHOLD`; unscaled medians normal 286, worried 317, onfire 291; onfire at 0.90 is about 262; assert in integers that `onfire x 100` is within [`normal x 90`, `normal x 110`], which with normal 286 is [25740, 31460]; the three values are printed); RA-3 (onfire picture 648 x 389, left 36, right margin 36, top 43, minimum foreground row of every onfire frame at least 51 = 43 + `TOP_CLEARANCE_PX`, normal and worried report identity geometry); RA-4 (outermost picture columns within `EDGE_CUT_TOLERANCE` of the fill, and no inside-deck edge column of any stored onfire frame has a mismatch run of `EDGE_CUT_RUN_MIN` rows, using the translation lists; the message names the stored frame, the column and the first row); RA-7 (tile file count equals F x 15 per mood, `F + 2H == N`, `a == 0`); LP-4 determinism with a synthetic scene at scale 0.90 (picture 648 x 389, left 36, right margin 36, top 43; two builds byte-identical); LP-20 (f) through `interpolate`; a build of a synthetic scene with a picture narrower than `2 x EDGE_BAND_PX` fails with a clear message; the top clearance assertion fails on a synthetic frame with content in the first picture rows; `assets/` is untouched. If RA-2, RA-3 or RA-4 fail on the real frames, do not change the limits; stop and report the numbers.
    - Gate: run `npx vitest run` and `npm run typecheck`; commit only when both pass.
    - _Requirements: 13.21, 13.22, 13.23, 13.24, 13.25, 30.11_
  - [x] 8.22 Soft seam weight in `interpolate`
    - Before changing `motion.ts`, copy `interpolate` and the helpers it needs, as they are at commit 5d475f6 (`git show 5d475f6:packages/streamdeck-plugin/scripts/scenes/motion.ts`), into the frozen test fixture `packages/streamdeck-plugin/test/fixtures/interpolate-5d475f6.ts`.
    - Add an optional `softSeam` argument to `interpolate` (default `false`) and an option on `buildLoopDetailed` that passes it on. For `dx != 0` in the both-covered columns, add stage 1b after the foreground-priority stage 1: when neither pixel is `clear` and exactly one is farther from its own background than `FAINT_FLOOR`, take the farther pixel unchanged for any blend weight; otherwise the narrow-window blend of stage 2. `clear` and `FAINT_FLOOR` use `FOREGROUND_THRESHOLD` and `FAINT_FLOOR` from `scene/constants.ts`. With `softSeam` false the stage is never entered. `dx = 0` pairs, junction pairs and slide-ins are unchanged.
    - Add `softSeam?: Record<string, boolean>` to `BuildScenesOptions`, defaulting to `SOFT_SEAM_ENABLED`, and export `columnSegments` so tests find the same coverage boundaries as `interpolate`. Update the per-mood build report to print the switch.
    - Tests: LP-21 (a) to (g) in `test/motion.test.ts`: the `none`/`faint`/`clear` boundaries at 12/13 and 48/49 using the imported constants, the per-pixel rule for `wB` = 0 and 256, the seam-step limit `sumSeam <= SEAM_STEP_FACTOR x max(sumRef, SEAM_STEP_FLOOR x H)` on the synthetic faint trail pair (trail in A only and in B only, both directions of motion, `abs(dx)` from 60 to `DX_MAX`, k = 1, 2, 3, every i), the worked example (trail pixel (70, 20, 70) over background (40, 20, 70), k = 3: seam steps 0, 15, 30 with the switch off, with at least two above 12, and 0, 0, 0 with it on), clear-in-one-frame and `dx = 0` unchanged, byte identity of `interpolate` without the argument and with `false` against the frozen copy for random inputs, mirror symmetry and determinism, two `none` and two `faint` pixels blended as before. RA-5 on the real onfire frames (soft seam on): the same limit at every boundary of every motion-compensated in-between; the same measure printed for normal and worried without asserting it. RA-1 still passes (normal and worried unchanged). If RA-5 fails, do not weaken the limits; report the numbers.
    - Gate: run `npx vitest run` and `npm run typecheck`; commit only when both pass.
    - _Requirements: 13.26, 13.16, 13.23, 30.11_
  - [x] 8.23 Preview video command
    - Add `packages/streamdeck-plugin/scripts/preview-scene.ts` (pure functions plus the `execFile` wiring), `scripts/run-preview-scene.ts` and the package script `preview:scene` (`vite-node scripts/run-preview-scene.ts --`, same pattern as `review:scenes`), usable as `npm run preview:scene -w @phantomdeck/streamdeck-plugin -- <mood> [--out <path>]`.
    - `previewFrames(entry)` returns `Array.from({ length: N }, (_, p) => storedFrame(p, entry))` using the `storedFrame` of `@phantomdeck/core` and the `scenes.json` entry (holds included). Each distinct stored frame is stitched once with the existing `stitchFrame` of `review-strip.ts` (tile `t` at `(t % 5 x 144, floor(t / 5) x 144)`) and written as `pos-00000.png` and so on. `ffmpegArgs(dir, out)` builds the vector for `-framerate 500/33`, `libx264`, `yuv420p`, `-crf 18`, passed to `execFile` as an array, never as a shell string.
    - `assertUnderTmp(target)` resolves the path and the real path of its parent against `realpath('/tmp')` and throws `PreviewPathError` with the offending path otherwise. Order of checks: mood name, output path, `ffmpeg -version` (else `FfmpegMissingError` naming `ffmpeg`), then the private directory `mkdtemp('/tmp/phantomdeck-preview-')` with mode 0700. The frame PNGs are removed in a `finally` block; the video stays and its path is printed. A missing tool or a bad path leaves nothing on disk. It stops with a clear message when `scenes.json` is missing.
    - The module is not imported by `plugin.ts` or any `src/` file, is not part of the normal build and is never run by tests.
    - Tests: LP-22 (a) to (f) in `test/preview-scene.test.ts` with no video encoded: frame list equals the player mapping for every mood including holds; stitch geometry with 15 distinct flat tiles; `assertUnderTmp` accepts `/tmp` and `/private/tmp` paths and rejects `/Users/x/out.mp4`, `/tmp/../etc/x`, `/tmpx/out.mp4` and a relative path that resolves outside `/tmp`, writing nothing; `ffmpegArgs` contains `-framerate 500/33` (asserted equal to `1000 / SCENE_FRAME_INTERVAL_MS`) and `-pix_fmt yuv420p`; a fake `execFile` failing with `ENOENT` gives `FfmpegMissingError` and creates no directory; a source scan finds no import of the module from `src/`. The worker does not commit any video or frame.
    - Gate: run `npx vitest run` and `npm run typecheck`; commit only when both pass.
    - _Requirements: 13.27, 30.11_
  - [x] 8.24 Onfire re-measure and worker report
    - RA-6: record the mirrored-pass onfire shifts from the first build at scale 0.90 in `test/build-scenes.test.ts` and assert them within 2 px. Remove the unscaled onfire expectation added in task 8.21 from LP-15(c). The normal and worried expectations of LP-15(c) stay as they are. No assertion of tasks 8.21 and 8.22 is changed.
    - Rebuild the assets (`npm run build:keys`), write the exit-pair and entry strips of all three moods with `npm run review:scenes` to `/tmp/phantomdeck-shots` (not committed), and run `npm run preview:scene -w @phantomdeck/streamdeck-plugin -- onfire`. The video stays in `/tmp`; it is not committed.
    - The worker reports to the owner: F, H, N and `holdAfter` per mood (onfire F and N changed), the scene folder size and file count, the per-mood report (picture size, group heights, lowest foreground row), the per-pair alignment report of the onfire scene (`dx`, SAD gain, residual) with the pairs that have a gain near the 5 percent margin or a large residual marked, the RA-1 to RA-7 results, and the printed path of the preview video.
    - The worker views the stitched strips (exit pairs, entries, first pass) and states for normal, worried and onfire whether any creature or smoke or flame trail is still cut by a vertical edge inside the deck, and whether a doubled pumpkin rim is visible in the strips. It does not judge the video.
    - The task is not complete if RA-2, RA-3, RA-4 or RA-5 fail. Do not weaken or skip an assertion or change a limit; report the failing numbers and stop for an owner decision.
    - Tests: RA-6 passes; RA-1 to RA-7 and LP-19 to LP-22 pass; determinism test passes; `assets/` is untouched.
    - Gate: run `npx vitest run` and `npm run typecheck`; commit only when both pass.
    - _Requirements: 13.24, 13.25, 13.26, 13.27, 30.11_
  - [x] 8.25 (manual) Check the scaled onfire scene on the deck
    - The owner first opens the preview video of task 8.24 (path printed by the worker) and judges the scene there. Then the owner checks the onfire scene on the real deck (lowered `thresholds` in `~/.config/phantomdeck/config.json` as in task 8.26, deleted afterwards).
    - The onfire scale is 0.90. The pumpkin body is meant to be about as big as in normal and worried, while the flames and the trail are about 10 percent smaller. The owner may lower the scale afterwards with a one-constant change in `SCENE_SCALE` plus a rebuild.
    - Confirm: the pumpkin and the fire have a similar size to the creatures in normal and worried; there is no vertical seam in the flame and smoke trail; there is no new cut at the edge of the scaled picture (the 36 px side margins and the 40 px fade look natural, not like a dark frame or a gradient edge); the motion is smooth; and whether the doubled pumpkin rim and the robotic feel remain (Open Question 18c). Report any problem with the pass, the stored frame number and the position of the defect. Say whether `EDGE_BAND_PX` (18a) or the scale 0.90 (18b) should change.
    - Confirm that normal and worried look the same as before (they were not changed).
    - Record the result in `docs/spikes/phase1-first-deck.md`.
    - After the result, the owner decides whether the open task 8.16 and the manual check 8.26 can be closed or must be amended; the onfire items of 8.26 are covered by this task. Nothing is closed automatically. If the robotic feel remains, the next options are listed in the design section "Known limits and open risks of the onfire amendment" and need an owner decision before a new task.
    - Tests: owner confirms.
    - _Requirements: 13.21, 13.24, 13.25, 13.26, 13.27_
  - [x] 8.26 (manual) Check the alternating scene on the deck
    - Owner confirms on the real deck that the scene opens on the blank purple screen, that the ghost enters from the right edge and runs left with the pumpkin behind it, and then the mirrored pass runs left to right. Confirm that the entry looks good, that the speed is steady, and whether the motion looks choppy at 66 ms.
    - Confirm that the deck keeps up at the 66 ms interval and note skipped ticks in the plugin log. If it does not keep up, the fallback is 83 ms with `PX_PER_FRAME` 55 (two constants in `scene/constants.ts`).
    - Also confirm that the deck returns home when Kiro finishes (hook Stop delivery). Note any `agent-stop` request that did not arrive.
    - Confirm that the jump seen in the pumpkin pair of the normal scene is gone. Report any remaining jump with the stored frame number from the plugin log if available.
    - Confirm that no creature is shown as a flat slab with a straight vertical edge inside the deck in the normal, worried and onfire scenes (the foreground-priority fix of 8.16).
    - Confirm that the two jumps seen when the pumpkin nearly vanishes at the right and at the left of the deck are gone. Say whether the motion still feels robotic, and describe what feels robotic.
    - Confirm the worried scene (the ghost with teardrops) and the onfire scene on the deck, and that no creature is cut inside the deck: a creature that leaves the deck is cut only at the deck edge. Report any cut inside the deck with the mood, the pass and the stored frame number from the plugin log if available.
    - Confirm the mood switch: for the test, create `~/.config/phantomdeck/config.json` with lowered `thresholds` (`ctxWorried`, `ctxOnfire`, `mediaOnfire`) so that the worried and onfire scenes appear during a short session, check that the scene changes without a blank frame, and delete the file afterwards.
    - Record the result in `docs/spikes/phase1-first-deck.md`.
    - Tests: owner confirms.
    - _Requirements: 14.12, 14.14_

- [x] 9. DeckStore
  - [x] 9.1 DeckStore wiring
    - `store.ts`: owns `RouterState`, `WorkState`, mood and epoch; `press`, `hookEvent`, `keyAppeared`, `keyLost`, `tick`; emits `WORK_START` and `WORK_END` only on a change of `workActive`; evaluates auto-close predicates after each change; passes `RUN` effects to a handler.
    - Tests: duplicate `SUBMIT` emits one `WORK_START`; Stop key emits `WORK_END` and suppresses `SUBMIT` for the window; `keyLost` closes an open drawer and keeps working; auto-close predicate closes only its drawer.
    - _Requirements: 4.6, 4.9, 5.5, 5.6, 7.1, 7.3, 7.5, 7.6, 8.9_
  - [x] 9.2 Working screen scenario test
    - Scenario with fakes: open Git, press Review Changes (flow marked `submitsPrompt`), `SUBMIT` arrives, drawer closes, every position gets a scene tile except Stop, presses on other keys do nothing, `STOP_HOOK` returns to home with all keys restored.
    - Tests: the scenario of R9.9 for Phase 1 (only Stop live).
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.6, 9.9_

- [x] 10. Hook server and hook install
  - [x] 10.1 Hook server
    - `hooks/server.ts` per the design: listen on `127.0.0.1`, pipeline order Host, Origin, route, method, body cap 64 KiB, JSON, session id; routes `POST /v1/hook/prompt-submit`, `POST /v1/hook/agent-stop`, `GET /v1/health` returning only `{"status":"ok"}`; `EADDRINUSE` handled.
    - Tests: HS-1 to HS-6 on a real server with port 0; port-in-use logs once and does not throw; health body has no ids or paths.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 30.7_
  - [x] 10.2 Hook definition and installer
    - `.kiro/hooks/phantomdeck-hooks.json` in the format chosen by spike 1.5, with `__PORT__`. `install-hooks.ts`: reads port from config, writes only `phantomdeck-hooks.json`, refuses to overwrite a file whose hooks do not all start with `phantomdeck-`, idempotent, `--dry-run`, `--uninstall`, prints actions.
    - Tests: with a temporary home directory containing a foreign `mxkiro-bridge.json`, install, reinstall, dry run and uninstall leave the foreign file byte-identical; the hook command contains `127.0.0.1`, `-X POST`, a timeout and `exit 0`; custom port is substituted.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7_

- [x] 11. Plugin shell and first working deck
  - [x] 11.1 Slot action, DeckPort and plugin entry
    - `slot-action.ts`, `deck-port.ts`, `plugin.ts`, `mac-automation.ts` stub: register the slot action, map willAppear, willDisappear and keyDown to the store, implement `DeckPort` on the registry, start the hook server and the store, `streamDeck.connect()`. Rollup builds `bin/plugin.js`.
    - Tests: unit tests of `SlotAction` with a fake SDK event (coordinates mapped, events without coordinates ignored); `npm run build` succeeds.
    - _Requirements: 2.5, 4.6, 4.7, 29.5_
  - [x] 11.2 Profile auto-switch
    - `profile-manager.ts`: on application launch switch every connected DeviceType 0 device to `PhantomDeck`; log and continue on failure.
    - Tests: fake SDK: launch event switches each connected classic device and skips others; a rejected switch logs a warning and does not throw.
    - _Requirements: 28.2, 28.3, 28.4_
  - [x] 11.3 (manual) First deck check
    - Link the plugin, install the profile, install the hooks with task 10.2, submit a prompt in Kiro. Confirm: the home page shows icons and placeholders; a prompt turns the deck into the normal scene with only Stop live; Stop and the agent stop hook return home.
    - Tests: owner confirms each item; record in `docs/spikes/phase1-first-deck.md`.
    - _Requirements: 3.2, 3.3, 9.1, 9.2, 9.6_
  - [x] 11.4 (spike, manual) S2: frame rate, ordering and SVG fonts
    - Measure the achievable `setImage` rate for 15 keys, check that a stop leaves no late frame, and check placeholder text on hardware. Set `sceneFrameIntervalMs`. If SVG text is poor, record the rasterize-at-build fallback and open a task for it.
    - Tests: owner confirms; interval default updated and recorded in `docs/spikes/S2-render.md`.
    - _Requirements: 14.3, 14.9, 3.3_

- [x] 12. Session health and mood
  - [x] 12.1 Health parser
    - `health/parser.ts`: pure chunk parser returning the last `contextUsage` percentage and the sum of `images` lengths for `user` records; skips blank, malformed and partial lines.
    - Tests: HL-1; examples from a real `messages.jsonl` shape (synthetic data in the test, not copied from the user's sessions).
    - _Requirements: 11.1, 11.2_
  - [x] 12.2 Incremental reader
    - `health/reader.ts`: per absolute path `{mtimeMs, size, offset, remainder, usage, media}`, read only appended bytes, reset on truncation, bounded work for large files.
    - Tests: HL-2 incremental equals full parse for any chunking; HL-3 isolation across files in any read order; truncation resets; unchanged mtime and size causes no read.
    - _Requirements: 11.4, 11.6, 30.6_
  - [x] 12.3 Session locator
    - `health/locator.ts`: find the session directory for a validated id (candidates from 4.1) under `~/.kiro/sessions/*`; no hash computation; no id means newest `sess_*/messages.jsonl`; an id that is not found means unknown health; cache found paths; retry misses at most every 3 s.
    - Tests: fake file tree: exact id found with and without `sess_` prefix; unknown id returns unknown, not the newest file; no id returns the newest; retry rate limited; directories that are not `sess_*` are ignored in fallback.
    - _Requirements: 11.3, 11.5_
  - [x] 12.4 Mood function
    - `health/mood.ts` with the thresholds from config (60, 75, 50, 70).
    - Tests: MD-1 monotonic; MD-2 more severe axis wins and the exact boundaries; unknown health gives `normal`.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.8_
  - [x] 12.5 Health polling wired to the store
    - Poll the working session every 3000 ms while `workActive`, read once on `WORK_START`, send `ACTIVITY` when a file grows, set the mood in the store, apply the mood only while working.
    - Tests: fake clock and file system: poll starts on work start, stops on work end; a context change moves the mood to `worried` and then `onfire`; idle never polls; mood changes mid-scene go through the scheduler without a blank (integration with 8.2).
    - _Requirements: 9.7, 11.7, 12.7_
  - [x] 12.6 (manual) Mood check on hardware
    - Owner runs a Kiro session and confirms the mood scene follows context usage (use a long session or a test file with lowered thresholds in config).
    - Tests: owner confirms normal, worried and onfire scenes each appear; record in `docs/spikes/phase1-mood.md`.
    - _Requirements: 12.2, 14.5_

- [x] 13. Automation layer
  - [x] 13.1 AutomationPort and shortcuts
    - `automation/port.ts` interface as in the design; `automation/shortcut.ts` with `parseShortcut` and `formatShortcut`; in-memory fake `AutomationPort` for tests.
    - Tests: SH-1 round trip; invalid shortcut strings are rejected with a message; the fake records calls in order.
    - _Requirements: 29.1_
  - [x] 13.2 Temporary directories
    - `automation/temp-dir.ts`: `mkdtemp` under `os.tmpdir()` with prefix `phantomdeck-`, mode 0700, removal helper, start-up sweep of directories older than one hour.
    - Tests: directory mode is 0700; names are unique; sweep removes old `phantomdeck-*` directories and leaves others; removal on thrown error.
    - _Requirements: 19.6, 20.6, 29.3_
  - [x] 13.3 osascript error classification
    - `classifyOsaError(exitCode, stderr)` returning `PermissionError(kind)`, `KiroNotRunning` or `Unknown`.
    - Tests: recorded sample stderr strings for Accessibility, Automation and Screen Recording; unknown errors never include the arguments in the message.
    - _Requirements: 29.4, 29.6_
  - [x] 13.4 MacAutomation basics
    - `mac-automation.ts` and static JXA scripts: `pressShortcut`, `activateKiro`, `isKiroFrontmost` (bundle id `dev.kiro.desktop`), `notify`, `delay`. All through `execFile` with argument arrays; scripts read `argv`.
    - Tests: with a mocked `execFile`, each call builds the expected argument array, passes text only as an argument, and never uses a shell string.
    - _Requirements: 16.6, 29.1, 29.2_
  - [x] 13.5 Pasteboard primitives
    - JXA scripts and wrappers for `snapshot`, `restore`, `writeText` (stdin), `readText`, `writeFileRefs`. Snapshot stores every item and type.
    - Tests: mocked `execFile` for argument construction; snapshot serialization round-trips arbitrary binary data (property test over random byte arrays).
    - _Requirements: 16.1, 16.2, 16.5_
  - [x] 13.6 (spike, manual) S4: pasteboard restore on a real Mac
    - Copy an image, then a file, then rich text; run the development-only pasteboard harness, overwrite, restore; confirm each is intact.
    - Run `npm run pasteboard:spike -w packages/streamdeck-plugin -- --case image`, `--case file` and `--case rich-text` (or omit `--case` for interactive selection). The harness uses the existing `MacAutomation` pasteboard APIs, never logs clipboard contents, and restores in a `finally` path. It is not a Stream Deck action.
    - Tests: `pasteboard-spike.test.ts` covers argument parsing and mocked snapshot/overwrite/restore, including restore after a confirmation failure; no test touches the real clipboard. The owner records the real-Mac result in `docs/spikes/S4-pasteboard.md`. If restore fails for a type, record which and open a task.
    - _Requirements: 16.2_
  - [x] 13.7 ClipboardSession
    - `withClipboard`: mutex, snapshot first, restore in `finally`, `BusyError` for a second concurrent flow.
    - Tests: restore runs on success, throw and cancellation; second concurrent call rejects without touching the clipboard; restore is called exactly once per call (property over random success and failure sequences).
    - _Requirements: 16.1, 16.3, 16.4_
  - [x] 13.8 Chat focus strategy
    - `ChatFocusStrategy` with `cmdL` (default; activate Kiro, then Cmd+L), `assumeFocused` (activate Kiro only) and `cmdShiftL` (activate Kiro, then Cmd+Shift+L, which opens a new session), selected by the config field `chatFocus` (spike 1.6). Flows call `focus.ensure()` only. This module is the only place that builds Cmd+L or Cmd+Shift+L.
    - Tests: `cmdL` sends exactly Cmd+L; `assumeFocused` sends no keystroke; `cmdShiftL` sends exactly Cmd+Shift+L; each value is selected from config; not-running Kiro returns `KiroNotRunning` with no keystroke.
    - _Requirements: 16.6, 16.7, 16.8_
  - [x] 13.9 ActionRunner and feedback mapping
    - `ActionRunner.run(actionId)` looks up the flow, applies PromptGuard, catches every error, returns `FlowResult`; the slot action maps `ok` to `showOk`, `alert` to `showAlert`, `ignored` to nothing. Permission and missing-tool errors produce a notification that names the cause.
    - Tests: a flow that throws never rejects the runner; each error class maps to the expected `FlowResult` and notification; a rejected promise inside a flow does not surface as an unhandled rejection.
    - _Requirements: 29.4, 29.7, 7.7_

- [ ] 14. Prompt and snippet keys
  - [x] 14.1 Catalogue
    - `catalogue/prompts.ts`: all texts from the reference for Ops, snippets, Commit, Start Spec, Understand Workspace and Go!; new texts for Review Changes, PR Description, Resolve Conflicts, Next Task and Update Spec marked `verified: false`; `fileContext: true` only for the nine Ops entries. The flag records only that the text refers to the open file and changes no keystroke; Ops texts name the file in words (for example "this file"), and a reference text that does not gets those words added and the change noted in the commit.
    - Tests: every `ActionId` in the Layout that is a prompt or snippet has a catalogue entry; exactly the nine Ops entries have `fileContext`; every `fileContext` entry's text contains the word "file"; the five new entries are `verified: false`.
    - _Requirements: 15.1, 15.3, 15.5, 15.6_
  - [x] 14.2 Prompt send flows
    - Flows for Ops, Git, Specs and Go! (activate, `focus.ensure()`, paste, Return), inside `withClipboard`, flagged `submitsPrompt`. No flow attaches the active file by an extra step and none names a shortcut for focus.
    - Tests: with the fake port, the call sequence is exact for each flow type under each `chatFocus` value; no flow builds Cmd+L or Cmd+Shift+L itself; clipboard restored after success and failure; the Go! text is literally `Go!`.
    - _Requirements: 15.3, 15.4, 15.7, 16.1, 16.7_
  - [x] 14.3 Snippet flow
    - Activate Kiro, `focus.ensure()`, paste the text prefixed with one space, no Return, no direct Cmd+L.
    - Tests: sequence has no Return; the focus step is the only source of a focus keystroke; the pasted text starts with one space; clipboard restored.
    - _Requirements: 15.2, 16.1_
  - [x] 14.4 Focus shortcut scan test
    - A test scans the source and fails if a Cmd+L or Cmd+Shift+L keystroke is built anywhere outside the `ChatFocusStrategy` module.
    - Tests: passes on the tree; fails on a planted fixture module.
    - _Requirements: 15.6, 16.7_
  - [x] 14.5 Stop flow
    - `flows/stop.ts`: working means `STOP_KEY` via the store and nothing else; idle means `showAlert`; `StopHandlers` map with an `ide` handler.
    - Tests: pressing Stop sends no keystroke (fake port records none); idle press alerts only; the store returns home and suppresses `SUBMIT` for the window; no source file contains a cancel claim string such as "cancel" in user-visible text.
    - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5_
  - [x] 14.6 (manual) Prompt keys in Kiro
    - Depends on `14.7`; core flow tests and earlier manual checks do not prove that the live Stream Deck keys are wired. After the live composition is complete, the owner tests Snippets, Kiro Ops, Git, Specs and Go! in the real Kiro IDE with the default `cmdL` strategy. Record any key whose text needs a rewrite (the five new prompts), whether Kiro Ops prompts see the open file, what Cmd+L does when the chat input already has focus, and what it does when no chat session is open.
    - Tests: owner confirms each live key after `14.7`; results recorded in `docs/spikes/phase1-prompts.md`.
    - _Requirements: 15.2, 15.3, 15.4, 15.5_
  - [x] 14.7 Live prompt and snippet composition
    - Depends on completed `13.9` and `14.1`-`14.4`. At the live `createAskKiroComposition` boundary in `packages/streamdeck-plugin/src/ask-kiro-composition.ts`, wired from `packages/streamdeck-plugin/src/plugin.ts`, compose the maps returned by `createPromptSendFlows(...)` and `createSnippetPasteFlows(...)` into the existing `ActionRunner` catalogue without removing existing live flows.
    - Add `packages/streamdeck-plugin/test/prompt-snippet-integration.test.ts` with injected fakes. Prove that every prompt and snippet `ActionId` is registered in the live catalogue and reachable through a valid `SlotAction` key press and `ActionRunner` call, with no duplicate registration or observer dispatch.
    - Tests: the plugin integration test, the existing core `send-prompt.test.ts` and `paste-snippet.test.ts`, and `npm run typecheck` pass. The manual hardware verification remains in `14.6` and is not complete from this task alone.
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 16.1, 16.7_
  - [x] 14.8 Git drawer expansion and live integration
    - Note (2026-11-12): Open Repo was implemented here and later removed, because Kiro gives no reliable signal for the focused workspace (R15.11). Git Status, Git Diff and Git Log remain.
    - Extend the approved Git drawer layout with Git Status, Git Diff, Git Log and Open Repo entries, keeping their generated dark-purple placeholder art expectations and preserving the existing Commit, Review Changes, PR Description and Resolve Conflicts entries. Reuse the Layout/profile/placeholder machinery from `2.2`, `5.2`, `6.2` and `6.4`; do not add mutating Git actions.
    - Register Git Status, Git Diff and Git Log through the existing shared prompt flow using activation-only focus (`assumeFocused` in the injected focus seam), catalogue text, full clipboard snapshot/restoration and Return. Preserve the existing Git actions and register each action exactly once at the live composition boundary from `14.7`.
    - Implement Open Repo through injected `RepositoryRootPort`, `AutomationPort` and `OriginValidator` seams. Resolve the current repository origin with argument-array process execution, accept only a safe HTTPS URL, normalize one trailing `.git`, invoke `open` with exactly the validated URL, and use the fixed `No safe origin remote found` alert notification for missing or unsafe remotes. Do not use a shell, hardcode a repository URL, or log unsafe paths, remotes, credentials, prompt text or secrets. Extend `AutomationPort` and `MacAutomation` only as needed for the existing process seam, with argument-array integration coverage.
    - Add or update focused Git prompt, Open Repo, origin-validator, live-registration, layout/profile, placeholder-asset and automation integration tests. Cover exact Git/Open process arguments, HTTPS validation and `.git` normalization, rejected schemes and credentials, fixed failure notification, no browser launch on failure, clipboard restoration, activation-only focus, exact prompt text, one registration per action, placeholder resolution, preserved existing Git actions, and absence of Pull, Push, Discard, Stash and branch-switching actions.
    - Tests: focused Git/layout/asset tests, the existing prompt and automation tests, `npm run test:fast`, `npm run typecheck`, the plugin build, and diff checks all pass. The task must not modify requirements.md or design.md.
    - _Requirements: 15.8, 15.9, 15.10, 15.11, 15.12, 15.13, 15.14, 16.1, 16.5, 16.6, 16.7, 29.1, 29.2, 29.5, 29.6, 29.7, 30.1, 30.8_
  - [x] 14.9 Specs drawer: Check Done, Bugfix Spec, Generate Spec
    - Add the ActionIds `specs.check-done`, `specs.bugfix` and `specs.generate` to `ACTION_IDS`, and Layout entries in the Specs drawer at (1,0), (1,1) and (1,2) with art `check_done`, `bugfix_spec` and `generate_spec`. Keep the four row 0 Specs keys unchanged.
    - Add the three catalogue entries with the exact design texts, `verified: false` and `fileContext: false`; `specs.bugfix` has kind `snippet`.
    - Add `leadingSpace` (default `true`) to `createSnippetPasteFlow`; Bugfix Spec uses it with `false`, pastes the exact template and presses no Return. Check Done and Generate Spec reuse `createPromptSendFlow`.
    - In `createAskKiroComposition`, register the three flows once each with the activation-only `createMediaChatFocusStrategy`, never Cmd+L or Cmd+Shift+L; clipboard save and restore through `withClipboard`.
    - Tests: catalogue texts and flags, Layout grid and art lists, snippet flow without leading space, live registration once per id, activation-only focus under `cmdL`, exactly one Return for Check Done and Generate Spec, none for Bugfix Spec, clipboard restored.
    - Commit the owner PNGs `assets/icons/check_done.png`, `bugfix_spec.png` and `generate_spec.png` unedited; rebuild keys with `npm run build:keys -w packages/streamdeck-plugin` and rebuild the plugin bundle.
    - Validation: `npm run check-layout -w packages/streamdeck-plugin`, the focused tests, `npm run typecheck`, `npm run test:fast`, `npm run build` and `git diff --cached --check` pass.
    - _Requirements: 15.15, 15.16, 15.17, 15.18, 15.19, 15.20, 15.21_

- [x] 15. Ask Kiro basket
  - [x] 15.1 Basket decision function
    - `flows/basket.ts` `decide(copied, items, kiroFront)` pure.
    - Tests: BK-5 total and exclusive; examples for add, empty, not-foreground and flush; flush text joins with a blank line.
    - _Requirements: 17.2, 17.3, 17.4, 17.5_
  - [x] 15.2 Basket flow
    - The shell around `decide`: busy flag, `withClipboard`, clear, Cmd+C, delay, read, decide, add or flush (flush calls `focus.ensure()` before the paste), restore items on failure, in-memory only, counts only in logs.
    - Tests: BK-1 conservation, BK-2 order, BK-3 clipboard restored once per press, BK-4 busy rejection; failure on paste leaves items in the original order.
    - _Requirements: 17.1, 17.5, 17.6, 17.7, 17.8, 17.9_
  - [x] 15.3 Basket feedback
    - Notifications `Added to basket (n)`, `Nothing selected`, `Switch to Kiro first`, flushed count; `showOk` for added and flushed, `showAlert` for the rest.
    - Tests: each outcome produces the exact notification text and feedback kind.
    - _Requirements: 17.2, 17.3, 17.4, 17.5, 17.6_
  - [x] 15.4 (manual) Basket on hardware
    - Owner selects text in two apps, presses Ask Kiro twice, switches to Kiro, presses it again with nothing selected, and checks the pasted text and the restored clipboard.
    - Tests: owner confirms; recorded in `docs/spikes/phase1-basket.md`.
    - _Requirements: 17.1, 17.2, 17.5_
  - [x] 15.5 Live Ask Kiro plugin composition and exactly-once delivery
    - Depends on completed `13.9` ActionRunner work and `15.2`-`15.3` Basket flow and feedback work; the hardware check in `15.4` is not required.
    - Update `packages/streamdeck-plugin/src/plugin.ts`, `packages/streamdeck-plugin/src/slot-action.ts`, and `packages/core/src/store.ts` so the live composition registers exactly one `ask-kiro` Basket, returns one store effect to the SlotAction, delivers a valid `RUN` effect to the ActionRunner once, keeps the store effect observer non-dispatching, and maps `ok`, `alert`, and `ignored` to the specified SlotAction feedback without retries.
    - Add `packages/streamdeck-plugin/test/ask-kiro-integration.test.ts` with injected Automation, chat-focus, DeckPort, store-observer, Basket, and ActionRunner fakes. Cover the single catalogue entry and Basket identity; one valid key-down with one `DeckStore.press`, one runner call, and one Basket call; each Requirement 17 notification exactly once; Basket failure with at most one failure notification and one alert result; `showOk`, `showAlert`, and no feedback; and invalid coordinates or absent effects with no runner or Basket call and no duplicate observer dispatch.
    - Tests: `npm test -- --run packages/streamdeck-plugin/test/ask-kiro-integration.test.ts` and `npm run typecheck` pass.
    - _Requirements: 33.1, 33.2, 33.3, 33.4, 33.5, 33.6, 33.7, 33.8, 33.9_

- [x] 16. Struct
  - [x] 16.1 Struct flow
    - Frontmost check, `focus.ensure()`, Cmd+A, Cmd+C, read, empty text alerts, build the rewrite instruction with the quoted text, paste, Return, restore clipboard.
    - Tests: sequence with the fake port; empty input produces `alert` and no paste; not frontmost produces the notification and no keystroke; clipboard restored on every path.
    - _Requirements: 18.1, 18.2, 18.3, 18.4_

- [x] 17. Voice and Term to Chat
  - [x] 17.1 Voice flow
    - Send the configured Dictation shortcut to the frontmost app; without a configured shortcut show the setup notification and `showAlert` and send nothing.
    - Tests: configured shortcut is sent exactly once; missing shortcut sends nothing and notifies.
    - _Requirements: 23.1, 23.2, 23.4_
  - [x] 17.2 (spike, manual) S8a: verify Term to Chat shortcut
    - Verify Cmd+Shift+R (`kiroAgent.sendTerminalToChat`) by hand on the installed Kiro. Record the result and version in `docs/kiro-shortcut-verification.md`.
    - Tests: owner confirms; the document has a row with the Kiro version and the observed behavior.
    - _Requirements: 22.2_
  - [x] 17.3 Term to Chat flow
    - Send Cmd+Shift+R to Kiro. No focus step, no clipboard writes. If 17.2 failed, the key stays inert and the failure is recorded.
    - Tests: the fake port records exactly one shortcut and no pasteboard call.
    - _Requirements: 22.1, 22.3_

- [x] 18. Screenshot
  - [x] 18.1 Screenshot flow with folder watching
    - `ScreenCapturePort.captureRegion` (folder from `defaults read com.apple.screencapture location`, trigger interactive capture, accept any new png, jpg or heic file within 30 s, no name filter); flow: capture, private temp dir, `toJpeg(1920, 80)`, `writeFileRefs`, `focus.ensure()`, Cmd+V inside `withClipboard`, cleanup after delay.
    - Tests: fake folder: a new file with a non-English name is accepted; no new file means cancelled with nothing left on disk and the clipboard untouched; JPEG parameters passed; temp directory removed; clipboard restored.
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7_
  - [x] 18.2 (spike, manual) S3: `screencapture -i`
    - Test `screencapture -i <private path>` as capture method: cancel leaves no file, needs which permission, behavior with the floating thumbnail. If it works, ask the owner to amend R19.1 to R19.3, then replace the watcher in a follow-up task.
    - Tests: owner confirms; result in `docs/spikes/S3-screencapture.md`.
    - _Requirements: 19.1, 19.2, 19.3_
  - [x] 18.4 Implement the approved direct-path screenshot capture
    - Depends on the owner-confirmed result in `18.2` and explicit owner approval of the direct-path design; do not start this task while either prerequisite is pending. Update `packages/core/src/automation/port.ts` so `ScreenCapturePort.captureRegion` and the inherited `AutomationPort` contract accept an explicit private output path, and update `packages/streamdeck-plugin/src/mac-automation.ts` to invoke `/usr/sbin/screencapture -i <outputPath>` without reading `com.apple.screencapture` or watching Desktop folders.
    - Treat an exit code of 0 with no output at the requested path as cancellation, return the captured output path only when a non-empty file exists, and preserve permission and other capture errors through the existing error handling. Keep temporary capture directories mode 0700 through `packages/core/src/automation/temp-dir.ts`; preserve `toJpeg(source, destination, 1920, 80)`, NSURL file references, `focus.ensure()`, Cmd+V inside `withClipboard`, delayed cleanup, clipboard restoration, and cleanup on success, cancellation, and failure in `packages/core/src/flows/screenshot.ts`.
    - Update `packages/streamdeck-plugin/test/mac-automation.test.ts` for the explicit output path, direct `screencapture` arguments, successful capture, Escape cancellation, empty-output cancellation, and error cases. Update `packages/core/test/screenshot.test.ts` for the revised contract and preservation of JPEG conversion, file-reference paste, focus, delayed cleanup, clipboard restoration, and failure cleanup. Update the screenshot registration/integration coverage in `packages/streamdeck-plugin/test/prompt-snippet-integration.test.ts` and any affected registration fixtures so the live `screenshot` flow remains registered and reachable through `packages/streamdeck-plugin/src/ask-kiro-composition.ts`.
    - Run `npm run typecheck`, the affected screenshot and registration tests with Vitest, and the full `npm test` suite before marking the task complete.
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7_
  - [x] 18.3 (manual) Screenshot on hardware
    - Depends on the completed implementation in `18.4`; do not start this task while `18.4` is pending. Owner takes a screenshot, cancels one, and checks the chat attachment, the Desktop and the clipboard.
    - Tests: owner confirms; recorded in `docs/spikes/phase1-screenshot.md`.
    - _Requirements: 19.3, 19.4, 19.5_

- [x] 19. Screen Rec
  - [x] 19.1 Screen Rec flow
    - Dialog (Cancel, Long, Quick); Quick 5 frames at 500 ms, Long 10 frames at 800 ms; capture first, then `toJpeg(1280, 70)`; paste each frame one after another (`focus.ensure()` before the first paste) inside one `withClipboard`; cleanup after 30 s and at start-up; missing permission produces the named notification.
    - Tests: fake port: frame counts and intervals for each choice; Cancel does nothing; paste order; an empty capture file raises the permission notification; temp directory removed; clipboard restored once.
    - _Requirements: 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.7_

- [x] 20. Phone Rec
  - [x] 20.1 Receiver
    - `receiver/phone-receiver.ts`: starts on demand on `receiverPort`, `0.0.0.0`, path `/upload/<token>`, POST only, content types multipart, `image/*`, `video/*`, 50 MB limit with `busboy`, private temp dir, generated file name, closes on first valid upload or after 60 s, one start at a time. Generate and store the token on first use.
    - Tests: real server on port 0: wrong path 404, wrong method 405, wrong type 415, oversize rejected, success closes the server, timeout closes it, second start ignored, client file name never used.
    - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5_
  - [x] 20.2 Phone Rec flow
    - Notification with host name and LAN IPv4 addresses and the full URL; photo pasted as a file reference after `focus.ensure()`; video through `ffprobe` and `ffmpeg` (1 fps, width 1280, portrait rotated), 8 frames spread evenly including first and last, pasted one by one; missing `ffmpeg` raises the named notification; cleanup.
    - Tests: frame selection function (property: result has at most 8 items, includes first and last, is ordered, evenly spread); fake port sequences for photo and video; missing tool path.
    - _Requirements: 21.1, 21.6, 21.7, 21.8, 21.9_
  - [x] 20.2.1 QR setup implementation
    - Depends on completed `20.1` and `20.2`. Implement the approved secure Phone Rec QR setup without changing the existing capture flow. Add `ReceiverUrlResolver` to validate the configured receiver port and persistent token, invoke `scutil --get LocalHostName` through `execFile` without a shell, prefer its validated output as a lower-case `.local` hostname, and otherwise select the numerically smallest non-internal LAN IPv4 address deterministically. Reuse the persisted token and receiver port during setup without starting the receiver.
    - Add `PhoneRecGesture` on the existing Phone Rec key: a 750 ms hold opens QR setup, while a release before 750 ms runs the normal Phone Rec capture flow exactly once; key disappearance cancels both outcomes. Add `node-qrcode` as a pinned runtime dependency through `package-lock.json` and use its server API to generate the complete tokenized URL at 1024 px with high error correction and a four-module quiet zone. Store the PNG in a private mode-0700 temporary directory as a mode-0600 file, then open it with `execFile("open", ["-a", "Preview", path])` without a shell or clipboard. Keep URLs, tokens, upload paths and artifact paths out of logs.
    - Add delayed QR artifact cleanup and startup sweeping for stale generated artifacts. Use injected seams for identity lookup, token/config access, QR generation, temporary storage, presentation, timers and gesture execution. Add unit and fast-check coverage for hostname and IPv4 selection, exact URL construction, token persistence and receiver non-start, QR options and presentation arguments, private permissions and cleanup on success/failure, stale-artifact sweeping, and short/long-press behavior.
    - Tests: focused QR setup, URL resolver and gesture tests pass; `npm run typecheck`, the full `npm test` suite and the plugin build pass before the task is complete.
    - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5, 21.6, 21.7, 21.8, 21.9_
  - [x] 20.2.2 Phone Rec executable resolution follow-up
    - Depends on the completed Phone Rec capture flow in `20.2`. Add an injected `ExecutableResolver` that searches the current process `PATH` in order, then `/opt/homebrew/bin`, then `/usr/local/bin`, removes duplicate candidates, checks executable files without invoking `which` or a shell, and returns normalized absolute paths with a `homebrew-default` source when applicable.
    - Update the Phone Rec media flow to use the resolved absolute paths as `argv[0]` for both `ffprobe` and `ffmpeg`, passing argument arrays with no shell interpolation. Preserve the existing ffprobe and ffmpeg arguments, 1 fps extraction, width 1280 scaling, portrait handling, eight-frame selection, temporary-file cleanup, and `ToolMissing` classification.
    - Update the fixed user notification to name the missing executable, state that ffprobe and ffmpeg are supplied by the `ffmpeg` package, include `brew install ffmpeg`, and instruct the user to restart or reload Stream Deck. When a standard Homebrew executable is found outside the inherited GUI `PATH`, report the GUI PATH mismatch instead of claiming that the installation is missing. Keep paths, arguments, secrets, and file contents out of notifications and logs.
    - Add resolver, media-flow, and notification tests for deterministic search order, duplicate candidates, Homebrew fallback, missing tools, unchanged command arguments, shell-free execution, resolver failure before temporary-file creation, cleanup on failures, exact notification guidance, and existing Phone Rec photo/video integration.
    - Run the focused Phone Rec tests, `npm run typecheck`, the full `npm test` suite, and the plugin build before marking the task complete.
    - _Requirements: 21.7, 21.8_
  - [x] 20.3 (manual) Phone Rec on hardware
    - Depends on completed `20.2.1` and `20.2.2`; do not start this task while QR setup or executable-resolution implementation and their focused/full verification are pending. Owner builds the iPhone Shortcut from the presented QR URL, sends a photo and a short video, checks the attachments, and confirms the receiver closes afterwards.
    - Tests: owner confirms; Shortcut steps recorded for the docs task.
    - _Requirements: 21.3, 21.6, 21.7_

- [x] 21. (spike, manual) S6: media count validity
  - [x] 21.1 Check whether file-reference attachments count as images
    - Send a screenshot through the Screenshot key, then read the session's `messages.jsonl` and see whether `images` grew.
    - Tests: owner confirms; result in `docs/spikes/S6-media-count.md`. If not counted, record the consequence for the media mood and ask the owner how to proceed.
    - _Requirements: 11.1, 12.3_

- [x] 22. Phase 1 documentation and steering
  - [x] 22.1 README and setup guide
    - Rewrite the README: macOS only, honest Stop description, installing the plugin, installing the hooks, Dictation shortcut, macOS permissions, ffmpeg, the iPhone Shortcut, the `chatFocus` setting (`cmdL` default, `assumeFocused` needs the chat input focused by hand, `cmdShiftL` opens a new session on every press) and that Cmd+L was verified on Kiro 1.4.86 only.
    - Tests: a docs check script verifies the README contains no claim of Windows support and no sentence describing Stop as cancelling IDE work; links resolve.
    - _Requirements: 23.3, 24.2, 24.6, 31.1, 31.2, 31.3_
  - [x] 22.2 Attribution
    - Update `NOTICE` with the reference projects and the copyright holders read from their LICENSE files; add source file header comments where code is adapted.
    - Tests: a check script finds a NOTICE entry for each reference project from which a file declares adapted code.
    - _Requirements: 31.4_
  - [x] 22.3 Steering updates
    - Update `product.md` (Sessions drawer content and layout, phases) and `kiro-gotchas.md` (installed Kiro version, the S5 findings for Cmd+L and Cmd+Shift+L, hook format finding, results of spikes) and fix the "Kiro 1.3.0" statements in `product.md` after owner review.
    - Tests: none (docs); owner approves the diff.
    - _Requirements: 25.7_

- [x] 23. Phase 1 checkpoint
  - [x] 23.1 Full verification
    - Run the full suite, typecheck, `check-layout`, asset build and plugin build. Owner runs the end-to-end list: profile switch on Kiro launch, every Phase 1 key, working screen with all three moods, Stop, hook install and uninstall.
    - Tests: all green; owner confirms the list; record in `docs/spikes/phase1-acceptance.md`.
    - _Requirements: 9.9, 28.2, 30.1_

### Phase 2: Sessions, Stats, CLI stub and live Sessions key

- [x] 24. Live Sessions key and working-screen completion
  - [x] 24.1 Enable the Sessions opener
    - Set `shippedPhase` to 2. The Sessions opener becomes available; on the working screen it is a Live key and opens the Sessions drawer; BACK from that drawer returns to the working screen.
    - Tests: RT-4 and RT-8 with the phase 2 layout; RT-6 and RT-7 for the Sessions path; WORK_END while in the Sessions drawer lands on home; scheduler suspends while the drawer is open and resumes on BACK.
    - _Requirements: 5.8, 5.9, 9.3, 9.5, 14.11_
  - [x] 24.2 Phase 2 scenario test
    - Scenario: open Git, press Review Changes, `SUBMIT` arrives; only Sessions and Stop remain visible; open Sessions; BACK returns to the scene; `STOP_HOOK` returns home.
    - Tests: the full scenario of R9.9 with both Live keys.
    - _Requirements: 9.9, 5.11_

- [x] 25. Multiple sessions
  - [x] 25.1 Multi-session integration test
    - Integration of tracker, store and router: sessions A and B working, `STOP_HOOK(A)` keeps the working screen, `STOP_HOOK(B)` returns home; mood follows the most recently submitted working session; per-session timeout.
    - Tests: WT-5 at store level; mood source test; timeout of one session does not end the other.
    - _Requirements: 10.2, 10.3, 10.4, 10.6_
  - [x] 25.2 Several workspaces and sessions at once (later task)
    - Depends on the decision for open question 17 in requirements.md. Hooks are installed globally on purpose, so events arrive from every Kiro workspace. Use the hook payload `cwd` together with `session_id`: one Stop must not end the working screen while another workspace or session still works; define which session drives the mood and Stats; decide how events from unknown workspaces are treated. Change the hook server and `WorkTracker` only as far as that decision needs.
    - Tests: two workspaces working, `STOP_HOOK` for one keeps the working screen, the second returns home; the same `session_id` from two hooks (global and workspace copy) counts once; mood follows the chosen session; per-session timeout does not end the other.
    - _Requirements: 10.2, 10.3, 10.4, 10.6_

- [x] 26. Sessions drawer shortcut keys
  - [x] 26.1 Verification document and inert keys
    - Create `docs/kiro-shortcut-verification.md` with one row per shortcut, status `untested`. Every Sessions key except any already verified renders its placeholder and ignores presses.
    - Tests: catalogue marks every Sessions shortcut `verified: false`; a pressed unverified key sends no keystroke.
    - _Requirements: 25.1, 25.2, 25.4_
  - [x] 26.2 (manual) Verify and implement Previous Tab
    - Verify Cmd+Opt+Left on the installed Kiro with the chat focused and not focused; record. If it works, implement the flow and mark `verified: true`.
    - Tests: owner confirms; flow test sends exactly Cmd+Opt+Left; the key is inert while `verified: false`.
    - _Requirements: 25.2, 25.3, 25.6_
  - [x] 26.3 (manual) Verify and implement Next Tab
    - Same for Cmd+Opt+Right.
    - Tests: owner confirms; flow test sends exactly Cmd+Opt+Right.
    - _Requirements: 25.2, 25.3, 25.6_
  - [x] 26.4 (manual) Verify and implement Find in Chat
    - Same for Cmd+F with the chat focused.
    - Tests: owner confirms; flow test sends exactly Cmd+F.
    - _Requirements: 25.2, 25.3, 25.6_
  - [x] 26.5 (manual) Verify and implement New Session
    - Verify Cmd+T with chat focus. Spike 1.6 already observed that Cmd+Shift+L opens a new session with no file chip on Kiro 1.4.86; compare the two and let the owner choose one. Implement only a recipe that does not attach the active file.
    - Tests: owner confirms; the flow builds no focus shortcut itself; sequence matches the verified recipe.
    - _Requirements: 25.2, 25.3, 25.5_
  - [x] 26.6 (manual) Verify and implement Close Session
    - Verify Cmd+W with chat focus and check what Cmd+W does without it. Ask the owner whether to add a double-press confirmation (Open Question 9). Implement as decided.
    - Tests: owner confirms; flow test matches the decision (single press, or second press within the confirm window).
    - _Requirements: 25.2, 25.3, 25.6_

- [x] 27. Stats drawer
  - [x] 27.1 Gauge SVG
    - `images/gauge.ts`: `gaugeSvg(title, value, fraction?)` with color steps lavender, orange, red following the mood thresholds.
    - Tests: valid SVG at 144x144; unknown value draws `--`; bar width follows the fraction; color step boundaries match the thresholds.
    - _Requirements: 26.2, 26.5_
  - [x] 27.2 Credits and model sources
    - Extend the reader with a credits accumulator (sum of `payload.promptTurnSummaries[].usage` in `usage_summary` records) and read `modelId` from `session.json` when its mtime changes.
    - Tests: parser accumulates credits for synthetic records; incremental equals full for credits too (extend HL-2); missing `modelId` gives unknown; no source is assumed when no `usage_summary` exists.
    - _Requirements: 26.3, 26.4_
  - [x] 27.3 (spike, manual) Verify Stats sources
    - Run an IDE session, then check that `usage_summary` and `modelId` appear and what the unit is. If not, record it and ask the owner how the Credits and Model keys should behave.
    - Tests: owner confirms; recorded in `docs/spikes/phase2-stats-sources.md`.
    - _Requirements: 26.3, 26.4_
  - [x] 27.4 Stats drawer wiring
    - Stat keys draw values from the health session (hook session, else last hook session, else newest by mtime); poll at the health interval while the drawer is open; pressing a stat key refreshes at once; no remaining-credits key.
    - Tests: fake reader: values update on the poll tick; refresh on press; session selection order; polling stops when the drawer closes; the layout has no remaining-credits key.
    - _Requirements: 26.1, 26.2, 26.6, 26.7, 26.8, 26.9_

- [x] 28. Kiro CLI stub
  - [x] 28.1 Stub drawer and contribution check
    - The Kiro CLI opener at `(2,3)` opens the stub (BACK plus one placeholder at `(0,1)`). Add a test contribution that replaces the stub through the registry without touching core files.
    - Tests: opener opens the stub; BACK closes it; a contribution replaces the stub and is validated; no source file in core references ACP, `kiro-cli` or approval.
    - _Requirements: 27.1, 27.2, 27.3, 27.4_

- [x] 29. Phase 2 documentation and checkpoint
  - [x] 29.1 Documentation update
    - Update the README and setup guide for the Sessions and Stats drawers, the verified shortcuts and the Stats data sources; update steering files with the verified facts.
    - Tests: docs check script passes; owner approves the steering diff.
    - _Requirements: 31.1, 31.2_
  - [x] 29.2 Phase 2 acceptance
    - Run the full suite, typecheck, `check-layout`, builds. Owner runs the end-to-end list: Sessions key during work, each verified shortcut, Stats values, CLI stub, two parallel sessions.
    - Tests: all green; owner confirms the list; record in `docs/spikes/phase2-acceptance.md`.
    - _Requirements: 9.5, 10.2, 25.1, 26.1, 27.2, 30.1_

## Task Dependency Graph

Every wave holds one task, because each task is its own commit and push. Order follows the numbering. Parent items complete when their sub-tasks complete.

```json
{
 "waves": [
  {
   "id": 0,
   "tasks": [
    "1.1"
   ]
  },
  {
   "id": 1,
   "tasks": [
    "1.2"
   ]
  },
  {
   "id": 2,
   "tasks": [
    "1.3"
   ]
  },
  {
   "id": 3,
   "tasks": [
    "1.4"
   ]
  },
  {
   "id": 4,
   "tasks": [
    "1.5"
   ]
  },
  {
   "id": 5,
   "tasks": [
    "1.6"
   ]
  },
  {
   "id": 6,
   "tasks": [
    "1.7"
   ]
  },
  {
   "id": 7,
   "tasks": [
    "2.1"
   ]
  },
  {
   "id": 8,
   "tasks": [
    "2.2"
   ]
  },
  {
   "id": 9,
   "tasks": [
    "2.3"
   ]
  },
  {
   "id": 10,
   "tasks": [
    "3.1"
   ]
  },
  {
   "id": 11,
   "tasks": [
    "3.2"
   ]
  },
  {
   "id": 12,
   "tasks": [
    "3.3"
   ]
  },
  {
   "id": 13,
   "tasks": [
    "4.1"
   ]
  },
  {
   "id": 14,
   "tasks": [
    "4.2"
   ]
  },
  {
   "id": 15,
   "tasks": [
    "4.3"
   ]
  },
  {
   "id": 16,
   "tasks": [
    "5.1"
   ]
  },
  {
   "id": 17,
   "tasks": [
    "5.2"
   ]
  },
  {
   "id": 18,
   "tasks": [
    "6.1"
   ]
  },
  {
   "id": 19,
   "tasks": [
    "6.2"
   ]
  },
  {
   "id": 20,
   "tasks": [
    "6.3"
   ]
  },
  {
   "id": 21,
   "tasks": [
    "6.4"
   ]
  },
  {
   "id": 22,
   "tasks": [
    "7.1"
   ]
  },
  {
   "id": 23,
   "tasks": [
    "7.2"
   ]
  },
  {
   "id": 24,
   "tasks": [
    "7.3"
   ]
  },
  {
   "id": 25,
   "tasks": [
    "7.4"
   ]
  },
  {
   "id": 26,
   "tasks": [
    "7.5"
   ]
  },
  {
   "id": 27,
   "tasks": [
    "7.6"
   ]
  },
  {
   "id": 28,
   "tasks": [
    "8.1"
   ]
  },
  {
   "id": 29,
   "tasks": [
    "8.2"
   ]
  },
  {
   "id": 30,
   "tasks": [
    "8.3"
   ]
  },
  {
   "id": 31,
   "tasks": [
    "8.4"
   ]
  },
  {
   "id": 32,
   "tasks": [
    "8.5"
   ]
  },
  {
   "id": 33,
   "tasks": [
    "8.6"
   ]
  },
  {
   "id": 34,
   "tasks": [
    "8.7"
   ]
  },
  {
   "id": 35,
   "tasks": [
    "8.8"
   ]
  },
  {
   "id": 36,
   "tasks": [
    "8.9"
   ]
  },
  {
   "id": 37,
   "tasks": [
    "8.10"
   ]
  },
  {
   "id": 38,
   "tasks": [
    "8.11"
   ]
  },
  {
   "id": 39,
   "tasks": [
    "8.12"
   ]
  },
  {
   "id": 40,
   "tasks": [
    "8.13"
   ]
  },
  {
   "id": 41,
   "tasks": [
    "8.14"
   ]
  },
  {
   "id": 42,
   "tasks": [
    "8.15"
   ]
  },
  {
   "id": 43,
   "tasks": [
    "8.16"
   ]
  },
  {
   "id": 44,
   "tasks": [
    "8.17"
   ]
  },
  {
   "id": 45,
   "tasks": [
    "8.18"
   ]
  },
  {
   "id": 46,
   "tasks": [
    "8.19"
   ]
  },
  {
   "id": 47,
   "tasks": [
    "8.20"
   ]
  },
  {
   "id": 48,
   "tasks": [
    "8.21"
   ]
  },
  {
   "id": 49,
   "tasks": [
    "8.22"
   ]
  },
  {
   "id": 50,
   "tasks": [
    "8.23"
   ]
  },
  {
   "id": 51,
   "tasks": [
    "8.24"
   ]
  },
  {
   "id": 52,
   "tasks": [
    "9.1"
   ]
  },
  {
   "id": 53,
   "tasks": [
    "9.2"
   ]
  },
  {
   "id": 54,
   "tasks": [
    "10.1"
   ]
  },
  {
   "id": 55,
   "tasks": [
    "10.2"
   ]
  },
  {
   "id": 56,
   "tasks": [
    "11.1"
   ]
  },
  {
   "id": 57,
   "tasks": [
    "11.2"
   ]
  },
  {
   "id": 58,
   "tasks": [
    "11.3"
   ]
  },
  {
   "id": 59,
   "tasks": [
    "8.25"
   ]
  },
  {
   "id": 60,
   "tasks": [
    "8.26"
   ]
  },
  {
   "id": 61,
   "tasks": [
    "11.4"
   ]
  },
  {
   "id": 62,
   "tasks": [
    "12.1"
   ]
  },
  {
   "id": 63,
   "tasks": [
    "12.2"
   ]
  },
  {
   "id": 64,
   "tasks": [
    "12.3"
   ]
  },
  {
   "id": 65,
   "tasks": [
    "12.4"
   ]
  },
  {
   "id": 66,
   "tasks": [
    "12.5"
   ]
  },
  {
   "id": 67,
   "tasks": [
    "12.6"
   ]
  },
  {
   "id": 68,
   "tasks": [
    "13.1"
   ]
  },
  {
   "id": 69,
   "tasks": [
    "13.2"
   ]
  },
  {
   "id": 70,
   "tasks": [
    "13.3"
   ]
  },
  {
   "id": 71,
   "tasks": [
    "13.4"
   ]
  },
  {
   "id": 72,
   "tasks": [
    "13.5"
   ]
  },
  {
   "id": 73,
   "tasks": [
    "13.6"
   ]
  },
  {
   "id": 74,
   "tasks": [
    "13.7"
   ]
  },
  {
   "id": 75,
   "tasks": [
    "13.8"
   ]
  },
  {
   "id": 76,
   "tasks": [
    "13.9"
   ]
  },
  {
   "id": 77,
   "tasks": [
    "14.1"
   ]
  },
  {
   "id": 78,
   "tasks": [
    "14.2"
   ]
  },
  {
   "id": 79,
   "tasks": [
    "14.3"
   ]
  },
  {
   "id": 80,
   "tasks": [
    "14.4"
   ]
  },
  {
   "id": 81,
   "tasks": [
    "14.5"
   ]
  },
  {
   "id": 82,
   "tasks": [
    "14.6"
   ]
  },
  {
   "id": 83,
   "tasks": [
    "15.1"
   ]
  },
  {
   "id": 84,
   "tasks": [
    "15.2"
   ]
  },
  {
   "id": 85,
   "tasks": [
    "15.3"
   ]
  },
  {
   "id": 86,
   "tasks": [
    "15.4"
   ]
  },
  {
   "id": 87,
   "tasks": [
    "16.1"
   ]
  },
  {
   "id": 88,
   "tasks": [
    "17.1"
   ]
  },
  {
   "id": 89,
   "tasks": [
    "17.2"
   ]
  },
  {
   "id": 90,
   "tasks": [
    "17.3"
   ]
  },
  {
   "id": 91,
   "tasks": [
    "18.1"
   ]
  },
  {
   "id": 92,
   "tasks": [
    "18.2"
   ]
  },
  {
   "id": 93,
   "tasks": [
    "18.4"
   ]
  },
  {
   "id": 94,
   "tasks": [
    "18.3"
   ]
  },
  {
   "id": 95,
   "tasks": [
    "19.1"
   ]
  },
  {
   "id": 96,
   "tasks": [
    "20.1"
   ]
  },
  {
   "id": 97,
   "tasks": [
    "20.2"
   ]
  },
  {
   "id": 98,
   "tasks": [
    "20.2.1"
   ]
  },
  {
   "id": 99,
   "tasks": [
    "20.2.2"
   ]
  },
  {
   "id": 100,
   "tasks": [
    "20.3"
   ]
  },
  {
   "id": 101,
   "tasks": [
    "21.1"
   ]
  },
  {
   "id": 102,
   "tasks": [
    "22.1"
   ]
  },
  {
   "id": 103,
   "tasks": [
    "22.2"
   ]
  },
  {
   "id": 104,
   "tasks": [
    "22.3"
   ]
  },
  {
   "id": 105,
   "tasks": [
    "23.1"
   ]
  },
  {
   "id": 106,
   "tasks": [
    "24.1"
   ]
  },
  {
   "id": 107,
   "tasks": [
    "24.2"
   ]
  },
  {
   "id": 108,
   "tasks": [
    "25.1"
   ]
  },
  {
   "id": 109,
   "tasks": [
    "25.2"
   ]
  },
  {
   "id": 110,
   "tasks": [
    "26.1"
   ]
  },
  {
   "id": 111,
   "tasks": [
    "26.2"
   ]
  },
  {
   "id": 112,
   "tasks": [
    "26.3"
   ]
  },
  {
   "id": 113,
   "tasks": [
    "26.4"
   ]
  },
  {
   "id": 114,
   "tasks": [
    "26.5"
   ]
  },
  {
   "id": 115,
   "tasks": [
    "26.6"
   ]
  },
  {
   "id": 116,
   "tasks": [
    "27.1"
   ]
  },
  {
   "id": 117,
   "tasks": [
    "27.2"
   ]
  },
  {
   "id": 118,
   "tasks": [
    "27.3"
   ]
  },
  {
   "id": 119,
   "tasks": [
    "27.4"
   ]
  },
  {
   "id": 120,
   "tasks": [
    "28.1"
   ]
  },
  {
   "id": 121,
   "tasks": [
    "29.1"
   ]
  },
  {
   "id": 122,
   "tasks": [
    "29.2"
   ]
  },
  {
   "id": 123,
   "tasks": [
    "15.5"
   ]
  }
 ]
}
```
