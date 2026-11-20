# Spike: session tab signal (Phase 2)

- Date: 2026-11-14 (+03), run with `date` before writing.
- Kiro IDE: 1.4.178.
- Question: does Kiro IDE write anything to disk when the user switches between existing chat session tabs?
- Status: confirmed on Kiro 1.4.178 (logger run, 2026-11-14 14:09 to 14:14). The signal is undocumented internal state.

## Method

1. Step 1 took a baseline of file path, size and mtime for `~/.kiro/` (no `node_modules`) and `~/Library/Application Support/Kiro/` (no `CachedData`, `Cache`, `Code Cache`, `GPUCache`). Taken at 14:01:46.
2. The owner stayed idle before 14:05, then switched between existing session tabs 3 to 4 times between 14:05 and 14:06. No prompt was sent.
3. Step 2 took a second snapshot at about 14:06:46 and diffed it against the baseline at one-second mtime resolution.
4. For SQLite files, a copy was read with `sqlite3` and only key names, value lengths and value shapes were inspected. The copies were deleted afterwards.

Session ids and workspace hashes are not recorded here. Values, titles and prompt text were not recorded.

## Diff summary

- Files in baseline: about 64,500. Deleted: 0. New: 3. Changed (size or mtime): 26.
- Before 14:05 (noise baseline): a sub-execution log, a session-index file, Git and Dawn/Graphite cache files, and one new `session.json`.
- Inside the window (14:05:00 to 14:06:59), after removing noise:
  - one session's `session.json` (14:05:22)
  - the workspace `state.vscdb` (14:06:01)
  - the workspace `.index/index.json` (14:06:39)
  - the global `state.vscdb` (14:06:40)
  - nine `session-leases/*.lease` files (all at 14:06:46)
- Known noise inside the window: this agent's own `messages.jsonl` and `session.json`, `security_events.jsonl`, MCP and Kiro logs, the renderer log, and one new sub-execution file.
- No file was deleted. No file after 14:07 was treated as a candidate.

## Candidates

### Workspace `state.vscdb`, key `kiro.kiroAgent` (strong)

- The value is JSON (about 1.2 KB) with the keys `activationAttempts`, `firstTimeProject`, `sessionPanels.entries` and `sessionPanels.focused`. These are flat keys: `sessionPanels.focused` is one key whose name contains a dot, not a nested object. SQLite path: `$."sessionPanels.focused"`. In Node: `value["sessionPanels.focused"]`.
- `sessionPanels.focused` is a string holding a `sess_<uuid>` id. It matches an existing session directory.
- `sessionPanels.entries` is a list of 8 objects with the keys `id`, `title`, `location` and `source`. The focused id is entry 4 of 8.
- The file's mtime (14:06:01) falls inside the window.
- At read time the focused id was the session whose `messages.jsonl` was written most recently, which is this agent's session. That fits an owner who ended the switches on this chat.
- Confirmed by the logger run below: the value follows every switch.

### Global `state.vscdb`, key `agentFocus.lastActiveSession` (maybe)

- The value is a single `sess_<uuid>` string (41 characters). It matches an existing session directory, but that session's newest file is old (10:58), so the value does not match the session focused in the workspace entry.
- It is global, so it follows the last active session across all windows and workspaces. It does not identify the tab of one workspace window.
- The global `state.vscdb` mtime (14:06:40) is inside the window but also close to this agent's own writes.

### Workspace `.index/index.json` (no)

- Top-level keys: `schemaVersion`, `walkedAtMs`, `dirMtimeMs`, `dirNamesHash`, `entries`, `stamps`.
- Each entry has `id`, `title`, `agentMode`, `createdAt`, `lastModifiedAt`, `workspacePaths`, `rootPaths`, `status` and `_meta`.
- No field looks like an active, focused or last-active marker. Only two entries had `lastModifiedAt` inside the window: the idle session touched at 14:05:22 and this agent's session (in progress).
- The mtime moved because the index is rewritten when a session changes, not because of a tab switch.

### One session's `session.json` at 14:05:22 (no)

- Only `session.json` changed, with no `messages.jsonl` change. It happened once in a window with 3 to 4 switches, so it does not track each switch.

### `session-leases/*.lease` (no)

- Structure: `v`, `pid`, `parentPid`, `instanceId`, `hostId`, `acquiredAt`, `token`, `clientName`. No active or focused marker.
- Nine leases were rewritten in the same second (14:06:46), and others carry older timestamps. That is a timer refresh of every session held by the window, not only the sessions the owner switched to.

## Logger result (2026-11-14, Kiro 1.4.178)

A shell loop read the workspace `state.vscdb` once per second for five minutes: the file mtime and a short hash of `sessionPanels.focused`, through `sqlite3 -readonly`. No read failed or hit a busy database (0 errors in 289 samples). Journal mode of the file is `delete`. Session labels are redacted; the same letter means the same session.

| Time of switch | Action | Focused after | File mtime after | Value changed seen at |
| --- | --- | --- | --- | --- |
| before 14:09 | none (baseline) | A | 14:06:01 | n/a |
| 14:11 | switch to an existing tab | B | 14:11:23 | 14:11:23 |
| 14:12 | switch to an existing tab | A | 14:12:02 | 14:12:03 |
| 14:13 | New Session | C (folder not on disk yet) | 14:13:16 | 14:13:17 |
| 14:14 | switch | D | 14:14:18 | 14:14:18 |
| 14:14 | switch | B | 14:14:22 | 14:14:23 |
| 14:14 | switch | A | 14:14:25 | 14:14:26 |

- Every switch rewrote the file and changed the value within about one second.
- A New Session gets its id at once. Kiro writes its session folder only on the first prompt.
- Not measured: behavior with several Kiro windows on different workspaces, and flush timing under load.

## Owner deck check (2026-11-14)

On Kiro 1.4.178 and the Stream Deck MK.2, the owner confirmed after commit 5fb62de:

- Stats follows tab switches within 1-2 s.
- A new tab shows `--` until its first prompt.
- The working session wins during a prompt, and Stats returns to the focused tab after Stop.
- Reopening Stats shows the current tab.
- Not tested: several Kiro windows.

## Conclusion

- Reliable signal of the active session tab: **confirmed on 1.4.178**.
- Source: workspace `state.vscdb` (`~/Library/Application Support/Kiro/User/workspaceStorage/<workspace hash>/state.vscdb`), table `ItemTable`, key `kiro.kiroAgent`, flat JSON key `sessionPanels.focused`.
- How to read it: open the file read-only with SQLite, select the value for that key, parse JSON and read the key. The `<workspace hash>` folder is found by matching the folder URI in `workspace.json`, never by computing the hash.
- Polling cost: compare the file mtime and query only when it changed. The value is about 1.2 KB.

## Risk

- Every signal here is undocumented internal state. The key names, the JSON shape and the write timing can change in any Kiro update, and nothing in Kiro's documentation promises them.
- The reader must fail closed: if the key, field or JSON is missing or invalid, report "unknown" and show no active session.
- A session id from this signal must be validated before use. It may name a session whose directory does not exist yet (a New Session); that is not an error.
- Recheck after every Kiro update (listed in `docs/release-checklist.md`).

## Owner live test: tab list and tab order (2026-11-20)

- Kiro IDE 1.4.236, kiro-agent 1.1.1056.
- Workspace `state.vscdb`, table `ItemTable`, key `kiro.kiroAgent`, flat JSON keys `sessionPanels.entries` (array of `{id, title, location, source}`; 5 entries, all with location `sidebar`) and `sessionPanels.focused`.
- The visual tab order equalled the order of `sessionPanels.entries`.
- Next Tab (Cmd+Opt+Right, chat focused) moved the focus to the next entry. Next Tab on the last entry wrapped to the first.
- Not tested: Previous Tab wrap, editor-located sessions, several Kiro windows, reordered tabs.
- Use: the Sessions key jumps to a waiting session's tab with Next Tab and Previous Tab presses and checks `sessionPanels.focused` after each one.
