# PhantomDeck product

PhantomDeck is a Halloween-themed Elgato Stream Deck plugin for macOS. It turns the Stream Deck into a haunted physical control panel for Kiro IDE and Kiro CLI.

Built for Kiroween 2026, category Costume Contest. Licensed under Apache-2.0.

## Target user and device

- A developer who uses Kiro IDE, Kiro CLI, or both, on a Mac.
- Classic 15-key Elgato Stream Deck MK.2 (5x3 grid, DeviceType 0). No other device is in scope.

## Screens

- Home page with drawers. A drawer is a group of related actions, for example snippets, sessions or git.
- While Kiro works, a working screen replaces any open page or drawer. Only the Sessions key and the Stop key stay live.
- When Kiro finishes, the deck returns to the home page.
- The ghost mood animation plays as a full-deck scene.

## Stop

- Stop is one of the two live keys on the working screen.
- For IDE work, Stop only releases the deck to idle. It never claims to cancel, because Kiro 1.3.0 has no cancel shortcut.
- For a CLI task, Stop sends a real `session/cancel`.
- The README must describe this behavior honestly. Add it with the next README update.

## Approvals

- Approve and Deny exist only for CLI tasks (`phantomdeck-cli`).
- The IDE never gets approve or deny keys.

## Sessions

- Read-only listing for now.
- Session switching waits until the owner verifies Cmd+Opt+Arrow by hand in Kiro 1.3.0.

## Ghost mood

- Three moods: normal, worried and onfire. They follow session health (context usage and media count) read from Kiro session logs.
- Health applies only while Kiro works.
- Scenes exist for normal, worried and onfire. The approval and error moods have no scenes yet.

## Scope

- In scope: macOS, Kiro IDE, Kiro CLI, and the classic MK.2.
- Out of scope on purpose: Windows and Kiro Crew. MCP is out of scope for the product itself; a development-only capture MCP lives in tools/deck-capture-mcp.

## Specs

- Two specs: `phantomdeck-core` and `phantomdeck-cli`. Each runs requirements, then design, then tasks, with owner approval between phases.
- No spec has started.

## Open questions

1. Scenes for the CLI waiting-approval and error moods.
2. Whether drawers are in-app overlays (proposed) or Stream Deck profile pages.
3. Whether media keys are refused near the media limit. The old code defined a block at 90 segments but never enforced it.
4. Result of the Cmd+Opt+Arrow test.
5. Node.js version and Stream Deck SDK patch version (see tech.md).
6. v2 or v3 engine for the CLI.
