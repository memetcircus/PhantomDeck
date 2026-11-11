# Phone Rec Video Paste Bugfix Design

## Overview

Phone Rec has two defects after the receiver work already in place:

1. The startup notification still exposes host, LAN-address, and tokenized upload-URL diagnostics instead of the agreed English setup instruction.
2. A successful iPhone upload can stop at the post-upload handoff. The receiver has already stored the video and acknowledged the request, but extracted frames may not reach the Kiro chat input.

The smallest correction keeps the existing receiver, executable resolver, extraction rules, clipboard transaction, cleanup, and action-runner boundary. It makes the post-upload sequence explicit and ordered, verifies that extraction produced usable frames before reporting success, reports a processing or paste failure through the existing alert path, and rebuilds the committed plugin bundle so source and runtime contain the same notification and flow.

The actual failure boundary is **after receiver acceptance and before Kiro receives the first file reference**. A Shortcut message such as “Sent to Kiro” establishes that the HTTP request received a successful response. It does not establish that `ffprobe`, `ffmpeg`, the pasteboard, chat focus, or Cmd+V completed. The receiver's `finish` callback runs only after the stored upload has been written and the HTTP success response has been sent, so the receiver is not the boundary implicated by the observed symptom.

The reference comparison supports a sequencing issue in the handoff. The old mxkiro action is only a fire-and-forget local HTTP trigger; its HTTP acknowledgement does not represent downstream completion. Its downstream implementation and the Apache-2.0 kirocan-streamdeck implementation both show that the successful path must explicitly activate Kiro, focus the chat input, write NSURL file references, and paste them in a controlled order. PhantomDeck must use that behavioral lesson without copying the references' unsafe or obsolete HTTP, shell, logging, or clipboard behavior.

## Glossary

- **Bug_Condition (C)**: An accepted video upload for which frame extraction or the first-to-last file-reference paste sequence does not complete, or for which the stale startup notification is shown.
- **Property (P)**: The required result for a buggy input: selected extracted frames reach the Kiro paste sequence in order, or the action produces visible failure feedback without claiming success; the startup notification contains exactly the approved instruction.
- **Preservation**: All behavior outside the correction remains unchanged, including the receiver security contract, QR setup, extraction policy, clipboard restoration, cleanup, photo handling, one-shot lifecycle, and executable fallback resolution.
- **Accepted upload**: A `ReceiverResult` with `success: true`, `status: "uploaded"`, a stored `filePath`, and the receiver's existing content type.
- **Extraction boundary**: The call from `processUpload` to `automation.extractFrames`, including the returned frame list and the temporary frame directory.
- **Paste boundary**: The ordered handoff from a selected frame path to `writeFileRefs`, Kiro chat focus, Cmd+V, and the inter-frame delay.
- **Visible failure**: The existing `ActionRunner`/Stream Deck alert path. A failed post-upload flow must resolve at the plugin boundary as `feedback: "alert"`, not `feedback: "ok"`; a fixed Phone Rec notification may add a concise stage-specific message without exposing sensitive data.

## Bug Details

### Bug Condition

The video defect manifests after the iPhone Shortcut receives an HTTP success response and the receiver returns an accepted upload. The receiver has stored the file, but the post-upload path can fail while resolving media tools, probing dimensions, extracting frames, preparing the pasteboard, focusing Kiro, or sending Cmd+V. The current implementation returns success only after `pasteFiles` resolves, but it does not provide a stage-specific success/failure boundary or a test that models the accepted-video result through every paste operation.

The notification defect manifests whenever Phone Rec starts waiting. `phoneRecNotification` currently returns a message containing `Host:`, `LAN IPv4:`, and `Upload URL:`. The committed bundle contains the same stale implementation, so changing source alone would not change the installed plugin runtime.

**Formal Specification:**

```text
FUNCTION isBugCondition(input)
  INPUT: input of type PhoneRecRun
  OUTPUT: boolean

  uploadAccepted := input.receiverResult.success = true
                    AND input.receiverResult.status = "uploaded"
                    AND input.receiverResult.filePath is present

  videoHandoffFailed := uploadAccepted
                        AND input.contentType starts with "video/"
                        AND (
                          input.frameExtractionFailed
                          OR input.selectedFrameCount = 0
                          OR input.fileReferenceWriteFailed
                          OR input.chatFocusFailed
                          OR input.pasteShortcutFailed
                          OR input.pasteSequenceWasNotCompleted
                        )

  staleNotification := input.startupNotification contains "Host:"
                       OR input.startupNotification contains "LAN IPv4:"
                       OR input.startupNotification contains "Upload URL:"

  RETURN videoHandoffFailed OR staleNotification
END FUNCTION
```

### Examples

- A valid video upload receives HTTP 200 and the Shortcut says “Sent to Kiro”. `ffprobe` and `ffmpeg` run, but the first `writeFileRefs`/Cmd+V handoff is not completed in Kiro. The corrected flow must either complete the selected frame sequence or return alert feedback and a safe processing-stage error.
- A video produces 20 ordered JPEGs. The flow selects frames 0, 3, 5, 8, 11, 14, 16, and 19, writes each selected path as an NSURL file reference, sends Cmd+V after chat focus is ready, and returns `feedback: "ok"` only after all eight paste steps finish.
- A valid video produces no frame files. The flow must not return `feedback: "ok"`; it must raise or convert a sanitized extraction failure to the existing alert path, dispose the frame directory, and remove the uploaded file.
- Phone Rec starts waiting with a valid token and LAN address. The notification message must be exactly: `Open Shortcuts and run ‘PhantomDeck Record’. Record a short clip, then stop recording. To set up the Shortcut, hold Phone Rec for 1 second to show the QR code.` It must not include the host name, LAN IPv4 address, upload path, port, or token.
- The source is corrected but the generated `bin/plugin.js` is not rebuilt. Source tests pass while the installed plugin still shows the stale notification. The implementation must rebuild the bundle and add parity coverage so this state cannot be reported as fixed.

## Expected Behavior

### Preservation Requirements

**Unchanged Behaviors:**

- Uploads continue to require the persistent exact tokenized `/upload/<token>` path and the existing supported POST content types.
- The receiver continues to bind and operate with its existing one-shot lifecycle, first-valid-upload behavior, timeout, and unrelated-request handling.
- A Phone Rec hold continues to show the complete tokenized QR URL without starting the capture flow, and QR artifacts retain their existing cleanup behavior.
- Photos continue to bypass video extraction and paste as one file reference.
- Videos continue to use `ffprobe` and `ffmpeg` through the configured or executable-fallback absolute paths, at one frame per second, with width 1280 scaling and portrait rotation.
- Frame selection continues to preserve order, select no more than eight frames, and include the first and last selected frames when more than one frame is selected.
- Every paste flow continues to snapshot the complete clipboard before changing it and restore it on success and failure.
- Uploaded media and extracted temporary frames continue to be removed on both success and failure.
- A timeout, stopped receiver, busy receiver, unsupported media type, or invalid upload continues to avoid touching the clipboard and keeps its existing result semantics.
- Diagnostics continue to omit prompts, clipboard contents, file contents, secrets, receiver tokens, upload URLs, arbitrary paths, and raw subprocess stderr.

**Scope:**

Inputs outside the accepted-video post-upload handoff and the startup notification are unaffected. This includes wrong paths, wrong methods, unsupported content types, timeout and stop results, photo uploads, QR setup, non-Phone-Rec actions, and all existing media extraction parameters.

## Hypothesized Root Cause

The receiver acknowledges only after it has stored the upload and then resolves the accepted `ReceiverResult`, so the Shortcut's “Sent to Kiro” text is consistent with a healthy receiver and does not prove a chat paste. The likely causes are:

1. **Handoff sequencing and focus settling**: PhantomDeck currently calls `focus.ensure()`, then invokes a separate pasteboard script, then invokes a separate Cmd+V script. KiroCan's working flow keeps activation, chat focus, NSURL file-reference writing, and paste in one explicitly delayed sequence. The separate calls leave a race between Kiro activation/chat focus and the paste event, especially when the selected app was not already Kiro.
2. **No explicit post-extraction handoff assertion**: `extractFrames` returns directory entries, but the flow has no dedicated stage result stating that usable frame files were produced and that every selected frame reached the paste calls. An empty or partially unusable extraction must become a named failure before success is returned.
3. **Runtime bundle drift**: The committed `bin/plugin.js` contains the old `phoneRecNotification` implementation. A source-only correction would leave the installed Stream Deck runtime defective.
4. **Observability gap**: Generic flow failures are converted by `ActionRunner` into alert feedback, but the Phone Rec path does not identify whether the failure happened at extraction, focus, file-reference preparation, or paste. Diagnostics must identify only a fixed stage and safe counts, never sensitive input data.

The mxkiro comparison does not identify its fire-and-forget local HTTP trigger as a valid success signal. Its endpoint only requests downstream work. The kirocan-streamdeck comparison provides the relevant behavioral evidence for the focus and paste ordering, but its shell-based commands, fixed shared temporary directories, direct console logging, and obsolete Kiro shortcuts are not correction candidates.

## Correctness Properties

Property 1: Bug Condition - Accepted video reaches the complete paste sequence or reports failure

_For any_ input where the bug condition holds because an accepted video upload enters Phone Rec, the fixed flow SHALL resolve media tools, extract the permitted ordered frames, and invoke the paste sequence once for every selected frame, with chat focus ready before the first Cmd+V and a file-reference write immediately preceding each Cmd+V; if any extraction, file-reference, focus, or paste step fails, the flow SHALL not return `feedback: "ok"` and SHALL surface the existing alert path with a sanitized stage-specific error.

**Validates: Requirements 2.1, 2.3**

Property 2: Preservation - Existing receiver, media, clipboard, and lifecycle behavior

_For any_ input where the bug condition does NOT hold, the fixed function SHALL produce the same result and side effects as the original function, preserving the tokenized receiver contract, QR setup, photo path, extraction parameters, frame-selection rule, clipboard restoration, cleanup, timeout behavior, and unrelated action behavior.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7**

Property 3: Bug Condition - Startup notification is the approved instruction

_For any_ Phone Rec startup input, the fixed notification SHALL equal `Open Shortcuts and run ‘PhantomDeck Record’. Record a short clip, then stop recording. To set up the Shortcut, hold Phone Rec for 1 second to show the QR code.` and SHALL contain none of the host, LAN, port, upload-path, or token diagnostics.

**Validates: Requirements 2.2**

## Fix Implementation

### Changes Required

Assuming the root-cause analysis is correct:

**File**: `packages/core/src/flows/phone-rec.ts`

**Function**: `phoneRecNotification`, `pasteFiles`, and the accepted-video branch of `processUpload`

**Specific Changes**:

1. **Replace the startup message exactly**: Keep the returned `url` field for existing callers and QR-related contracts, but make `message` the single fixed English instruction from Requirement 2.2. Do not interpolate host names, LAN addresses, ports, upload paths, or tokens into the notification.
2. **Make the paste handoff ordering explicit**: Keep the existing clipboard transaction, but arrange the post-extraction sequence so Kiro activation/chat focus has settled before the first Cmd+V, each selected path is written as an NSURL file reference immediately before its paste, and the existing inter-frame delay remains after each paste. Use the existing automation interfaces and argument-array JXA scripts; do not introduce shell interpolation or copy the reference projects' unsafe automation.
3. **Verify the extraction-to-paste contract**: Treat an empty frame list or a failed file-reference/paste call as a failed Phone Rec operation. Do not return `feedback: "ok"` until all selected frames have passed through `writeFileRefs` and Cmd+V. Preserve the existing eight-frame selection and frame order.
4. **Add safe stage diagnostics and visible failure**: Introduce a small typed or stage-tagged Phone Rec processing error, or an equivalent fixed-message path, that distinguishes extraction, focus, file-reference, and paste failures without embedding the original error text. Route it through `ActionRunner`'s existing alert handling or a concise Phone Rec error notification. Log only a fixed stage name, selected-frame count, and safe error class/name. Never log the uploaded path, extracted paths, URL, token, prompt, clipboard data, file contents, command arguments, or stderr.
5. **Preserve cleanup on every branch**: Keep the existing `finally` disposal of the extracted-frame directory and receiver upload cleanup. Ensure a failure during the first or a later paste still restores the clipboard and removes both upload and frame temporary files.

**File**: `packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin/bin/plugin.js`

**Function**: Generated Phone Rec bundle implementation

**Specific Changes**:

6. **Rebuild the committed bundle** after the source correction. Verify that the bundle contains the exact approved notification and no stale `Host:`, `LAN IPv4:`, or `Upload URL:` Phone Rec message, while retaining the generated source map's normal build output. Do not hand-edit generated JavaScript.

**Files**: `packages/core/test/phone-rec.test.ts`, `packages/streamdeck-plugin/test/mac-automation.test.ts` or a focused plugin integration test, and a bundle-parity test if needed

**Specific Changes**:

7. **Test the accepted-video handoff end to end at the flow boundary**: Start the fake receiver, let it return an accepted `video/*` result, return deterministic extracted frame paths, and assert that the selected paths reach `writeFileRefs` and Cmd+V in order. Assert that the result is `ok` only after the final paste and that the clipboard and temporary directories are restored/disposed.
8. **Test failures at each post-upload stage**: Cover no extracted frames, extraction failure, focus failure, file-reference failure, and paste-shortcut failure. Assert alert feedback through `ActionRunner` or the existing Stream Deck alert adapter, plus cleanup and clipboard restoration. Assert that diagnostics contain only safe stage/class/count data.
9. **Test the exact notification and runtime parity**: Assert the exact message from the source helper and inspect the committed bundle or run the build followed by a bundle-string assertion. The test must reject the three stale diagnostic labels in the Phone Rec notification implementation.
10. **Retain preservation coverage**: Keep the existing receiver tests for token, method, content-type, timeout, upload cleanup, and one-shot behavior, the frame-selection property, executable fallback tests, photo integration, and QR setup tests unchanged except for expected notification text.

## Testing Strategy

### Validation Approach

The strategy first separates receiver acceptance from downstream processing, then proves the accepted video crosses extraction and every paste boundary. It also runs preservation checks against the unchanged security, cleanup, clipboard, media, and QR behavior. No test sends a real keystroke, touches the real clipboard, sends an actual iPhone upload, or logs a prompt, URL, token, or file path.

### Exploratory Bug Condition Checking

**Goal**: Demonstrate the actual failure boundary before applying the correction and avoid treating the Shortcut's HTTP acknowledgement as proof of chat delivery.

**Test Plan**: Use a fake receiver that resolves only after an accepted `video/mp4` result, then instrument extraction, focus, file-reference writing, Cmd+V, and cleanup as separate stages. Run the baseline against the current implementation and record whether the sequence stops after acceptance, whether focus and paste are separated without settling, and whether a generic failure is visible only as a key alert.

**Test Cases**:

1. **Accepted upload boundary**: The receiver returns HTTP-success-equivalent `uploaded` data with a video content type and stored file path. Confirm the flow enters extraction rather than treating the receiver result as the final success.
2. **First-frame handoff**: Return at least one real-looking extracted frame and fail or observe the first file-reference/Cmd+V boundary. Confirm the baseline does not provide a reliable assertion that Kiro received the attachment.
3. **Multi-frame ordering**: Return more than eight frames and observe the selected paths, one file-reference write per selected path, and one paste shortcut per selected path.
4. **Empty extraction**: Return no frames and confirm the baseline must not be allowed to report success.
5. **Stale bundle**: Inspect the committed bundle and confirm it contains the same obsolete notification labels as source before the correction.

**Expected Counterexamples**:

- Receiver acceptance is observed, but no test currently proves the first selected file reaches Cmd+V in Kiro order.
- A failure can be converted to generic alert feedback without identifying whether extraction or paste failed.
- The source and committed bundle both show the obsolete host/URL notification.

### Fix Checking

**Goal**: Verify that every accepted-video input either completes the full paste sequence or produces visible failure feedback.

**Pseudocode:**

```text
FOR ALL input WHERE isBugCondition(input) AND input is an accepted video DO
  result := fixedPhoneRecFlow(input)
  IF all extraction and paste stages succeed THEN
    ASSERT result.feedback = "ok"
    ASSERT selectedFramePaths reach writeFileRefs in order
    ASSERT every writeFileRefs is followed by Cmd+V
  ELSE
    ASSERT result.feedback != "ok"
    ASSERT existing alert path is invoked
    ASSERT diagnostic contains only a safe stage and error class
  END IF
  ASSERT clipboard is restored
  ASSERT upload and extracted-frame cleanup run
END FOR
```

### Preservation Checking

**Goal**: Verify that all non-buggy inputs retain their original behavior.

**Pseudocode:**

```text
FOR ALL input WHERE NOT isBugCondition(input) DO
  ASSERT originalReceiverContract(input) = fixedReceiverContract(input)
  ASSERT originalMediaPolicy(input) = fixedMediaPolicy(input)
  ASSERT originalClipboardAndCleanup(input) = fixedClipboardAndCleanup(input)
  ASSERT originalUnrelatedActionBehavior(input) = fixedUnrelatedActionBehavior(input)
END FOR
```

**Testing Approach**: Use focused unit and integration tests plus fast-check for the pure frame-selection and preservation dimensions. Use mocks for all OS automation. Run `vitest run`, `npm run typecheck`, and the plugin build after implementation; do not make a real hardware or iPhone claim from these tests.

**Test Cases**:

1. **Receiver preservation**: Keep exact-token, POST-only, supported-content-type, timeout, single-use, and cleanup tests passing.
2. **Clipboard and temporary-file preservation**: Assert snapshot/restore and both cleanup callbacks on success and every post-upload failure.
3. **Media policy preservation**: Assert photo bypass, ffprobe/ffmpeg fallback paths, portrait filter, 1 fps, width 1280, eight-frame selection, first/last inclusion, and ordered paste.
4. **QR and unrelated behavior preservation**: Assert long-hold QR setup still does not start capture and non-Phone-Rec actions remain unchanged.

### Unit Tests

- Test `phoneRecNotification` for exact equality with the approved English instruction and absence of host, LAN, upload-path, port, and token data.
- Test paste sequencing with one and multiple selected frame paths, including the settling delay and one write-reference/Cmd+V pair per frame.
- Test empty extraction and failures from extraction, focus, `writeFileRefs`, and Cmd+V as alert-producing failures with cleanup.
- Test safe diagnostics for stage and error class only, with secret/path/prompt/stderr assertions.
- Test the source-to-bundle parity check for the generated `plugin.js`.

### Property-Based Tests

- Keep the fast-check frame-selection property over arbitrary non-empty frame arrays, asserting at most eight ordered selections and first/last preservation.
- Generate arbitrary frame counts and successful accepted-video results, asserting that every selected frame produces exactly one ordered file-reference write and one paste shortcut.
- Generate arbitrary non-video receiver outcomes and media-flow failures, asserting preservation of no-clipboard-touch behavior for timeouts/ignored results and clipboard restoration for processing failures.
- Generate safe and unsafe diagnostic strings, asserting that logs and notifications never include paths, URLs, tokens, prompt text, clipboard text, or subprocess stderr.

### Integration Tests

- Run the Phone Rec flow with a fake receiver that accepts a video, then assert the full accepted-upload → extraction → frame selection → focus → file-reference write → Cmd+V sequence and final `feedback: "ok"`.
- Run the same flow through `ActionRunner` and the Stream Deck feedback adapter for extraction and paste failures, asserting visible alert feedback and no success feedback.
- Build the Stream Deck plugin and verify the committed runtime bundle includes the exact instruction and the corrected handoff implementation without stale notification labels.
- Keep the real receiver integration tests passing for tokenized URL handling, POST-only uploads, cleanup, timeout, and one-shot closure.
