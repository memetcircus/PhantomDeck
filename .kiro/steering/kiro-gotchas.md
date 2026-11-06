# Kiro gotchas

Facts about Kiro IDE and Kiro CLI that PhantomDeck depends on. Check them against the installed Kiro version before relying on them.

## Kiro IDE (verified on 1.3.0 unless noted)

- Cmd+L focuses the chat input and attaches the active editor file as context. Use it only for file-oriented prompts (Criticize, Refactor, Explain, and similar). Do not use it for Struct, New Session, Go!, Git Commit, Ask Kiro or snippets.
- No keyboard shortcut cancels an IDE generation in 1.3.0. Ctrl+C and Cmd+Escape both fail, even when pressed by hand. The IDE Stop key only releases the deck to idle. It must never claim to cancel.
- Kiro IDE does not accept raw clipboard images. Paste a file reference instead.
- IDE working and idle state is reliable only through Kiro hooks: `promptSubmit` (working) and `agentStop` (idle). Do not infer state from keystrokes or timing.
- The IDE never gets approve or deny keys. Only the CLI does, through ACP `session/request_permission`.
- Cmd+Opt+Arrow session switching is unverified. The owner will test it by hand.
- Cmd+I (inline chat) and Cmd+Shift+R (terminal to chat) are unverified.

## Kiro CLI (kiro-cli 3.0.0 observed)

- Two binaries exist. `kiro` is the IDE launcher. `kiro-cli` is the agent CLI. Do not mix them up.
- `kiro-cli chat --no-interactive` cannot approve tools. Unapproved tools are auto-denied, and the process still exits with code 0.
- In `kiro-cli acp`, approval arrives as a JSON-RPC request, `session/request_permission`. Answer with `allow_once` or `reject_once` on the v2 engine, and with `accept` or `reject` on v3.
- On v3, commands that match `~/.kiro/settings/permissions.yaml` run without any prompt. Do not assume a prompt will appear.
- `session/cancel` works on v2 (stopReason `cancelled`). Cancel on v3 is untested.
- v2 session files have no approval record. v3 `messages.jsonl` has `pending_interaction` and `interaction_resolved` records.
- The v3 session store is shared with the IDE. Path: `~/.kiro/sessions/<cwd-hash>/sess_<uuid>/`. Glob for `sess_*`. Do not compute the hash.
- Context usage is in `session_metadata` records with `key` `contextUsage` and `value.usagePercentage`.
- On v3, stderr carries log lines. Read stdout only.
- A v2 `.lock` file can be stale. Check that its PID is still alive before trusting it.
- `kiro-cli serve` accepts unauthenticated WebSocket upgrades on all interfaces. Do not use it.

## Do not repeat

These came from the analysis of kirocan-streamdeck. Each one is a bug to avoid.

1. Health cache keyed on one global mtime. Cache per session file path. A single global value shows the previous session's health after switching to an older session.
2. Optimistic WORKING with no timeout. Enter working only on the `promptSubmit` hook. Return to idle on `agentStop`, or after a timeout if that hook never arrives.
3. Cmd+L on tasks that are not file-oriented. Struct and New Session both attached the active file to the chat.
4. Overwriting the user's clipboard. Save the clipboard before any paste flow and restore it afterwards.
