# Phase 1 Screenshot hardware check

Date: 2026-11-11  
Spec task: phantomdeck-core 18.3 (manual)  
Device: classic 15-key Elgato Stream Deck MK.2

## Test steps

1. Rebuilt the screenshot bundle.
2. Saved a known clipboard value.
3. Pressed the physical **Screenshot** button on the Stream Deck.
4. Selected a screen region in macOS and completed the capture.
5. Checked the Kiro chat, the Desktop, and the clipboard.
6. Saved another known clipboard value.
7. Pressed the physical **Screenshot** button again.
8. Pressed **Escape** to cancel region selection.
9. Checked the Kiro chat, the Desktop, and the clipboard again.

## Observations

- The completed capture contained the selected screen region.
- The captured image appeared as an attachment in Kiro chat.
- No screenshot remained on the Desktop after the completed capture.
- The original clipboard contents were restored after the completed capture.
- Pressing **Escape** produced no chat attachment.
- Pressing **Escape** preserved the original clipboard contents.

## Result

Passed. The rebuilt Screenshot flow works on the physical Stream Deck for both a completed region capture and an Escape cancellation. It attaches successful captures to Kiro chat, leaves no screenshot on the Desktop, and preserves the clipboard in both paths.
