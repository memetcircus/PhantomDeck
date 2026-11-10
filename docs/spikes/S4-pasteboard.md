# S4: Pasteboard snapshot and restore

## Status

The real-Mac check is **pending**. This document records the runnable harness and does not claim that image, Finder file-reference or rich-text restoration has passed.

## Harness

The development-only command uses the existing `MacAutomation.pasteboard` methods and `withClipboard`. It snapshots the complete pasteboard, writes a temporary plain-text test payload, waits for the owner, and restores the snapshot in the transaction's `finally` path. It never reads or prints clipboard contents and it is not registered as a Stream Deck action.

Run one case at a time from the repository root:

```sh
npm run pasteboard:spike -w packages/streamdeck-plugin -- --case image
npm run pasteboard:spike -w packages/streamdeck-plugin -- --case file
npm run pasteboard:spike -w packages/streamdeck-plugin -- --case rich-text
```

Omit `--case` to select a case interactively:

```sh
npm run pasteboard:spike -w packages/streamdeck-plugin
```

For each command:

1. Copy the requested content to the macOS clipboard. Use an image for `image`, a Finder file for `file`, and formatted text for `rich-text`.
2. Press Enter when prompted. The harness snapshots the clipboard and replaces it with a temporary test payload.
3. Press Enter again. The harness restores the original snapshot.
4. Paste the restored content into a suitable app and verify that the image, Finder file reference, or rich-text formatting is intact.

If the owner cancels or an operation fails after the snapshot, the harness still attempts restoration before returning. Do not paste or print clipboard contents into the terminal while running the check.

## Owner result

Not run yet. After the manual checks, record the result for each case here. If a case fails, record the case and open a follow-up task before marking S4 complete.
