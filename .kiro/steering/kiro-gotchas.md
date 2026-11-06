# Kiro gotchas

Facts about Kiro IDE and Kiro CLI that PhantomDeck depends on. Check them against the installed Kiro version before relying on them.

## Owner decisions

- **Stop:** Stop stays on the working screen. For IDE work it only releases the deck to idle and never claims to cancel. For a CLI task it sends a real `session/cancel`. The README documents this.
- **Hook server security:** bind to `127.0.0.1` only. State-changing routes are POST only. Reject any request that carries an `Origin` header. No token, because hook files are committed to the repo.

## Kiro IDE (observed version: Kiro 1.4.86; facts marked 1.3.0 were verified on 1.3.0 and not rechecked)

- **Hook format (verified on 1.4.86, spike S1):** use the v1 `.json` format in `.kiro/hooks/` with the triggers `UserPromptSubmit` and `Stop`. The `.kiro.hook` (when/then) format did not fire in Kiro IDE 1.4.86 and must not be relied on. Global hooks in `~/.kiro/hooks/` also fire, for every workspace, so filter on `cwd`. The same hook installed in both places sends each turn twice.
- The hook stdin payload carries `session_id`, `hook_event_name` and `cwd`, plus `prompt` on `UserPromptSubmit`. `session_id` is the full `sess_<uuid>` directory name.

- Cmd+L focuses the chat input. **Kiro 1.4.86 (kiro-agent 1.1.718), verified by hand in spike S5:** it adds no file chip, so it is a side-effect-free "focus the chat input in the current session". **Kiro 1.3.0:** it also attached the active editor file as context. That older behavior was NOT reproduced on 1.4.86. Whether the file attaches in other cases (editor selection, other file types) is untested. How Kiro Ops gets file context on 1.4.86 is an open question. Until the spec changes, keep Cmd+L out of Struct, New Session, Go!, Git Commit, Ask Kiro and snippets.
- Cmd+Shift+L opens a **new chat session** on 1.4.86 and adds no file chip. Never use it as a focus helper. This conflicts with Kiro's `package.json`, which lists it as the same command as Cmd+L. The cause is unexplained.
- Default `chatFocus` strategy for 1.4.86 is `cmdL` (see docs/spikes/S5-chat-focus.md). Cmd+L pressed while the input is already focused is untested.
- No keyboard shortcut cancels an IDE generation in 1.3.0. Ctrl+C and Cmd+Escape both fail, even when pressed by hand.
- Kiro IDE does not accept raw clipboard images. Paste a file reference instead.
- IDE working and idle state is reliable only through Kiro hooks: `UserPromptSubmit` (working) and `Stop` (idle). Do not infer state from keystrokes or timing.
- The IDE never gets approve or deny keys. Only the CLI does, through ACP `session/request_permission`.
- `kiro chat` opens a prompt inside the IDE window. It does not print an answer to the terminal.
- Cmd+Opt+Arrow session switching is unverified. The owner will test it by hand.
- Cmd+I (inline chat) and Cmd+Shift+R (terminal to chat) are unverified.

## Kiro CLI (kiro-cli 3.0.0 observed on macOS arm64)

Two binaries exist. `kiro` is the IDE launcher. `kiro-cli` is the agent CLI. Do not mix them up.

One-shot and output:
- `kiro-cli chat --no-interactive "<prompt>" < /dev/null` prints the answer on stdout and needs no TTY. Exit code is 0.
- `--output-format stream-json` prints JSON lines: `runStarted`, `metadata`, `sessionUpdate`, and `runFinished` (with `finalText`).
- `--trust-tools=` trusts no tools. `chat --no-interactive` cannot approve a tool. Unapproved tools are auto-denied and the process still exits 0.
- One-shot runs take 4 to 7 s. A persistent `acp` process takes about 1.2 s to set up, then only model time per turn.
- `--list-sessions -f json` lists sessions for the current working directory. `--resume-id <id>` continues one.
- `--model` is rejected together with `--agent-engine v3` on `acp`. Set the model through session config instead.

ACP (`kiro-cli acp`):
- Newline-delimited JSON-RPC 2.0 on stdio, protocol version 1. Flow: `initialize`, then `session/new`, then `session/prompt`. Updates arrive as `session/update` notifications.
- The agent sends `session/request_permission` as a request. Answer with the same id. On v2, use `allow_once` or `reject_once`. On v3, use `accept` or `reject`.
- `session/cancel` is a notification. It works on v2 (stopReason `cancelled`). Cancel on v3 is untested.
- On v3, commands that match `~/.kiro/settings/permissions.yaml` run without any prompt. Do not assume a prompt will appear.
- v3 stderr carries log lines. Read stdout only.
- `session/load` is advertised but untested.

Session files:
- v2 store: `~/.kiro/sessions/cli/<uuid>.json` and `.jsonl`. These have no approval record. A `.lock` file can be stale. Check that its PID is alive before trusting it.
- v3 store: `~/.kiro/sessions/<cwd-hash>/sess_<uuid>/` with `session.json` and `messages.jsonl`. Glob for `sess_*`. Do not compute the hash.
- The v3 store is shared with the IDE. IDE sessions appear there too.
- A pending approval shows as a `pending_interaction` record with no later `interaction_resolved` for the same `toolCallId`. This was verified on disk during a held approval.
- Context usage is in `session_metadata` records with `key` `contextUsage` and `value.usagePercentage`. Inline user images appear as `images` on `user` records.

Other:
- `kiro-cli serve` accepts unauthenticated WebSocket upgrades on all interfaces. Never use it.
- Kiro hooks run for CLI v3 sessions too. The owner's own `mxkiro-bridge` hooks fire during CLI runs, so the deck may see double signals.
- Each CLI turn costs a small number of credits (about 0.1 to 0.2 per v3 turn).

## Stream Deck and Node

- `onApplicationDidLaunch` only fires for apps listed in the manifest's `ApplicationsToMonitor`.
- Node's `server.listen(port)` with no host binds all interfaces. Always pass `127.0.0.1` for local-only servers.
- Frame-by-frame sprites are read once and cached. Re-reading a PNG on every tick wastes time.

## Do not repeat

These came from the analysis of kirocan-streamdeck. Each one is a bug to avoid.

1. Health cache keyed on one global mtime. Cache per session file path. A single global value shows the previous session's health after switching to an older session.
2. Optimistic WORKING with no timeout. Enter working only on the `UserPromptSubmit` hook. Return to idle on `Stop`, or after a timeout if that hook never arrives.
3. Cmd+L on tasks that are not file-oriented. On Kiro 1.3.0, Struct and New Session both attached the active file to the chat (not reproduced on 1.4.86, where Cmd+L adds no chip).
4. Overwriting the user's clipboard. Save the clipboard before any paste flow and restore it afterwards.
