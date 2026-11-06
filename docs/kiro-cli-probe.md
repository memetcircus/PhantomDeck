# Kiro CLI probe for PhantomDeck

Date of probe: 2026-11-05. Machine: macOS, arm64, zsh. Investigation only, no project code was written.
Everything marked **(observed)** was run on this machine. Everything marked **(untested)** or **(unknown)** was not.

Versions: `kiro-cli 3.0.0` (KAS agent server 0.66.70), Kiro IDE launcher `1.4.86`.

---

## Part A. Is it installed and how is it invoked

### There are two different binaries

| Binary | Path | What it is |
|---|---|---|
| `kiro` | `/usr/local/bin/kiro` -> `/Applications/Kiro.app/Contents/Resources/app/bin/code` (bash script) | **IDE launcher**, not the agent CLI. VS Code style flags (`--diff`, `--goto`, `--install-extension`, ...). |
| `kiro-cli` | `~/.local/bin/kiro-cli` (universal Mach-O, 436 MB) | **The Kiro CLI.** This is the one PhantomDeck would drive. |

```
$ which kiro            -> /usr/local/bin/kiro
$ kiro --version        -> 1.4.86 / 853cde3b3bed4d25550ec316e5272a435d3bb86c / arm64
$ which kiro-cli        -> ~/.local/bin/kiro-cli
$ kiro-cli --version    -> kiro-cli 3.0.0
```

### `kiro --help` (IDE launcher)

Usage is `kiro [options] [paths...]`. Option groups: file/window options, Extensions Management, `--add-mcp <json>`, Troubleshooting. The help ends with these subcommands:

```
Subcommands
  chat         Pass in a prompt to run in a chat session in the current working directory.
  gateway      Serve Agent Focus to a browser on this machine, with no window open.
  serve-web    Run a server that displays the editor UI in browsers.
  agent        Start and interact with AI agent hosts.
  tunnel       Make the current machine accessible from vscode.dev or other machines through a secure tunnel.
```

Subcommand help (observed):

```
$ kiro chat --help
Usage: kiro chat [options] [prompt]
  -m --mode <mode>   'ask', 'edit', 'agent', or a custom mode id. Defaults to 'agent'.
  -a --add-file <path>   -r --reuse-window   -n --new-window   --maximize   --profile <name>

$ kiro gateway --help
Usage: kiro gateway [options]
  --port <port>  (default 39275)   --host <host> (default 127.0.0.1)
  --allowed-host <host>            --pin <pin>  (six-digit pairing PIN)

$ kiro agent --help     -> spawn /Applications/Kiro.app/Contents/Resources/app/bin/kiro-tunnel ENOENT
$ kiro tunnel --help    -> same ENOENT
$ kiro serve-web --help -> same ENOENT
```

`/Applications/Kiro.app/Contents/Resources/app/bin/` contains only `code`; the `kiro-tunnel` binary these three subcommands need is missing on this install. `kiro chat` opens a prompt **inside the IDE window**; it does not print an answer to the terminal (I did not execute it, only `--help`, because it would open a GUI window). `kiro gateway` is a local HTTP server for the IDE's "Agent Focus" view; I did not start it. Both are IDE-side and already covered by the "IDE already understood" side of the project.

### `kiro-cli --help`

```
Usage: kiro-cli [OPTIONS] [COMMAND]
Commands:
  agent  chat  login  logout  whoami  profile  settings  diagnostic  issue
  crew   mcp   powers update  integrations  serve  help
Options:
  --agent <AGENT>  --tui  --legacy-ui  --v3  --v2
  -r, --resume   --resume-id <SESSION_ID>   --resume-picker
  --cloud  --repo <REPO>   -v/-V
```

**Hidden command:** `kiro-cli acp` is not listed above but runs and has its own `--help` (see below). Running `kiro-cli` with no subcommand starts `chat`.

### Every subcommand's help (condensed to the flags that matter; full text was captured)

**`kiro-cli chat [OPTIONS] [INPUT]`**

| Flag | Meaning |
|---|---|
| `[INPUT]` | The first question to ask |
| `--no-interactive` | Run without expecting user input |
| `--output-format <text\|stream-json>` | `stream-json` = "the run's ACP events as JSON Lines on stdout"; implies `--no-interactive` |
| `-a, --trust-all-tools` / `--trust-tools <NAMES>` | Skip confirmation for all tools / only listed tools. `--trust-tools=` means trust none |
| `-r, --resume`, `--resume-id <ID>`, `--resume-picker` | Continue a conversation |
| `-l, --list-sessions` (+ `--all-cwds`, `-f json`) | List saved sessions for the cwd |
| `-d, --delete-session <ID>` | Delete a session |
| `--list-models` (`-f json`) | List models and exit |
| `--model`, `--effort`, `--agent`, `--mode default\|spec` (v3) | Choose model / effort / agent / mode |
| `--agent-engine v1\|v2\|v3`, `--v2`, `--v3` | Engine. Help says default is `v2` |
| `--tui`, `--legacy-ui`/`--classic`, `-w/--wrap` | UI selection |
| `--trust-workspace` | v3 only. Skip "Trust this workspace?" for this launch |
| `--require-mcp-startup` | Exit code 3 if an enabled MCP server fails to start |
| `--cloud`, `--repo` | Run in a cloud sandbox |
| `--sessions` | v3 only. Open session dashboard |

**`kiro-cli acp`** (hidden): `--agent`, `--model`, `--effort`, `-a/--trust-all-tools`, `--trust-tools`, `--agent-engine v1|v2|v3`, `--auth-method cli|client`, `--login`. Help text: "Start Agent Client Protocol (ACP) agent".

**`kiro-cli serve [--port 8082]`**: "Start a persistent WebSocket server for the v3 engine".

**`kiro-cli agent`**: subcommands `list`, `create`, `edit`, `validate`, `migrate`, `upgrade`, `set-default`.

**`kiro-cli mcp`**: `add`, `remove`, `list`, `import`, `status`. **`kiro-cli powers`**: `install`, `uninstall`. **`kiro-cli settings [KEY] [VALUE]`**: `open`, `list`, `--global/--workspace`, `-d`. **`kiro-cli integrations`**: `install`, `uninstall`, `reinstall`, `status`.

**Single-purpose:** `login` (`--license free|pro`, `--social google|github`, `--use-device-flow`, `--identity-provider`, `--region`), `logout`, `whoami [-f json]`, `profile`, `diagnostic [-f json]`, `issue [DESC]`, `crew [ARGS]` (launches Kiro Crew, installs if missing), `update [--check|--force]`.

`kiro-cli whoami` (observed): "Logged in with Google" (a Google account is logged in; email omitted here).

### Slash commands (advertised by the v2 ACP server, observed)

`/agent /chat /clear /code /compact /context /effort /feedback /goal /guide /help /hooks /knowledge /mcp /model /paste /plan /prompts /quit /reply /rewind /stats /tools /usage /voice`

---

## Part B. Can we drive it programmatically

### B1. Headless one-shot, answer on stdout. **Yes (observed)**

```
$ kiro-cli chat --no-interactive --trust-tools= --model claude-haiku-5.5 "Reply with exactly one word: pong" < /dev/null
pong
```

- stdout was `pong\n` (5 bytes), no ANSI, stderr empty, exit `0`, 6.7 s wall clock.
- Works with `stdin=/dev/null` and stdout redirected to a file, so **no TTY is needed**.
- Default engine for this mode reports `"engine":"v2"`.

### B2. Machine-readable stdout. **Yes (observed)**

`--output-format stream-json` prints one JSON object per line. Real output (v2 engine, ids shortened):

```json
{"type":"runStarted","data":{"payloadSchema":"acp","acpProtocolVersion":1,"engine":"v2"}}
{"type":"metadata","data":{"sessionId":"a62a195d-...","contextUsagePercentage":4.57,"reasoning":{"support":"unavailable","effortLevels":[]}}}
{"type":"sessionUpdate","data":{"sessionId":"a62a195d-...","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"pong"}}}}
{"type":"metadata","data":{"sessionId":"a62a195d-...","contextUsagePercentage":1.63,"meteringUsage":[{"value":0.00208,"unit":"credit"}],"turnDurationMs":1797}}
{"type":"runFinished","data":{"sessionId":"a62a195d-...","status":"success","stopReason":"end_turn","finalText":"pong","finalTextTruncated":false}}
```

The envelope is `runStarted` -> `sessionUpdate`/`metadata`* -> `runFinished`. `runFinished.finalText` is the complete answer. With `--v3` the same envelope is used (`"engine":"v3"`, 20 lines for one word) and adds `session_info_update` events: `turn_start`, `focus_update` with `status: in_progress|idle` and `activity.turnActive`, `turn_completion` (`elapsedTime`, credits), `turn_end`. One caveat on v3: **stderr is not empty** (about 900 bytes of `[INFO] kas.server.starting ...` log lines), so a parser must read stdout only.

Tool call as seen in stream-json (v2): `sessionUpdate:"tool_call"` with `kind:"execute"`, `title:"Running: echo approval-probe-ok"`, `rawInput.command`, `_meta.kiro.toolName:"shell"`; then `tool_call_update` with `status`.

### B3. Session / log files on disk. **Yes, two stores (observed)**

**v2 (default engine for `chat` and `acp`)**: `~/.kiro/sessions/cli/<uuid>.json`, `<uuid>.jsonl`, `<uuid>.lock` (about 310 sessions there).

- `.json`: `session_id`, `cwd`, `title`, `created_at`, `updated_at`, `session_state` (per-turn metadata incl. `model`, `turn_duration`, `metering_usage`, `context_usage_percentage`, `end_reason: "UserTurnEnd"`).
- `.jsonl` (append-only), one record per line, `{"version":"v1","kind":...,"data":...}`; kinds seen: `Prompt`, `AssistantMessage` (may contain a `toolUse` item), `ToolResults`:

```json
{"version":"v1","kind":"Prompt","data":{"message_id":"47a78f06-...","content":[{"kind":"text","data":"Reply with exactly one word: pong"}],"meta":{"timestamp":1793869402}}}
{"version":"v1","kind":"AssistantMessage","data":{"message_id":"799fd0c7-...","content":[{"kind":"text","data":"pong"}]}}
```

- `.lock` is `{"pid":62388,"started_at":"..."}` while a process owns the session. **Locks can go stale**: I found locks whose PID no longer existed (including ones left by my killed probes). Check the PID is alive.
- **The v2 files contain no "waiting for approval" record.** Only prompt, tool use, tool result. A file tail on v2 cannot see a pending approval.

**v3**: `~/.kiro/sessions/<cwd-hash>/sess_<uuid>/session.json` and `messages.jsonl`. The `<cwd-hash>` directory depends on the working directory (e.g. `de347c263edab73b` for PhantomDeck, `60c6fd7b7d3372a4` for `/tmp/kiro-probe`); I did not work out the hash function, so glob `~/.kiro/sessions/*/sess_*/`.

- `session.json` has `id`, `title`, `workspacePaths`, `modelId`, `autopilot`, `agentMode`, `createdAt`, `lastModifiedAt`, `status` (`in_progress` or `idle` observed).
- `messages.jsonl` records are `{"id","timestamp","payload":{"type":...}}`. Payload types seen: `user`, `turn_start`, `assistant`, `tool_call`, `tool_result`, **`pending_interaction`**, **`interaction_resolved`**, `session_metadata` (`contextUsage` percent), `usage_summary`, `session_event`, `turn_end`, `session_start`, `agent_note`, `ContextualHookInvoked`.

Approval records (real, from a CLI-created v3 session):

```json
{"id":"run_command_toolu_...-pending","timestamp":"2026-11-05T09:11:35.828Z","payload":{"type":"pending_interaction","interactionType":"tool_approval","toolCallId":"run_command_toolu_...","question":"uname -m","options":[{"optionId":"accept","kind":"allow_once"},{"optionId":"always-accept","kind":"allow_always"},{"optionId":"reject","kind":"reject_once"},{"optionId":"always-reject","kind":"reject_always"}],"executionId":"3bc257d6-...","consentRound":1}}
{"id":"run_command_toolu_...-resolved","timestamp":"2026-11-05T09:11:35.833Z","payload":{"type":"interaction_resolved","toolCallId":"run_command_toolu_...","outcome":"selected","selectedOption":"reject","executionId":"3bc257d6-...","consentRound":1}}
```

I confirmed with a 6-second hold that `pending_interaction` is **written to disk while the approval is still pending** (types on disk during the wait: `agent_note, user, turn_start, pending_interaction, assistant, session_metadata`; `session.json.status` was `in_progress` during the wait and `idle` after). So "pending = a `pending_interaction` with no later `interaction_resolved` for the same `toolCallId`".

**The v3 store is shared with the IDE.** The session this investigation ran in (an IDE chat, same store) appears in `kiro-cli chat --list-sessions` for the project directory and has the same `messages.jsonl` format, including a `tool_approval` record for one of my shell commands. So a file tail on v3 can observe IDE sessions as well as CLI ones. The IDE-only "ContextualHookInvoked" records show the user's hooks too.

### B4. Human approval of tool execution. **Yes, depends on mode (observed)**

| Mode | What happens | How a program sees and resolves it |
|---|---|---|
| `chat --no-interactive` (text or stream-json), nothing trusted | **No approval is possible.** The tool is auto-denied, the process still exits `0`. | text mode stderr: `[denied] tool permission approval is not supported in non-interactive mode. Use --trust-all-tools to auto-approve.` stream-json: `tool_call_update` with `status:"failed"` and `_meta.kiro.toolCallFailureReason:"permission_denied"`. To allow tools you must pre-trust them with `-a` or `--trust-tools=<names>` (ids not tested). |
| `kiro-cli acp` (v2) | Agent sends a JSON-RPC **request** `session/request_permission` and waits. Even `echo` asked. | Reply with `{"outcome":{"outcome":"selected","optionId":"allow_once"}}`. Options seen: `allow_once`, `allow_always`, `reject_once`. Params include `toolCall.title`, `rawInput.command`, and `_meta.trustOptions` (pattern choices for "always"). Allow: command ran (`acp-approval-ok`). Reject: `tool_call_update status:"failed"`, text "User denied tool execution". Both then ended with `stopReason:"end_turn"`. |
| `kiro-cli acp --agent-engine v3` | Same request method, **but only when the command is not already allowed** by `~/.kiro/settings/permissions.yaml`. Option ids differ: `accept`, `always-accept`, `reject`, `always-reject`. `_meta.kiro.command` and `_meta.kiro.consent` carry the command and capability. | Same reply shape with the v3 option id. Reject gave `status:"failed"`, "The user rejected this tool call." |
| Interactive TUI (`kiro-cli chat`) | **(untested)** I did not drive the TUI (needs a pseudo-terminal). |  |

Important v3 behavior I had to work around: on the first attempts, v3 **ran `mkdir`, `rm -rf` and a piped command with no prompt**, even after `session/set_config_option autopilot=off`. The cause was the user's `~/.kiro/settings/permissions.yaml` (321 lines, `shell` rule with 186 allow patterns including `mkdir *`, `rm *`, `echo *`, `shasum *`, plus `fs_write` with 56). Commands not on the list (`sw_vers`, `uname -m`) **did** prompt, with `autopilot` on **and** off, so in my tests `autopilot` did not change shell approval. I created two directories during this and removed both. Practical meaning: **which actions need a physical key press is controlled by that file, and "Always allow" most likely adds to it permanently (inferred, not triggered by me).**

### B5. ACP / JSON-RPC over stdio. **Yes (observed)**

`kiro-cli acp` speaks newline-delimited JSON-RPC 2.0 on stdin/stdout, protocol version 1. A client connects by spawning it and writing one JSON object per line:

```
-> {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,"clientCapabilities":{},"clientInfo":{"name":"x","version":"0"}}}
<- {"result":{"protocolVersion":1,"agentCapabilities":{"loadSession":true,...},"agentInfo":{"name":"Kiro CLI Agent","version":"3.0.0"}},"id":1}
-> {"jsonrpc":"2.0","id":2,"method":"session/new","params":{"cwd":"/abs/path","mcpServers":[]}}
<- {"result":{"sessionId":"...","modes":{...}}}
-> {"jsonrpc":"2.0","id":3,"method":"session/prompt","params":{"sessionId":"...","prompt":[{"type":"text","text":"..."}]}}
<- notifications: session/update (agent_message_chunk, tool_call, tool_call_update, ...)
<- REQUEST (agent -> client): session/request_permission   (answer with a result using the same id)
<- {"result":{"stopReason":"end_turn"},"id":3}
-> notification: {"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":"..."}}
```

Measured: `initialize` + `session/new` took 1.1 to 1.4 s; a full prompt with one approved tool call took 5 to 6 s. Observed behaviors:

- **Cancel works (v2):** `session/cancel` during `sleep 25` ended the prompt with `stopReason:"cancelled"` about 2 s later.
- **v3 flags:** `--model` is rejected with `--agent-engine v3` ("arguments not supported"), exit 2. Use `--agent`/session config instead.
- **v3 extras:** `session/set_config_option` (options seen: `mode` = vibe/spec/quick-spec/bug-fix/plan/autonomous/..., `autopilot`, `memoryReflection`, `contentCollection`), session capabilities `list`, `close`, `delete`, `fork`, `loadSession:true`, extension notifications `_kiro/sessions/changed` (carries `status: idle|in_progress`), `_kiro/mcp/status`, `_kiro/governance/state`. v3 stderr carries KAS log lines, so read stdout only.
- Extension methods use `_kiro/...` (v3) or `_kiro.dev/...` (v2) prefixes, e.g. v2 `_kiro.dev/commands/available`, `_kiro.dev/metadata` (`contextUsagePercentage`, `meteringUsage`).
- Official docs exist for this (page titles from search, not readable here because they render client-side): "ACP integrations" `https://kiro.dev/docs/acp/`, "ACP client migration" `https://kiro.dev/docs/cli/v3/acp-migration/`, "Headless mode" `https://kiro.dev/docs/cli/headless/`, "Permissions migration" `https://kiro.dev/docs/cli/v3/permissions/`. The search snippet for "What's new in V3" says ACP clients should use `kiro-cli acp --agent-engine=v3 --auth-method=cli`. I could not fetch page bodies, so none of this document's claims depend on them.

Other transports:

- **`kiro-cli serve --port N`** (observed): starts "ACP WebSocket server", prints `Connect with: kiro-cli --remote ws://<this-host>:N`. It listens on `*` (all interfaces, IPv6 wildcard). An HTTP GET returned 404 and a raw WebSocket upgrade returned `101 Switching Protocols` **with no credentials**. I stopped it. Treat it as a security risk on any shared network; stdio ACP does not have this problem. I did not exchange ACP messages over the socket (untested). `--remote` is not in `--help` (unknown).
- **`kiro gateway`** (IDE launcher, untested): HTTP on `127.0.0.1:39275` with a pairing PIN. IDE side.

### B6. Blockers

| Concern | Finding |
|---|---|
| Interactive TTY | **Not needed** for `chat --no-interactive`, `--output-format stream-json`, and `acp` (all run with `stdin=/dev/null` or pipes). The TUI itself needs one (untested). |
| Login | Required. Already logged in via Google (browser login, `kiro-cli login`). Tokens come from the CLI credential store (`--auth-method cli` is the default). A search snippet of the 2.0 changelog says headless CI can use a `KIRO_API_KEY` env var; **untested** (not set here). |
| Network | Model calls need network. Offline behavior **untested**. |
| Credits | Every probe spends credits: v2 haiku turn about 0.002 credit, v3 turns about 0.1 to 0.18 credit each. This whole investigation was a small number of credits (my estimate: 1 to 2). |
| Latency | One-shot process: 4 to 7 s. Persistent `acp` process: first prompt about 1.2 s setup, then each turn only model time. A long-lived ACP child is the better fit for a deck. |
| Side effects | Your IDE hooks run for CLI v3 sessions: `~/.kiro/hooks/mxkiro-bridge.json` (`UserPromptSubmit` -> `curl localhost:9848/.../working`, `Stop` -> idle) and a `PreToolUse` `kirocan-permission-prompt`. The `stream-json --v3` probe visibly fired `notify-bridge-working` and `notify-bridge-idle`. If PhantomDeck also listens, expect double signals from sessions it starts itself. |
| Concurrency | Multiple `kiro-cli acp` processes can run at once (several already do, launched with `--agent kirocrew-skill-view-...`, presumably by Kiro Crew; each holds a v2 `.lock`). |
| Engine split | v2 and v3 have different stores, option ids, and approval rules. A client must pick one or handle both. |
| Untested | Failure shapes (non-zero exit, auth expired, `runFinished.status != success`), TUI driving, `session/load`, `serve` ACP traffic, `/usage`/`/stats` output, `--cloud`. |

---

## Part C. Product surface

### C1. Likely valuable keys

| Capability | How (evidence) |
|---|---|
| Start a preset task | `session/prompt` on a held ACP session, or `chat --no-interactive`. Prompt text must be a preset or a dictated/snippet string (a Stream Deck has no keyboard). (observed) |
| Approve once / Deny | Reply to `session/request_permission` with `allow_once` (v3: `accept`) or `reject_once` (v3: `reject`). Needs PhantomDeck to **own** the ACP session. (observed) |
| Cancel / stop | `session/cancel`. Worked on v2 (`stopReason:"cancelled"`). v3 cancel untested. |
| Show last result | `runFinished.finalText` (stream-json), or last `AssistantMessage` in the `.jsonl`, or last `assistant` record in `messages.jsonl`. (observed) |
| Switch / resume session | `kiro-cli chat --list-sessions --format json` gives `sessionId`, `title`, `updatedAt`, `status`, `source`; `--resume-id <id> --no-interactive "<prompt>"` continued an earlier session (observed: it correctly answered "pong" from the previous turn). ACP `session/load` is advertised (`loadSession:true`) but untested. Note `--list-sessions` is per working directory. |
| Context left | `contextUsagePercentage` (v2) or `contextUsage.usagePercentage` (v3), emitted live. (observed) |
| Credits used this turn | `meteringUsage[].value` in `metadata`, `promptTurnSummaries[].usage` in v3. Per-turn only. A running account balance was **not found** in any command I ran (`/usage`, `/stats` untested). |
| Pick model / effort / mode | `--list-models -f json` (22 models on this account, each with `rate_multiplier`), `--model`, `--effort low..max`, v3 `mode` config option. `session/set_config_option` accepted `autopilot` (observed); changing `mode` itself untested. |
| Pick agent | `kiro-cli agent list`, `--agent <name>`, ACP `modes` list. (observed list; `~/.kiro/agents` holds 35 entries on this machine, so a deck needs a short pinned list.) |

### C2. Live state to reflect on the deck and in the ghost mood

| Ghost mood | Signal (how to detect) | Evidence |
|---|---|---|
| **idle** | v3: `session.json.status == "idle"`, `_kiro/sessions/changed status:"idle"`, `focus_update status:"idle"` / `turn_end`. v2/stream-json: `runFinished`, `session/prompt` response `end_turn`. No live ACP child = also idle. | observed |
| **working** | v3: `status:"in_progress"`, `activity.turnActive:true`, `turn_start`. v2: prompt request in flight, `agent_message_chunk` / `tool_call` updates arriving. | observed |
| **waiting for approval** | Best: the `session/request_permission` request arriving on the ACP stdio (instant, answerable). Passive: v3 `messages.jsonl` last record is `pending_interaction` with no `interaction_resolved` for its `toolCallId` (verified on disk during a hold). **v2 files cannot show it.** Note `session.json.status` stays `in_progress` while waiting, so status alone does not distinguish it. | observed |
| **error** | Tool failure: `tool_call_update status:"failed"` (+ `toolCallFailureReason`). Denied-by-headless: `permission_denied`. Cancelled: `stopReason:"cancelled"`. Process-level failure shapes (auth expired, network, bad exit codes) **not observed**; `--require-mcp-startup` documents exit code 3 for MCP failures. | partly observed |
| **needs attention (context)** | `contextUsage` rising toward the `summarizationThreshold` (80 in v3 metadata). Could drive a "worried" mood. | observed values, mapping is a suggestion |
| Other live fields | Current model, agent, mode, title (`session_info_update` / `focus_update`), running/paused workflows count (`activity.runningWorkflows`), tool being run (`tool_call.title`, shown on an approval key). | observed |

### C3. Things that do not map well to a single key press

| Item | Why |
|---|---|
| Free-form prompts | No keyboard. Only presets, snippets, or dictation (Muse had snippets and `⌥V`). Kiro CLI has `/voice` (untested). |
| "Always allow" / "Always deny" | Most likely writes a permanent rule into `~/.kiro/settings/permissions.yaml` (inferred: the file holds 186 shell patterns and was modified minutes before my probe; I did not trigger `always-accept` myself). Too easy to hit by accident on a physical key; put behind a long-press or leave out. |
| Approving when several sessions or requests are pending | One key cannot say which one. Needs a queue view and an explicit selection. |
| Approving a session PhantomDeck did not start | No inbound control channel found for a user-run TUI or the IDE. See verdict. |
| Reading output | A 72 px key cannot show an answer or a diff. Only a title, a one-line summary, or "open in terminal/IDE". |
| Spec / plan flows (`--mode spec`, `/plan`, `/goal`) | Multi-turn Q&A with clarifying questions; each step needs text. |
| `agent create/edit`, `mcp add`, `powers`, `settings`, `integrations`, `profile` | Configuration tasks with free-form arguments. |
| `login`, `logout`, `update`, `diagnostic`, `issue` | One-off, browser flows, or maintenance. |
| `crew` | Launches a different app (Kiro Crew). |
| `serve` | Opens an unauthenticated all-interface WebSocket. Do not bind to a key. |
| `/rewind`, `/compact`, `/context`, `/knowledge`, `/hooks`, `/prompts`, `/paste` | Interactive menus or text input; not tested; some need a selection UI. |
| Cloud sessions (`--cloud`) | Untested; sandbox lifecycle differs. |

---

## Reference comparison: Muse pattern vs Kiro

| | MuseDeck (`muse-runner.ts`) | Kiro CLI |
|---|---|---|
| Spawn and capture | `spawn(muse, [prompt])`, regex on stdout for "Approve changes? [y/N]" | `chat --no-interactive` works, but **cannot approve** (auto-deny). stdout regex is not needed. |
| Approval detection | Tail `~/.local/share/muse/sessions/*.jsonl` for `approval_wait.effect.started`, 150 ms | v3: tail `messages.jsonl` for `pending_interaction`. v2: **no equivalent record**. ACP: a typed JSON-RPC request. |
| Approval action | Keystrokes (`1` + Enter) into a live Terminal, or `stdin.write("y\n")` | **Reply to the JSON-RPC request.** No AppleScript or keystrokes, if PhantomDeck owns the session. |
| Cancel | `SIGTERM` | `session/cancel` (graceful, observed) |
| Weakness | Brittle text and keystroke injection | Cannot answer approvals in a TUI/IDE session that someone else started (no mechanism found). |

---

## Verdict

### 1. Can PhantomDeck drive the Kiro CLI by spawn + parse?

**Yes, for sessions PhantomDeck starts itself. Partly, for sessions started elsewhere.**

- **Most reliable approach: spawn a long-lived `kiro-cli acp` child over stdio (ACP JSON-RPC).** It is the only mode where all of the following were observed to work: send a prompt, stream the reply, see tool calls, receive a typed approval request, answer allow or deny, and cancel. No TTY, no scraping, no keystrokes. Per-turn latency after setup is just model time.
- **Stdout parse (`chat --output-format stream-json`)** is reliable and clean for fire-and-forget tasks and "last result", but it **cannot approve anything** (non-interactive auto-denies). It works only if the task's tools are pre-trusted with `--trust-tools`/`-a`, which removes the human gate, which defeats the point of the approval key.
- **Session-file tail** is the right *passive* signal for sessions PhantomDeck does not own (including IDE chats, since the v3 store is shared). On v3 it shows turn start/end and pending/resolved approvals. On v2 it cannot show approvals. It is read-only: it can show "waiting" but cannot answer.
- **Engine choice is open and is the user's call:** v3 gives richer state (`turn_start`, `focus_update`, on-disk `pending_interaction`) and is what the docs snippet recommends for ACP clients, but `--model` is not accepted on `acp` and its prompts depend on `permissions.yaml`. v2 prompted for everything I tried (including `echo`), has a simpler event set, and has no approval record on disk.
- **Do not use `kiro-cli serve`** unless it is bound and authenticated safely (it accepted an anonymous upgrade on all interfaces).

### 2. Proposed CLI keys (7)

| # | Key | What it does | State it shows |
|---|---|---|---|
| 1 | **TASK** | Sends a preset prompt (e.g. "fix failing test", "review diff") to the held ACP session. | idle -> working (ghost working); title of the current turn. |
| 2 | **APPROVE** | Replies `allow_once` (v3 `accept`) to the pending `session/request_permission`. | Flashes when waiting; shows the command or tool title from the request; greyed when nothing is pending. |
| 3 | **DENY** | Replies `reject_once` (v3 `reject`). | Same pending state as APPROVE; shows "denied" briefly, tool status `failed`. |
| 4 | **STOP** | Sends `session/cancel`. | Active only while working; shows `cancelled` after. |
| 5 | **LAST** | Shows the final answer's first line from `finalText` / last assistant record; press for the longer text or open the session in the terminal/IDE. | success / failed of the last turn; ghost returns to idle. |
| 6 | **SESSIONS** | Lists recent sessions (`--list-sessions -f json`) and resumes the chosen one (`--resume-id`). Can include IDE sessions from the shared v3 store as read-only status tiles. | Per session: title, `idle` / `in_progress`, a "waiting" badge from the file tail. |
| 7 | **CTX / CREDITS** | Displays context usage percent and the credits spent on the last turn; press to run `/compact` (untested). | Context %; worried mood when it nears the 80 % threshold. |

Not on the shortlist on purpose: "Always allow" (permanent rule), free-text prompt entry, spec mode, and anything under `agent`/`mcp`/`powers`/`settings`.

### Open decisions for the user

1. Engine: v2 (prompts for everything, no on-disk approval record) or v3 (richer state, shared store, depends on `permissions.yaml`).
2. Does PhantomDeck own its own Kiro CLI session (full control) or only observe existing ones (read-only)? Controlling a TUI someone already opened would need keystroke injection like Muse, which I did not test.
3. Whether to keep the user's IDE hooks (`mxkiro-bridge`, `kirocan-permission-prompt`) active while PhantomDeck spawns sessions, to avoid double signals.

---

## Appendix: what was left behind by this probe

- Scratch files in `/tmp/kiro-probe/` (a throwaway Python ACP script and captured output). Nothing was created inside the project except this file.
- 21 probe sessions under `~/.kiro/sessions/` for the working directory `/tmp/kiro-probe` (8 in the v2 store, 13 in the v3 store; titles like "Reply with exactly one word: pong"). They can be removed with `kiro-cli chat --delete-session <id>`.
- Two temporary directories `/tmp/kiro-probe-outside-dir` and `/tmp/kiro-probe-outside-dir2` were created by v3 commands that did not prompt (because of the allow-list). Both were removed.
- `kiro-cli serve` was started on port 18082 for one check and stopped; the port is no longer listening.
- The user's `mxkiro-bridge` hooks fired for several probe runs (working/idle pings to local ports 9848 and 9948).
