# Spike: reading Kiro Crew Bots state from the local Gateway

Moved from the agent notes on 2026-11-20 and cleaned of personal paths and credentials.

Date: 2026-11-18 (from `date`). Read-only. Kiro Crew 0.12.2 (`kirocrew --version`, and `GET /api/status` → `version: "0.12.2"`), Gateway on `http://localhost:5476`.

Source root cited below as `$K` = `/Applications/KiroCrew.app/Contents/Resources/backend-dist/kirocrew-backend-arm64/lib/python3.12/site-packages/kiro_crew`.

## Summary

| # | Question | Answer | Live? |
| --- | --- | --- | --- |
| 1 | List Bots | `GET /api/members` → `{"members": [...]}`, one row per Bot with `name`, `slug`, `slot_key`, `running`, `display_name`, `dashboard_created`, `has_dm_message`, `last_active_ts`. The Bot thread **is** in `GET /api/chat/slots`, with `mode: "member"` and `surface: "member"`. | Yes |
| 2a | Bot thread running a turn | `running` on the `/api/members` row, or `running` on the Bot thread's row in `/api/chat/slots`. | Yes (value `false`) |
| 2b | Bot or worker waiting for approval | Bot thread: `pending_approval` (plus `pending_approval_info`) on its `/api/chat/slots` row. Workers: `status: "needs_approval"` / `group: "approval"` in `GET /api/chat/slots/<bot slot_key>/crew-workers`. | Endpoint live; the approval state itself was not observed (no worker existed) |
| 2c | Worker count and states | `GET /api/chat/slots/<bot slot_key>/crew-workers` → `{"root", "root_kind": "mate", "workers": [...]}`. Each worker has `status` ∈ `working`, `idle`, `needs_approval`, `asking`, `closed` and `group` ∈ `approval`, `working`, `with_conductor`, `waiting`, `done`. There is **no `failed` state**. | Endpoint live, `workers: []`; worker rows unverified |
| 3 | Deep link id | The Bot's `slot_key`. `kirocrew open --print <slot_key>` → `kirocrew://chat?sid=<slot_key>`. The key embeds the memory store, so it can change; read it from `/api/members` each time. | URL printed; opening it was not tried |
| 4 | Cron / schedules | `GET /api/crons` → `{"jobs": [...], "server_tz", ...}` with `next_run_ts`, `last_run_ts`, `last_status`, `last_error`, `is_running`, `consecutive_failures`, `agent`, `member_id`. History: `GET /api/crons/history`, `GET /api/crons/{id}/history`. | Endpoint live, `jobs: []`; job fields from source only |
| 5 | Stability | Bots left the preview in 0.12.0 (2026-11-05). There is no preview flag in 0.12.2. The routes are internal dashboard routes with no versioning, and the `mate_root` stamp is marked "inert: no list or client reads them yet". | Source + CHANGELOG |

**Verdict: partly feasible.** A read-only Crew Bots drawer can be built on three GET endpoints. It can show one key per Bot and its thread state (idle, working, approval, asking), plus a worker count with per-worker state. The limits:

- The API has no `failed` worker state.
- Auth needs the `kirocrew token` CLI and a cookie session.
- The owner's only Bot today is the built-in onboarding Bot (`mate`), which still has no name.
- Worker and approval rows were not seen live.

## Evidence

### Auth (live)

- I ran `kirocrew token --ttl 15m` and took the `token` value from the printed URL. It is a 246-char ticket and was not printed.
- `GET /?token=<ticket>` with `Origin: http://localhost:5476` and a cookie jar in a `mktemp -d` folder (mode 700) returned **200**. That folder was deleted after the run.
- Every `/api/*` call below used that cookie and the same `Origin`.
- The members, crew-workers and cron owner fields sit behind `require_owner_dashboard_request` (`$K/dashboard/handlers/_shared_access.py:253`) and `_deny_app_caller`. The cookie from `kirocrew token` passed both. App tokens are refused, with 404 on crew-workers.
- `kirocrew` prints config-loader warnings on stderr (seen with `kirocrew open --print`). A caller must read stdout only.

### 1. Listing Bots

Route: `$K/dashboard/routes/agents.py:103` `app.router.add_get("/api/members", handlers.api_members)`. Handler: `$K/dashboard/handlers/members_roster.py:331` `api_members`.

- The docstring says it returns a "crew roster with DM binding and cheap live status".
- `running` is `bool(slot.running)` of the Bot's DM thread slot.
- The docstring also says "everything richer (last message, waiting states) rides the already-subscribed WS `slots` frames". The roster row itself therefore has no approval or asking field.

Live `GET /api/members` returned 200 with `{"members": [7 rows]}`. Row keys:

```text
approval_mode, avatar, dashboard_created, description, display_name, dynamic_capabilities,
has_dm_message, has_goal, has_user_dm_message, heartbeat_on, kiro_agent, last_active_ts,
last_message, memory_owner, memory_store, memory_version, model, name, projections,
reasoning_effort, running, slot_key, slug, source, star_order, starred, triggers,
worker_model, worker_reasoning_effort, workspace
```

The 7 rows were `default`, `kirocrew-conductor`, `kirocrew-heartbeat`, `kirocrew-knowledge`, `kirocrew-pipeline-conductor`, `kirocrew-research` and `mate`.

- Only `mate` has `slot_key` set and `has_dm_message: true`.
- Its `display_name` is `""`, and its `last_message` starts "First, what would you like to call me? I'm Bot for now…".
- So the owner's "Bot" is the built-in onboarding Bot `mate` (`source: "builtin"`, `dashboard_created: false`), still unnamed.

**Filter rule for the drawer.** The roster code lists a row when `dashboard_created` is true or `has_dm_message` is true. For the reserved `default` row it uses `has_user_dm_message` instead (`members_roster.py`, the field comments on `dashboard_created` and `RESERVED_DEFAULT_MEMBER`). Use `display_name || name` as the label.

**Does `/api/chat/slots` include Bot threads? Yes.** Live: 21 rows. One row has `key: "member-mate.memory-member-mate-<hex>"` with `mode: "member"`, `surface: "member"`, `agent: "mate"`, `running: false`, `needs_input: false`, `pending_approval: false`, `waiting_for_input: true` and `stop_state: "idle"`. The "separate from Sessions" split is done by the client. `crew_mode.MATE_SLOT_MODE = "member"` (`$K/crew_mode.py:103`) is the marker.

The per-Bot reads need `?member=<exact name>`. Without it they return 400 `missing_member`. All of these returned 200 live:

- `GET /api/members/mate/projections?member=mate` → `{"asOfSeq", "values": {"roster", "activity": {"recent", "today", "week"}, "wake": {"patrol"}, "driving": {"open": []}}}`.
- `driving.open` lists the slot keys the Bot opened. It comes from `SLOT_OPENED` / `SLOT_CLOSED` events (`$K/eventlog/members_projections.py:286`, `DrivingProjection`).
- `GET /api/members/mate/activity?member=mate` → `{slug, member, capped, entries: [{ts, via, project}]}`.
- `/panel`, `/dashboard` and `/briefing` hold HTML and prose. The drawer does not need them.

### 2. Per-Bot state

**(a) Running turn.** `running` on the `/api/members` row, which is the same field as `running` on the thread's `/api/chat/slots` row. Live value: `false`. Not observed while a turn was running.

**(b) Approval.**

- Bot thread: `/api/chat/slots` row fields `pending_approval` and `pending_approval_info` (`$K/dashboard/slot_projection.py:576`), plus `needs_input` / `waiting_for_input` (lines 580-581).
- Workers: see (c). The CHANGELOG for 0.12.0 (`$K/CHANGELOG.md:205`) says "a Bot's chat shows the approvals and questions from the sessions it started, and its roster row gets a badge". That badge comes from WebSocket frames, not from `/api/members`.
- `GET /api/approvals` returned `[]` live. It is the raw list of `state._pending_approvals` (`$K/dashboard/handlers/sessions_parts/live_turn.py:54`). I did not check whether its rows carry a slot key.
- No approval was pending during the spike, so the approval fields were only read as `false` or `null`.

**(c) Workers.** Route: `$K/dashboard/server_runtime/mcp_routes.py:441` `GET /api/chat/slots/{slot}/crew-workers` → `crew_workers.api_crew_workers` (`$K/dashboard/handlers/crew_workers.py:634`).

- The module docstring says a Bot thread is answered as a root by its `mate_root` stamp, and that the list answer names `root_kind: "mate"`.
- Live with the Bot's `slot_key`: 200 `{"root": "<slot_key>", "workers": [], "root_kind": "mate"}`.
- Live with an ordinary session (`<session title>`): 404 (`not_crew_mode_root`).

Fields of each worker entry, from source:

- `key`, `title`, `agent`, `status`, `group`
- `last_activity`, `ledger_item`, `summary`
- `created_by`, `dispatched_by`
- `approval`: `{origin, request_id, tool, tool_input, tool_purpose, …}` or `null`

Closed workers are included with `status: "closed"` and `group: "done"`.

Status mapping (`_status`, line 133): `pending_approval` → `needs_approval`, `needs_input` → `asking`, `running` → `working`, otherwise `idle`.

Group mapping (`_group`, line 169):

| Condition | `group` |
| --- | --- |
| `needs_approval` | `approval` |
| `working` | `working` |
| `closed`, or the work-ledger item is done | `done` |
| `asking`, or the worker reported blocked or question | `with_conductor` |
| anything else | `waiting` |

The brief's `failed` state has no field. A failed worker shows as `idle` / `waiting`, or `done` once its ledger item is terminal.

The worker list can also be built from `/api/chat/slots`: each worker row there carries `mate_root: <bot slot_key>` and `mate_dispatched_by` (`$K/crew_mode.py:99-100`, stamped in `$K/dashboard/state_parts/slots_frame.py:918`). The code calls these stamps "inert: no list or client reads them yet", so they are the less stable choice.

`GET /api/crew-board?conductor=<slot_key>` returned 404 `no_ledger` live, because the Bot has no work ledger yet. `GET /api/spawn` returned `{"agents": []}`. That endpoint lists sub-agents, which are a different thing from Bot workers.

Caveat from `crew_mode.stamp_rows` docstring (`$K/crew_mode.py:404-419`): known roots live in memory only. After a Gateway restart, a closed root's workers are plain rows until the root reopens. The live check was not affected, because the Bot thread was open.

### 3. Deep link

- `kirocrew open --print member-mate.memory-member-mate-<hex>` printed `kirocrew://chat?sid=member-mate.memory-member-mate-<hex>`.
- `kirocrew open --print` with no argument printed `kirocrew://`.
- The URL builder is `$K/cli_open.py:43` `build_deep_link`. It validates the key with `^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$` (line 32), and the Bot slot key matches it.
- Stability: the key is `member-<slug>.memory-<memory_store>`, so a Bot "fresh start" (`POST /api/members/{slug}/fresh-start`) that allocates a new store would probably change it. **Unverified.**
- The stable identity is `name` / `slug`. Read `slot_key` from `/api/members` before each open.
- **Unverified:** whether the app opens a member thread correctly through `chat?sid=`. The app was not opened.

### 4. Scheduled jobs

- `GET /api/crons` returned 200 `{"jobs": [], "server_tz": "<IANA zone>", "default_tz": "local", "host_tz": "<IANA zone>"}`. The owner has no jobs.
- Job fields come from `$K/dashboard/handlers/cron_board.py:146-240`: `id`, `name`, `enabled`, `user_paused`, `schedule`, `cron_expr`, `every_secs`, `next_run_ts`, `last_run_ts`, `last_status`, `last_result`, `last_error`, `consecutive_failures`, `is_running`, `running_since`, `agent`, `agent_sequence`, `member_id`, `session_key` and more. Free text is redacted with `_r`.
- `GET /api/crons/history` returned `{"runs": [], "total": 0}`.
- Per-job history is at `/api/crons/{job_id}/history`.
- `member_id` / `agent` tie a job to a Bot, so a Bot key could show its next run. **Unverified with a real job.**

### 5. Stability and version gating

- `$K/CHANGELOG.md:194-198` (0.12.0, 2026-11-05): "Bots (the new name for Mates) are now on for everyone… Bots without a preview switch". Earlier versions (0.8.0 to 0.10.0) had them behind Settings → Developer → Feature Previews → Crewmates, under the names "Crewmates" and "Mate".
- `$K/config/sections_dashboard.py:36` `FEATURE_PREVIEW_FLAGS` in 0.12.2 has no Bot or crewmate flag. Two Bot extras are off by default and are not needed here: `crewmate_threads` (reply threads) and `crewmates_in_agent_picker`.
- The code still uses the names "members", "mate" and "crewmate". The product name changed twice in about six weeks, which suggests the internal routes may still move.
- Signs of churn:
  - 0.12.1 changed "A Bot shows as working while its worker sessions run" (`CHANGELOG.md:92`).
  - The `mate_root` stamps are marked inert.
  - The route has no versioning.
- Version gate: require `GET /api/status` `version` ≥ 0.12.0 (Bots without a preview), and treat a 404 on `crew-workers` as "no worker view".

## Conclusions and recommendations

The drawer would poll these endpoints with the cookie session and `Origin: http://localhost:5476`, about every 2-3 s, GET only:

1. `GET /api/members`. List the rows where `dashboard_created || has_dm_message` (for `default`, use `has_user_dm_message`). Use `name` / `slug` as the identity and `display_name || name` as the label. Read `slot_key` and `running`.
2. `GET /api/chat/slots`. Find the row where `key == slot_key` and read `pending_approval`, `needs_input` / `waiting_for_input`, `running`, `stop_state` and `subagents_running`. This is the Bot thread's own approval and asking state.
3. `GET /api/chat/slots/<slot_key>/crew-workers`, for Bots with a `slot_key` only. Read `workers[].status` and `group`. Count `group != "done"` for the active worker number. Raise an alert badge when any `group == "approval"`.
4. Optional: `GET /api/crons`, filtered by `member_id` / `agent`, for `next_run_ts` and `last_status`.
5. A press runs `kirocrew open <slot_key>`, reading stdout only. **Unverified:** that this opens the Bot thread.

Recommendations (nothing implemented):

- **Auth.** Mint the ticket with `kirocrew token --ttl …`, exchange it once and keep the cookie only in memory. Re-mint on 401 or 403. Never log the ticket or the cookie.
- **Scope.** Show alerts only, as for Kiro CLI approvals. Do not use `POST /api/chat/slots/{slot}/crew-workers/{worker}/approve`, steer or stop. That keeps the drawer in line with the "no approve or deny keys" product rule.
- **Gate.** Gate on `version` ≥ 0.12.0. Degrade quietly on 404 or 400, because these internal routes have changed often.
- **Manual checks before a spec.** These states are unverified:
  - a Bot turn running (`running: true`);
  - a worker under a Bot (crew-workers rows and the `mate_root` stamp);
  - a pending worker approval (`needs_approval`, `approval` object);
  - `kirocrew open` on a member thread opening the right chat.

  Each check spends credits or opens the app, so the owner should run them by hand.
- **Open questions.**
  - There is no `failed` worker state. Should the drawer show only working, approval, asking and done?
  - The product steering lists Kiro Crew as out of scope. The owner said this changes only if the spike works.
  - The polling cost of `/api/chat/slots` (51 KB live, with `messages` and `last_message`) every 2-3 s is not measured. Polling `/api/chat/slots/<slot_key>` was not tried, and an earlier check found that single-slot status unreliable. The WebSocket `slots` frames the dashboard uses would be lighter but were not explored.
