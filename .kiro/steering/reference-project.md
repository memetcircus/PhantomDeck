# Reference projects

Three read-only references. Study them and reuse behaviour, architecture and code where that makes PhantomDeck better. Restructure everything cleanly into the PhantomDeck packages.

Rules that apply to all three:
- Never modify these folders. Do not commit into them or run git writes there.
- Never open or copy `.env` files.
- Before copying any code, check that repository's LICENSE and keep the attribution the license requires. The license types have not been checked yet.

## 1. kirocan-streamdeck: `/Users/akif/Projects/kirocan-streamdeck`

Mac Stream Deck plugin for Kiro IDE. Structure: `packages/core` (device-agnostic core) and `packages/streamdeck-plugin` (Elgato SDK plugin).

Reuse and improve:
- Clipboard basket for Ask Kiro: add on selection, flush on empty selection, check Kiro is frontmost before flushing, restore the clipboard afterwards.
- Session health parser for `messages.jsonl` (`contextUsage`, user images). Fix the cache: key it per file path.
- Ghost animator design: one sprite tile per key, mood sets, cached sprites, a key registry that tracks visible keys, and an `AnimatedAction` base class that registers and unregisters keys.
- Screenshot flow: detect the new screenshot file, move it to `/tmp`, compress it to JPEG, paste it as a file reference, then clean up.
- Screen record flow: capture a few frames, convert to JPEG, paste each as a file reference.
- Prompt and snippet catalogue, and the keys that use them.
- Plugin logic that switches the deck profile when the monitored app launches.

Do not reuse:
- The Stop key sending Cmd+Escape, and the claim that this is a verified cancel.
- Cmd+L on Struct and New Session.
- Route handlers that are never registered: `onStruct`, `onAskKiro`, `onInlineChat`, `onTerminalToChat`, `onSnippet`, `onScroll`, `onSessionNavigate`, `onModelSwitch`.
- Unused code: `navigateSession`, `scrollKiro`, `replaceChatInput`, `KiroAutomation.askKiro`, `AVAILABLE_MODELS`, and the unstarted `WsServer`.
- `mediaBlocked` and `MEDIA_BLOCK_MIN`, which are never enforced.
- HTTP servers that bind to all interfaces. The photo receiver is the one exception, because the iPhone must reach it over the LAN. Any LAN exception needs a spec decision first.
- Clipboard overwrites without restore in the file-paste flows.

## 2. musedeck: `/Users/akif/Projects/musedeck/musedeck`

Stream Deck plugin for another CLI agent (Muse). Take its drawer model and its state-machine-to-UI approach. Leave out its Muse-specific parts.

Reuse and improve:
- Overlay submenus: a singleton per drawer with an `active` flag. `open()` renders the drawer over all visible keys. `close()` restores them.
- Input priority: while a drawer is open, it takes every key press before the page action runs.
- BACK at the fixed top-left key (0,0) in every drawer.
- Force-close a drawer when one of its keys disappears, so it cannot get stuck.
- Auto-close the review drawer when the agent leaves the waiting-approval state.
- A key-level `excludeFromAnimation` flag. Use it for Sessions and Stop.
- The state set `IDLE`, `PLANNING`, `WAITING_APPROVAL`, `EXECUTING`, `ERROR`, with telemetry pushed to the deck on each change.
- A sessions drawer with fixed slots: BACK, a new-session key, then live sessions followed by past ones.
- Approval detection by reading pending records in the session log. For PhantomDeck this means `pending_interaction` records with `interactionType` `tool_approval` and no later `interaction_resolved` for the same `toolCallId`. The deck only alerts. There is no review drawer to auto-close and no ACP request path.

Do not reuse:
- The seeded billing and usage numbers, such as `$148.01`, and the per-call cost that subtracts from them. These are fake values.
- `PageManager`. It has no importers, so it is dead code.
- `WebConsoleAction` and `PagePrevAction`, which are not registered. `HaltAction` duplicates `WebConsoleAction`.
- Logging to `/tmp` with console overrides. Prompt text ends up in that file.
- General keystroke automation as the CLI path. Exception (owner decision 2026-11-14): the deck types only the fixed commands `/voice`, `/compact`, `/tangent`, `/model <validated id>`, Enter and (hold to stop, owner decision 2026-11-16) Ctrl+C, only after verifying that the frontmost app and tab tty match a live `kiro-cli` lease. Ctrl+C: one Ctrl+C, only on a hold of about 1 s or more on a `working` or `waiting` session card, after the Send_Guard (the frontmost app and tab tty match a live `kiro-cli` lease; an ambiguous tty refuses), after a fresh log read that finds an Open_Turn, and never within 3 s for the same tty. No free text, no prompt. PhantomDeck watches the user's own terminal sessions (Model A) and runs no ACP session.
- A state machine that allows any transition without checks.
- The beam animator race: opening a drawer does not stop a running beam, so the beam can overwrite the drawer. Stop the animation when a drawer opens.
- Its HTTP server, which listens on all interfaces without a host.

## 3. Probe notes: `docs/kiro-cli-probe.md` in this repo

The verified notes on driving the Kiro CLI. Read them before designing the CLI path. The facts are summarized in `kiro-gotchas.md`. Treat the probe file as the source of truth for Kiro CLI behavior. Keep it in this repository, and do not copy any personal paths from it.
