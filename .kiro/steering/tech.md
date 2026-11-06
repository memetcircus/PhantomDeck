# PhantomDeck tech decisions

Decisions the owner has made. Items marked **Proposed** are not yet approved. Anything not listed here is open.

## Platform and device

- macOS only. Node.js and the Stream Deck SDK version are open decisions.
- Target device: classic 15-key Elgato Stream Deck MK.2, a 5x3 grid, DeviceType 0.
- All written output is in English. License is Apache-2.0.

## Screens

- Home page with drawers.
- While Kiro works, a working screen replaces any open page or drawer. Only the Sessions key and the Stop key stay live.
- When Kiro finishes, the deck returns to the home page.
- Animation is a full-deck scene, sliced per key.
- **Proposed:** drawers are in-app overlays, not Stream Deck profile pages.

## Stop

- Stop stays on the working screen and is one of the two live keys.
- In IDE work, Stop only releases the deck to idle. It must never claim to cancel. Kiro 1.3.0 has no working cancel shortcut.
- When a CLI task is running (the phantomdeck-cli spec), Stop sends a real `session/cancel`.
- The README must document this behavior honestly. The README has no Stop text yet, so add it when the README is next updated.

## Sessions

- Read-only listing for now.
- Session switching waits until the owner verifies Cmd+Opt+Arrow by hand in Kiro 1.3.0.

## Kiro integration

- IDE working and idle state comes from Kiro hooks only (`promptSubmit`, `agentStop`). Hook files are committed to the repo under `.kiro/hooks/`.
- The IDE gets no approve or deny keys.
- CLI integration uses `kiro-cli acp` over stdio, JSON-RPC. Approve, deny and cancel exist only on this path.
- **Open:** v2 or v3 engine for the CLI.
- Cmd+L is for file-oriented prompts only.
- Every paste flow saves and restores the user's clipboard.
- The IDE does not accept raw clipboard images. Paste a file reference instead.

## Security requirements

These become requirements in the spec. No implementation work has started.

- The hook server binds to `127.0.0.1` only.
- State-changing routes accept POST only. GET must never change state.
- Reject any request that carries an `Origin` header.
- No authentication token. Hook files are committed to the repo, so a token would be published with them.

## Testing

- Use fast-check property-based tests for pure logic: the router state machine and the animation scheduler.

## Specs

- Two specs: `phantomdeck-core` and `phantomdeck-cli`.
- Each spec runs requirements, then design, then tasks, with owner approval between phases.
- No spec has started.
