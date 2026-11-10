# Bugfix Requirements Document

## Introduction

PhantomDeck's physical Ask Kiro key does not complete its user-visible flow after the live plugin integration was wired. The affected control is the home-page key at row 1, column 4 on the classic 15-key Stream Deck MK.2. The owner selected text and pressed the key, but observed no basket confirmation, native notification, or key feedback.

The repository evidence separates the problem into stages. The shipped manifest and profile archive assign the generic `com.phantomdeck.deck.slot` action to all 15 positions, and automated integration tests prove that a simulated `(1, 4)` key event can produce one `ask-kiro` effect and one Basket invocation. The archived physical-plugin log records real Ask Kiro presses followed by `No flow wired yet for action ask-kiro`, which proves that at least one deployed runtime received the physical press but did not contain the live flow catalogue. No evidence yet proves that the currently deployed physical plugin is the rebuilt runtime represented by the source and passing tests.

For this document, the bug condition is a physical Ask Kiro press while the PhantomDeck profile is active, the plugin is running, the home page is visible, and selectable text is present, where the complete observable chain does not occur: the key event is not confirmed at the registered action, one `ask-kiro` flow is not executed, the selection is not added to the Basket, or the owner receives neither the expected native notification nor key feedback. The condition deliberately does not assume whether the cause is stale profile/plugin deployment, action dispatch, flow lookup, or notification delivery.

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN the PhantomDeck profile is active on the classic 15-key deck and the owner presses Ask Kiro at `(row 1, column 4)` with selectable text present THEN the owner can observe no basket change, no native notification, and no Stream Deck success feedback.

1.2 WHEN the physical key press reaches a deployed runtime that has the pre-wiring action catalogue THEN the runtime records `No flow wired yet for action ask-kiro` instead of invoking the Basket, even though the profile can display the Ask Kiro key.

1.3 WHEN the owner relies only on the passing profile, unit, integration, typecheck, and build checks THEN those checks do not establish that the physical profile is connected to the rebuilt plugin bundle or that the physical key-down event reached the live `SlotAction` instance.

1.4 WHEN the first add press produces no visible result THEN the current evidence cannot distinguish a profile or action-registration failure from a missing store effect, a missing flow lookup, a Basket failure, missing key feedback, or missing native notification delivery.

### Expected Behavior (Correct)

2.1 WHEN the active PhantomDeck profile displays Ask Kiro at `(row 1, column 4)` and the owner presses that physical key THEN the running plugin SHALL deliver exactly one key-down event for `(row 1, column 4)` to the registered slot action, and the event SHALL resolve to the home-page `ask-kiro` action.

2.2 WHEN the registered slot action receives that valid Ask Kiro event while the home page is active THEN the DeckStore SHALL return exactly one `RUN` effect for `ask-kiro`, and the effect observer SHALL not dispatch a second press or retry the effect.

2.3 WHEN the ActionRunner receives that `ask-kiro` effect THEN it SHALL resolve the live Basket registered by the running plugin and invoke that Basket exactly once for the physical press.

2.4 WHEN the Basket receives a press with non-empty selected text THEN it SHALL add the trimmed selection to the in-memory Basket, preserve the user's clipboard after the clipboard transaction, return successful key feedback, and request exactly one native notification with the message `Added to basket (1)` for the first item.

2.5 WHEN the physical press completes successfully THEN the owner SHALL be able to observe both the Stream Deck success feedback and the native Ask Kiro notification, so the result does not depend on either channel alone.

2.6 WHEN a later physical Ask Kiro press has no selection and the Basket is empty, has queued items while Kiro is not frontmost, or has queued items while Kiro is frontmost THEN the running flow SHALL continue to produce the existing `Nothing selected`, `Switch to Kiro first`, or flush behavior respectively, including the existing feedback, notification, paste, and clipboard-restoration semantics.

### Unchanged Behavior (Regression Prevention)

3.1 WHEN the shipped profile and manifest are inspected THEN the system SHALL CONTINUE TO use one `com.phantomdeck.deck.slot` action on all 15 positions of the DeviceType 0 classic deck, with Ask Kiro at `(row 1, column 4)`.

3.2 WHEN the logical home-page Ask Kiro position is pressed through the existing store and router path THEN the system SHALL CONTINUE TO produce only the `ask-kiro` action effect and SHALL NOT change the working-screen, drawer, or hook-driven state.

3.3 WHEN a physical or simulated Ask Kiro press is accepted THEN the system SHALL CONTINUE TO invoke one Basket flow per press, without duplicate runner calls, duplicate Basket mutations, or automatic retries.

3.4 WHEN the Basket produces `added`, `empty`, `not-foreground`, `flushed`, or `busy` outcomes THEN the system SHALL CONTINUE TO use the existing feedback mapping and exact notification wording, without exposing selected text or clipboard contents in logs or notifications.

3.5 WHEN a Basket press succeeds or fails during clipboard handling THEN the system SHALL CONTINUE TO restore the user's complete clipboard snapshot, retain queued items when a flush fails, and avoid sending the prompt automatically during the Ask Kiro flow.

3.6 WHEN a key-down event has invalid coordinates, no coordinates, an unavailable key, a non-live key on the working screen, or an effect-free press THEN the system SHALL CONTINUE TO avoid invoking the ActionRunner and Basket.
