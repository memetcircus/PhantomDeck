# Requirements Document

## Introduction

The Crew sessions drawer shows active Kiro Crew sessions on the deck (owner decision 2026-11-19). It reuses the Kiro CLI drawer's session cards, blinks on approval, opens a session on press and stops a turn on hold. The deck never approves, rejects, steers or sends prompts. Facts: Crew 0.12.2, Gateway `http://localhost:5476`, spike `.agents/tasks/crew-bots-spike/report.md`.

## Glossary

- **Crew_Key**: the home key at (2,0), art `kiro_crew`, that opens the **Crew_Drawer** (BACK at (0,0) and up to 14 **Crew_Cards**, CLI drawer session cards labelled with the session title).
- **Gateway_Client**: the deck module that authenticates to the Gateway and reads `GET /api/chat/slots`, whose rows are **Slot_Rows** (`key`, `mode`, `running`, `needs_input`, `pending_approval`). **Hold_Stop**: a hold of about 1 s on a `working` or `waiting` Crew_Card.

## Requirements

### Requirement 1: Crew key

**User Story:** As a deck user, I want a Crew key on home that alerts me, so that Crew sessions are one press away.

#### Acceptance Criteria

1. THE deck layout SHALL place the Crew_Key at (2,0), Term to Chat at (1,0), and Struct in the Snippets drawer at row 2, column 4, apart from the snippet keys.
2. THE icon pipeline SHALL render the Crew_Key from `assets/icons/kiro_crew.png` as `art: "kiro_crew"` and leave the original file unedited.
3. WHILE any visible Slot_Row has `pending_approval` true, THE Crew_Key SHALL blink like the Kiro CLI key on home and on the working screen.
4. IF the Gateway is unreachable, or `GET /api/status` returns 404, 400 or a version below 0.12.0, THEN THE Crew_Key SHALL show an offline state, and presses SHALL send no Gateway call or `kirocrew` command.

### Requirement 2: Gateway access

**User Story:** As a deck user, I want the deck to read Crew state safely, so that no credential leaks.

#### Acceptance Criteria

1. WHEN the Gateway_Client needs a session, THE Gateway_Client SHALL mint a ticket with `kirocrew token --ttl <t>` (stdout only), call `GET /?token=<ticket>` with Origin `http://localhost:5476`, and send the cookies and that Origin on every `/api/*` call.
2. THE Gateway_Client SHALL keep the ticket and cookies in memory only and exclude both from logs and files.
3. IF an `/api/*` call returns 401 or 403, THEN THE Gateway_Client SHALL mint a new ticket once before reporting failure.
4. WHILE the plugin runs and the Gateway is online, THE Gateway_Client SHALL poll the slot list every 2.5 s, also while the Crew_Drawer is closed, retry `GET /api/status` every 15 s while offline, and use no single-slot GET.

### Requirement 3: Cards and actions

**User Story:** As a deck user, I want one card per active Crew session that I can open or stop, so that I act without hunting for windows.

#### Acceptance Criteria

1. THE Crew_Drawer SHALL hide Slot_Rows with `mode` `member` (Bot threads) and sleeping sessions (field unknown, Open Question 1).
2. THE Crew_Drawer SHALL map `pending_approval` to `waiting` with the CLI approval blink, `running` to `working`, `needs_input` to `waiting` (CLI cards have no asking state), and every other row to `idle`.
3. THE Crew_Drawer SHALL order cards approval first, then running, then most recent by `last_activity_ts` (by `key` when the field is missing or null), and show at most 14 Crew_Cards.
4. WHEN a Crew_Card is pressed, THE Crew_Drawer SHALL run `kirocrew open <slot_key>` (stdout only); approvals stay in the Crew app.
5. WHEN a Hold_Stop occurs, THE Crew_Drawer SHALL send one `POST /api/chat/slots/<slot_key>/stop` with no body, at most once per 3 s per session, and SHALL offer no approve, reject, steer or prompt action.

### Requirement 4: Docs and tests

**User Story:** As the owner, I want honest docs and tests, so that the drawer's limits are clear and checked.

#### Acceptance Criteria

1. THE README SHALL show the new key map and a short Kiro Crew section stating what the drawer does and does not do.
2. THE test suite SHALL cover the row filter, state mapping, ordering and stop cooldown with fast-check properties, and the Gateway_Client with vitest units against a mocked Gateway; the owner checks blink, Hold_Stop, opened session and offline state once on the deck.

## Open Questions

1. Which Slot_Row field marks a session as sleeping (the spike found none; the 0.12.2 list-row projection has no sleeping field, so the app probably derives it client-side). 2. Whether `kirocrew open` opens the right session (unverified). 3. A later approve/reject drawer (out of scope; would change the no-approve rule). 4. Minor: polling cost of the 51 KB list versus WebSocket slot frames. 5. `last_activity_ts`: field confirmed in the 0.12.2 source (list-row projection), live value unverified.
