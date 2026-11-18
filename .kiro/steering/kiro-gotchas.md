# Kiro gotchas

Facts about Kiro IDE and Kiro CLI that PhantomDeck depends on. Check them against the installed Kiro version before relying on them.

## Owner decisions

- **Stop:** Stop stays on the working screen. For IDE work it only releases the deck to idle and never claims to cancel. The deck has no Approve or Deny key (Model A): CLI approvals happen in the user's terminal. Hold to stop is allowed (owner decision 2026-11-16): holding a `working` or `waiting` CLI session card for about 1 s sends one Ctrl+C. There is no core Stop key for CLI work. The README documents this.
- **Hook server security:** bind to `127.0.0.1` only. State-changing routes are POST only. Reject any request that carries an `Origin` header. No token, because hook files are committed to the repo.

## Installed versions (checked 2026-11-18)

- **Current (2026-11-18):** Kiro IDE 1.4.215 with kiro-agent 1.1.1010, kiro-cli 3.4.0, iTerm2 3.7.7, Terminal.app 2.15. Read with `defaults read /Applications/Kiro.app/Contents/Info CFBundleShortVersionString`, `kiro-cli --version`, and the same `defaults read` on `/Applications/iTerm.app/Contents/Info`. The kiro-agent version is in `.../kiro.kiro-agent/package.json`.
- The 2026-11-14 check read Kiro IDE 1.4.178 with kiro-agent 1.1.939 and kiro-cli 3.3.0. The CLI checks C1, C2, C5 and C6 ran on those versions; C3, C4 and C7 ran on 1.4.215 and 3.4.0 (see "Kiro CLI checks").
- The bullets below record the 2026-11-12 check (1.4.154, kiro-agent 1.1.873, kiro-cli 3.2.0). Facts not tagged with a newer version were not rechecked.

- **Kiro IDE: 1.4.154.** Command: `defaults read /Applications/Kiro.app/Contents/Info CFBundleShortVersionString` (prints `1.4.154`; `/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Kiro.app/Contents/Info.plist` agrees). Its bundled kiro-agent extension is 1.1.873, read from `/Applications/Kiro.app/Contents/Resources/app/extensions/kiro.kiro-agent/package.json`.
- **Kiro CLI: 3.2.0** (`kiro-cli --version`). The CLI section below says 3.0.0. Its facts were not rechecked on 3.2.0.
- **Versions behind the recorded facts:**
  - 1.4.86 (kiro-agent 1.1.718): spikes S1, S5 and S6, and the first-deck hardware check.
  - 1.4.154: spike S8a (Cmd+Shift+R), recorded 2026-11-11.
  - 1.3.0: the older Cmd+L, Cmd+Escape and Ctrl+C results. Not rechecked on any later version.
- Spike S6 is recorded as 1.4.86 on 2026-11-12, the same day the app on disk reports 1.4.154. When the owner updated the app is unknown.
- Bullets below without a version tag come from the earlier notes. They were not rechecked on 1.4.154.

## Kiro IDE

- **Hook format (verified on 1.4.86, spike S1):** use the v1 `.json` format (workspace `.kiro/hooks/` or global `~/.kiro/hooks/`) with the triggers `UserPromptSubmit` and `Stop`. The `.kiro.hook` (when/then) format did not fire in Kiro IDE 1.4.86 and must not be relied on. S1 did not test whether an IDE restart or a different schema would make it fire. Not retested on 1.4.154. Global hooks in `~/.kiro/hooks/` also fire, for every workspace, so filter on `cwd`. The same hook installed in both places sends each turn twice.
- The hook stdin payload carries `session_id`, `hook_event_name` and `cwd`, plus `prompt` on `UserPromptSubmit`. `session_id` is the full `sess_<uuid>` directory name.

- Cmd+L focuses the chat input of the current session. **Kiro 1.4.86 (kiro-agent 1.1.718), verified by hand in spike S5:** it adds no file chip, so it is a side-effect-free focus step. **Kiro 1.3.0:** it also attached the active editor file as context. That older behavior was NOT reproduced on 1.4.86. Whether the file attaches in other cases (editor selection, other file types) is untested. How Kiro Ops gets file context on 1.4.86 is an open question. Until the spec changes, keep Cmd+L out of Struct, New Session, Go!, Git Commit, Ask Kiro and snippets.
- Cmd+L on 1.4.154 is declared in the kiro-agent 1.1.873 `package.json` with the argument `ensureSession: true`. This may mean Cmd+L opens a session when none is open. That is untested. Cmd+L with no open session, and with the chat input already focused, are both untested.
- Cmd+Shift+L opens a **new chat session** on 1.4.86 and adds no file chip (spike S5). Never use it as a focus helper. The 1.1.873 `package.json` on 1.4.154 binds Cmd+Shift+L to the same command id as Cmd+L (`kiroAgent.focusChatInput`) with the argument `newSession: true`. That matches the S5 result, but the behavior on 1.4.154 is not tested.
- Default `chatFocus` strategy for 1.4.86 is `cmdL` (see docs/spikes/S5-chat-focus.md). S5 said the config does not yet accept `cmdL` (2026-11-06). This was not rechecked.
- Keyboard shortcuts for cancelling an IDE generation: none is verified. On 1.3.0, Ctrl+C and Cmd+Escape both failed, even when pressed by hand. On 1.4.154 the extension declares Ctrl+C for `workbench.action.chat.cancel` while a chat request is in progress. That declaration is not a test.
- Kiro IDE does not accept raw clipboard images. Paste a file reference instead.
- IDE working and idle state is reliable only through Kiro hooks: `UserPromptSubmit` (working) and `Stop` (idle). Do not infer state from keystrokes or timing.
- Spec sessions (Kiro 1.4.215, owner report 2026-11-18) send no `UserPromptSubmit` hook. Every IDE session, spec and vibe, writes `turn_start` and `turn_end` records with `payload.turnId` to `messages.jsonl` (checked on disk); the deck uses them as a fallback working signal.
- The IDE never gets approve or deny keys. Neither does the CLI (Model A). The IDE gets a warning-only alert.
- **IDE approval record (verified live on 1.4.178):** the IDE writes `pending_interaction` with `interactionType` `tool_approval` to `messages.jsonl` before the user answers, and `interaction_resolved` after. Count unresolved records by `toolCallId`. Do not check the last record type. Filter out `user_input`. See `docs/spikes/phase2-cli-ide-signals.md`.
- **Leases:** `~/.kiro/session-leases/<id>.lease` is JSON with `pid`, `parentPid`, `acquiredAt`, `clientName` (`kiro-ide` or `kiro-cli`) and more. `clientName` tells IDE from CLI. Ignore leases whose pid is dead. A CLI lease appears about 15 s after the process starts. Lease pid, walk parents to `kiro-cli`, read its tty, match iTerm2 `tty of session` or Terminal.app `tty of tab`. Two `kiro-cli` on one tty was seen once and not reproduced; the deck refuses focus and sends for that tty (C6).
- **Kiro Ops file chip (verified by hand on Kiro 1.4.178, 2026-11-14):** Cmd+L attaches a selection only (nothing with no selection). Cmd+1 (focus the editor), Cmd+A, Cmd+L attaches the whole open file and focuses the chat by hand, but sent by the deck on 1.4.215 it attached nothing (`messages.jsonl` user record with no `contextItems`, 2026-11-18). `#File` does not offer the open file first.
- **Active file path (checked on Kiro 1.4.215, 2026-11-18):** System Events attribute `AXDocument` of Kiro's front window is the `file://` URL of the active editor file. A file chip is recorded as `#[[file:<path>:<from>-<to>]] <text>` in the user `content` plus a `contextItems` entry. Ops keys now paste `#[[file:<path>]] <prompt>` after the chat focus. Verified on the deck (owner check, 2026-11-18): Kiro resolves the pasted reference into a `contextItems` entry. A selection left in the editor makes Cmd+L attach it as a second item (seen once: the same file as lines 1-120).
- `kiro chat` opens a prompt inside the IDE window. It does not print an answer to the terminal.
- Cmd+Shift+R (`kiroAgent.sendTerminalToChat`) inserts terminal text into the chat input without sending it. **Verified on Kiro 1.4.154** (S8a, 2026-11-11, `docs/kiro-shortcut-verification.md`).
- Cmd+I (inline chat) is unverified.
- Session shortcuts are declared in the 1.1.873 `package.json` on 1.4.154, with the condition `kiroAgent.chatFocus && !kiroAgent.attachedSessionWindow`: Cmd+Opt+Left (`previousSessionTab`), Cmd+Opt+Right (`nextSessionTab`), Cmd+W (`closeSessionTab`), Cmd+F (`openSearch`, `kiroAgent.chatFocus`) and Cmd+T (`newSession`). **Verified by the owner on Kiro 1.4.178 with the chat focused (2026-11-13, `docs/kiro-shortcut-verification.md`):** all five work; Cmd+T opens a new session with no file chip. With a file tab focused, Next Tab switched the file tab, so every Sessions key sends the `chatFocus` step (default Cmd+L) first (086a94f); Cmd+L then added no file chip. Only Next Tab was checked from a focused file tab. Not rechecked on 1.4.215.
- **Stats sources (verified on 1.4.178, `docs/spikes/phase2-stats-sources.md`):** records carry the type in `payload.type`. Credits: `usage_summary` `promptTurnSummaries[]` items with `usage`, `unit` `credit` and `unitPlural`, one record per finished turn; none before the first turn. Model: `session.json` top-level `modelId` (set at creation) and `contextSnapshotModelDisplay.display` (`null` until a turn finishes). The `modelId` shape with Auto selected is untested.
- **Focused session tab (verified on 1.4.178, `docs/spikes/phase2-session-tab-signal.md`):** workspace `state.vscdb`, table `ItemTable`, key `kiro.kiroAgent`, flat JSON key `"sessionPanels.focused"` (a `sess_*` id). It changes within about 1 s of a tab switch. A New Session gets its id at once, but its folder appears only on the first prompt. Undocumented: fall back to the last hook session or the newest session, and recheck after each Kiro update. Several Kiro windows were not tested.

## Kiro CLI terminal commands (kiro-cli 3.3.0, iTerm2 3.7.7)

Source: `docs/spikes/phase2-cli-terminal-commands.md`. These are what Model A types into a verified tab.

- `/voice` + Enter starts recording. It does not stop on silence and Escape does not stop it. Enter stops it and keeps the text unsent; a second Enter sends.
  - `/voice` works only on an empty input (owner check, 2026-11-17): with dictated text present it is appended to the text. The Voice key's third press therefore sends Enter to submit the user's own dictated text (only after the deck's own recording cycle); the deck never types prompt text.
- `/model <id>` + Enter switches the model with no picker. Bare `/model` opens the picker.
- `/compact` + Enter compacts at once, with no confirmation.
- `/tangent` + Enter enters `tangent-1` and a second `/tangent` goes back.
- Ctrl+C (owner check, 2026-11-16): one Ctrl+C at an idle prompt only prints a warning. A second Ctrl+C or Ctrl+D exits the CLI. So the deck sends at most one Ctrl+C per hold, with a 3 s cooldown per tty.
- `kiro-cli chat --list-models -f json` (about 1.2 s, no credits) returns `models` and `default_model`. Item keys: `model_name`, `description`, `model_id`, `context_window_tokens`, `rate_multiplier`, `rate_unit`.

## Kiro CLI checks (C1 to C11)

Source: `docs/spikes/phase2-cli-checks.md`. Terminal: iTerm2 3.7.7 unless noted.

- **C1 live turn (kiro-cli 3.3.0, Kiro 1.4.178, 2026-11-15; deck part 2026-11-16):** `turn_start` is written at prompt time, `pending_interaction` (`tool_approval`) about 1 s later and before the answer, `interaction_resolved` after it, and Ctrl+C closes the turn with `turn_end` `stopReason` `cancelled`. With the approve-for-me policy most commands write no approval record, so the alert fires only when Kiro asks. `session.json` `status` `in_progress` was never sampled; do not use it.
- **C2 tangent (3.3.0, 2026-11-15):** a `/tangent` writes its turns and approvals only to a child `sess_*` directory with its own lease (same pid, `parentSessionId` pointing to the parent, no `executionTarget` marker). Leaving the tangent writes nothing anywhere.
- **C3 resume id (3.4.0, Kiro 1.4.215, 2026-11-18):** `kiro-cli chat --resume-id` accepts both `sess_<uuid>` and the bare uuid.
- **C4 past-session marker (3.4.0, 1.4.215, 2026-11-18):** CLI `session.json` files carry `_meta.kiro.executionTarget`; the past cards showed no IDE session and no tangent. Recheck after each Kiro or kiro-cli update.
- **C5 focus by tty (3.3.0, iTerm2 3.7.7 and Terminal.app 2.15, 2026-11-16):** focus by tty works for split panes, background windows and tabs. First-run Automation and Accessibility prompts on a fresh permission state were not observed.
- **C6 two `kiro-cli` on one tty (2026-11-16):** not reproduced. Owner decision: show both cards, refuse focus and every send to that tty.
- **C7 hidden models (3.4.0, 2026-11-17):** `--list-models` also lists models hidden with `/model edit`. The hidden list is the flat key `chat.modelPicker.hiddenModels` in `~/.kiro/settings/cli.json`; the deck filters it out and always keeps the current model.
- **C8 hook output (3.4.0, Kiro 1.4.215, 2026-11-18, read-only analysis):** Kiro adds an `agent_note` with `Output:`, empty lines and `Exit Code: 0` to the model context for every `UserPromptSubmit` command hook run, even when the command prints nothing. PhantomDeck's `phantomdeck-working` hook already prints nothing, so it still causes one block per prompt. The fix is an open owner decision.
- **C9 keyboard layout (3.4.0, 2026-11-17):** `/voice` and Enter typed correctly with the Turkish-QWERTY-PC input source. `/model <id>` was not part of that run.
- **C11 hold to stop (3.4.0, 2026-11-17):** a hold of about 1 s on a `WORKING` card showed `STOPPED` and stopped the turn; a hold on an idle card only focused the tab; two quick holds never exited `kiro-cli`. What one Ctrl+C does at a tool approval prompt was not described (Open Question 23).

## Kiro CLI one-shot and ACP probe notes (kiro-cli 3.0.0, macOS arm64). Probe notes, not used by Model A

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
- Kiro hooks run for CLI v3 sessions too. The owner's own `mxkiro-bridge` hooks fired during CLI runs until 2026-11-14; on 2026-11-18 they are `enabled: false`. Other enabled global hooks can still send double signals. Each `UserPromptSubmit` command hook adds an empty output block to the context (C8).
- Each CLI turn costs a small number of credits (about 0.1 to 0.2 per v3 turn).

## Stream Deck and Node

- `onApplicationDidLaunch` only fires for apps listed in the manifest's `ApplicationsToMonitor`.
- Node's `server.listen(port)` with no host binds all interfaces. Always pass `127.0.0.1` for local-only servers.
- Frame-by-frame sprites are read once and cached. Re-reading a PNG on every tick wastes time.

## Spike results

Source: `docs/spikes/S*.md` and `docs/kiro-shortcut-verification.md`. Checked 2026-11-12.

| Spike | Date | Version | Result | Status |
| --- | --- | --- | --- | --- |
| S1 hooks | 2026-11-06 | Kiro 1.4.86 | v1 `.json` hooks fire for `UserPromptSubmit` and `Stop`, global and workspace. `.kiro.hook` did not fire. `session_id` equals the `sess_*` directory name. | Done |
| S2 render | Prepared 2026-11-10 | Kiro 1.4.86 | Preparation only. No measurement is recorded: frame rate, late frames and placeholder labels are pending owner tests. The 66 ms interval is unchanged. | Pending owner |
| S3 screencapture | 2026-11-11 | macOS tool, Kiro not involved | `screencapture -i <private path>` writes the image to that path. Escape exits 0 and leaves the folder empty. The floating thumbnail is untested. | Done, one open question |
| S4 pasteboard | Not run | n/a | Harness exists. Restoring image, Finder file and rich-text content is not yet tested on a real Mac. | Pending owner |
| S5 chat focus | 2026-11-06 | Kiro 1.4.86 (kiro-agent 1.1.718) | Cmd+L focuses the chat input with no file chip. Cmd+Shift+L opens a new session with no chip. | Done. The spec change it needs is pending |
| S6 media count | 2026-11-12 | Kiro 1.4.86 (workspace session store) | A Screenshot file-reference attachment added no item to the `images` array. Media mood does not count it. | Done. Owner decision pending |
| S7 profile format | 2026-11-06 | n/a | Decision: commit a profile exported by hand, not a generated one. Whether the app accepts a generated file is untested. | Decision recorded. Owner export pending |
| S8a Term to Chat | 2026-11-11 | Kiro 1.4.154 | Cmd+Shift+R inserts terminal text into the chat input and does not send it. | Verified |

Hardware checks in `docs/spikes/phase1-*.md` (owner results only):

- First deck (2026-11-08 to 11-10, Kiro 1.4.86): the agent-stop hook returns the deck home (confirmed 2026-11-10). Stop presses were not wired at the time (task 14.5). Switching the deck when Kiro launches was not answered.
- Ask Kiro basket (2026-11-10): blocked. The physical Ask Kiro key did nothing on the first add step.
- Mood (2026-11-10): normal, worried and onfire scenes appear as context usage rises. Kiro version not recorded.
- Prompt keys: the owner reports the Snippets, Kiro Ops, Git, Specs and Go! keys work as intended. The owner did not report whether Kiro Ops sees the open file.
- Scene mode (2026-11-07): `cover` crop chosen for the 5:3 frames. This is a build decision, not a Kiro fact.
- Screenshot (2026-11-11): passed on hardware for a completed capture and for Escape. Kiro version not recorded.

## Do not repeat

These came from the analysis of kirocan-streamdeck. Each one is a bug to avoid.

1. Health cache keyed on one global mtime. Cache per session file path. A single global value shows the previous session's health after switching to an older session.
2. Optimistic WORKING with no timeout. Enter working only on the `UserPromptSubmit` hook. Return to idle on `Stop`, or after a timeout if that hook never arrives.
3. Cmd+L on tasks that are not file-oriented. On Kiro 1.3.0, Struct and New Session both attached the active file to the chat (not reproduced on 1.4.86, where Cmd+L adds no chip).
4. Overwriting the user's clipboard. Save the clipboard before any paste flow and restore it afterwards.
