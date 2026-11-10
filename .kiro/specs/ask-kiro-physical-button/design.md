# Ask Kiro Physical Button Bugfix Design

## Overview

The source implementation now contains the intended Ask Kiro path: `plugin.ts` creates one `ask-kiro` Basket catalogue, passes its `ActionRunner` to the registered `SlotAction`, and the integration tests prove one simulated key-down produces one Basket invocation, notification, and key feedback. The physical evidence still shows a deployed runtime logging `No flow wired yet for action ask-kiro`.

The defect is therefore treated as a deployable-artifact and runtime-observability bug, not as a reason to redesign the Basket or router. The smallest fix is to make the plugin directory named by `manifest.json`'s `CodePath` the only deployable bundle, verify that the profile and that bundle agree before deployment, and add safe runtime markers at the plugin startup and physical key path. The verification must compare the installed runtime marker with the freshly built bundle and then exercise the physical Ask Kiro key once.

The existing one-action-per-press path remains unchanged: `SlotAction.onKeyDown` calls `DeckStore.press` once, obtains at most one `RUN` effect, and calls `ActionRunner.run` once. Instrumentation reports those boundaries but does not retry, replay, or alter an effect.

## Glossary

- **Bug_Condition (C)**: A physical Ask Kiro press under the conditions in the bugfix requirements for which any part of the observable key-to-Basket chain is missing.
- **Property (P)**: The required result for a buggy physical input: the deployed runtime is the rebuilt runtime, one valid key event resolves to `ask-kiro`, one Basket invocation occurs, and the owner sees the existing notification and key feedback.
- **Preservation**: Behavior required for inputs outside the bug condition, especially the existing profile layout, one-action-per-press semantics, Basket clipboard guarantees, feedback wording, and ignored invalid or unavailable presses.
- **Canonical plugin artifact**: `packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin`, including its manifest, profile archive, `bin/plugin.js`, and runtime assets. Its manifest currently declares `CodePath: bin/plugin.js`.
- **Installed runtime**: The copy of the canonical plugin artifact loaded by Stream Deck. A source tree, an ignored build directory, or a stale alternate bundle is not an installed runtime.
- **Bundle identity**: A SHA-256 digest of the final `bin/plugin.js`, recorded by the build verification and reported by the running plugin. It proves which JavaScript file executed, rather than merely proving that the source tests passed.
- **Runtime marker**: A safe log record containing the bundle identity and non-sensitive wiring facts. It contains no prompt text, selected text, clipboard data, file paths, or secrets.
- **Physical chain**: Stream Deck key-down -> `SlotAction` -> `DeckStore.press` -> one `RUN` effect -> one `ActionRunner.run("ask-kiro")` -> one Basket press -> existing notification and key feedback.
- **Profile alignment**: The committed profile archive has one slot action at all 15 positions, uses DeviceType 0, requires `com.phantomdeck.deck`, and places the logical Ask Kiro key at `(row 1, column 4)` through the shared Layout.

## Bug Details

### Bug Condition

The bug manifests when the classic 15-key deck has the PhantomDeck profile active, the home page is visible, selectable text is present, and the owner presses Ask Kiro at `(row 1, column 4)`, but the running physical plugin does not complete the existing Ask Kiro flow. The failure may occur because the installed bundle is stale, because the profile and bundle are not the same deployment, or because the physical event does not reach the live action path. The condition must not assume one of those causes before observing the runtime markers.

**Formal Specification:**

```text
FUNCTION isBugCondition(input)
  INPUT: input of type PhysicalAskKiroAttempt
  OUTPUT: boolean

  RETURN input.device == classic15KeyDeck
         AND input.profile == "PhantomDeck"
         AND input.position == (row 1, column 4)
         AND input.homePageVisible == true
         AND input.selectableTextPresent == true
         AND (
           input.runningBundleIsVerified == false
           OR input.slotKeyDownCount != 1
           OR input.resolvedAction != "ask-kiro"
           OR input.deckStoreRunEffectCount != 1
           OR input.actionRunnerInvocationCount != 1
           OR input.basketInvocationCount != 1
           OR input.nativeNotificationCount != 1
           OR input.successFeedbackCount != 1
         )
END FUNCTION
```

The archived log is a concrete counterexample: physical presses were received by a deployed plugin, but the runtime reported `No flow wired yet for action ask-kiro`. The current source integration test is not evidence that the installed runtime is the same bundle. The repository also contains two different generated JavaScript locations: the manifest-targeted `com.phantomdeck.deck.sdPlugin/bin/plugin.js` includes the live catalogue, while `packages/streamdeck-plugin/dist/plugin.js` does not. The latter must not be treated as a deployable artifact.

### Examples

- **Stale runtime bundle:** The owner presses Ask Kiro with selected text. The installed runtime logs `No flow wired yet for action ask-kiro`; no Basket mutation, notification, or `showOk` occurs. The fixed deployment logs the verified bundle marker and invokes the current Basket once.
- **Correct source, wrong artifact:** `npm test`, typecheck, and a source build pass, but the operator installs an old `dist/plugin.js` or an old copy of the `.sdPlugin` folder. The profile still displays the Ask Kiro art because the profile only identifies the generic slot action. The bundle/profile verification and startup digest expose this mismatch before the physical test.
- **Physical dispatch failure:** The installed runtime logs startup wiring but one physical press produces no `SlotAction` key-down marker. The physical verification identifies the boundary as Stream Deck/profile/action delivery rather than blaming the Basket.
- **Successful add:** With selected text and an empty Basket, one press logs only safe action and count metadata, shows `Added to basket (1)`, and presents one success feedback animation. The selected text and clipboard contents never appear in logs.
- **Preservation edge case:** A second press while the first Basket transaction is still in progress remains the existing busy outcome. It is not retried or coalesced into a second successful Basket mutation.

## Expected Behavior

### Correct behavior for the bug condition

The repaired deployment and runtime SHALL satisfy this sequence for one physical Ask Kiro press:

1. The installed plugin is the canonical `.sdPlugin` artifact and its running `bin/plugin.js` digest matches the freshly verified build.
2. The PhantomDeck profile contains the single slot action at the physical key position and is aligned with DeviceType 0 and the shared Layout.
3. The running plugin has exactly one `ask-kiro` entry in the ActionRunner catalogue.
4. One physical key-down at `(row 1, column 4)` reaches the registered `SlotAction` and resolves to the home-page `ask-kiro` action.
5. `DeckStore.press` returns one `RUN` effect and the plugin delivers it to exactly one `ActionRunner.run` invocation.
6. The ActionRunner invokes the same live Basket exactly once.
7. With non-empty selected text, the existing Basket adds one trimmed item, restores the clipboard through its existing transaction, requests one `Added to basket (1)` notification, and returns `ok` so the key receives one `showOk` feedback.
8. The runtime diagnostic records only action ids, coordinates, counts, lengths, feedback kinds, and the bundle digest. It never records prompt text, selected text, clipboard contents, or arbitrary flow error text.

The runtime marker and physical test are diagnostic aids only. They do not replace the existing user-visible notification and key feedback, and they do not claim success if either channel is absent.

### Preservation Requirements

**Unchanged Behaviors:**

- The manifest and profile continue to use one `com.phantomdeck.deck.slot` action on all 15 DeviceType 0 positions, with Ask Kiro at `(row 1, column 4)`.
- The existing Layout, router, home-page state, drawer state, working screen, and hook-driven state remain unchanged by an accepted Ask Kiro press.
- One accepted key-down produces at most one `DeckStore.press`, one `RUN` effect, one `ActionRunner` invocation, and one Basket operation. The fix adds no retry and no second dispatch path.
- Existing Basket outcomes retain their feedback and notification wording: `Added to basket (n)`, `Nothing selected`, `Switch to Kiro first`, and the existing flush result.
- Clipboard snapshots are restored exactly as before. A failed flush retains queued items, and Ask Kiro never submits the prompt automatically.
- Invalid coordinates, missing coordinates, unavailable keys, non-live working-screen keys, and effect-free presses invoke neither ActionRunner nor Basket.
- Logging remains through the Stream Deck logger. Diagnostics may report action ids, positions, counts, lengths, result kinds, and bundle identity, but never selected text, prompt text, clipboard data, secrets, or arbitrary exception text.

**Scope:**

Inputs outside a physical Ask Kiro press under the stated bug condition must be unaffected. This includes all other keys, all simulated or logical router events, all non-Ask Kiro Basket outcomes, duplicate or out-of-order hook events, and all clipboard and automation behavior that does not belong to this one physical chain.

## Hypothesized Root Cause

1. **Deployable artifact drift:** The manifest declares `bin/plugin.js`, and that canonical bundle currently contains `createAskKiroComposition` and the `ask-kiro` Map. A separate `packages/streamdeck-plugin/dist/plugin.js` exists and currently lacks that wiring. There is no repository-level deployment contract that prevents an operator from installing the stale alternate output or an older copy of the `.sdPlugin` directory.

2. **Profile/bundle identity is not checked together:** The existing `check-layout` guard validates the profile archive against the Layout and manifest, but it does not verify that the manifest CodePath exists, contains the current runtime wiring, or is the bundle that was installed. A valid generic slot profile can therefore display Ask Kiro while a stale runtime handles its press.

3. **Physical runtime has insufficient boundary evidence:** Existing source tests prove the simulated chain, and existing logs prove some physical presses reached a runtime, but the logs do not provide a safe startup identity or a complete correlation across SlotAction, store effect, ActionRunner lookup, Basket outcome, and feedback. The old `No flow wired yet` message identifies a missing flow in that runtime but does not identify which bundle was loaded.

4. **The generic slot profile is intentionally indirect:** The profile cannot encode the Ask Kiro flow. It only places `com.phantomdeck.deck.slot` at each position, so the running plugin must be the component that resolves `(row 1, column 4)` through the Layout. Changing the profile action UUID would be a larger and riskier fix that would violate the existing profile contract.

## Correctness Properties

Property 1: Bug Condition - Verified physical Ask Kiro completes the live chain

_For any_ physical input where `isBugCondition(input)` returns true and the input has the required classic deck, active PhantomDeck profile, home page, position `(row 1, column 4)`, and non-empty selected text, the fixed deployment SHALL run the verified `bin/plugin.js`, resolve the press to `ask-kiro`, invoke the registered Basket exactly once, preserve the clipboard transaction, and produce exactly one existing success notification and one success key feedback.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5**

Property 2: Preservation - Existing behavior outside the physical bug condition

_For any_ input where `isBugCondition(input)` returns false, the fixed plugin SHALL produce the same logical result as the original source path, preserving the existing profile and Layout, one-action-per-press dispatch, Basket outcome semantics, clipboard restoration, notification wording, feedback mapping, and ignored-input behavior.

**Validates: Requirements 2.6, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6**

## Fix Implementation

### Changes Required

The implementation should remain limited to the plugin packaging boundary and safe observability. It must not rewrite `BasketFlow`, `DeckStore`, the router, or the profile layout.

1. **Make the manifest CodePath canonical.**
   - Treat `packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin` as the only deployable plugin directory.
   - Make the build and release instructions use its `bin/plugin.js`, because that is the file named by `manifest.json`.
   - Remove the alternate `packages/streamdeck-plugin/dist/plugin.js` from any deployment path. If the alternate output is retained for local tooling, mark it non-deployable and do not copy it into an installed plugin.
   - Keep the complete `.sdPlugin` directory together when installing so that the manifest, profile archive, bundle, icons, generated assets, and JXA scripts come from one build.

2. **Extend the existing package validation with bundle/profile alignment.**
   - Extend `check-layout` or a directly related package-check function rather than creating a second independent profile parser.
   - Read `manifest.CodePath`, resolve it relative to the canonical plugin directory, and fail if the target is missing, outside the plugin directory, or not a regular file.
   - Continue checking the existing profile invariants: profile name `PhantomDeck`, DeviceType 0, required plugin UUID, one slot UUID at all 15 positions, and Layout position alignment.
   - Add a build marker that is present only in the live plugin entrypoint, such as a named `askKiroIntegrationRevision` constant and a safe startup marker. The package check must fail if the canonical CodePath does not contain the live integration marker. This catches the stale `dist/plugin.js` class of failure without asserting on minifier-specific implementation details.
   - Compute and print the SHA-256 of the final CodePath bundle as the expected deployment identity. The check must also record the manifest UUID, profile name, CodePath, and integration revision in its concise output.

3. **Add safe runtime identity and boundary instrumentation.**
   - At plugin startup, after the runtime has its canonical plugin directory, compute the SHA-256 of the executing `bin/plugin.js` and log one info record containing the digest, integration revision, manifest/plugin UUID, profile name, and the fact that the `ask-kiro` catalogue has exactly one entry. The log must not contain prompt, selected text, clipboard data, session paths, or secrets.
   - At the physical `SlotAction` boundary, log a debug record for a valid key-down with the grid position and resolved action id. Log no text payload.
   - Retain the existing safe effect log and add only the minimum missing boundary markers needed to distinguish lookup and invocation: action id, catalogue hit/miss, Basket outcome kind, feedback kind, and notification attempt count. The Basket's existing count/length logs remain acceptable; no Basket text is added.
   - Do not add a retry, queue replay, second event listener, or second ActionRunner call. Instrument the existing calls at their boundaries and keep the current asynchronous feedback handling.
   - Keep diagnostics behind the Stream Deck logger. Do not write a diagnostic file to `/tmp` or log raw exception messages that may contain user data.

4. **Define the deployment and physical verification contract.**
   - Build the plugin from the repository root with the package build, then run the profile/bundle check. The check must pass before installation.
   - Deploy the exact checked canonical `.sdPlugin` directory or an archive made from it. Do not install `dist/plugin.js` or copy only the profile.
   - Restart the Stream Deck plugin so the old process cannot remain resident. In the resulting Stream Deck log, find the startup marker and compare its bundle SHA-256 and integration revision with the output from the checked build. A mismatch is a failed deployment, even if the profile renders Ask Kiro.
   - With the PhantomDeck profile active and selectable text prepared, press Ask Kiro once. Confirm exactly one safe key-down marker at `(1,4)`, one `ask-kiro` effect, one ActionRunner/Basket invocation, one `Added to basket (1)` notification, and one success feedback. Confirm that no `No flow wired yet for action ask-kiro` line appears after the verified startup marker.
   - Repeat the existing empty-selection and queued-item scenarios only after the add path passes. Confirm their existing notification and feedback outcomes, without recording their text or clipboard contents in logs.
   - Record the physical verification result in the bugfix completion record, including the expected and observed bundle digests, but do not commit personal data or screenshots.

5. **Keep the source integration tests as the logical regression gate.**
   - Preserve the existing `ask-kiro-integration.test.ts` tests and add focused tests for the new bundle-check and safe diagnostic behavior.
   - Keep the existing profile comparison tests as the source of truth for position/action alignment. The new deployment check supplements them; it does not replace them.

## Testing Strategy

### Validation Approach

Validation has three layers. First, an exploratory check demonstrates that a stale bundle can pass source/profile checks while lacking the live catalogue. Second, automated fix and preservation tests cover the source path and canonical artifact. Third, a physical verification proves that Stream Deck loaded the checked bundle and that one real button press traversed the live chain.

The tests must not send real keystrokes, access the user's real clipboard, or invoke macOS automation. Physical verification is the only manual step and uses prepared selectable text and the existing user-visible notification and key feedback.

### Exploratory Bug Condition Checking

**Goal**: Reproduce the deployment failure on the unfixed artifact and distinguish it from a source wiring failure.

**Test Plan**:

1. Run the existing source integration test and confirm it passes, establishing that the logical wiring is present in source.
2. Run the existing profile check and confirm the generic slot profile is valid, establishing that the profile alone does not prove flow wiring.
3. Inspect the manifest CodePath and compare the two generated bundle locations. The current evidence is expected to show the CodePath bundle contains the live `ask-kiro` catalogue while the alternate `dist/plugin.js` does not.
4. If a stale runtime is available, install only that known stale artifact in a controlled test and press the physical key once. Capture only the safe diagnostic markers and the existing `No flow wired yet for action ask-kiro` diagnostic.

**Test Cases**:

1. **Source wiring test**: Simulate one valid `(1,4)` key-down against the current source composition; it passes on the source and does not prove deployment.
2. **Stale alternate bundle test**: Check the old alternate bundle with the new package validator; it must fail because it is not the manifest CodePath or lacks the integration marker.
3. **Profile-only false-positive test**: Validate the profile while substituting a stale CodePath bundle; the enhanced package check must fail even though the profile archive itself is valid.
4. **Physical boundary test**: Press Ask Kiro once on the unfixed deployed runtime and classify the first missing marker, rather than inferring a Basket failure from the absence of a popup.

**Expected Counterexamples**:

- The stale runtime emits `No flow wired yet for action ask-kiro`.
- A source/integration test passes while the artifact selected for deployment fails the bundle marker or CodePath check.
- A profile can display the Ask Kiro key while the running runtime does not contain the `ask-kiro` catalogue.

### Fix Checking

**Goal**: Verify that every input satisfying the physical bug condition completes through the verified canonical artifact.

**Pseudocode:**

```text
FOR ALL input WHERE isBugCondition(input) DO
  artifact := buildCanonicalPlugin()
  ASSERT packageCheck(artifact) == pass
  installed := installExactCanonicalPlugin(artifact)
  restartStreamDeckPlugin(installed)
  ASSERT startupMarker.bundleSha256 == packageCheck(artifact).bundleSha256
  result := pressAskKiroOnce(input)
  ASSERT exactlyOne(result.slotKeyDown)
  ASSERT exactlyOne(result.askKiroEffect)
  ASSERT exactlyOne(result.actionRunnerInvocation)
  ASSERT exactlyOne(result.basketInvocation)
  ASSERT expectedBehavior(result)
END FOR
```

The automated portion substitutes mock automation and fake logger/deck handles. The manual portion performs the same assertions using the Stream Deck log, one visible notification, and one visible success feedback.

### Preservation Checking

**Goal**: Verify that all non-buggy inputs retain the original behavior and that instrumentation has not created duplicate work.

**Pseudocode:**

```text
FOR ALL input WHERE NOT isBugCondition(input) DO
  originalResult := runOriginalLogicalPath(input)
  fixedResult := runFixedLogicalPath(input)
  ASSERT fixedResult.logicalOutcome == originalResult.logicalOutcome
  ASSERT fixedResult.dispatchCount == originalResult.dispatchCount
  ASSERT fixedResult.clipboardRestored == originalResult.clipboardRestored
  ASSERT fixedResult.notificationText == originalResult.notificationText
  ASSERT fixedResult.feedback == originalResult.feedback
END FOR
```

**Testing Approach**: Use unit and property-based tests with injected automation, clipboard, clock, logger, store, and deck ports. Compare observable logical outcomes and invocation counts, not object identity or diagnostic log formatting. The physical test is limited to the Ask Kiro path and must not be used to claim preservation of unpressed keys.

**Test Cases**:

1. **One-action-per-press preservation**: Generate accepted and rejected positions and assert that a valid accepted press has one store press and at most one runner call, while invalid or effect-free presses have neither runner nor Basket calls.
2. **Basket outcome preservation**: Exercise added, empty, not-foreground, flushed, busy, and failure outcomes with mocked automation. Assert exact existing feedback and notification wording, queue order, and one clipboard restore per press.
3. **Profile/layout preservation**: Parse the committed profile and compare every position with the Layout, including DeviceType 0 and Ask Kiro at `(1,4)`.
4. **Runtime marker hygiene**: Assert that safe diagnostics contain action ids and metadata but never selected text, prompt text, clipboard content, or raw flow error content.
5. **Artifact alignment preservation**: Mutate the CodePath, bundle marker, plugin UUID, profile action UUID, or device type in fixtures and assert that the package check rejects the mutation.

### Unit Tests

- Test the bundle verifier resolves only `manifest.CodePath`, rejects missing/out-of-root/non-file targets, and accepts the canonical `bin/plugin.js` when its integration marker is present.
- Test bundle digest calculation is deterministic and the startup marker reports the digest and wiring facts without user data.
- Test `SlotAction` still calls the store once for one valid key-down and does not call it for invalid coordinates or missing coordinates.
- Test the composition catalogue contains exactly one `ask-kiro` entry whose value is the live Basket.
- Test the ActionRunner/Basket boundary invokes the Basket once and maps `ok`, `alert`, and `ignored` exactly as before.
- Test the physical verification log classifier recognizes one complete chain and identifies a missing boundary without relying on prompt or clipboard text.

### Property-Based Tests

- Generate valid and invalid grid coordinates and event shapes. For each valid home Ask Kiro press, assert one store press and no duplicate runner/Basket dispatch; for invalid or effect-free inputs, assert zero runner and Basket calls.
- Generate Basket event sequences consisting of add, empty, not-foreground, flush, failure, and busy events. Assert the existing conservation, ordering, clipboard-restoration, notification, and feedback properties remain unchanged.
- Generate safe diagnostic metadata containing arbitrary action ids, counts, lengths, and feedback kinds, and assert the rendered diagnostic contains no selected text, prompt text, or clipboard value.
- Generate package fixtures with stale or mismatched CodePath, profile, UUID, device type, and integration marker values. Assert only a fully aligned canonical package passes.

### Integration Tests

- Build the plugin and verify that the manifest CodePath points to the bundle containing the live Ask Kiro marker, that the bundle digest is reported, and that the profile comparison still passes for all 15 positions.
- Run the existing simulated physical integration test through `SlotAction`, `DeckStore`, `ActionRunner`, and the Basket, asserting one invocation, one notification, and one key feedback.
- Run a deployment smoke test against a temporary copy of the canonical `.sdPlugin` directory. Start the plugin boundary with mocked Stream Deck and automation ports, assert the startup marker uses that copy's bundle digest, and reject a copy containing the stale alternate bundle.
- Perform the manual physical verification after installing the exact checked artifact: compare the startup digest with the build output, press Ask Kiro once, and confirm one safe key-path sequence plus one native notification and one success feedback.
- Repeat the physical flow with empty selection and queued items to confirm `Nothing selected`, `Switch to Kiro first`, and flush behavior remain intact after deployment.
