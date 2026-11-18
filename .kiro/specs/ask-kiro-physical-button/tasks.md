# Implementation Plan

Status (2026-11-18): closed without implementation. The physical Ask Kiro key works on the deck (owner check); the planned verifier and diagnostics were not built and are superseded.

## Overview

This plan verifies and repairs the physical Ask Kiro path at the deployment boundary. It first demonstrates the stale-bundle failure, then preserves the existing logical behavior, adds canonical artifact checks and safe runtime evidence, and finishes with automated deployment smoke coverage and owner hardware verification.

## Notes

- Property 1 is the bug-condition exploration test and must be written before the fix. It is expected to fail on the unfixed repository and pass after implementation.
- Property 2 is the preservation test and must pass on the unfixed repository before implementation and after the fix.
- The canonical deployable artifact is `packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin`; `manifest.json` `CodePath` is authoritative.
- Generated logs and test fixtures must contain only safe metadata. Never commit prompts, selected text, clipboard data, secrets, personal data, or screenshots.
- Manual hardware verification is required. A source integration test or a passing profile check cannot substitute for the physical deck check.

## Scope and execution rules

This plan fixes the physical Ask Kiro deployment and observability defect described in `bugfix.md` and `design.md`. It does not redesign `Basket`, `DeckStore`, the router, the Layout, or the existing one-action-per-press path.

Tasks are ordered so the bug-condition and preservation tests exist before the fix. Each implementation task is complete only when its listed acceptance tests pass. Automated tests use injected ports and fixture plugin directories; they do not send real keystrokes, access the user's real clipboard, or invoke macOS automation. The final hardware task is the only manual verification.

## Tasks

- [x] 1. Write the bug-condition exploration test before the fix
  - **Property 1: Bug Condition** - A stale or mismatched deployed bundle is rejected before a physical Ask Kiro press
  - **IMPORTANT**: Write and run this test against the unfixed repository before implementing the verifier or runtime markers. The expected failure confirms the documented deployment gap.
  - **GOAL**: Surface the counterexample in which source integration and profile checks pass while the selected runtime is stale, points outside the manifest `CodePath`, or lacks the live Ask Kiro integration marker.
  - **Scoped PBT Approach**: Generate package fixtures with the canonical `.sdPlugin` directory, a manifest `CodePath`, a valid 15-position DeviceType 0 profile, and one mutation at a time: alternate `dist/plugin.js`, missing CodePath target, target outside the plugin directory, non-file target, stale bundle without the Ask Kiro marker, or mismatched plugin/profile identity.
  - Assert the package verifier rejects every fixture that does not identify the canonical deployable `bin/plugin.js`, even when the profile alone remains valid.
  - Include the physical-chain condition from `isBugCondition(input)`: classic 15-key deck, PhantomDeck profile, home page, Ask Kiro at `(row 1, column 4)`, selectable text, and at least one missing verified-bundle or exactly-once boundary result.
  - Run on the unfixed code and document the concrete counterexample, including whether the current checks accept the stale artifact or the verifier is absent.
  - **EXPECTED OUTCOME**: The exploration test FAILS on the unfixed code. Do not weaken the test to make the unfixed implementation pass.
  - _Requirements: 1.2, 1.3, 1.4_

- [x] 2. Write preservation property tests before the fix
  - **Property 2: Preservation** - Existing Basket, router, profile, and one-action-per-press behavior remains unchanged
  - **IMPORTANT**: Follow observation-first methodology. Run the current source path on non-buggy inputs and record the existing outcomes before adding diagnostics or packaging checks.
  - **Scoped PBT Approach**: Generate valid and invalid grid coordinates, available and unavailable keys, home and working-screen states, and Basket outcomes (`added`, `empty`, `not-foreground`, `flushed`, `busy`, and failure). Use injected Store, ActionRunner, Basket, Automation, Logger, and DeckPort fakes.
  - Observe and encode that an accepted Ask Kiro press produces one `DeckStore.press`, one `RUN` effect, at most one ActionRunner call, one Basket operation, existing notification wording, existing feedback mapping, clipboard restoration, and no automatic prompt submission.
  - Observe and encode that invalid coordinates, missing coordinates, unavailable keys, non-live working-screen keys, and effect-free presses produce no ActionRunner or Basket call.
  - Observe and encode profile/Layout invariants: one `com.phantomdeck.deck.slot` action at all 15 DeviceType 0 positions and Ask Kiro at `(1,4)`.
  - Assert diagnostics are excluded from the logical outcome comparison and may contain only safe metadata, never selected text, prompt text, clipboard data, secrets, or raw arbitrary flow errors.
  - Run on the unfixed code and record that these preservation tests pass before implementation.
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 3. Implement the canonical deployment boundary and safe runtime diagnostics
  - **Dependencies**: Tasks 1 and 2 must be complete. Preserve the existing Basket/router behavior covered by Property 2.
  - _Bug_Condition: `isBugCondition(input)` from `design.md`, where a physical Ask Kiro attempt uses the classic deck and active PhantomDeck home page but the running bundle is unverified or any physical-chain boundary count is not exactly one._
  - _Expected_Behavior: `expectedBehavior(result)` from `design.md`, including a verified canonical CodePath bundle, one resolved `ask-kiro` action, one Basket invocation, one existing success notification, and one success key feedback._
  - _Preservation: Preserve the Layout, profile, Basket transaction, feedback wording, notification wording, clipboard restoration, ignored-input behavior, and exactly-once dispatch semantics from `bugfix.md`.
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

  - [x] 3.1 Make the manifest CodePath the only deployable bundle
    - Treat `packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin` as the canonical deployable directory and resolve `manifest.json` `CodePath` relative to that directory.
    - Verify that the resolved CodePath is `bin/plugin.js` or an equivalent in-root canonical target, exists, is a regular file, and cannot escape the plugin directory.
    - Mark `packages/streamdeck-plugin/dist/plugin.js` as non-deployable; do not copy it into an installed plugin or use it as the runtime entrypoint.
    - Keep manifest, profile archive, canonical bundle, generated assets, icons, and JXA scripts together as one deployment unit.
    - Acceptance tests: missing, outside-root, directory, stale-alternate, and valid canonical CodePath fixtures produce the specified pass/fail results; the verifier reports the resolved CodePath and never selects `dist/plugin.js`.

  - [x] 3.2 Add package and profile alignment checks
    - Extend the existing layout/profile package validation rather than creating an independent profile parser.
    - Continue checking profile name `PhantomDeck`, DeviceType 0, required plugin UUID `com.phantomdeck.deck`, one `com.phantomdeck.deck.slot` action at all 15 positions, and Ask Kiro at `(1,4)` through the shared Layout.
    - Require the canonical CodePath bundle to contain the named live Ask Kiro integration marker, such as `askKiroIntegrationRevision`, and reject the stale pre-wiring bundle.
    - Compute the SHA-256 digest of the final CodePath bundle and print a concise verification record containing the digest, manifest/plugin UUID, profile name, CodePath, and integration revision.
    - Acceptance tests: valid package fixtures pass; mutations to CodePath, bundle marker, UUID, profile action UUID, device type, position count, or Layout alignment fail with the offending field; a valid profile paired with a stale bundle fails the combined check.

  - [x] 3.3 Add safe startup identity and physical-chain boundary diagnostics
    - At plugin startup, log one Stream Deck logger info record with the executing bundle SHA-256, integration revision, plugin UUID, profile name, and exactly-one `ask-kiro` catalogue fact.
    - At the valid `SlotAction` key-down boundary, log only grid coordinates and the resolved action id. Add the minimum safe markers for the existing store effect, ActionRunner lookup/invocation, Basket outcome kind, notification attempt count, and feedback kind.
    - Use no prompt text, selected text, clipboard contents, secrets, session paths, or arbitrary raw exception text. Do not write a diagnostic file to `/tmp`.
    - Instrument existing calls without adding retries, replay, a second event listener, a second store dispatch, or a second ActionRunner call.
    - Acceptance tests: startup metadata contains the expected digest and wiring facts; diagnostics redact generated sensitive values; one valid press emits one marker at each boundary; invalid or effect-free presses emit no runner or Basket marker; failure mapping remains safe.

  - [x] 3.4 Add automated regression coverage for the fixed path
    - Preserve and extend `packages/streamdeck-plugin/test/ask-kiro-integration.test.ts` rather than replacing the existing source integration test.
    - Cover exactly one Basket registration, one valid `(1,4)` key-down, one store press, one `RUN` effect, one ActionRunner invocation, one Basket invocation, one existing `Added to basket (1)` notification, one success feedback, and clipboard restoration through injected fakes.
    - Add property-based coverage for valid/invalid coordinates and effect-free inputs, Basket outcome preservation, safe diagnostic metadata, and aligned/mutated package fixtures.
    - Acceptance tests: `npm test -- --run packages/streamdeck-plugin/test/ask-kiro-integration.test.ts`, the focused package-check tests, the full `npm test`, and `npm run typecheck` pass.

  - [x] 3.5 Verify the bug-condition exploration test now passes
    - **Property 1: Expected Behavior** - The verified canonical artifact completes the Ask Kiro chain
    - Re-run the same exploration test from task 1. Do not write a replacement test.
    - Confirm the canonical package passes, stale or mismatched fixtures fail, and the fixed source path reports one complete logical chain.
    - **EXPECTED OUTCOME**: The test PASSES, proving the documented bundle/deployment condition is rejected and the repaired path identifies the live Ask Kiro wiring.
    - _Requirements: 2.1, 2.2, 2.3_

  - [x] 3.6 Verify preservation tests still pass
    - **Property 2: Preservation** - Existing behavior remains unchanged after instrumentation and packaging checks
    - Re-run the same preservation tests from task 2. Do not write replacement tests.
    - Confirm Basket outcomes, queue order, clipboard restoration, notification wording, feedback mapping, router state, profile/Layout alignment, and ignored-input behavior are unchanged.
    - **EXPECTED OUTCOME**: All preservation tests PASS with no duplicate dispatch or retry.
    - _Requirements: 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 4. Verify an exact canonical deployment with an automated smoke test
  - **Dependencies**: Task 3 must pass, including both Property 1 and Property 2.
  - Build the plugin from the repository root, run the package/profile verifier, and copy only the checked canonical `.sdPlugin` directory to a temporary deployment location.
  - Start the plugin boundary with mocked Stream Deck and Automation ports. Assert the startup marker digest equals the digest emitted by the package verifier and that the canonical bundle contains the live integration marker.
  - Assert a temporary deployment containing the stale alternate bundle, a changed CodePath, or a changed profile is rejected before the plugin is exercised.
  - Assert the smoke path invokes the existing simulated physical integration once and observes one key-down, one `ask-kiro` effect, one ActionRunner/Basket invocation, one native-notification attempt, and one success-feedback result.
  - Acceptance tests: `npm run build`, the package/profile check, focused integration tests, `npm test`, and `npm run typecheck` pass; the smoke test proves the installed test copy and verified build have the same identity.
  - _Requirements: 1.3, 2.1, 2.2, 2.3, 2.5, 3.1, 3.3_

- [x] 5. Perform the required manual hardware verification
  - **Dependencies**: Task 4 must pass. Install exactly the checked canonical `.sdPlugin` directory, restart the Stream Deck plugin so no stale process remains, and use the classic 15-key DeviceType 0 deck with the PhantomDeck profile active.
  - Compare the runtime startup marker's bundle SHA-256 and integration revision with the package verifier output. Treat any mismatch as a failed deployment even if the profile renders Ask Kiro.
  - Prepare selectable text and press Ask Kiro at home-page `(row 1, column 4)` exactly once. Confirm the log has one safe key-down marker, one resolved `ask-kiro` effect, one ActionRunner/Basket invocation, one `Added to basket (1)` notification, and one success feedback. Confirm no `No flow wired yet for action ask-kiro` appears after the verified startup marker.
  - Repeat the existing empty-selection, queued-item while Kiro is not frontmost, and queued-item flush scenarios only after the add path succeeds. Confirm `Nothing selected`, `Switch to Kiro first`, and the existing flush behavior, feedback, paste, and clipboard restoration.
  - Record the expected and observed bundle digests, integration revision, boundary results, and pass/fail outcome in a bugfix completion record. Do not record prompt text, selected text, clipboard contents, secrets, personal data, or screenshots.
  - **Manual acceptance test**: owner confirms every item above on the physical deck and records the result. A missing marker, duplicate marker, stale digest, wrong notification, missing feedback, or stale-flow message fails this task and blocks completion.
  - _Requirements: 1.1, 2.1, 2.4, 2.5, 2.6_

- [x] 6. Checkpoint - confirm the bugfix is complete
  - Confirm the bug-condition exploration test passes after the fix and the preservation property tests pass.
  - Confirm the canonical manifest CodePath, profile, bundle marker, bundle digest, package smoke test, and manual hardware record all agree.
  - Confirm no implementation change rewrote the Basket, router, Layout, profile semantics, or one-action-per-press behavior.
  - Run the full relevant validation suite one final time: `npm test`, `npm run typecheck`, `npm run build`, and the package/profile smoke check.
  - Commit only the reviewed bugfix and completion artifact after all automated tests pass and the owner confirms the hardware result.
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
