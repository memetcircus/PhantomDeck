# Stop Working Animation Bugfix Design

## Overview

The working screen is driven by a scene scheduler that writes frame tiles asynchronously to visible Stream Deck keys. An accepted Stop press changes the work state, but the current lifecycle stops the scheduler only at the end of `Renderer.applyView`, and a scheduler batch that was already handed to `deck.setImage` has no cancellation generation. A late frame can therefore arrive after the idle view has restored its key images, leaving the deck visually working even though the work state has been released.

The focused fix keeps Stop source behavior separate from rendering behavior. A source-neutral accepted-Stop callback will invalidate the working animation before the IDE or CLI Stop handler runs. The renderer will stop the scheduler before restoring idle key images. The scheduler will use a run generation so stopped batches cannot clear pending state or issue later frame writes after a restart. IDE Stop will continue to call only `STOP_KEY` and release the deck without a cancellation shortcut. CLI Stop handlers will continue to perform their real `session/cancel` operation; the animation callback will not replace, duplicate or reinterpret that handler.

## Glossary

- **Bug_Condition (C)**: An accepted Stop press while the deck is showing a running working-state scene and a later scene frame can still be issued or applied.
- **Property (P)**: For every input satisfying `C`, the animation is invalidated immediately, no later scene-frame write from that run can change the deck, and the existing source-specific Stop behavior remains intact.
- **Preservation**: Existing hook-driven start and end behavior, idle feedback, live-key routing, IDE release-only semantics, and CLI cancellation semantics that must remain unchanged.
- **Working animation**: The `SceneScheduler` interval and its frame-tile `setImage` writes for scene cells in a working view.
- **View epoch**: The renderer-owned monotonically increasing value that identifies the currently rendered view and rejects writes from an older view.
- **Run generation**: A scheduler-owned token that identifies one start-to-stop interval run and prevents callbacks from an earlier run from affecting a later run.
- **Accepted Stop**: A Stop flow invocation that observed `workActive` and is therefore allowed to invoke its configured source handler.
- **IDE Stop**: The existing `ide` handler that calls `DeckStore.stopKey()`, releasing the deck without claiming to cancel Kiro IDE work.
- **CLI Stop**: A configured `cli` handler that retains the real Kiro CLI `session/cancel` behavior.

## Bug Details

### Bug Condition

The bug manifests when the working view contains scene cells, the scene scheduler is running, and the Stop flow accepts a press. The current renderer changes the view and restores key images before it stops the scheduler. The scheduler also treats asynchronous `setImage` promises as a pending batch without invalidating that batch when stopped. A frame request already handed to the deck can therefore be applied after the idle restore, or an old promise can alter pending-state bookkeeping after a new run starts.

**Formal Specification:**

```text
FUNCTION isBugCondition(input)
  INPUT: input of type StopAnimationAttempt
  OUTPUT: boolean

  RETURN input.workActive == true
         AND input.workingSceneVisible == true
         AND input.sceneAnimationRunning == true
         AND input.stopPressAccepted == true
         AND (
           input.sceneFrameWriteAfterStop == true
           OR input.lateFrameCanOverwriteIdleRestore == true
         )
END FUNCTION
```

The fixed code must treat the accepted Stop as a cancellation boundary for the current animation run. A write already handed to the underlying deck API cannot be withdrawn from that API, so the implementation must ensure that no new scene-frame write is issued after the boundary and that stale completion callbacks cannot affect a later scheduler run. The idle restore remains the authoritative view after the boundary.

### Examples

- **IDE Stop with a pending frame batch:** A working scene has issued frame 12 and its `setImage` promises have not resolved. The user presses Stop. The fixed flow invalidates the scene run before `STOP_KEY` releases the store, stops the interval, and restores the home key images. Resolving the old promises does not issue another frame or clear pending state for a later run.
- **Stop during a tick loop:** A test deck calls the Stop boundary from the first `setImage` call. The scheduler must observe the invalidated run before issuing the second scene-cell write. The second key must not receive a stale scene tile.
- **CLI Stop:** A working CLI session receives Stop. The animation is invalidated immediately, then the configured CLI handler still sends the real `session/cancel`. The fix must not route the CLI press through the IDE-only release handler or send a keyboard shortcut.
- **Restart after a stopped run:** An old scene batch resolves after the renderer starts a new working run. The old completion must not clear the new run's pending flag or permit an overlapping batch. The new run starts from its existing frame-reset behavior.
- **Idle Stop:** When `workActive` is false, the flow continues to return alert feedback, does not invoke the animation callback, does not start a scheduler, and does not invoke an IDE or CLI handler.

## Expected Behavior

### Correct behavior for the bug condition

The fixed behavior is defined by Correctness Property 1. For an accepted Stop press during a running working scene, the animation cancellation boundary must occur before source-specific Stop work, the scheduler must be stopped and invalidated, and no subsequent scene-frame write from that run may alter the deck. The existing idle/home render then remains authoritative.

### Preservation Requirements

**Unchanged Behaviors:**

- A `UserPromptSubmit` hook continues to enter the working screen, start the scene scheduler, and animate the scene through the existing hook-driven state path.
- A Kiro `Stop` hook or inactivity timeout continues to end work, return the deck to the idle/home view, restore visible key images, and stop the animation.
- While the working screen is active, only the existing live keys remain actionable. Other key presses do not become Stop presses and do not change the scheduler rule.
- IDE Stop continues to call `DeckStore.stopKey()` only. It does not send Cmd+Escape, another keyboard shortcut, or any unverified cancellation command, and it does not claim that IDE work was cancelled.
- CLI Stop continues to invoke the configured CLI handler and its real `session/cancel` behavior. The rendering callback does not replace, duplicate, or await cancellation in place of that handler.
- An idle Stop press continues to return alert feedback without changing state, invoking a handler, or starting a scene.
- A missing scene tile continues to keep the current image and log at most the existing once-per-mood warning. A rejected or synchronously failed deck write continues not to stop writes for other keys.

**Scope:**

Inputs outside an accepted Stop press during an active working scene must be unaffected. This includes prompt-submit starts, hook and timeout ends, non-Stop live keys, drawer navigation, idle Stop presses, IDE cancellation semantics, CLI cancellation handlers, and ordinary scene ticks that occur before the Stop boundary.

## Hypothesized Root Cause

1. **Stop occurs too late in renderer view application:** `Renderer.applyView` bumps the epoch and draws all key cells before it calls `scheduler.stop()`. This leaves a window in which restoration work and scheduler lifecycle work are ordered incorrectly for the user-visible Stop transition.

2. **Scheduler stop has no invalidation generation:** `SceneScheduler.stop()` only sets `running` to false and clears the interval. It does not identify the current batch as obsolete. A `Promise.all` callback from an old batch can still set the shared `pending` flag after a later `start()` has reset it.

3. **In-flight deck writes are not represented as stale:** The epoch check protects the synchronous decision to issue a write, but it cannot withdraw a `setImage` request already handed to the Stream Deck API. The scheduler needs a run token and the renderer needs to establish the stop boundary before restoring idle images.

4. **Stop source behavior is coupled to flow handlers:** The IDE and CLI handlers have different meanings. Fixing the visual bug by replacing handlers, sending a keyboard shortcut, or forcing every source through `stopKey()` would violate the source-specific requirements. The animation invalidation must therefore be a separate, source-neutral side effect of an accepted Stop.

## Correctness Properties

Property 1: Bug Condition - Accepted Stop invalidates the working animation

_For any_ input where `isBugCondition(input)` returns true, the fixed Stop path SHALL invalidate and stop the current scene run before source-specific Stop handling completes, issue no further scene-frame `setImage` for that run after the Stop boundary, leave the idle/home render authoritative, and preserve the configured IDE or CLI Stop handler behavior.

**Validates: Requirements 2.1, 2.2, 2.3**

Property 2: Preservation - Non-buggy Stop and working-state behavior

_For any_ input where `isBugCondition(input)` returns false, the fixed code SHALL produce the same logical result as the original code, preserving hook-driven animation start and end, live-key routing, idle feedback, IDE release-only semantics, CLI `session/cancel` behavior, scene tile handling, and scheduler behavior before the Stop boundary.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6**

## Fix Implementation

### Changes Required

The implementation should remain limited to the animation lifecycle seam and the accepted Stop seam. It must not redesign the router, work tracker, scene asset pipeline, IDE automation, or CLI protocol.

1. **Add a source-neutral accepted-Stop animation callback.**
   - Extend the Stop flow options with an optional synchronous callback such as `onAcceptedStop` or an equivalent animation-control port.
   - Invoke it only after `workActive` has been checked and before awaiting the selected `ide` or `cli` handler.
   - Keep the callback synchronous and side-effect-only so the scheduler is invalidated immediately. Do not make the callback responsible for changing work state or sending cancellation.
   - Update Stop flow unit tests to prove the callback is not invoked for idle presses, is invoked once for accepted IDE presses, runs before the IDE handler, and runs before the CLI handler without changing either handler's own behavior.

2. **Expose a focused renderer cancellation operation.**
   - Add a renderer method or injected animation-control implementation that invalidates the current view/scene run without changing router or work state.
   - When the renderer applies a view with no scene cells, stop the scheduler before drawing the restored key cells. Keep the existing epoch bump and key/title restoration, but make the stop boundary happen first.
   - Ensure an accepted Stop callback can use this operation even when the CLI handler performs asynchronous cancellation. A CLI cancellation request must not delay visual release.
   - Keep `renderPosition` from drawing a scene tile once the scheduler has stopped or the view epoch is obsolete.

3. **Make scheduler stop generation-safe.**
   - Maintain a monotonically increasing run generation. `start()` creates a new generation; `stop()` invalidates the current generation even if interval clearing is the only immediate operation.
   - Capture the generation for each tick and each pending write batch. Before every scene-frame `setImage`, require the scheduler to still be running, the generation to match, and the renderer view epoch to match the tick's epoch.
   - Clear `pending` only from a completion callback whose generation still matches. A completion from a stopped or older run must not change pending state for a restarted run.
   - Preserve the existing skip-while-pending rule, frame counter behavior, mood switching, missing-tile behavior, synchronous-write isolation, and interval injection.

4. **Keep source-specific Stop handlers unchanged.**
   - The IDE handler continues to call `store.stopKey()` and nothing else.
   - The CLI integration continues to own its real `session/cancel` request and any existing CLI state-release behavior. The animation callback is not a substitute for the handler and must not call `session/cancel` itself.
   - If the current integration assembles the Stop flow in a plugin or CLI composition module, pass the renderer animation callback through that composition boundary rather than importing Stream Deck or renderer code into the core Stop flow.

5. **Do not expand the scope to deployment or scene rendering.**
   - Do not change scene assets, frame timing constants, mood selection, router transitions, hook payloads, keyboard automation, or the meaning of `STOP_KEY`.
   - Do not add a second Stop listener, a retry, a delayed restore, or a claim that an IDE task was cancelled.

## Testing Strategy

### Validation Approach

Validation uses the bugfix two-phase method. First, tests on the unfixed lifecycle must demonstrate the late-frame and stale-pending failure modes. Then fix-checking tests must prove that an accepted Stop creates a hard animation boundary. Preservation tests must compare the existing source-specific Stop and hook-driven behavior while exercising arbitrary scheduler interleavings with injected clocks, deferred writes, and moods.

No test sends a real keystroke, invokes a real Stream Deck device, calls a real CLI, or touches the real clipboard. The CLI cancellation test uses an injected handler that records a `session/cancel` command without launching `kiro-cli`.

### Exploratory Bug Condition Checking

**Goal**: Surface counterexamples on the unfixed code and distinguish a late deck write from a failure to invoke the Stop handler.

**Test Plan**: Use a fake clock, fake renderer/deck, and deferred `setImage` promises. Start the working scene, hold one frame batch open, accept Stop, restore the idle keys, then resolve the old writes and fire any retained callbacks. Record whether a scene image is issued or becomes the final image after the idle restore. Run the same setup with a fake CLI handler to prove the cancellation path is independent of the animation defect.

**Test Cases**:

1. **Deferred IDE Stop batch**: Start a working scene, press Stop while frame writes are pending, restore idle keys, resolve the old writes, and assert that the unfixed lifecycle can leave a late scene frame after the restore.
2. **Mid-tick invalidation**: Make the first fake `setImage` call invoke the Stop boundary. The unfixed scheduler may issue additional scene-cell writes from the same tick; this supplies a concrete stale-write counterexample.
3. **Restarted scheduler race**: Stop a run with a deferred batch, start a new run, resolve the old batch, and observe whether the old completion clears the new run's pending flag on the unfixed scheduler.
4. **CLI source separation**: Run an accepted CLI Stop with a recording handler and verify the unfixed source handler remains the owner of cancellation; the animation change must not be implemented by replacing that handler.

**Expected Counterexamples**:

- A scene tile is recorded after the idle restore or becomes the final image for a scene position.
- More than one scene-cell write occurs after the Stop boundary in a tick whose first write invalidated the run.
- An old promise completion changes the pending state of a later scheduler run.
- A source-specific handler is skipped, duplicated, or replaced when the animation fix is applied.

### Fix Checking

**Goal**: Verify that every accepted Stop during a running working scene invalidates the animation and keeps the correct source-specific Stop behavior.

**Pseudocode:**

```text
FOR ALL input WHERE isBugCondition(input) DO
  startWorkingScene(input)
  stopBoundary := acceptStop(input)
  ASSERT stopBoundary.animationInvalidatedBeforeHandler == true
  ASSERT noSceneWriteAfter(stopBoundary)
  ASSERT idleRestoreIsAuthoritative == true
  ASSERT sourceHandlerResult == expectedSourceSpecificResult(input.source)
END FOR
```

**Test Plan**:

- Unit-test the scheduler generation and deferred-write behavior with manual clocks and promises.
- Unit-test renderer ordering and the `renderPosition` stopped guard with a recording deck.
- Unit-test the Stop flow's callback ordering for IDE and CLI source handlers.
- Run an integration fixture connecting a store, renderer, scheduler and Stop flow so one accepted Stop observes the same ordering across the boundaries.

### Preservation Checking

**Goal**: Verify that all inputs outside the bug condition retain the existing behavior and that no source-specific Stop semantics are changed.

**Pseudocode:**

```text
FOR ALL input WHERE NOT isBugCondition(input) DO
  originalResult := runOriginalBehavior(input)
  fixedResult := runFixedBehavior(input)
  ASSERT fixedResult.logicalOutcome == originalResult.logicalOutcome
  ASSERT fixedResult.handlerInvocations == originalResult.handlerInvocations
  ASSERT fixedResult.sceneWritesBeforeBoundary == originalResult.sceneWritesBeforeBoundary
  ASSERT fixedResult.idleFeedback == originalResult.idleFeedback
END FOR
```

**Testing Approach**: Use fast-check for pure scheduler event sequences and source-independent preservation cases. Use example-based tests where ordering, promise resolution, or exact handler invocation is the behavior under test. Compare observable events and final images rather than promise identity or log wording.

**Test Cases**:

1. **Hook start preservation**: Submit a hook event without Stop and assert that the working view starts the scheduler and continues to emit one tile per eligible scene cell.
2. **Hook and timeout end preservation**: End work through the Stop hook and through timeout ticks without a key Stop; assert idle/home restoration and scheduler stop as before.
3. **Live-key preservation**: Press Stop and the other currently live working key in generated sequences; assert that only the existing assigned action runs and no non-Stop key gains animation-cancellation behavior.
4. **IDE Stop preservation**: Assert exactly one `store.stopKey()` call, no automation shortcut, and no IDE-cancel claim.
5. **CLI Stop preservation**: Assert exactly one configured CLI handler invocation and one recorded `session/cancel`, while the animation callback runs once before it.
6. **Idle Stop preservation**: Generate idle Stop attempts and assert alert feedback with no animation callback, state change, handler call, or scheduler start.
7. **Scheduler preservation**: Generate ticks, mood changes, missing tiles, write failures and pending batches before Stop; assert the existing frame counter, skip rule, per-mood warning, and one-write-per-cell behavior.

### Unit Tests

- Add Stop flow tests for accepted-stop callback ordering, idle no-op behavior, IDE handler preservation, and CLI handler preservation.
- Add scheduler tests for generation invalidation, no writes after stop, mid-tick invalidation, and old completion callbacks not clearing a new run's pending state.
- Add renderer tests proving scheduler stop occurs before idle key restoration and that no late scene image is issued after Stop.
- Keep existing tests for epoch checks, mood changes, missing tiles, restart frame zero, and excluded live keys passing unchanged.

### Property-Based Tests

- Generate sequences of `start`, `tick`, `resolvePending`, `stop`, `restart`, mood-change, and view-change events. Assert that every scene write carries the current run generation and view epoch, and that no write occurs after its generation is stopped.
- Generate distinct scene-cell sets with duplicates and off-grid positions. Assert that each eligible cell receives at most one tile per active tick and that Stop prevents all later tiles from the stopped run.
- Generate source-specific accepted and idle Stop cases. Assert that accepted cases call the animation callback once before exactly one configured handler, while idle cases call neither.
- Generate arbitrary deferred completion order across old and current runs. Assert that only the current generation can clear `pending` and that a stale completion cannot enable overlapping writes.

### Integration Tests

- Connect a fake `DeckStore`, `Renderer`, `SceneScheduler`, recording deck and IDE Stop flow. Start working, press Stop, and assert the order: animation invalidation, scheduler stop, idle restoration, and `STOP_KEY` release, with no post-stop scene frame.
- Connect the same fixture to a CLI Stop handler that records `session/cancel`. Assert immediate animation invalidation, exactly one cancellation request, and unchanged CLI handler result.
- Exercise hook-driven start, agent-stop hook end, timeout end, and accepted Stop in one lifecycle fixture. Assert that the deck finishes on the home view and that no stale scene write becomes final after any end path.
- Run `npm test` and `npm run typecheck` after implementation; no implementation is made in this design phase.
