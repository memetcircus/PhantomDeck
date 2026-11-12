# S6: File-reference media count

Date: 2026-11-12  
Spec task: phantomdeck-core 21.1 (manual)  
Device: classic 15-key Elgato Stream Deck MK.2  
Kiro IDE: 1.4.86 (workspace session store)

## Test

1. Pressed the physical **Screenshot** key on the Stream Deck.
2. Completed a small, non-sensitive screen-region capture.
3. Confirmed that the capture appeared as an attachment in the active Kiro chat.
4. Located the active project session under `~/.kiro/sessions/*/sess_*/messages.jsonl`.
5. Inspected only redacted record metadata. Prompt text, attachment contents, paths from message payloads and secrets were not displayed or copied into this document.
6. Compared the `images` arrays on user records and the cumulative number of image items in the active session log.

## Observations

- The Screenshot flow produced a visible file-reference attachment in Kiro chat.
- The active session log contained no image items in the `images` array after the attachment was added.
- The cumulative image-item count observed in that session remained `0`.

## Result

**File-reference attachments are not counted as images by the session health parser's media signal.** The attachment is visible to Kiro, but it does not contribute to the `images`-based media count used by the health and mood logic.

## Consequence

The media-based worried/onfire thresholds cannot reflect Screenshot or other file-reference attachments. A user can attach many screenshots while the deck continues to report the pre-attachment media count, so the media component of the ghost mood under-reports media activity. Context usage remains independently available.

## Owner decision required

Please choose how to proceed before changing the health model or mood thresholds:

- Keep the current behavior and document that file-reference attachments are intentionally excluded from media mood.
- Add a separate, verified attachment-count signal if Kiro exposes one that can be read without relying on prompt text or attachment contents.
- Change the mood design to use only signals that are currently observable, such as context usage, and revise the affected requirement/design in an approved spec phase.

No implementation change was made by this spike.
