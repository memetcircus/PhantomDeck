# Phase 2 spike: CLI and IDE session signals

Date: 2026-11-14. Kiro IDE 1.4.178, kiro-cli 3.2.0 (both read with `defaults read /Applications/Kiro.app/Contents/Info CFBundleShortVersionString` and `kiro-cli --version`).

## Motivation

The owner approved this UX. IDE work drives the working screen and the ghost, and gets a warning-only approval alert. CLI work never touches the home working screen. It animates only inside the Kiro CLI drawer on its session card, and it badges the home Kiro CLI key while working or waiting for approval. CLI approvals are answered in the user's own terminal. This needs two signals: which kind of session a hook or a session file belongs to, and whether the IDE writes an approval record while it waits.

## Method

Passive reads only. No prompt was run and no credits were spent. Privacy: only key names, value types, record-type names, short enum values and counts were collected. No titles, paths, prompts or ids were copied.

- Scanned every `~/.kiro/sessions/*/sess_*/session.json` and `messages.jsonl` (glob, no hash computed): 374 session directories in 16 workspace stores, plus the v2 store `~/.kiro/sessions/cli/` (358 sessions).
- Ran `kiro-cli chat --list-sessions --all-cwds -f json < /dev/null`. It is read-only and starts no session.
- Read the repo hook files in `.kiro/hooks/` and the payload parsing in `packages/core/src/hooks/server.ts`. The repo keeps no hook log.
- Ground truth for "CLI-created v3 session" is weak. The probe notes (`docs/kiro-cli-probe.md`, B3) say the CLI-created v3 sessions came from the probe workspace store. That store holds 12 sessions, 10 of them with a `messages.jsonl`. It is the only CLI sample. Every other v3 session is treated as IDE, which is probable but not proven.

## Q1. Can a session file tell IDE from CLI?

Answer: no reliable explicit field. A weak heuristic exists.

### `session.json`

- Top-level keys seen across the 374 sessions (type): `schemaVersion` (string, always `1.0.0`), `dataModelVersion` (number), `id`, `title`, `createdAt`, `lastModifiedAt`, `specWorkflow` (string), `agentMode` (string), `workspacePaths`, `rootPaths` (array), `modelId`, `status`, `effortLevel`, `memoryConfigSource`, `workflowLaunch`, `rootConversationId`, `description` (string), `autopilot`, `backgroundExecution`, `titleSetByUser`, `semanticReviewEnabled`, `disableAutoCompaction`, `ftaEnabled`, `workflowsEnabled`, `specPlanEnabled`, `specSkipClarificationEnabled` (boolean), `memoryConfig`, `contextSnapshotModelDisplay`, `_meta` (object).
- `_meta.kiro` keys: `customAgents`, `policyPreset` (array), `settings`, `workflow`, `serverSession`, `executionTarget` (object), `shellType`, `modeId`, `modelId`, `effortLevel` (string).
- No key named `source`, `client`, `surface`, `origin`, `harness`, `engine` or `clientInfo` exists. `mode` appears only as `memoryConfig.mode` (`disabled`, `read_write`).
- `agentMode` values: `vibe`, `spec`, `quick-spec`, `bug-fix`, `kirocrew`, `kirocrew-lite`, `wf-coder`, `wf-planner`, `wf-workflow-creator`, `wf-code-reviewer`, `semantic_reviewer`. `status` values: `idle`, `in_progress`, `failed`. `shellType`: `zsh`.
- CLI sample (12 sessions) against the rest (362): every key in the CLI sample also appears in the rest. `agentMode` in the CLI sample is `vibe` only, which IDE sessions also use. `_meta.kiro.shellType` is absent in all 12 CLI sessions, but it is also absent in 92 of the other 362, so it does not separate them.

### `messages.jsonl`

- Top-level record keys: `id`, `timestamp`, `payload`. There is no top-level `type`. All types are in `payload.type`.
- `session_start` payload keys: `type`, `agentType`, `content`, `forcedRole`, `messageId`, and optionally `backgroundExecution`, `composition`, `agentPromptHash`, `steeringDocuments`. `agentType` values: `vibe`, `spec`, `quick-spec`, `kirocrew`, `default-v2`. It names the agent, not the client.
- Record types that appear only in the non-CLI sessions: `ContextualHookInvoked` (294 of 362 sessions), `steering_inclusion` (285), `tombstone` (31), `tool_revert` (4), `sub_agent_start` and `sub_agent_complete` (52). None of them appears in the 10 CLI sample sessions with a log.

### CLI listing

`kiro-cli chat --list-sessions --all-cwds -f json` returns 9 envelopes (`cwd`, `sessions`, `complete`) holding 358 sessions. Each session has `sessionId`, `source`, `title`, `updatedAt`, `messageCount`. The only `source` value is `v2` for all 358. It names the store version. The listing returned no v3 session (no `sess_` id), so it cannot label v3 sessions as CLI or IDE. This differs from the probe note that an IDE session appeared in the listing. That was on kiro-cli 3.0.0.

### Hook payload

- The two hook files forward stdin with `curl` and do not choose fields. The server (`packages/core/src/hooks/server.ts`) reads only `session_id` and `cwd`.
- The documented payload keys are `session_id`, `hook_event_name`, `cwd`, and `prompt` on submit (spike S1, Kiro 1.4.86). No origin field is documented. S1 logged keys only, so a missing field in the hook log is not proven absent for CLI v3 sessions. Nothing in the repo records the keys of a CLI-triggered hook.

### Conclusion for Q1

- No explicit IDE or CLI field exists in `session.json`, in `messages.jsonl`, in the CLI listing, or in the documented hook payload.
- Weak heuristic: a v3 session with no `ContextualHookInvoked` and no `steering_inclusion` record looks like CLI. Sample size is 10 CLI sessions, so do not rely on it. An IDE session that has not triggered hooks or steering also lacks these records (68 of the 362 non-CLI sessions have no `ContextualHookInvoked`).

### Fallback

PhantomDeck starts its own CLI work through `kiro-cli acp` and receives the session id from `session/new`. Treat a hook or log event as CLI only when its `session_id` matches an id PhantomDeck created, and as IDE otherwise. This needs no file field. It misses CLI sessions the user starts in a terminal. For those, the only passive signal is the weak heuristic above.

## Q2. Does the IDE write an approval record while it waits?

Answer: yes. The IDE writes the same records as the CLI.

Counts below use the `ide` group (the 294 sessions that contain `ContextualHookInvoked`, which only the IDE writes) against the 10 CLI sample sessions.

| Record (`payload.type`) | IDE | CLI sample |
| --- | --- | --- |
| `pending_interaction` | 524 in 70 sessions | 3 in 3 sessions |
| `interaction_resolved` | 524 | 3 |
| `tool_approval`, `permission`, `consent` as a type | 0 | 0 |

- `pending_interaction.interactionType` values: IDE `tool_approval` 471 and `user_input` 53. CLI `tool_approval` 3. The word `tool_approval` is a field value, not a record type.
- `pending_interaction` keys: `type`, `interactionType`, `toolCallId`, `question`, `options`, `executionId`, and optionally `consentRound`, `_meta`. Option `kind` values: `allow_once`, `allow_always`, `reject_once`, `reject_always`. `optionId` values: `accept`, `always-accept`, `reject`, `always-reject`.
- `interaction_resolved` keys: `type`, `toolCallId`, `outcome`, `executionId`, and optionally `selectedOption`, `consentRound`. `outcome` values: `selected`, `answered`, `cancelled`, `dismissed`.
- Pairing: in IDE sessions all 524 `pending_interaction` records have an `interaction_resolved` with the same `toolCallId`. There is no unresolved record in either group.
- Written while waiting: the gap between the two timestamps in IDE sessions has a minimum of 0.7 s, a median of 8.6 s and a 90th percentile of 288 s (524 pairs, 6 under 1 s). A record that was only written after the answer would show gaps near zero, as the 3 CLI rows do (median 0.005 s). So the pending record is written before the user answers. This is an inference from timestamps. It was not watched live.
- The `user_input` type is a question to the user, not a tool approval. A warning-only alert must filter on `interactionType` equal to `tool_approval`.

### Conclusion for Q2

An unresolved `pending_interaction` with `interactionType` `tool_approval` in an IDE session file is a usable waiting-for-approval signal. A live hold test is still recommended to confirm the file is written during the wait on 1.4.178.

## Live IDE approval test (owner, 2026-11-14)

Kiro IDE 1.4.178.

- Method: a read-only logger polled the IDE session `messages.jsonl` files once per second. It counted `tool_approval` `pending_interaction` records with no later `interaction_resolved` for the same `toolCallId`. The owner opened a new IDE session in Supervised mode and asked Kiro to run `sw_vers`. An earlier `ls` request ran without an approval prompt, likely because `ls` is trusted.
- Result: the approval prompt appeared at about 17:47. The open-approval count for that session went from 0 to 1 at 17:47:52. The owner approved about 30 s later. The count went back to 0 at 17:48:25, followed by `tool_result` and `turn_end`. So the IDE writes `pending_interaction` live, before the user answers, and writes `interaction_resolved` when they answer.
- Q2 answer: yes, confirmed live.
- Detection note: while the approval was open, the last record in the file was `session_metadata`, not `pending_interaction`. Detection must count unresolved pending records by `toolCallId` and must not check the type of the last record. Filter on `interactionType == "tool_approval"` to exclude `user_input`.
- Latency: detection took about 4 to 5 s from the prompt appearing. The owner's time is approximate.
- Q1 (IDE or CLI) is still open. The next candidate is the PID in the files under `~/.kiro/session-leases/`.

## Open questions

1. Is the ACP `sessionId` from `session/new` on v3 equal to the `sess_<uuid>` directory name? Not tested here, because it needs an `acp` session.
2. What keys does a hook payload carry when a CLI v3 session triggers the hook? Not recorded anywhere in the repo.
3. The CLI sample is 10 sessions from one workspace. The heuristic in Q1 needs more CLI sessions before it can be trusted.
4. Is `kiro-cli` 3.2.0 listing only the v2 store intended? The probe note on 3.0.0 said the listing included an IDE session.

## Manual test for the owner (Q2 live check)

Do not run this from an agent. Use a throwaway workspace.

1. In Kiro IDE, set the session to supervised mode (autopilot off) and make sure shell commands are not in the trusted list.
2. Ask the agent to run a harmless shell command, such as printing the current date.
3. When the approval prompt appears, leave it unanswered for about 30 s.
4. During the hold, ask the agent for a follow-up read of that session's `messages.jsonl`. Check only the record types: the last record type should be `pending_interaction` with `interactionType` `tool_approval`, and no `interaction_resolved` with the same `toolCallId` yet. Also read `session.json` `status`.
5. Approve or deny. Read the file again: an `interaction_resolved` with the same `toolCallId` should now follow.
6. Record the Kiro IDE version and the result in this file.

## Q1 follow-up: session leases and processes (2026-11-14)

Read-only. No prompt was sent and no `kiro-cli` was started by the spike. Versions: Kiro IDE 1.4.178, kiro-cli 3.2.0, iTerm2 3.7.7. Session ids are redacted as A, B, C.

### Lease spike method

1. `ps -axo pid,ppid,tty,comm,args`, filtered to `kiro-cli`, printing only pid, ppid, tty and comm.
2. Listed `~/.kiro/session-leases/`. Read each lease as JSON and recorded key names and value types only.
3. For each lease pid: `ps` for liveness, comm and the parent chain (comm only). Compared the lease file name with the `sess_*` directories.
4. For each `kiro-cli` lease: tty of the owning `kiro-cli` process, files in the session dir, and `lsof -p` filtered to `.kiro/sessions`.
5. `osascript` read-only tty listings for iTerm2 and Terminal.app. No window was activated.

### Findings

- Three `kiro-cli` processes were running, on ttys002 (two) and ttys006 (one). Their args contain no `chat` and no `acp`: a plain interactive `kiro-cli` is the chat.
- `session-leases/` held 73 files: 72 named `sess_<uuid>.lease` and 1 named `<uuid>.lease`.
- Every lease is a JSON object with the same keys: `v` (int), `pid` (int), `parentPid` (int), `instanceId` (str), `hostId` (str), `acquiredAt` (str), `token` (str), `clientName` (str).
- `clientName` takes two values: `kiro-ide` (70 leases) and `kiro-cli` (3 leases).
- The lease file name equals the `sess_*` directory name for 72 of 73 leases. The one `<uuid>.lease` has no matching directory.
- `kiro-ide` leases: 11 have a live pid. Its comm is `Kiro Helper (Plugin)` and its parent is `Kiro`. 59 are stale (pid dead). `parentPid` matches the live parent for the live ones.
- `kiro-cli` leases: all 3 live. The lease pid is a `node` process. Its parent chain is `node > bun > kiro-cli > -zsh`. The lease `parentPid` matches. The `node` process has no tty (`??`); the `kiro-cli` ancestor has one.
- A, B, C map to `kiro-cli` pids with ttys002, ttys002 and ttys006.
- `session.json` has the same key set for IDE and CLI sessions (including `_meta` with the single key `kiro`). `agentMode` is not a discriminator.
- A `.lock` file exists in the session dir only for the 3 CLI sessions (0 of 70 IDE sessions). It is JSON with keys `pid` (int) and `started_at` (str). This agrees with the v2 note that locks can be stale, so check the pid.
- Unprompted CLI sessions: A and B contain only `.lock` and `session.json`, with no `messages.jsonl`. Both have a lease and a directory already. So the lease and directory exist before the first prompt. C has a `messages.jsonl` with 1 line. The spike cannot prove that A and B were never prompted; no messages exist.
- `lsof -p` on the lease pid showed 0 open files under `.kiro/sessions` and 0 under `session-leases` for all three. The process does not hold the session dir open, so `lsof` does not help.
- tty listings: iTerm2 returned `ttys006`. Terminal.app returned `ttys002` and `ttys000`. So C is in iTerm2, A and B are in Terminal.app. The kiro-cli tty matches a listed session tty in both apps. The two `kiro-cli` processes on ttys002 share one parent; why there are two was not checked.

### Conclusion

- Kiro IDE vs `kiro-cli`: **yes.** `clientName` in the lease is the direct signal. A `.lock` in the session dir and a process chain through `kiro-cli` agree with it. Stale leases (dead pid) must be ignored.
- Lease to running process: **yes.** The lease `pid` and `parentPid` are live.
- `kiro-cli` to terminal tab: **yes for iTerm2 and Terminal.app** with this chain: lease pid, walk parents to the `kiro-cli` process, read its tty, match `tty of session` (iTerm2) or `tty of tab` (Terminal.app). One case is untested: two `kiro-cli` processes on one tty. Then the tty alone is ambiguous, and the lease pid chain must pick the process.
- Focusing the matched tab was not tested. The spike only read.

### Still needs the owner

- Open `kiro-cli` in a fresh iTerm2 tab without typing. Rerun the lease and `.lock` check to confirm the unprompted case on a known-unprompted session.
- Explain or reproduce the two `kiro-cli` processes on ttys002.
- Confirm that other terminals (not iTerm2 or Terminal.app) are out of scope.

## Q1 follow-up 2 (2026-11-14)

Read-only. No prompt was sent, and the spike did not start `kiro-cli`. The owner opened a new iTerm2 tab, ran `kiro-cli` and typed nothing. Session ids are redacted.

### Answers

1. The newest `kiro-cli` process (pid P0) is on `ttys007`. iTerm2 lists `/dev/ttys007` and no other tty. So the tab matches by tty.
2. Unprompted case: yes, a lease exists. The chain is `node` (lease pid) > `bun` > `kiro-cli` (P0) > shell. The `kiro-cli` start was T. The `bun` started at T+7 s, the lease `node` at T+13 s, and the lease `acquiredAt` at about T+15 s. The `.lock` `started_at` was about 1.5 s after the lease.
   - The session dir exists and holds only `.lock` and `session.json`. There is no `messages.jsonl`.
   - So the deck can see an unprompted CLI session about 15 s after the process starts, with no prompt needed. Until then only the bare `kiro-cli` process exists, with no lease.
3. The two `kiro-cli` processes on `ttys002` could not be reproduced. They were gone, and only one `kiro-cli` process exists on `ttys007`. The doc has no evidence for why there were two (a second instance or a helper). Do not guess.
   - The `.lock` `pid` is the `bun` process, not the lease `node` pid. Both are descendants of the same `kiro-cli`.
   - `kiro-cli` args never contain a subcommand for the interactive chat.
4. Stale data: 0 of 1 `kiro-cli` leases have a dead pid. The 3 `kiro-cli` leases of the earlier spike are gone, so a lease is removed when its process exits. The `.lock` pid is alive and agrees with the lease (same `kiro-cli` ancestor). Their pids differ, so compare through the ancestor, not by equality.

### Matching rule

1. Read leases with `clientName` equal to `kiro-cli`. Skip a lease whose pid is dead.
2. Walk the lease pid's parents to the topmost process whose comm is `kiro-cli`. If several `kiro-cli` ancestors exist, take the one nearest the shell.
3. Take that process's tty and match `tty of session` (iTerm2) or `tty of tab` (Terminal.app).
4. A `kiro-cli` process on a tty with no live lease is not a session yet (startup, or the lease is not written). Show nothing for it.
5. Two processes on one tty resolve through step 2: each lease picks its own ancestor, so the tty is a result and never the key. Two live leases that resolve to one tty are ambiguous, and the deck must not focus either.

### Still open

- Why two `kiro-cli` processes shared `ttys002`. Needs the owner to reproduce, for example by running `kiro-cli` twice in one tab.
- The 15 s delay between process start and lease is one sample.

## Q1 follow-up 3: past CLI sessions (2026-11-14)

Read-only on the owner's data. No prompt, `session/new` or `session/load` was sent, no window was touched, and no credits were used. Versions: `kiro-cli` 3.3.0. Session ids are redacted (A is the unprompted session the owner quit).

### Part 1: closed sessions on disk

1. After `/quit`, the lease for A is gone. The `sess_*` directory for A still exists and holds only `session.json` (last modified at the quit time). The `.lock` file was removed on quit. No `messages.jsonl` was created.
2. So an unprompted CLI session is kept on disk after quit, not deleted.
3. Across all v3 session directories (380 named `sess_*` and 197 named by a bare uuid, 577 in total): 0 contain a `.lock`. The `.lock` is a running-session marker only. It cannot identify past CLI sessions. The 15 `.lock` files that still exist are `.index/.lock` files, one per workspace hash directory, not per session.
4. The three `<uuid>.lock` files in the v2 store (`~/.kiro/sessions/cli/`) all have a dead pid. They are stale.
5. A static marker does exist. `session.json` has `_meta.kiro.executionTarget` (object with the key `kind`, value `local`) in exactly 5 of the 380 `sess_*` sessions, and in no session of the other 120+ shapes. The 5 are the CLI-created sessions in this store (A and 4 more). The other CLI-only trace is `~/.kiro/sessions/cli/sess_<uuid>.history` (input history), present for 4 of the 5, including A. The fifth CLI session has neither history nor messages (it was never prompted or its history was never written).
6. Conclusion: past CLI sessions can be told apart from IDE sessions on disk, but only by a heuristic. The marker is `_meta.kiro.executionTarget`, seen in 5 sessions. It is not a documented client field. IDE sessions in the sample lack it, and the 70 IDE leases matched sessions that lack it. Treat it as supporting evidence, not a contract. Sample size is small. Also, `session.json` has `title` (str), `createdAt` and `lastModifiedAt` (str), and `workspacePaths` (list), so name, last used and cwd are all on disk.

### Part 2: ACP `session/list` (credit-free)

`kiro-cli acp --agent-engine=v3` was spawned from a throwaway script with pipes. Only `initialize` and `session/list` were sent. The agent sent no request to the client. stderr was discarded.

- `initialize` took 1.4 s. `agentCapabilities` keys: `loadSession` (bool), `promptCapabilities`, `mcpCapabilities`, `sessionCapabilities`, `_meta`.
- `sessionCapabilities` has `list` (empty object), `close`, `delete` and `fork`. `_meta.kiro` has `sessionList` (bool), `sessionSources` (`local`, `remote`), `sessionListScopes` (`workspace`, `user`), `executionTargets` (`local`, `cloud-sandbox`) and other flags.
- `_meta.kiro.extensionMethods` lists 44 names. Session related: `_kiro/session/context`, `compact`, `export`, `history`, `delete`, `rename`. The rest are memory, workflow, permissions, configuration, job, knowledge, code intelligence, environment and source provider methods.
- `session/list` with `cwd` set to the project directory returned 113 sessions in 0.10 s. Without `cwd` it returned 577 in 0.07 s, across 16 distinct `cwd` values. 577 equals the number of v3 session directories on disk, so every session is listed, including the 63 that have no `messages.jsonl`.
- The result object has one key, `sessions`. There is no `nextCursor` and no paging. A `limit` param of 5 was ignored (577 returned).
- Scope: passing `scope` (`workspace`, `user`, or an invalid value) or `_meta.kiro.scope` changed nothing. With no `cwd` the call already lists all scopes. The `workspace` / `user` values are advertised but no parameter that uses them was found. This is a finding, not proof that none exists.
- Item keys and types: `sessionId` (str), `cwd` (str), `title` (str, never empty), `updatedAt` (str, 24 characters), `_meta.kiro` with `modeId` (str), `policyPreset` (list of str), `agentMode` (str), `createdAt` (str), `source` (str), `executionTarget` (object with `kind`) and `status` (str).
- Order: newest `updatedAt` first, in both calls. No duplicate ids.
- IDE sessions are included. All 70 session ids that have a lease (all `kiro-ide`) are in the list.
- No client field. `source` is `local` for all 577 items. `executionTarget.kind` is `local` for all. `status` is `idle` for 574 and `failed` for 3, and it is `idle` for the 11 live IDE sessions, so `status` does not show running. The list therefore cannot tell CLI from IDE, and cannot tell live from past. The 5 CLI sessions are all in the list.
- The process exited with code 0 after stdin closed (no SIGTERM needed). After the run: no new `sess_*` directory (380 before and after), the lease list was identical, no `kiro-cli acp` process remained, and no `usage_summary` or credit use happened (no prompt was sent). The /tmp script and outputs were deleted.

### Recommendation

- Live CLI sessions: keep the lease rule from the earlier sections (`clientName` is `kiro-cli` and the pid is alive).
- Past CLI sessions: read the v3 session directories directly, as the lease spike did, and keep a session as CLI when `session.json` has `_meta.kiro.executionTarget`. Use `title` for the name, `lastModifiedAt` for last used and `workspacePaths[0]` for cwd. This needs no child process and costs nothing.
- Use ACP `session/list` only as a cross-check or if the deck already runs `kiro-cli acp` for a CLI task. It returns the same name, last used and cwd (`title`, `updatedAt`, `cwd`), sorted and without paging, but it has no client field, so it cannot select CLI sessions alone. Join it with the disk marker or with leases by `sessionId`.
- Filter to the current workspace by `cwd` (ACP) or `workspacePaths` (disk), as the owner's `/sessions` screen does.
- Do not use `status`, `.lock` or `source` to classify a session.

### Still open after follow-up 3

- Whether `executionTarget` marks every CLI session (5 samples). A fresh CLI session after a Kiro update would confirm it.
- Whether `session/list` accepts a documented scope parameter. None was found by trial.
- Whether a 6th `sess_*` without the marker exists that came from the CLI (older CLI versions). The 4 `.history` files all belong to marked sessions.

## CLI working signal (2026-11-14)

Question: how can the deck tell that a terminal `kiro-cli` session is working or idle, now that core ignores hook signals from CLI sessions (29ae31d)? For the WORKING card in the phantomdeck-cli spec (requirements.md open question 9).

Method: read-only. `date` (Sat Nov 14 21:41 +03 2026), `kiro-cli --version` (3.3.0). No prompt sent, nothing typed. Sources: 7 v3 sessions with `_meta.kiro.executionTarget` (4 have `messages.jsonl`: 1 live, 3 past), plus all 381 `sess_*` directories for counts only. One live CLI lease exists (`clientName` `kiro-cli`, live pid, tty `ttys002`, started about 1 h earlier); it matches the live session by creation time. The 3 other past sessions are used as samples. Only record type names, enum values, counts and times are recorded here.

### Working-signal findings

1. **Turn records.** Every record has `id`, `payload`, `timestamp` (ISO string). `payload.type` is the record type. In the 4 CLI sessions with messages (10 turns), each user turn is `user`, `turn_start`, then `ContextualHookInvoked` and `agent_note`, then `assistant`, `session_metadata` (`contextUsage`), `usage_summary`, `session_event` (`category` `session_pause`) and `turn_end`. `turn_start` and `turn_end` carry `executionId`, `turnId` and `boundarySource` (`observed`). `turn_end` also carries `stopReason`, and `usage_summary` carries `status` and `elapsedTime` (ms).
2. **Pairing, whole store (381 sessions).** `turn_start` never arrives while another turn is open (0 cases). One session ends with an open turn: an IDE session whose turn was running during this spike, so a running turn does show as `turn_start` with no later `turn_end`. Two `turn_end` records have no start (old files, cause unknown). `stopReason` values: `end_turn` 3003, `cancelled` 396, `error` 98, `tool_use` 20. `usage_summary.status`: `success`, `aborted`, `failed`.
3. **Interrupt.** The live CLI session has 2 turns the user interrupted. Each ends with `turn_end` `stopReason` `cancelled` (and `usage_summary.status` `aborted`) 0.5 to 2 s after `turn_start`. So an interrupted turn is closed, not left open. A process killed mid-turn was not observed (no such session exists). It would leave an open `turn_start` with a dead lease pid.
4. **Records inside a turn.** In the whole store, `tool_call` and `tool_result` (17870 pairs), `sub_agent_start` (294), and `pending_interaction` with its `interaction_resolved` (541 pairs) all occur between `turn_start` and `turn_end`. 58 `tool_call`/`tool_result` pairs fall outside a turn (older files). The CLI sessions here had no tool calls, no sub-agents and no approvals, so CLI behavior for those is inferred from the IDE-shaped files in the same v3 store. A pending approval is inside an open turn.
5. **`session.json` fields.** No field named `activity`, `turnActive`, `state` or `running` exists. `status` is the only candidate. Value set over 381 sessions: absent 66, `idle` 311, `failed` 3, `in_progress` 1. The one `in_progress` is the IDE session with the open turn above, with `session.json` and `messages.jsonl` last written at the same moment. Each `failed` session's last turn ended with `stopReason` `error`. In all CLI sessions `status` is `idle` once a turn has finished, and absent before the first turn. No CLI session was captured during a turn, so `in_progress` for the CLI is unproven. `lastModifiedAt` is a string. It equals the last write to the session (it can run ahead of `messages.jsonl`, for example after `/tangent`), so it only shows activity, not state.
6. **Live writes.** The last record `timestamp` equals the file mtime within 2 ms in all 4 CLI sessions, and `session.json` `lastModifiedAt` is within 15 ms. So records are appended as they happen. `turn_start` is written in the same instant as the `user` record, so a 1 s poll sees it within about 1 s. Past files cannot show write timing inside a turn. The live test below does.
7. **Compaction.** `/compact` produced a `tombstone` record (`kind` `summarization`) followed by one `assistant` record. There is no `turn_start` or `turn_end`, so compaction is invisible to the turn rule. It took no more than a few seconds here (not measured).
8. **Tangent.** `/tangent` creates a new `sess_*` directory with `parentSessionId` in `session.json`, no `executionTarget` marker, and one `assistant` record, no turn records. It does not change the parent's `messages.jsonl`. Whether the CLI process now writes to the new directory when the user types in the tangent is untested. The deck must not assume the marked session is the active one.
9. **A `user` record with no `turn_start`.** One marked session (never completed a turn) has only a `user` record. A turn is not guaranteed to start.

### Rule

working = a live `kiro-cli` lease AND the last `turn_start` or `turn_end` record in the session's `messages.jsonl` is `turn_start`. waiting for approval = working AND an unresolved `pending_interaction` (`interactionType` `tool_approval`) exists. If the lease pid is dead, the state is idle, whatever the file says. If `session.json` `status` is `in_progress`, treat it as supporting evidence only.

Confidence: high that the turn rule is correct for finished turns and interrupts (10 CLI turns, 3000+ turns in the store, 0 anomalies of the open-while-open kind). Medium that a running CLI turn looks the same as the running IDE turn seen here, because no CLI turn was captured while running. Not covered: compaction, a process killed mid-turn, and the tangent case.

Poll cost: read the file tail only, not the whole file. A turn can be open for minutes, so keep the last seen state between polls.

### Owner test (needs one real prompt, about 0.1 to 0.2 credits)

Logger prepared at `/tmp/cli-working-logger.py` (not started, not in the repo). It reads only. It writes `/tmp/cli-working-log.tsv` with time, lease alive, `status`, age of `messages.jsonl`, counts of `turn_start` and `turn_end`, last record type, open-turn flag and unresolved approval count.

1. In a spare terminal run `python3 /tmp/cli-working-logger.py &`, with the `kiro-cli` session already open and idle. It picks the most recently modified marked session. After `/tangent`, pass the session directory as the first argument.
2. In the `kiro-cli` tab send one prompt that makes Kiro run a command needing approval (for example ask it to list the current directory with a shell command). Leave the approval pending for about 10 s, approve it, wait for the answer. Then send a second prompt and press Ctrl+C after 2 s.
3. Stop the logger (`kill %1`) and check the log: the open-turn flag should be 1 from the prompt until the answer finishes, the unresolved count should be 1 during the wait, `status` should be `in_progress` or `idle` (record which), and the flag should return to 0 after Ctrl+C. Report the lines where these change.
