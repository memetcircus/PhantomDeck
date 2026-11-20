# Requirements Document
## Introduction
The Crew sessions drawer shows active Kiro Crew sessions on the deck (owner decision 2026-11-19). It reuses the Kiro CLI drawer's session cards, blinks on approval, opens a session on press, starts a new session and stops a turn on hold. The deck never approves, rejects, steers or sends messages. Facts: Crew 0.12.2, Gateway `http://localhost:5476`, spike `.agents/tasks/crew-bots-spike/report.md`.
## Glossary
- **Crew_Key**: the home key at (2,0), art `kiro_crew`, that opens the **Crew_Drawer** (BACK at (0,0), **New_Session_Key** at (0,1) and up to 13 **Crew_Cards**, CLI drawer session cards labelled with the session title).
- **Gateway_Client**: the deck module that authenticates to the Gateway and reads `GET /api/chat/slots`, whose rows are **Slot_Rows** (`key`, `mode`, `running`, `needs_input`, `pending_approval`, and timestamps). **Hold_Stop**: a hold of about 1 s on a `working` or `waiting` Crew_Card. **Activity_Time**: `last_turn_ts`, else `last_ts`, else `created`.
## Requirements
### Requirement 1: Crew key
**User Story:** As a deck user, I want a Crew key on home that alerts me, so that Crew sessions are one press away.
#### Acceptance Criteria
1. THE deck layout SHALL place the Crew_Key at (2,0), Term to Chat at (1,0), and Struct in the Snippets drawer at row 2, column 4, apart from the snippet keys.
2. THE icon pipeline SHALL render the Crew_Key from `assets/icons/kiro_crew.png` as `art: "kiro_crew"` and leave the original file unedited.
3. THE Crew_Key SHALL always be live on the IDE working screen, like the Kiro CLI key, and WHILE any visible Slot_Row has `pending_approval` true, THE Crew_Key SHALL blink like the Kiro CLI key.
4. IF the Gateway is unreachable, or `GET /api/status` returns 404, 400 or a version below 0.12.0, THEN THE Crew_Key SHALL show an offline state (art dimmed to 0.7, no label), and the Crew_Drawer SHALL show one `offline` card whose presses send no Gateway call or `kirocrew` command.
5. WHEN the offline Crew_Key is pressed, THE deck SHALL run `open -b com.amazon.kiro.crew` at most once per 5 s, keep the drawer closed, and poll `/api/status` every 2 s for 30 s, then every 15 s.
### Requirement 2: Gateway access
**User Story:** As a deck user, I want the deck to read Crew state safely, so that no credential leaks.
#### Acceptance Criteria
1. WHEN the Gateway_Client needs a session, THE Gateway_Client SHALL mint a ticket with `kirocrew token --ttl <t>` (stdout only), call `GET /?token=<ticket>` with Origin `http://localhost:5476`, and send the cookies and that Origin on every `/api/*` call.
2. THE Gateway_Client SHALL keep the ticket and cookies in memory only and exclude both from logs and files.
3. IF an `/api/*` call returns 401 or 403, THEN THE Gateway_Client SHALL mint a new ticket once before reporting failure.
4. WHILE the plugin runs and the Gateway is online, THE Gateway_Client SHALL poll the slot list every 2.5 s, also while the Crew_Drawer is closed, retry `GET /api/status` every 15 s while offline, and use no single-slot GET.
### Requirement 3: Cards and actions
**User Story:** As a deck user, I want one card per active Crew session that I can open, stop or add to, so that I act without hunting for windows.
#### Acceptance Criteria
1. THE Crew_Drawer SHALL hide Slot_Rows with `mode` `member` (Bot threads). Sleeping is not mirrored: the Gateway has no sleeping field and the app derives it client-side.
2. THE Crew_Drawer SHALL map `pending_approval` to `waiting` with the CLI approval blink, `running` to `working`, `needs_input` to `waiting`, and every other row to `idle`.
3. THE Crew_Drawer SHALL order cards: all `pending_approval` rows, then all running rows, then the 6 newest other rows by Activity_Time (pinned rows first among them, rows without a time last, ties by `key`), at most 13 Crew_Cards.
4. WHEN a Crew_Card is pressed, THE Crew_Drawer SHALL run `kirocrew open <slot_key>` (stdout only), which opens that slot; approvals stay in the Crew app.
5. WHEN a Hold_Stop occurs, THE Crew_Drawer SHALL send one `POST /api/chat/slots/<slot_key>/stop` with no body, at most once per 3 s per session, and SHALL offer no approve, reject, steer or message action.
6. WHEN the online New_Session_Key is pressed, THE Crew_Drawer SHALL reuse the first empty slot (title `New Session…` with U+2026 or `...`, no messages, not running, no approval), else create one with `POST /api/chat/slots` `{"name":"phantomdeck-<yyMMdd-HHmmss>"}`, then run `kirocrew open <key>`; presses within 3 s are ignored, and offline presses do nothing.
7. THE Crew_Drawer SHALL draw on each card a date badge (`Nov 7`, local time) and a dark gradient chosen by day rank among the visible cards, with the name centred below the badge.
### Requirement 4: Docs and tests
**User Story:** As the owner, I want honest docs and tests, so that the drawer's limits are clear and checked.
#### Acceptance Criteria
1. THE README SHALL show the new key map and a short Kiro Crew section stating what the drawer does and does not do.
2. THE test suite SHALL cover the row filter, state mapping, ordering and stop cooldown with fast-check properties, and the Gateway_Client with vitest units against a mocked Gateway; the owner checks blink, Hold_Stop, opened session and offline state once on the deck.
### Requirement 5: Crew turns stay off the IDE screens
**User Story:** As a deck user, I want Crew work to leave the IDE working screen alone, so that only IDE work drives it.
#### Acceptance Criteria
1. WHEN a session's `session.json` has `agentMode` starting `kirocrew` or a `_meta.kiro.customAgents` id starting `kirocrew`, THE hook origin gate, the turn watcher and Stats SHALL ignore it, so its turns never open the working screen, the ghost or Stats; core receives this as an injected predicate and holds no Crew code.
2. IF a watcher turn's `messages.jsonl` no longer exists, THEN THE turn watcher SHALL count the turn as ended, and the plugin SHALL log one info line per work start and stop (source and 8-character session prefix).
## Open Questions
1. Resolved: sleeping has no Gateway field; the app derives it client-side (7-day window plus client-only exemptions) and the deck does not mirror it. 2. Resolved: `kirocrew open <slot_key>` opens that slot (verified on the deck). 3. A later approve/reject drawer (out of scope; would change the no-approve rule). 4. Minor: polling cost of the 51 KB list versus WebSocket slot frames. 5. Resolved: `last_activity_ts` is not used; the order uses Activity_Time.
