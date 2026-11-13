# Implementation Plan: phone-rec-video-paste

**Execution rule: Run the tests listed for each completed task. Do not implement runtime code until the exploration and preservation tests are written and observed. This phase creates and validates this task artifact only; it does not modify source code, tests, the generated bundle, reference projects, or `rules.txt`.**

## Overview

This bugfix follows the exploratory bug-condition workflow from the validated `bugfix.md` and `design.md`. Tasks 1 and 2 establish the defect and preservation baseline against the current implementation. Task 3 applies the smallest notification and accepted-video handoff correction, rebuilds the committed plugin bundle, and reruns the same properties. Task 4 is the final validation checkpoint.

The implementation is limited to the Phone Rec startup notification, the accepted-video extraction-to-file-reference-paste boundary, safe failure feedback, the generated plugin bundle, and focused regression coverage. It must not redesign the receiver, QR flow, executable resolver, media parameters, clipboard transaction, cleanup lifecycle, photo path, or unrelated actions.

## Notes

- Task 1 is deliberately expected to fail on the unfixed code. Its failure demonstrates the stale notification and/or accepted-video handoff bug; do not weaken the assertion or fix production code to make it pass.
- Task 2 must pass on the unfixed code and records behavior that the fix must preserve. Keep preservation tests separate from the bug-condition assertions.
- Property-based tasks use the exact hover format required by the bugfix workflow: `**Property N: Type** - [Title]`. Property 1 is the bug-condition exploration property and Property 2 is the preservation property.
- OS automation, the clipboard, ffprobe, ffmpeg, the receiver, and Stream Deck feedback are represented by injected fakes or mocks. No test sends a real keystroke, touches the real clipboard, uploads from an iPhone, or runs a real media conversion.
- The generated runtime bundle at `packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin/bin/plugin.js` is committed product output and must be rebuilt by the implementation task, never hand-edited. The source map remains normal build output.
- Do not modify `/Users/akif/Projects/mxkiro` or `/Users/akif/Projects/kirocan-streamdeck`; use them only as read-only behavioral references. Do not copy unsafe shell, logging, HTTP, or clipboard behavior from them.

## Tasks

- [x] 1. Write the bug-condition exploration tests before the fix
  - **Property 1: Bug Condition** - Accepted video completes the Kiro paste handoff or reports failure
  - **IMPORTANT**: Write and run these tests against the UNFIXED implementation. The expected failure confirms the defect; do not weaken the assertions or modify production code to make the exploration pass.
  - Encode `isBugCondition(input)` from the design: the receiver returns `success: true`, `status: "uploaded"`, and a `filePath`; the content type starts with `video/`; and extraction, selected-frame count, file-reference writing, chat focus, Cmd+V, or sequence completion fails or is not proven.
  - Add a fake accepted `video/mp4` receiver result and instrument `extractFrames`, `focus.ensure`, `pasteboard.writeFileRefs`, `pressShortcut`, the inter-frame delay, clipboard snapshot/restore, and upload/frame cleanup.
  - Assert the expected successful sequence: media tools are resolved through the configured resolver or executable fallback, frames are extracted, selected paths are ordered and limited to eight, focus is ready before the first paste, every selected path is written as an NSURL file reference immediately before its Cmd+V, and the flow returns `{ feedback: "ok" }` only after the final paste completes.
  - Add failure cases for empty extraction, extraction rejection, focus rejection, file-reference rejection, and Cmd+V rejection. Assert each case does not return success and reaches the existing `ActionRunner`/Stream Deck alert path with only a safe stage/error-class/count message; assert cleanup and clipboard restoration still run.
  - Add a startup case that invokes `phoneRecNotification` or the Phone Rec flow with representative host, LAN, port, upload path, and token values. Assert the expected approved instruction, which is allowed to fail on the unfixed implementation:
    `Open Shortcuts and run ‘PhantomDeck Record’. Record a short clip, then stop recording. To set up the Shortcut, hold Phone Rec for 1 second to show the QR code.`
  - Assert the startup message contains none of `Host:`, `LAN IPv4:`, or `Upload URL:` and does not expose the host, LAN address, port, upload path, or receiver token. Inspect the committed bundle as a baseline and record that source and runtime both contain the stale diagnostic implementation.
  - Use a deterministic one-frame and multi-frame counterexample plus a generated frame-count case where useful. Document the observed counterexample in the test name or comment, such as accepted upload followed by no reliable first file-reference/Cmd+V handoff, empty extraction treated as success, or stale notification text.
  - **EXPECTED OUTCOME**: at least one bug-condition assertion FAILS on the unfixed code, while the test fixture identifies the exact failing stage and the stale bundle/message counterexample.
  - Tests: focused Vitest run for `packages/core/test/phone-rec.test.ts`, the relevant plugin automation/integration test, and the bundle-parity assertion if it is placed in a separate test file.
  - _Bug_Condition: `isBugCondition(input)` from the design document: accepted video plus failed/incomplete extraction-to-paste handoff, or a startup notification containing stale diagnostic labels._
  - _Expected_Behavior: complete ordered selected-frame paste or visible alert failure; exact approved startup instruction with no host/LAN/upload diagnostics._
  - _Requirements: 1.1, 1.2, 2.1, 2.2, 2.3_

- [x] 2. Write preservation property tests before the fix
  - **Property 2: Preservation** - Existing receiver, media, clipboard, QR, photo, and lifecycle behavior
  - **IMPORTANT**: Follow observation-first methodology. Run these tests against the UNFIXED implementation and verify they pass before changing production code.
  - Preserve executable resolution: configured absolute `ffprobe` and `ffmpeg` paths are passed to extraction, executable fallback resolution remains available, missing tools retain the existing named-tool behavior, and no temporary frame directory is created before required tools are resolved.
  - Preserve the tokenized receiver contract: uploads require the exact persistent `/upload/<token>` path, POST-only and supported content-type handling remain unchanged, unrelated requests are ignored, and the one-shot receiver still closes after the first valid upload or its existing timeout/stop path.
  - Preserve QR setup: the long Phone Rec hold continues to generate and present a QR code for the complete tokenized upload URL, does not start capture, and retains existing QR artifact cleanup.
  - Preserve media policy: photos bypass extraction and paste as one file reference; videos use the existing ffprobe/ffmpeg extraction parameters of one frame per second, width 1280 scaling, and portrait rotation; selection preserves order, selects at most eight frames, and includes the first and last selected frames when more than one is selected.
  - Preserve clipboard and cleanup: every photo or video paste snapshots and restores the clipboard on success and failure; uploaded media and extracted temporary frames are disposed on success, extraction failure, focus failure, file-reference failure, and Cmd+V failure.
  - Preserve non-upload semantics: timeout, stopped receiver, busy receiver, unsupported media, and ignored results do not touch the clipboard and retain their existing result behavior. Non-Phone-Rec actions remain unchanged.
  - Use fast-check for the pure and generated dimensions: arbitrary non-empty frame arrays/counts must produce at most eight ordered selections with endpoint preservation; arbitrary successful accepted-video frame lists must preserve one ordered write-reference/Cmd+V pair per selected frame; arbitrary non-video/ignored receiver outcomes must preserve no-clipboard-touch behavior; generated fallback-resolution outcomes must preserve the existing resolver contract.
  - Keep example-based tests for exact token rejection, POST/content-type/timeout/one-shot behavior, QR setup and cleanup, photo integration, extraction arguments, clipboard restoration, and receiver/file cleanup. Do not turn the stale notification into a preservation expectation.
  - **EXPECTED OUTCOME**: all preservation tests PASS on the unfixed code and establish the baseline behavior to retain.
  - Tests: focused Vitest runs for the Phone Rec core/receiver tests, Phone Rec gesture tests, macOS automation tests, and any new focused property/integration test file.
  - _Preservation: all non-bug-condition behavior listed in the design document, including executable fallback resolution, tokenized receiver, QR setup, frame selection, clipboard restoration, cleanup, photo behavior, and receiver lifecycle._
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_

- [x] 3. Implement the Phone Rec notification and accepted-video handoff fix
  - Apply only the changes required by the bug condition and preservation requirements. Keep the existing receiver, resolver, media extraction policy, clipboard transaction, cleanup callbacks, photo branch, and ActionRunner boundary unless a narrow handoff seam is required to make stage completion explicit.

  - [x] 3.1 Replace the startup notification with the exact approved instruction
    - Update `phoneRecNotification` in `packages/core/src/flows/phone-rec.ts` so its `message` equals exactly:
      `Open Shortcuts and run ‘PhantomDeck Record’. Record a short clip, then stop recording. To set up the Shortcut, hold Phone Rec for 1 second to show the QR code.`
    - Keep the returned `url` field and the resolved tokenized URL inputs available for existing QR/setup callers, but do not interpolate host names, LAN addresses, port numbers, upload paths, or receiver tokens into the notification message.
    - Update the focused notification expectation without weakening the exact-equality and stale-label rejection assertions from task 1.
    - _Bug_Condition: `staleNotification` from the design is true when the startup message contains `Host:`, `LAN IPv4:`, or `Upload URL:`._
    - _Expected_Behavior: the message is the exact approved English instruction and contains no network diagnostics or secret/token data._
    - _Preservation: the complete tokenized URL remains available for QR setup and existing URL contracts._
    - _Requirements: 2.2, 3.2_

  - [x] 3.2 Make accepted-video extraction and paste completion explicit
    - Update the accepted-video branch of `processUpload` and the `pasteFiles` handoff in `packages/core/src/flows/phone-rec.ts` so the sequence is explicit: resolve configured/fallback media executables, create the temporary frame directory, extract frames, select the permitted ordered frames, focus Kiro, write each selected frame as a file reference, press Cmd+V, and delay between frames.
    - Treat an empty selected-frame list as a failed video operation. Do not return `{ feedback: "ok" }` until every selected frame has completed its write-reference/Cmd+V pair, including the final paste.
    - Preserve the one clipboard transaction around the complete paste sequence, including restoration if focus, file-reference writing, the shortcut, or the delay fails.
    - Keep argument-array automation and injected interfaces; do not copy shell interpolation or fire-and-forget success semantics from the references.
    - _Bug_Condition: accepted video with `frameExtractionFailed`, `selectedFrameCount = 0`, `fileReferenceWriteFailed`, `chatFocusFailed`, `pasteShortcutFailed`, or `pasteSequenceWasNotCompleted`._
    - _Expected_Behavior: all selected frames reach the ordered paste sequence, or the operation fails before success is reported._
    - _Preservation: configured/fallback executable resolution, ffprobe/ffmpeg extraction parameters, eight-frame selection, frame order, clipboard transaction, and cleanup remain unchanged._
    - _Requirements: 2.1, 2.3, 3.3, 3.4, 3.5_

  - [x] 3.3 Route post-upload failures through safe visible feedback
    - Add the smallest typed stage/error classification or equivalent fixed-message path needed for extraction, focus, file-reference, and paste failures to reach the existing `ActionRunner`/Stream Deck alert feedback instead of being reported as a successful handoff.
    - Keep `MissingToolError` and existing named-tool notification behavior intact. Do not expose uploaded paths, extracted paths, URLs, tokens, prompts, clipboard contents, file contents, command arguments, or raw subprocess stderr in notifications or logs.
    - Log or notify only a fixed stage, safe error class/name, and selected-frame count where existing logger/notification seams require observability.
    - Ensure receiver cleanup and temporary frame disposal remain in `finally` for every failure stage, and verify clipboard restoration for failures after snapshot.
    - _Bug_Condition: any accepted-video post-upload stage failure that would otherwise escape as success or as unusable generic feedback._
    - _Expected_Behavior: failure feedback is alert/non-success and safe, while cleanup and clipboard restoration complete._
    - _Preservation: receiver error, timeout, ignored-result, and named missing-tool semantics remain unchanged._
    - _Requirements: 2.3, 3.3, 3.4, 3.7_

  - [x] 3.4 Rebuild and verify source/runtime bundle parity
    - Run the plugin Rollup build so `packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin/bin/plugin.js` and its normal source map contain the source correction; do not hand-edit generated JavaScript.
    - Add or retain a source-to-bundle parity test that checks the exact approved notification is present in the committed runtime and that the Phone Rec implementation contains none of the stale `Host:`, `LAN IPv4:`, or `Upload URL:` message labels.
    - Verify the bundle includes the corrected accepted-video handoff, not only the corrected source notification. Keep the generated output compatible with the existing plugin manifest and build layout.
    - _Bug_Condition: source and runtime disagree, allowing the installed plugin to keep the stale notification or old handoff._
    - _Expected_Behavior: source and committed bundle both carry the corrected notification and handoff after the build._
    - _Preservation: generated output remains a normal Rollup bundle with its source map and no unrelated runtime changes._
    - _Requirements: 2.1, 2.2_

  - [x] 3.5 Re-run the bug-condition and preservation properties after the fix
    - **Property 1: Expected Behavior** - Accepted video completes the Kiro paste handoff or reports failure
    - Re-run the SAME exploration tests from task 1; do not replace them with weaker tests. All accepted-video success cases must show ordered extraction-to-paste completion, and all extraction/focus/file-reference/Cmd+V failure cases must return non-success alert feedback with cleanup and clipboard restoration.
    - Re-run the exact notification and source/bundle parity assertions from task 1. The approved instruction must match exactly in source and runtime, and stale labels/data must be absent.
    - **Property 2: Preservation** - Existing receiver, media, clipboard, QR, photo, and lifecycle behavior
    - Re-run the SAME preservation tests from task 2; do not write a parallel replacement. Resolver fallback, tokenized receiver behavior, QR setup, frame selection, clipboard restoration, cleanup, photo handling, timeout/stop behavior, and unrelated actions must still pass.
    - Record the focused Vitest command and complete passing result before marking this subtask complete.
    - _Requirements: 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_

- [x] 4. Checkpoint - Validate the complete Phone Rec bugfix
  - Run the focused Phone Rec tests, including the core flow/receiver tests, fast-check properties, plugin automation/gesture tests, and source/bundle parity test, with Vitest in run mode.
  - Run `npm run typecheck` from the repository root and resolve any type errors before completion.
  - Run the full suite with `npm test` and confirm all tests pass, including the preservation properties and the corrected bug-condition properties.
  - Run `npm run build` from the repository root and verify the generated plugin bundle contains the exact approved instruction and corrected accepted-video handoff with no stale Phone Rec notification labels.
  - Confirm no reference project, `rules.txt`, secret, token, personal data, screenshot, unrelated source module, or unapproved spec document was changed during implementation.
  - Validate this tasks document with the spec-format validator before marking the checkpoint complete.
  - _Requirements: 1.1, 1.2, 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_
