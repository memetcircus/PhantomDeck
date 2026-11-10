# Phase 1 first deck check (task 11.3)

Date started: 2026-11-08
Task: phantomdeck-core 11.3. Requirements: 3.2, 3.3, 9.1, 9.2, 9.6.

Only results the owner confirmed are recorded here. Items without a confirmation are listed as open.

## Setup

- Plugin linked with `streamdeck link`. The bundled profile installs as `PhantomDeck` after the owner deleted the hand-made profile and the "PhantomDeck copy" that the app created.
- Global hook installed with `install-hooks` (port 9958). The workspace copy in `.kiro/hooks` keeps the `__PORT__` placeholder, so it sends nothing.
- Kiro IDE 1.4.86, Stream Deck app 7.6, classic 15-key MK.2.

## Findings during the check

- The generated key images were written outside the plugin folder, so the deck showed no art. Fixed by a shared path helper (commit 88f801b).
- The Stream Deck app does not draw SVG text in key images. Placeholder labels were blank until the build rendered them to PNG (commit 22f6199). Relevant to spike S2 (task 11.4).
- Sessions, Stats and Kiro CLI are Phase 2 keys. They show a dimmed icon (commit 69942f0).

## Checklist

| # | Item | Result |
|---|---|---|
| 1 | Home page on the physical deck shows the same 15 keys as the app preview: icons in the right positions, Sessions, Stats and Kiro CLI dimmed | Confirmed by the owner |
| 2 | After a prompt is sent in Kiro, the deck shows the working screen with only Stop live | The deck reacted to the prompt: confirmed by the owner. Not yet answered: Stop stays the live key, other keys do nothing, animation is smooth |
| 3 | Stop returns the deck to the home page | Failed: the owner pressed Stop and the working animation did not stop. The plugin log shows 12 presses, each followed by `No flow wired yet for action stop`. The Stop flow is task 14.5, which is not done; `DeckStore.stopKey()` exists but nothing calls it. Owner decision: leave Stop to 14.5. Expected behaviour: pressing Stop ends the working animation and the deck goes home; it does not cancel Kiro's work |
| 4 | When the agent finishes, the deck returns to the home page | Open |
| 5 | The deck switches to PhantomDeck when Kiro launches (task 11.2) | Open |

## Owner feedback on the working animation

Reported by the owner on the real deck; not yet changed.

- The pumpkin chases the ghost too fast.
- The chase always runs left to right and then restarts at the left. The owner wants the next pass to be the mirror image (the pumpkin chases the ghost from right to left), then left to right again, and so on.

## Task 8.6: first run of the alternating scene (K = 2, 400 ms step, 133 ms interval)

Confirmed by the owner on the real deck:

- The chase alternates direction: yes.
- Speed: too slow.
- Motion: not smooth, like a slide show. The cross-dissolve in-between frames fade the objects in and out, they do not move them.
- The pause after both creatures have left the deck is too short; the next pass starts too quickly.
- No stutter, freeze or skipped frames at a 133 ms interval (about 7.5 frames per second, 15 keys). Not measured in the log.

## Task 8.8: second run (motion-compensated in-betweens, 250 ms step, 83 ms interval, 800 ms hold)

Confirmed by the owner on the real deck:

- Smoothness: a little smoother than before.
- Speed: uneven. The chase speeds up and then stops suddenly at both ends.
- Pause: it starts on the last source frame, which still shows dust (smoke) at the bottom left. The owner wants the pause to start on a clean, empty background.
- No ghosting or jumps seen. No stutter.
- The deck did not return to the home page when Kiro finished.

Finding for the last item (plugin log and Kiro log, same run): the plugin received `prompt-submit` at 15:03:00 and no `agent-stop` afterwards. Kiro's own log shows hook invocations at 15:03:00 (prompt submit) and none at about 15:03:34, when the session file stopped changing. A manual POST to the hook server returned 204, so the server was working. The Stop hook was not delivered by Kiro for this turn, while it was delivered for earlier turns (for example 07:55:42 and 14:59:51).

## Task 8.8 / 8.9 run (constant speed, clean pause frame, 83 ms)

Confirmed by the owner on the real deck:

- Speed: steady.
- Pause: it now starts on a clean purple screen.
- The loop started in the wrong place: the working screen opened with the pumpkin already on the deck. The owner wants the scene to start on the blank purple background, then the ghost enters from the right edge and runs left while the pumpkin chases it.
- The fade-in of the creatures after the pause looks bad.
- The motion is still a little choppy.
- The deck returned to the home page when the animation finished (the Stop hook was delivered this time).

## Task 8.15: normal scene accepted (exhaustive shift search, narrow-window blend, 66 ms)

Confirmed by the owner on the real deck, normal scene only:

- The two jumps seen when the pumpkin nearly vanishes at the right and at the left of the deck are fixed.
- The motion is smooth and no longer feels robotic.
- The entry (blank start, ghost enters from the right with the pumpkin behind it) is good.
- The deck returns home when Kiro finishes.

Not yet checked on the deck: the worried and onfire scenes. They need the mood to change, which depends on task 12.5 (health polling wired to the store); until then the mood stays `normal`.

Known remaining single-image artifacts seen in the review strips (normal frames 17, 20, 32; worried frames 22, 30): a half-faded sprite at the middle of a pair. The owner did not report them on the deck.


## Task 8.16: foreground priority (normal and worried accepted)
Confirmed by the owner on the real deck on 2026-11-09, normal and worried scenes:
- The creature cut seen inside the deck (a flat white slab with a straight vertical edge, at the left and right columns) is gone.
- The animation is smooth and the owner calls it perfect.
Review-strip notes from the build (thumbnails, not the deck): the worker saw a ghost seam in worried (stored frame 59) and a flame-trail seam in onfire (stored frames 66 to 70 and 29 to 33). The owner did not see the worried seam on the deck. The thumbnail review overstated it.
Not yet checked on the deck: the onfire scene.

## Task 8.25: scaled onfire scene (scale 0.90), owner check on 2026-11-09 18:47

Preview video from task 8.24: not found on disk, and the owner has no path. Not reviewed.

Owner results on the deck:
- Pumpkin and fire size compared with normal and worried: good.
- Vertical seam in the flame and smoke trail: gone.
- Cut or dark frame at the 36 px side margins and the 40 px fade: gone.
- Motion: smooth.
- Doubled pumpkin rim: gone.
- Robotic feel: gone.
- Normal and worried: unchanged. No changes to them.

Open defect (not fixed): a vertical cut through the pumpkin when the pumpkin is at the right or left edge of the deck. The owner confirms it is still on the deck. Two screenshots from the owner are in the untracked `screenshots/` folder of the repository. They are not committed:
- Screenshot 2026-11-09 at 18.32.27 (684 x 407): pumpkin near the right edge. A dark vertical discontinuity runs through the stem and the face, with the flame trail to the left.
- Screenshot 2026-11-09 at 18.32.49 (846 x 469): pumpkin at the left edge. The same kind of discontinuity runs through the stem and the jaw.
From the screenshots, the cut sits inside the pumpkin body, not only at the deck edge. The pass, the stored frame number and the exact position are not known. The screenshots carry no frame data, and the preview video was not found. The defect must be located in the stored frames before a fix.

Decisions still open for the owner:
- `EDGE_BAND_PX` (18a) and the onfire scale 0.90 (18b): no change requested. The owner did not follow the question, so no change is recorded.
- Task 8.16 (foreground priority, onfire) and task 8.26 (manual check of the alternating scene) stay open.
- Task 8.25 stays unticked until the edge defect is resolved or the owner accepts it.

Test configuration: the lowered `thresholds` in `~/.config/phantomdeck/config.json` were deleted on 2026-11-09 after the owner's confirmation.

Search result for the open defect (read-only trace, no build output in the repository):
- Stored frame 16 (first pass, pumpkin moves right to left): in-between of pair 4, translations [-102, 51], dx -153. Hard vertical cut through the stem and face at deck x of about 97. Matches the second owner screenshot.
- Stored frame 41 (second pass, pumpkin moves left to right): in-between of pair 11, translations [102, -51], dx 153. Hard vertical cut through the stem and face at deck x of about 620. Matches the first owner screenshot.
- The cut lies inside the both-covered columns in both frames. It is not at a coverage edge (frame 16 edges at 53 and 616; frame 41 edges at 104 and 667). The cause is in the per-pixel choice of `interpolate`, not in the coverage split. Per-pixel check (read-only, rebuilt frames match the stored frames exactly): for i = 2 of m = 3 the narrow-window weight is 256, so in both-covered pixels that are foreground in both frames the output is frame B's pixel, and where only one frame is foreground the output is that frame's pixel. The switch between the two sources runs along a column where the pumpkin is foreground in one frame only: about x 93 to 101 in frame 16 (switch from A to B) and about x 617 to 622 in frame 41 (switch from B to A). Frames A and B show the pumpkin one step apart, so the switch appears as a cut through the stem and face. The i = 1 frames use weight 0 (pure A) in both-foreground pixels, which is why only the i = 2 frames show it. Frames 13 and 38 are also i = 2 frames of k = 2 pairs and may show the same cut (not checked). No change has been made to the build; fix options need an owner decision and a spec change.
- Stored frame 40 (second pass) shows no pumpkin cut. A small blob with a sharp edge sits in the trail at about x 270 to 300, y 280 to 320. Not checked against the owner's report.
- The rebuilt onfire tiles of the same build match the committed generated folder for the frames checked.

## Task 8.26: alternating scene on the deck (owner check, 2026-11-10)

Build: alternating loop with motion-compensated in-betweens, soft seam as configured, 66 ms interval, clean pause frames. Confirmed by the owner on the real deck. Only the owner's answers are recorded.

- Opening and direction: the scene opens on the blank purple screen. The ghost enters from the right edge and runs left with the pumpkin behind it. The mirrored pass then runs left to right.
- Entry: good.
- Speed: steady.
- Smoothness at 66 ms: not choppy.
- Frame rate: the deck keeps up at 66 ms. The fallback to 83 ms with `PX_PER_FRAME` 55 is not needed. Open: the skipped-tick count in the plugin log was not read, so no number is recorded.
- Home return: the deck returns home when Kiro finishes. The owner reported no missed `agent-stop` request.
- Pumpkin jump in the normal scene: gone. No stored frame number is recorded because no jump was reported.
- Flat slabs: no creature shows as a flat slab with a straight vertical edge inside the deck in the normal, worried or onfire scene.
- Jumps when the pumpkin nearly vanishes at the right and left edges: gone.
- Robotic feel: not robotic.
- Worried scene (ghost with teardrops) and onfire scene: both look right.
- Cut inside the deck: none reported in the worried or onfire scene. Note: the 8.25 entry above lists a vertical cut through the onfire pumpkin at the right and left edges as open. The owner now reports no cut. That report was not re-checked against stored frames, and the screenshots from 8.25 were not re-read.
- Mood switch: with lowered thresholds (`ctxWorried`, `ctxOnfire`, `mediaOnfire`) the scene changes between worried and onfire without a blank frame. The owner reports the test passed. `~/.config/phantomdeck/config.json` is absent (checked on 2026-11-10).

Open after this check: the skipped-tick count from the plugin log (not read).

## Task 11.3 closed (owner decision, 2026-11-10 11:07)

The owner closed task 11.3 now. Stop stays open and is linked to task 14.5 (Stop flow, not started).

- Item 3, Stop returns home: **open**. Each Stop press logs `No flow wired yet for action stop`. Retest after task 14.5.
- Item 4, agent stop hook returns home: confirmed on 2026-11-10 in the task 8.26 check above.
- Item 2, other keys do nothing on the working screen, and smooth animation: not answered by the owner. **Open.**
- Item 5, deck switches to PhantomDeck when Kiro launches (task 11.2): not answered by the owner. **Open.**

Mood thresholds: `~/.config/phantomdeck/config.json` was absent on 2026-11-10 at 11:07. The build uses the default thresholds. No threshold was changed in this check.

## Open items linked to tasks (owner decision, 2026-11-10)

- Item 2, other keys do nothing on the working screen and smooth animation: open, linked to task 14.5 (Stop flow, the only live key on the working screen).
- Item 5, deck switches to PhantomDeck when Kiro launches: open, linked to task 11.2 (profile auto-switch).
