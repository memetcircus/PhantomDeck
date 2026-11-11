# Implementation Plan: stop-working-animation

**Execution rule: Run the tests listed for each completed task. Commit only after the relevant tests pass, using one conventional commit per completed task. Do not implement runtime code until the exploratory and preservation tests are written and observed.**

## Overview

This bugfix uses the exploratory bug-condition workflow. Tasks 1 and 2 add tests against the current implementation before the fix: the bug-condition test must expose a stale animation counterexample, and the preservation tests must establish behavior that already passes. Task 3 applies the narrow animation-lifecycle fix and reruns the same tests. Task 4 is the final validation checkpoint.

The implementation is limited to the accepted Stop seam, the renderer/scheduler lifecycle, and their tests. It must not redesign routing, work tracking, scene assets, timing constants, hook payloads, keyboard automation, or the meaning of `STOP_KEY`.

## Notes

- Tasks 1 and 2 are deliberately ordered before implementation. Task 1 is expected to fail on the unfixed code because it demonstrates the defect; task 2 must pass on the unfixed code because it records behavior to preserve.
- Property-based tasks use the exact hover format required by the bugfix workflow: `**Property N: Type** - [Title]`. The same tests are rerun after the implementation rather than replaced.
- No test sends a real keystroke, touches a real Stream Deck, launches a real Kiro CLI process, or accesses the real clipboard. CLI cancellation is represented by an injected recording handler.
- Generated scene output and screenshots remain outside version control. The implementation must not modify `rules.txt`, secrets, tokens, personal data, or reference-project folders.

## Tasks

- [x] 1. Write the bug-condition exploration tests before the fix
  - **Property 1: Bug Condition** - Accepted Stop creates a hard animation boundary
  - **IMPORTANT**: Write and run these tests against the UNFIXED implementation. The expected failure confirms the defect; do not weaken the assertions or fix production code to make the exploration pass.
  - Encode `isBugCondition(input)` from the design: `workActive == true`, a working scene is visible, the scene scheduler is running, Stop is accepted, and a later scene write can be issued or can overwrite the idle restore.
  - Add a deferred-write fixture covering the IDE path: start a working renderer, hold a scene batch open, invoke accepted Stop, restore the idle/home cells, resolve the old writes, and record whether a scene tile is issued after the Stop boundary or becomes the final image for a restored position.
  - Add a mid-tick fixture in which the first scene-cell `setImage` call invokes the Stop boundary. Assert the unfixed scheduler can issue a later scene-cell write from the same tick, documenting the concrete stale-write counterexample.
  - Add a restart fixture: stop a run with a deferred batch, start a new run, resolve the old batch, and record whether the old completion clears the new run's pending state or permits overlapping writes.
  - Keep a separate CLI recording handler in the exploration fixture. Confirm that the source handler remains the owner of cancellation and that the animation defect is not hidden by replacing the handler.
  - Document the observed counterexample in the test name or test comment: late scene write after idle restore, extra same-tick write after invalidation, or stale completion changing a restarted run's pending state.
  - **EXPECTED OUTCOME**: at least one bug-condition assertion FAILS on the unfixed code, while the CLI source-separation observation does not fail because it is a baseline check.
  - Tests: focused Vitest run for the new scheduler/renderer/Stop regression tests.
  - _Bug_Condition: `isBugCondition(input)` from the design document.
  - _Expected_Behavior: no scene write after the accepted Stop boundary, idle restore remains authoritative, and the configured source handler remains responsible for source-specific Stop behavior.
  - _Requirements: 1.1, 1.2_

- [x] 2. Write preservation property tests before the fix
  - **Property 2: Preservation** - Non-buggy Stop and working-state behavior
  - **IMPORTANT**: Follow observation-first methodology. Run these tests against the UNFIXED implementation and verify they pass before changing production code.
  - Preserve hook-driven start behavior: a `prompt-submit` event enters the working view, starts the scheduler, and emits scene tiles for eligible scene cells without an accepted Stop.
  - Preserve hook-driven and timeout end behavior: `agent-stop` and inactivity timeout return the renderer to the idle/home view, stop the scheduler, and restore key images without a key Stop.
  - Preserve live-key routing: non-Stop live keys retain only their configured action, and non-live working-screen positions do not acquire animation-cancellation behavior.
  - Preserve IDE Stop semantics: an accepted IDE Stop invokes exactly one `store.stopKey()`, sends no Cmd+Escape/Ctrl+C/other shortcut, and makes no IDE-cancel claim.
  - Preserve CLI Stop semantics: an accepted CLI Stop invokes exactly one configured CLI handler and records exactly one `session/cancel` operation through that handler; the animation fix is not allowed to replace it with an IDE release-only action.
  - Preserve idle Stop behavior: an idle press returns alert feedback and invokes no animation callback, handler, state change, or scheduler start.
  - Preserve scheduler behavior before a Stop boundary: pending writes skip later ticks without advancing the frame, mood changes keep the frame counter and never blank a key, missing tiles keep the current image and warn once per mood, and one synchronous write failure does not prevent other eligible cells from being attempted.
  - Use fast-check for pure event/interleaving preservation where it adds coverage: generate sequences of start, tick, resolve-pending, mood-change, view-change, and non-Stop live-key events, and assert the existing logical outcomes and pre-boundary writes. Use example-based tests for exact handler calls, ordering, promise resolution, and feedback.
  - **EXPECTED OUTCOME**: all preservation tests PASS on the unfixed code and establish the baseline behavior to retain.
  - Tests: focused Vitest run for the preservation suites, including fast-check properties.
  - _Preservation: all non-bug-condition behaviors listed in the design's Preservation Requirements and Testing Strategy.
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 3. Implement the accepted-Stop animation lifecycle fix
  - Apply only the changes required by the bug condition and preservation requirements. Keep IDE and CLI source behavior separate from renderer invalidation.

  - [x] 3.1 Add a source-neutral accepted-Stop animation callback
    - Extend `StopFlowOptions` and the accepted Stop path in `packages/core/src/flows/stop.ts` with an optional synchronous callback or equivalent animation-control port.
    - Invoke the callback exactly once only after `workActive` is confirmed and before awaiting the selected IDE or CLI handler. Do not invoke it for idle Stop, missing handlers, or rejected presses.
    - Keep the callback side-effect-only: it invalidates/stops rendering but does not call `stopKey()`, send `session/cancel`, send a keyboard shortcut, or change work state itself.
    - Update `packages/core/test/stop.test.ts` with ordering assertions for accepted IDE and CLI sources, idle no-op assertions, and exactly-once callback assertions.
    - _Bug_Condition: accepted Stop during active work must create the animation cancellation boundary.
    - _Expected_Behavior: the callback runs before source-specific Stop handling completes and before any asynchronous CLI cancellation can delay visual release.
    - _Preservation: IDE continues to call only `store.stopKey()`; CLI continues to invoke its configured handler and real `session/cancel` behavior.
    - _Requirements: 2.1, 2.2, 2.3, 3.4, 3.5, 3.6_

  - [x] 3.2 Make scheduler stop generation-safe
    - Update `packages/core/src/scene/scheduler.ts` to maintain a monotonically increasing run generation. Starting a run creates a new generation; stopping invalidates the current generation even when clearing the interval is the only immediate operation.
    - Capture the generation and view epoch for each tick/batch. Before every scene-frame `setImage`, require `running`, the captured generation to still be current, and the renderer view epoch to still match. Re-check between writes so a Stop boundary from an earlier write prevents later writes in the same tick.
    - Clear `pending` only from a completion callback whose generation still matches the active run. A completion from an older or stopped run must not clear pending state for a restarted run or permit overlapping writes.
    - Preserve frame reset on restart, frame continuity across mood changes, skip-while-pending, missing-tile logging, duplicate/off-grid cell handling, synchronous write isolation, and interval injection.
    - Add focused scheduler tests in `packages/core/test/scene-scheduler.test.ts` for deferred old completions, mid-tick invalidation, restart races, no writes after stop, and generation-safe pending behavior.
    - Add or retain fast-check coverage that generates arbitrary start/tick/resolve/stop/restart and mood/view interleavings; assert every emitted scene write belongs to the current generation and no stopped generation emits a later write.
    - _Bug_Condition: `sceneFrameWriteAfterStop` and `lateFrameCanOverwriteIdleRestore` must be false after the accepted Stop boundary.
    - _Expected_Behavior: no new scene-frame write is issued after invalidation, and stale completion callbacks cannot affect a later run.
    - _Preservation: existing scheduler frame, mood, missing-tile, pending, and write-failure behavior before the boundary remains unchanged.
    - _Requirements: 2.1, 2.2, 3.1, 3.2, 3.6_

  - [x] 3.3 Stop the scheduler before renderer restoration
    - Update `packages/core/src/renderer.ts` so applying a view with no scene cells establishes the stop/invalidation boundary before drawing restored key cells. Retain the epoch bump and current-state key/title restoration.
    - Expose a focused renderer cancellation operation for the accepted Stop callback. It must invalidate the current scene run without changing router state, work state, or source-specific Stop behavior.
    - Ensure `renderPosition` never writes a scene tile when the scheduler is stopped or when its view epoch is obsolete. A key appearing during a scene still renders the current scene tile; a key appearing after Stop still renders its resting idle image.
    - Extend `packages/core/test/renderer.test.ts` with recording-deck ordering assertions: scheduler stop precedes the first idle restore, no late scene image is issued after accepted Stop, and the restored idle image remains final after deferred old writes resolve.
    - Keep drawer-opening behavior covered: a working scene is stopped before drawer key images are restored, with no scene write after the drawer boundary.
    - _Bug_Condition: the idle/home render must remain authoritative after accepted Stop.
    - _Expected_Behavior: scheduler invalidation occurs before restoration, and no obsolete scene tile is rendered through `applyView` or `renderPosition`.
    - _Preservation: hook/timeout end and drawer transitions retain their current restoration and epoch behavior.
    - _Requirements: 2.1, 2.2, 3.2, 3.3_

  - [x] 3.4 Wire the animation callback without changing source-specific Stop handlers
    - Pass the renderer's focused cancellation operation into the Stop flow at the composition boundary used by the plugin/core integration; do not import Stream Deck or renderer implementation details into the core Stop flow beyond the narrow callback/port contract.
    - Keep the IDE handler in `createStopHandlers` as `store.stopKey()` only. Do not add Cmd+Escape, Ctrl+C, or another cancellation shortcut.
    - Keep the CLI composition responsible for its real `session/cancel` request. The animation callback must not issue, duplicate, await, or reinterpret CLI cancellation.
    - Add an integration fixture connecting a fake store, renderer, scheduler, recording deck, and IDE Stop flow. Assert the order is animation invalidation, scheduler stop, idle restoration, then `STOP_KEY` release, with no post-stop scene frame.
    - Add the equivalent CLI fixture with a recording `session/cancel` handler. Assert immediate visual invalidation, exactly one cancellation request, unchanged CLI handler result, and no IDE-style release substitution.
    - _Bug_Condition: every accepted Stop while the working scene runs must use the same source-neutral animation boundary.
    - _Expected_Behavior: IDE and CLI Stop handlers retain their existing meanings while visual release happens immediately and independently.
    - _Preservation: source-specific handlers, hook-driven state transitions, live-key routing, and idle feedback remain unchanged.
    - _Requirements: 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

  - [x] 3.5 Re-run the bug-condition and preservation properties after the fix
    - **Property 1: Expected Behavior** - Accepted Stop invalidates the working animation
    - Re-run the SAME exploration tests from task 1; do not replace them with a weaker test. All bug-condition cases must now pass: no scene write after the boundary, no stale overwrite after idle restore, no stale completion clearing a restarted run, and the configured source handler remains intact.
    - **Property 2: Preservation** - Non-buggy Stop and working-state behavior
    - Re-run the SAME preservation tests from task 2; do not write a parallel replacement. All hook, routing, scheduler, idle, IDE, and CLI preservation cases must still pass.
    - Run the focused test files and record the complete passing command in the task result.
    - _Requirements: 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 4. Checkpoint - Validate the complete bugfix
  - Run `npm test` with Vitest in run mode and `npm run typecheck` from the repository root.
  - Confirm the new scheduler, renderer, Stop-flow, and integration tests pass together, including all fast-check properties.
  - Confirm no scene assets, timing constants, router transitions, hook payloads, keyboard automation, or CLI protocol files were changed outside the approved lifecycle seam.
  - Run the repository's applicable spec/document validation and resolve any task-format errors before marking the checkpoint complete.
  - Review `git diff` and `git status`; commit only the tested implementation state. Do not commit screenshots, generated scene output, secrets, tokens, personal data, `rules.txt`, or `.kiro/` files outside this spec's approved documents.
  - _Requirements: 1.1, 1.2, 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
