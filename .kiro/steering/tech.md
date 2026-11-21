# PhantomDeck tech

## Language and runtime

- TypeScript on Node. The Node.js version is open (see product.md).
- Stream Deck SDK v2. The exact patch version is open.

## Repository

- npm workspaces: `packages/core` (device-agnostic logic), `packages/streamdeck-plugin` (Stream Deck surface) and `packages/cli-drawer` (`@phantomdeck/cli-drawer`, the `phantomdeck-cli` Kiro CLI drawer). `packages/core/src` must not reference the CLI (`scanCliReferences`); the CLI drawer plugs in through the core drawer registry.
- Build the plugin bundle with rollup.
- Tests use vitest and fast-check (see testing.md).

## Stream Deck

- Target: classic 15-key Elgato Stream Deck MK.2, 5x3 grid, DeviceType 0.
- Keys show 144x144 images.
- The deck has no GIF support. Animation is frame-by-frame `setImage` calls on a timer.
- The 5x3 canvas is 720x432 px, which is exactly 5:3.

## Local servers

- WebSocket default port 9957. HTTP default port 9958. Both are configurable.
- The hook server binds to `127.0.0.1` only.
- State-changing routes accept POST only. GET must never change state.
- Reject any request that carries an `Origin` header.
- No authentication token. Hook files are committed to the repo, so a token would be published with them.
- These rules are requirements for the spec. No implementation has started.

## Kiro CLI

- Model A: the deck watches the user's own terminal `kiro-cli` sessions through `~/.kiro/session-leases/`, the session store and tty matching for iTerm2 (default) and Terminal.app (fallback). IDE vs CLI comes from the lease `clientName`. See `docs/spikes/phase2-cli-ide-signals.md`.
- The deck runs no ACP session. ACP was probed (notes in `docs/kiro-cli-probe.md`) and may be revisited. Phase 2 of the CLI spec does not use it.
- No approve or deny exists for the CLI, and no ACP cancel. The only deck stop for a CLI turn is the hold gesture (see the keystroke exception). Approvals are answered in the user's terminal; the deck only alerts.
- Keystroke exception: the deck may type only fixed slash commands (`/voice`, `/model <validated id>`, `/compact`, `/tangent`) and Enter into a terminal tab. Before every send it verifies that the frontmost app and the tab tty match a live `kiro-cli` lease. Hold to stop adds Ctrl+C: one Ctrl+C, only on a hold of about 1 s or more on a `working` or `waiting` session card, after the Send_Guard (the frontmost app and tab tty match a live `kiro-cli` lease; an ambiguous tty refuses), after a fresh log read that finds an Open_Turn, and never within 3 s for the same tty. Never free text, never a prompt. See `docs/spikes/phase2-cli-terminal-commands.md`.
- The CLI Voice key cycles three presses: `/voice` + Enter, Enter (stop, text stays), Enter. The third press submits the user's own dictated text, only after the deck's own recording cycle, and never sends `/voice` while that text is in the input. The deck never types prompt text.
- CLI drawer settings live in `~/.config/phantomdeck/cli.json`: `preferredTerminal` (`iterm2` default or `terminal`), `resumeIdForm` (default `session-id`), `pastSessionsFolder` and `lastFolder`, all optional. Invalid fields fall back one by one. The file is written atomically with mode 0600, only when `lastFolder` changes. Do not confuse it with Kiro's own `~/.kiro/settings/cli.json`, which the deck only reads for `chat.modelPicker.hiddenModels`.
- Never use `kiro-cli serve`. It listens on all interfaces without credentials.
- The CLI engine is v3 (normal since CLI 3.0).

## Kiro IDE

- Working and idle state comes only from Kiro hooks: the `UserPromptSubmit` trigger (working) and the `Stop` trigger (idle).
- Fallback (2026-11-18): Spec sessions send no `UserPromptSubmit` hook. `packages/core/src/work/turn-watcher.ts` reports each newly open turn (`turn_start` with no `turn_end` of the same `turnId` in `messages.jsonl`) once as a submit and its end once as a stop, through the same origin gate. Sessions with `_meta.kiro.executionTarget` are skipped.
- The hook template is committed at `packages/streamdeck-plugin/hooks/phantomdeck-hooks.json` (not under `.kiro/hooks/`, so the placeholder copy never runs in this workspace). The installer renders it into `~/.kiro/hooks/`. Hook files use the v1 `.json` format (`"version": "v1"`, `trigger`, `action.command`). The `.kiro.hook` (when/then) format did not fire in Kiro IDE 1.4.86 (spike S1) and must not be relied on.
- The plugin installs the global hook file `~/.kiro/hooks/phantomdeck-hooks.json` itself on start (owner decision 2026-11-21): it writes it when absent, rewrites it when owned and different, and keeps a foreign file. The template is copied into the plugin folder (`hooks/`) by the build. `npm run install-hooks` stays for source installs.
- Observed IDE version: Kiro 1.4.86.
- The hook payload on stdin carries `session_id`, `hook_event_name` and `cwd` (and `prompt` on submit, never log it). `session_id` equals the `sess_*` directory name.
- Keystrokes, clipboard, screenshots and AppleScript or JXA calls sit behind an OS-automation interface, so tests can mock them.

## Clipboard and paste

- Every paste flow saves the user's clipboard first and restores it afterwards.
- The IDE does not accept raw clipboard images. Paste a file reference instead.

## Logging

- Log through the Stream Deck logger, not to `/tmp` files.
- Never log prompt text or secrets at info level.
