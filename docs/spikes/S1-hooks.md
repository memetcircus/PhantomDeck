# S1: Hook formats and session id

Date: 2026-11-06
Kiro IDE version: 1.4.86 (arm64, macOS)
Spec task: phantomdeck-core 1.5. Requirements 8.2, 8.5, 8.8, 11.3.

## Method

A throwaway listener on `127.0.0.1` logged only the JSON keys of each hook stdin payload, the `session_id` value and the event name. It never logged prompt text. Test hooks were installed in each location, all forwarding stdin with `curl` to the listener:

- `~/.kiro/hooks/<name>.json` (global, `"version": "v1"`, triggers `UserPromptSubmit` and `Stop`)
- `.kiro/hooks/<name>.json` (workspace, same v1 format)
- `.kiro/hooks/<name>.kiro.hook` (IDE hook file, `when.type` `promptSubmit` and `agentStop`, `then.type` `runCommand`)

The owner submitted prompts in Kiro IDE chats and waited for the turns to finish. The session id was then compared with the `sess_*` directory names under `~/.kiro/sessions/*/`.

## Answers

### 1. Which hook format does the IDE read from each location?

| Location | Format | Result |
| --- | --- | --- |
| `~/.kiro/hooks/*.json` | v1 (`trigger`, `action.command`) | Fires. Both `UserPromptSubmit` and `Stop` were received. |
| `.kiro/hooks/*.json` | v1 (same schema) | Fires. Both `UserPromptSubmit` and `Stop` were received. |
| `.kiro/hooks/*.kiro.hook` | `when` / `then` with `runCommand` | Did not fire. No request arrived for either `promptSubmit` or `agentStop` across the whole run, while the v1 files fired in the same turns. |

Notes:

- A global hook fires for every Kiro workspace, not only this one. During the run it also received events from sessions of other workspaces. The hook server must not assume that every event belongs to this project. The payload carries `cwd`, which can be used to filter.
- With a global and a workspace hook both installed, one turn produces one request per hook (two requests, a few tens of ms apart). Ship the hooks in one location only, or the hook server will see double signals.
- The `.kiro.hook` result is "not observed to fire in this run". It was not investigated further (for example whether it requires an IDE restart or a different schema). The project uses the v1 `.json` format in `.kiro/hooks/`.

### 2. Does the hook stdin carry `session_id`?

Yes. Every payload had these keys:

- `UserPromptSubmit`: `session_id`, `hook_event_name`, `cwd`, `prompt`
- `Stop`: `session_id`, `hook_event_name`, `cwd`

`hook_event_name` is `UserPromptSubmit` or `Stop`. The `prompt` key carries the user's prompt text on submit, so the hook server must never log it at info level.

### 3. Does that id equal the `sess_*` directory name?

Yes. The `session_id` value is the full directory name, including the `sess_` prefix (`sess_<uuid>`). For every session id seen in the run (three distinct sessions, across three different `<cwd-hash>` directories), exactly one matching `~/.kiro/sessions/<cwd-hash>/sess_<uuid>/` directory existed, containing `session.json` and `messages.jsonl`. The `id` field inside `session.json` is the same string. For the session of this workspace, the `<cwd-hash>` directory also identified the project, so the id can be used to find `messages.jsonl` by globbing `~/.kiro/sessions/*/<session_id>/`.

## Consequences for the spec

- Hook files go in `.kiro/hooks/*.json` with `"version": "v1"` (`UserPromptSubmit`, `Stop`). Do not rely on `.kiro.hook`.
- The hook server reads `session_id` from the body and may glob `~/.kiro/sessions/*/<session_id>/` for session health.
- Filter or tolerate events from other workspaces (use `cwd`).
- Expect duplicate events if the same hook is installed both globally and in the workspace.

## Cleanup

All `phantomdeck-spike-*` hooks were removed, the listener was stopped and its temporary files deleted. Foreign hooks (such as the owner's global bridge hook) were not touched.
