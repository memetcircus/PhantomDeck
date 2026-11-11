# Bugfix Requirements Document

## Introduction

When PhantomDeck is showing the working screen, the Stop key is live at the home-page Stop position and the ghost scene animation is expected to release the deck when Stop is pressed. The reported defect is that pressing Stop leaves the working-state animation running instead of stopping it.

The bug condition is `C(X) = X.workActive AND X.sceneAnimationRunning AND X.stopPressAccepted`, where `X` describes one accepted Stop press while the deck is displaying a working scene. The fix-checking property is: for every `X` satisfying `C(X)`, the fixed behavior SHALL stop the scene animation, prevent later scene-frame writes from changing the deck, and leave the deck in the idle/home view. The preservation property is: for every input not satisfying `C(X)`, the fixed behavior SHALL match the existing behavior, including the distinction between IDE Stop and CLI Stop.

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN the deck is displaying the working screen, the working-state scene animation is running, and the user presses the live Stop key THEN the working-state animation can continue issuing or displaying scene frames after the Stop press instead of stopping.

1.2 WHEN the user presses Stop while IDE work is active THEN the deck's work state may be released without the animation being stopped as part of the same Stop handling, leaving the visual deck inconsistent with its released state.

### Expected Behavior (Correct)

2.1 WHEN the deck is displaying the working screen, the working-state scene animation is running, and the user presses the live Stop key THEN the system SHALL stop the scene scheduler as part of handling that accepted press and SHALL prevent subsequent scene-frame writes from changing the deck.

2.2 WHEN the user presses Stop while IDE work is active THEN the system SHALL release the deck to the idle/home view and SHALL stop the working-state animation without sending a cancellation command or claiming that IDE work was cancelled.

2.3 WHEN the user presses Stop while CLI work is active THEN the system SHALL stop the working-state animation and SHALL preserve the CLI Stop behavior, including sending a real `session/cancel` when the active CLI integration provides that handler.

### Unchanged Behavior (Regression Prevention)

3.1 WHEN a prompt-submit hook starts work and the user has not pressed Stop THEN the system SHALL CONTINUE TO enter the working screen and animate the scene according to the existing hook-driven work-state behavior.

3.2 WHEN Kiro reports an agent-stop hook or the work timeout expires without a Stop press THEN the system SHALL CONTINUE TO release the deck to the idle/home view and stop the working-state animation.

3.3 WHEN the user presses a live key other than Stop while the working screen is active THEN the system SHALL CONTINUE TO accept only the behavior assigned to that live key, without changing the animation-stop rule for Stop.

3.4 WHEN the user presses Stop while IDE work is active THEN the system SHALL CONTINUE NOT to send Cmd+Escape, another keyboard cancellation shortcut, or any other unverified IDE cancellation command, and SHALL NOT claim that IDE work was cancelled.

3.5 WHEN the user presses Stop while CLI work is active and a CLI Stop handler is registered THEN the system SHALL CONTINUE TO invoke the real CLI cancellation behavior through `session/cancel`, without replacing it with an IDE-style release-only action.

3.6 WHEN the user presses Stop while the deck is already idle THEN the system SHALL CONTINUE to provide the existing idle Stop feedback and SHALL NOT start or cancel any work.
