# S2: Frame rate, stop ordering and placeholder text

Date prepared: 2026-11-10
Spec: phantomdeck-core, task 11.4 (spike, manual). Requirements: 14.3, 14.9, 3.3. Related: 13.18, 13.19, 14.12.
Kiro IDE: 1.4.86 (from `docs/spikes/phase1-first-deck.md`). Stream Deck app: 7.6 (same source). Deck: classic 15-key Elgato Stream Deck MK.2.
Code state: commit `25f58e3` at the time of preparation.

Status: preparation only. No measurement is recorded here. Every result field is "pending owner".

## Question

1. What setImage rate does the scene reach on the deck? (R14.3)
2. After the scene stops, does any scene frame still reach the deck? (R14.9)
3. Are placeholder labels legible on the deck? (R3.3)
4. Which `sceneFrameIntervalMs` default follows from 1 to 3?

Requirement summary:

- R14.3: the scheduler animates with `setImage` on a timer. The interval is set after measuring the achievable rate.
- R14.9: when the scene stops, every visible key gets its resting image, and no tick sets an image after that.
- R3.3: a key without art gets a 144x144 dark-purple tile with a centered label of at most two lines, legible at key size.
- R13.18 and R14.12: `SCENE_FRAME_INTERVAL_MS` is 66 and the config default is 66. These requirements fix the value. A different result needs a spec change first.

## Current default

- `SCENE_FRAME_INTERVAL_MS = 66` in `packages/core/src/scene/constants.ts:7`.
- The config default is that constant: `packages/core/src/config/defaults.ts:45`.
- The config value must be a positive integer: `packages/core/src/config/config.ts:87`.
- The plugin reads the config once, at start (`packages/streamdeck-plugin/src/plugin.ts:36`), and passes `config.sceneFrameIntervalMs` to the scheduler (`plugin.ts:117`). A config change takes effect after the plugin restarts.
- The build computes the hold count from the same constant: `holdFrames(SCENE_PAUSE_MS, SCENE_FRAME_INTERVAL_MS)` in `packages/streamdeck-plugin/scripts/build-assets.ts:364`. At 66 ms, H = round(800 / 66) = 12.
- The bundle `packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin/bin/plugin.js` is generated from the source. A source change needs `npm run build` before the deck runs it.

## Code facts (checked 2026-11-10)

### Start and stop

| Fact | Location |
| --- | --- |
| `applyView` bumps the epoch first, then draws every key cell, then starts or stops the scheduler | `packages/core/src/renderer.ts:59`, `63-68`, `69-71` |
| The scheduler starts only here: the view has a scene cell and the scheduler is stopped | `renderer.ts:70` |
| The scheduler stops only here: the view has no scene cell and the scheduler runs | `renderer.ts:71` |
| `start()` sets `running`, resets `frame` and `pending`, creates the interval, and runs one tick at once | `packages/core/src/scene/scheduler.ts:100-104` |
| `stop()` sets `running` to false and clears the interval | `scheduler.ts:107-109` |
| Tick guard: returns at once when stopped or when earlier writes are pending | `scheduler.ts:61` |
| Epoch check before each write: a loop started before a view change issues no further image | `scheduler.ts:81` |
| The restore draw of a key sends `setImage` and `setTitle` | `renderer.ts:92-93` |

Can a tick run after stop?

- No new tick starts after stop. The interval is cleared (`scheduler.ts:109`), and the guard (`scheduler.ts:61`) blocks any direct call to `tick()`. `renderPosition` also checks `isRunning()` before it writes a scene tile (`renderer.ts:83`).
- The tick loop is synchronous, so a stop cannot interrupt it halfway.
- Not covered by the code: writes already handed to `deck.setImage` (`scheduler.ts:83`) are promises. Nothing cancels them on stop. The Stream Deck app may apply them after the restore writes from `applyView`. The code does not say whether the app keeps the order. This is the late-frame risk in R14.9. Test B checks it on the deck.
- Start-up edge case: `start()` sets `pending` to false (`scheduler.ts:102`). If the previous batch is still in flight, its callback (`scheduler.ts:91-94`) later sets `pending` to false during the new run. A second batch can then start while the first is in flight. Not measured. Test A should watch for it.

### setImage calls per tick

- Each tick loops over `view.sceneCells` and calls `setImage` once per cell (`scheduler.ts:64-87`, write at `83`).
- `sceneCells` holds the visible key positions whose cell is `scene` (`renderer.ts:49-53`).
- In working mode, a key is a scene cell unless it is excluded from animation and available in the current phase (`packages/core/src/router/view.ts:20-21`).
- Sessions: `excludeFromAnimation`, `availableFrom` 2 (`packages/core/src/layout/deck-layout.ts:26`).
- Stop: `excludeFromAnimation`, `availableFrom` 1 (`deck-layout.ts:38`).
- Phase 1 (`SHIPPED_PHASE = 1`): Stop stays live, and Sessions is a scene cell. A full 15-key deck makes **14** `setImage` calls per tick.
- Phase 2: Sessions and Stop are both live, so a tick makes **13** calls.
- The task text says "15 keys". 15 is the deck size, not the number of animated keys. Test A uses 14.
- Derived, not measured: at 66 ms, 15.15 ticks per second times 14 calls is about 212 `setImage` calls per second at most. The skip rule (`scheduler.ts:61`) lowers that when writes are slow.

### Logging of skipped ticks

- Nothing counts or logs a skipped tick. The skip at `scheduler.ts:61` returns silently.
- Failed writes are swallowed: asynchronous rejection at `scheduler.ts:83`, synchronous throw at `scheduler.ts:84-87`, and the restore-draw helper at `renderer.ts:96-97`.
- The only warning in the scheduler is the missing-tile warning, logged once per mood (`scheduler.ts:73-79`).
- So the skipped-tick count that the owner asked for in `docs/spikes/phase1-first-deck.md` (task 8.26, "Open") cannot be read from the plugin log. A count needs a code change (see open question 3).
- The plugin uses the Stream Deck logger (`plugin.ts:34`). It does not write to `/tmp`.

### Stop key and the stop check

- The Stop key does not end the scene yet. Its only effect logs "No flow wired yet" (`plugin.ts:73`). The Stop flow is task 14.5, which is not done (`docs/spikes/phase1-first-deck.md`, checklist item 3).
- So Test B uses the agent-stop hook, which ends the scene when Kiro finishes. The Stop key check waits for task 14.5.

### Placeholder labels

- `packages/core/src/images/key-image.ts:38-39`: a tile uses a pre-rendered PNG when the file exists, and falls back to an SVG data URI otherwise.
- Commit `22f6199` (2026-11-07, "pre-render placeholder tiles so labels show on the deck") added the PNG path. The owner had seen blank SVG labels in the Stream Deck app (`docs/spikes/phase1-first-deck.md`, findings).
- So the rasterize-at-build fallback already exists in the code. Test C checks whether it is enough on the deck.
- Keys without art in the layout, reachable in Phase 1 (both drawers open from the home page):
  - Git drawer (home key at `deck-layout.ts:29`): Review Changes (`deck-layout.ts:66`), PR Description (`67`), Resolve Conflicts (`68`).
  - Specs drawer (home key at `deck-layout.ts:30`): Next Task (`80`), Update Spec (`81`).
- Phase 2 only, not reachable in Phase 1: Sessions drawer (`72-75`), Stats drawer (`84-87`; stat keys show the normal placeholder until task 27.1, `key-image.ts:45`), Kiro CLI stub (`91`).

## Procedure for the owner

### Before any run

1. Run `npm run build` after any change, then restart the plugin.
2. Record the date, macOS version, Stream Deck app version, Kiro IDE version, the git commit, and the `sceneFrameIntervalMs` in use. Record whether `~/.config/phantomdeck/config.json` exists and what it sets.
3. Set the pass criteria for each test before the run. This document does not set them.

### Test A: achievable rate (R14.3)

1. Keep one Kiro turn running for a fixed duration. The owner chooses the duration.
2. Watch the normal scene on the 14 animated keys. Note stutter, freezes, and any key that stays on one frame.
3. Optional, needs owner approval: a temporary, uncommitted build that counts ticks run, ticks skipped, `setImage` calls, and rejected writes, and logs one summary line when the scene stops. Remove it after the run.
4. Compute: achieved ticks per second = ticks that wrote / duration. Skip share = skipped ticks / all ticks. Compare with 15.15 ticks per second at 66 ms.
5. Repeat at least once at the default. Other intervals: see open question 6.

### Test B: stop leaves no late frame (R14.9)

1. Submit one prompt in Kiro and wait for the scene.
2. Let Kiro finish. The agent-stop hook returns the deck to the home page.
3. Note the time the home page appears. Watch the deck for at least 2 seconds after that time. An animated creature tile after the home page is a late frame, and the run fails.
4. Repeat. The owner chooses the number of runs.
5. A high-frame-rate phone video makes a late frame easier to see. The owner decides whether to use one.

The Stop key cannot be tested until task 14.5 is done.

### Test C: placeholder labels (R3.3)

1. Open the Git drawer and the Specs drawer on the deck.
2. For each candidate key, check: the whole label is visible, it has two lines or fewer, it is not cut at the key edge, and it is readable at normal viewing distance (owner judgement).
3. Record which image path shows the label: PNG or SVG. A PNG shows when the build wrote the tile file for that label.

### Test D: decision

1. If Test C passes with the PNG tiles, record that the pre-rendered PNG is enough. The SVG fallback stays in the code.
2. If the labels still fail, record it and stop. A new task needs owner approval (open question 5).
3. If Test A shows skipped ticks or Test B shows a late frame, record the numbers and the owner's decision. Do not change the default in this spike without owner approval, because R13.18 and R14.12 fix 66.
4. If the default changes: change `SCENE_FRAME_INTERVAL_MS`, rebuild the scenes (H changes with the interval), rebuild the plugin, update every test that hard-codes 66, and update this document.

## Context from earlier checks

- `docs/spikes/phase1-first-deck.md`, task 8.26 (2026-11-10): the owner reported the 66 ms scene as steady and not choppy, and reported no missed agent-stop. That is subjective. The skipped-tick count was not read, and it cannot be read from the log (see "Logging of skipped ticks").
- Those observations do not replace Tests A to C.

## Results (pending owner)

No result below is measured.

### Table A: scene rate, Phase 1 (14 animated keys)

| Run | Date | Duration (s) | Interval (ms) | Ticks that wrote | Ticks skipped | Rejected writes | Stutter seen (yes/no) | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | pending owner | pending owner | 66 | pending owner | pending owner | pending owner | pending owner | pending owner |

### Table B: stop leaves no late frame (agent-stop path)

| Run | Date | Home page shown at (time) | Late scene frame seen (yes/no) | Seconds watched after home | Notes |
| --- | --- | --- | --- | --- | --- |
| B1 | pending owner | pending owner | pending owner | pending owner | pending owner |

### Table C: placeholder labels

| Key | Drawer | Fully visible | Two lines or fewer | Readable at normal distance | Image path (PNG or SVG) | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Review Changes | Git | pending owner | pending owner | pending owner | pending owner | pending owner |
| PR Description | Git | pending owner | pending owner | pending owner | pending owner | pending owner |
| Resolve Conflicts | Git | pending owner | pending owner | pending owner | pending owner | pending owner |
| Next Task | Specs | pending owner | pending owner | pending owner | pending owner | pending owner |
| Update Spec | Specs | pending owner | pending owner | pending owner | pending owner | pending owner |

### Table D: decision

| Item | Value |
| --- | --- |
| Best measured interval | pending owner |
| `sceneFrameIntervalMs` default after the spike | pending owner (current: 66) |
| Spec change needed for R13.18 and R14.12 | pending owner |
| PNG pre-render enough for placeholder labels | pending owner |
| Task opened for a rasterize-at-build fallback | pending owner |

## Open questions for the owner

1. Which placeholder keys should Test C check? The five candidates are listed above. Which subset is enough?
2. Can the owner keep a Kiro turn running for the whole of Test A and each run of Test B? The scene plays only during a turn.
3. May a temporary, uncommitted counter build be used for Test A? Without it, skipped ticks and rejected writes cannot be counted. Visual evidence alone is possible.
4. Is the agent-stop path enough for the stop check, given that the Stop key is not wired until task 14.5?
5. Does commit `22f6199` (PNG pre-render) count as the rasterize-at-build fallback? If the labels still fail on the deck, the owner must approve a new task. That change also touches `tasks.md`.
6. Which intervals should be tested: only 66, or others through the config file? The config changes the frame timing but not H. Until the scenes are rebuilt, H stays 12, so the hold lasts 12 times the interval, and the motion speed is 44 px per image times the image rate.
7. If the best result is not 66, will the owner approve the spec change to R13.18 and R14.12 before the default changes?
8. Should the start-up race (`scheduler.ts:102` against `91-94`) be fixed before Test A, or measured as it is? A fix is a code change, so it needs approval.
9. Should skipped ticks and rejected writes get a permanent log line? That would be a new task.
