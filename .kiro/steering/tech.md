# PhantomDeck tech

## Language and runtime

- TypeScript on Node. The Node.js version is open (see product.md).
- Stream Deck SDK v2. The exact patch version is open.

## Repository

- npm workspaces: `packages/core` (device-agnostic logic) and `packages/streamdeck-plugin` (Stream Deck surface).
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

- Driven by one long-lived `kiro-cli acp` child process over stdio, using JSON-RPC.
- Approve, deny and cancel exist only on this path.
- Never use `kiro-cli serve`. It listens on all interfaces without credentials.
- The v2 or v3 engine is open.

## Kiro IDE

- Working and idle state comes only from Kiro hooks: the `UserPromptSubmit` trigger (working) and the `Stop` trigger (idle).
- Hook files are committed under `.kiro/hooks/` in the v1 `.json` format (`"version": "v1"`, `trigger`, `action.command`). The `.kiro.hook` (when/then) format did not fire in Kiro IDE 1.4.86 (spike S1) and must not be relied on.
- Observed IDE version: Kiro 1.4.86.
- The hook payload on stdin carries `session_id`, `hook_event_name` and `cwd` (and `prompt` on submit, never log it). `session_id` equals the `sess_*` directory name.
- Keystrokes, clipboard, screenshots and AppleScript or JXA calls sit behind an OS-automation interface, so tests can mock them.

## Clipboard and paste

- Use Cmd+L only for file-oriented prompts.
- Every paste flow saves the user's clipboard first and restores it afterwards.
- The IDE does not accept raw clipboard images. Paste a file reference instead.

## Logging

- Log through the Stream Deck logger, not to `/tmp` files.
- Never log prompt text or secrets at info level.
