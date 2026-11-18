# Requirements Document

## Introduction

`phantomdeck-cli` fills the Kiro CLI drawer that `phantomdeck-core` reserves (core Requirement 27). It turns that drawer into a control panel for the user's own interactive `kiro-cli` sessions in iTerm2 and Terminal.app.

This spec follows **Model A**, the owner's decision recorded in `docs/spikes/phase2-cli-terminal-commands.md` (commit bc2381c, 2026-11-14). The deck watches the user's terminal `kiro-cli` sessions and focuses them. The deck does not run a hidden ACP session to drive them. Approvals are answered in the user's own terminal. The deck types only a fixed set of slash commands and Enter into a verified `kiro-cli` tab, plus one Ctrl+C when the user holds a working or waiting session card (Requirement 32, owner decision 2026-11-16). It never types free text and never sends a prompt on its own.

Sources:

- `docs/spikes/phase2-cli-terminal-commands.md`: the drawer layout, key behavior and send safety decided by the owner, and the tested behavior of `/voice`, `/compact`, `/model` and `/tangent` (kiro-cli 3.3.0, iTerm2 3.7.7, Kiro IDE 1.4.178).
- `docs/spikes/phase2-cli-ide-signals.md`: CLI and IDE classification through `~/.kiro/session-leases/`, the lease-to-tty matching rule, approval detection through `pending_interaction` and `interaction_resolved`, and the past-session marker `_meta.kiro.executionTarget` (kiro-cli 3.2.0 and 3.3.0). Its section "CLI working signal" (commit 871739d, kiro-cli 3.3.0) gives the turn-record rule of Requirement 7.
- `.kiro/specs/phantomdeck-core/requirements.md` and `design.md`: the Layout, Router, drawer engine and the `DrawerRegistry` contribution mechanism (core Requirements 4.9, 4.10 and 27).
- `docs/spec-deviations.md`, row of 2026-11-14 (commit 29ae31d): the core drops hook events of CLI sessions, so CLI work never drives the working screen, the mood or Stats.
- `docs/kiro-cli-probe.md` (kiro-cli 3.0.0) for `--resume-id` and `--list-models`.
- `docs/spikes/cli-acceptance.md`, "CLI step 3", section "Follow-ups" (owner decisions of 2026-11-16): hold a working or waiting card for about 1 s to stop the turn with one Ctrl+C, a short "STOPPED" flash, and the owner check on kiro-cli 3.3.0 that one Ctrl+C at an idle prompt only prints the warning "press Ctrl+C or Ctrl+D again to exit" while a second Ctrl+C exits the CLI (Requirement 32).

Facts that were observed only once or on one version are marked **untested** or listed under "Open questions". The steering files were updated to Model A in commit 56a15a8 (see "Resolved steering conflicts"). This document changes no steering file. Requirement 31 lists the `phantomdeck-core` changes this spec needs. The owner approved them on 2026-11-14. They are implemented in this spec's tasks after design, and each deviation from the core spec is recorded in `docs/spec-deviations.md`.

### Delivery

The Kiro CLI drawer is Phase 2 in `product.md`. This spec delivers it as one increment after `phantomdeck-core` Phase 2. Until this spec's tasks are done, the core stub drawer stays in place.

### Scope

In scope: macOS, `kiro-cli` interactive sessions running in iTerm2 or Terminal.app, the classic MK.2 (5x3, DeviceType 0).

Out of scope on purpose: a deck-owned `kiro-cli acp` session (ACP is deferred and may be revisited in a later spec); approve and deny keys; a CLI cancel key and the core Stop key for CLI work (the only CLI stop is the Hold_Gesture on a session card, Requirement 32); other terminal apps (the owner has not confirmed this, see Open Question 12); Windows; Kiro Crew; MCP as a product feature; listing IDE sessions in the Kiro CLI drawer. The owner rejected these keys: Status, Last Answer, Next Waiting and a separate Sessions sub-drawer.

## Glossary

- **Core**: the `phantomdeck-core` packages `packages/core` and `packages/streamdeck-plugin` (Layout, Router, DeckStore, drawer engine, renderer, Automation Layer).
- **CLI_Package**: the code of this spec. It lives outside `packages/core`. Its package name and location are set in design.
- **DrawerRegistry**: the Core component with `contribute(id, page)` and `setAutoClose(id, predicate)` (core design, "Extension points for `phantomdeck-cli`").
- **Automation_Layer**: the Core interface for keystrokes, frontmost-app queries, notifications, AppleScript calls and child processes (core Requirement 29.1). Tests inject a mock.
- **Kiro_CLI_Drawer**: the drawer with id `kiro-cli`, opened by the home key at `(0,0)`.
- **Model_Drawer**: the drawer opened by the Model key of the Kiro_CLI_Drawer.
- **Home_CLI_Key**: the home opener key at `(0,0)` that opens the Kiro_CLI_Drawer.
- **Working_CLI_Key**: the same Kiro CLI key, with the same key id and art, shown at `(0,0)` on the IDE working screen while a Waiting_Session exists. It is not a new key. At other times `(0,0)` on the working screen shows its scene tile.
- **Working_Screen**: the Core IDE working screen (core Requirement 5), which plays the mood scene over the deck.
- **Lease**: a JSON file `~/.kiro/session-leases/<name>.lease` with the keys `v`, `pid`, `parentPid`, `instanceId`, `hostId`, `acquiredAt`, `token` and `clientName`.
- **CLI_Lease**: a Lease whose `clientName` equals `kiro-cli`.
- **Session_Dir**: a directory `~/.kiro/sessions/<hash>/sess_<uuid>/`, found by glob, with `session.json` and optionally `messages.jsonl`.
- **Session_Id**: the `sess_<uuid>` name of a Session_Dir, which equals the Lease file name without `.lease`.
- **Live_CLI_Session**: a session that has a CLI_Lease whose `pid` is a running process and whose Session_Dir is not a Tangent_Dir.
- **Tangent_Dir**: a Session_Dir whose `session.json` has a string `parentSessionId` and does not contain `_meta.kiro.executionTarget` as an object. `/tangent` creates one, with its own CLI_Lease (check C2, `docs/spikes/phase2-cli-checks.md`, kiro-cli 3.3.0).
- **Tangent_Child**: a Tangent_Dir of a Live_CLI_Session P: its `parentSessionId` equals the Session_Id of P, and its CLI_Lease `pid` is a running process equal to the Lease `pid` of P.
- **Session_Group**: a Live_CLI_Session together with all its Tangent_Childs. Each of them is a member of the Session_Group.
- **Past_CLI_Session**: a Session_Dir whose `session.json` contains the object `_meta.kiro.executionTarget` and that has no Live_CLI_Session with the same Session_Id. This marker is a heuristic seen in 5 sessions (Open Question 11).
- **Owning_Process**: for a CLI_Lease, the ancestor of the Lease `pid` whose command name is `kiro-cli`. If several ancestors qualify, the one nearest the shell.
- **Session_TTY**: the controlling terminal of the Owning_Process, for example `ttys007`.
- **Ambiguous_TTY**: a Session_TTY that two or more Live_CLI_Sessions resolve to.
- **Terminal_App**: iTerm2 or Terminal.app.
- **Terminal_Tab**: an iTerm2 session or a Terminal.app tab, identified by its tty (`tty of session` in iTerm2, `tty of tab` in Terminal.app).
- **Front_Tab**: the Terminal_Tab that receives keystrokes: the current session of the front iTerm2 window, or the selected tab of the front Terminal.app window.
- **Preferred_Terminal**: the setting that names the Terminal_App for new windows. Default iTerm2.
- **Open_Approval**: a `messages.jsonl` record with `payload.type` `pending_interaction` and `payload.interactionType` `tool_approval`, with no later record of `payload.type` `interaction_resolved` with the same `toolCallId`.
- **Turn_Record**: a `messages.jsonl` record whose `payload.type` is `turn_start` or `turn_end`.
- **Last_Turn_Record**: the last Turn_Record of a `messages.jsonl` in file order.
- **Open_Turn**: the condition that the Last_Turn_Record of the `messages.jsonl` of a Live_CLI_Session or of a Tangent_Child has `payload.type` `turn_start`.
- **Card_State**: the state of a session card: `waiting`, `working`, `idle` or `past`. For a Live_CLI_Session it is the combined state of its Session_Group (Requirement 7.13 to 7.15).
- **Waiting_Session**: a Live_CLI_Session whose Card_State is `waiting`.
- **Activity_Time**: for a session, the newest modification time of `session.json`, `messages.jsonl` and the Session_Dir.
- **Session_Slot**: one of the nine session positions of the Kiro_CLI_Drawer.
- **Send_Target**: the Live_CLI_Session that a command key types into.
- **Send_Guard**: the check, run right before a keystroke, that the frontmost app is a Terminal_App and the Front_Tab tty is the Session_TTY of a Live_CLI_Session that is not an Ambiguous_TTY.
- **Fixed_Command**: one of `/voice`, `/compact`, `/tangent` and `/model <model id>`, each followed by Enter, or a single Enter as the Voice stop step.
- **Model_Id**: the `model_id` string of one item of `kiro-cli chat --list-models -f json`.
- **Model_Catalogue**: the parsed list of models from that command, in its output order.
- **Approval_Pulse**: the soft brightness animation of the Kiro CLI key at `(0,0)` (Home_CLI_Key or Working_CLI_Key), eight frames per cycle (values in design).
- **Core_Change**: a change to `phantomdeck-core` that this spec needs, approved by the owner on 2026-11-14, implemented in this spec's tasks after design, and recorded as a core spec deviation in `docs/spec-deviations.md`.
- **Native_Notification**: a user-visible macOS notification sent through the Automation_Layer.
- **Hold_Threshold**: 1000 ms.
- **Hold_Gesture**: a press on a live session card whose key stays down for at least the Hold_Threshold, measured from key-down either at key-up or by a timer that fires while the key is still down.
- **Short_Press**: a press on a session card whose key-up arrives less than the Hold_Threshold after its key-down.
- **Interrupt_Key**: one Ctrl+C keystroke, with no text and no Enter. It is not a Fixed_Command.
- **Stop_Cooldown**: 3000 ms, counted per Session_TTY from the last Interrupt_Key the CLI_Package sent to that tty.
- **Stopped_Flash**: a card animation of about 1000 ms that alternates a white and a red frame with the label `STOPPED`, after which the card shows its Card_State again.
- **Fresh_Log_Read**: a read of the `messages.jsonl` of every member of a Session_Group started after the Send_Guard passed for an Interrupt_Key, instead of using the state of the last poll.

## Requirements

### Requirement 1: Package boundary and contribution

**User Story:** As the owner, I want the CLI code to plug into the core through the existing registry, so that the core stays free of CLI references.

#### Acceptance Criteria

1. THE CLI_Package SHALL replace the Core stub page of the `kiro-cli` drawer only through `DrawerRegistry.contribute`, before the first DeckStore event.
2. THE CLI_Package SHALL keep every reference to `kiro-cli`, ACP, Leases, approvals and Terminal_Apps outside `packages/core/src`.
3. WHEN the test suite runs, THE core R27.3 scan (`scanCliReferences`) SHALL report no violation for `packages/core/src`.
4. IF a feature of this spec needs a Core capability that the Core does not expose, THEN THE CLI_Package SHALL use a generic Core extension point of Requirement 31 that names no CLI concept.
5. THE contributed Kiro_CLI_Drawer page SHALL pass the Core layout validation: 15 positions, BACK at `(0,0)`, unique key ids.

### Requirement 2: Interaction model (Model A)

**User Story:** As a user, I want the deck to watch and focus my own terminal `kiro-cli` sessions, so that the CLI behaves exactly as when I use it by hand.

#### Acceptance Criteria

1. THE CLI_Package SHALL obtain session state only by reading Leases, Session_Dirs, the process table and Terminal_App tab ttys.
2. THE CLI_Package SHALL start `kiro-cli` child processes for exactly two purposes: `kiro-cli chat --list-models -f json` (Requirement 18) and a `kiro-cli` command run inside a visible Terminal_App window (Requirements 12 and 13).
3. THE CLI_Package SHALL start no `kiro-cli acp` process and no `kiro-cli serve` process.
4. THE CLI_Package SHALL contain no approve key, no deny key and no CLI cancel key. The user answers approvals in the terminal. The only way the deck stops a CLI turn is the Hold_Gesture on a session card (Requirement 32); every other cancel happens in the terminal.
5. THE CLI_Package SHALL register no Stop handler for the `cli` work source of core Requirement 24.4 (see "Resolved steering conflicts"). The Hold_Gesture of Requirement 32 is a session card gesture inside the Kiro_CLI_Drawer and does not use the core Stop key.

### Requirement 3: Live CLI session discovery

**User Story:** As a user, I want the deck to find every `kiro-cli` session I have open, so that I can see and reach them from the drawer.

#### Acceptance Criteria

1. THE CLI_Package SHALL list Live_CLI_Sessions from the files in `~/.kiro/session-leases/` whose JSON object has `clientName` equal to `kiro-cli`.
2. IF a CLI_Lease `pid` is not a running process, THEN THE CLI_Package SHALL ignore that Lease.
3. IF a Lease file is missing, unreadable, larger than a size cap set in design, not valid JSON, or lacks an integer `pid`, THEN THE CLI_Package SHALL ignore that Lease and continue with the other Leases.
4. THE CLI_Package SHALL accept a Lease name as a Session_Id only if the name matches the core session id pattern (core Requirement 6.9).
5. THE CLI_Package SHALL read only the `clientName`, `pid` and `parentPid` fields of a Lease.
6. WHEN a `kiro-cli` process runs on a tty that no Live_CLI_Session resolves to, THE CLI_Package SHALL show no card for that process. The spike observed about 15 s between process start and Lease creation (one sample).

### Requirement 4: Owning process and tty resolution

**User Story:** As a user, I want each session matched to its own terminal tab, so that a press focuses the right tab.

#### Acceptance Criteria

1. WHEN the CLI_Package resolves a Live_CLI_Session, THE CLI_Package SHALL walk the parent chain of the Lease `pid` and select the Owning_Process.
2. THE CLI_Package SHALL take the Session_TTY from the Owning_Process, and SHALL NOT use the tty of the Lease `pid` process.
3. IF no ancestor of the Lease `pid` has the command name `kiro-cli`, or the Owning_Process has no tty, THEN THE CLI_Package SHALL list the session with no Session_TTY.
4. WHEN two or more Live_CLI_Sessions resolve to the same Session_TTY, THE CLI_Package SHALL mark that tty as an Ambiguous_TTY for every one of those sessions.
5. THE CLI_Package SHALL match a Session_TTY to a Terminal_Tab by comparing it with `tty of session` in iTerm2 and `tty of tab` in Terminal.app, normalizing the `/dev/` prefix.
6. THE CLI_Package SHALL use the tty as a lookup result and SHALL key sessions by Session_Id.

### Requirement 5: Past CLI session discovery

**User Story:** As a user, I want my recent closed CLI sessions in the drawer, so that I can resume one with a press.

#### Acceptance Criteria

1. THE CLI_Package SHALL fill only the free Session_Slots (9 minus the live cards) with Past_CLI_Sessions, newest first, and SHALL scan nothing when no slot is free. It SHALL list the `sess_*` directories of `~/.kiro/sessions/<ws>/` (skipping `cli`, dot names and symlinks, and every CLI_Lease Session_Id), sort them by directory modification time, and read `session.json` newest first until enough CLI sessions are found. It SHALL NOT compute the workspace hash.
2. THE CLI_Package SHALL classify a Session_Dir as CLI only when `session.json` contains `_meta.kiro.executionTarget` as an object, and SHALL NOT use `status`, `.lock` files or `source` to classify a session.
3. THE CLI_Package SHALL take the name from `title`, the last-used time from `lastModifiedAt`, and the folder from `workspacePaths[0]`.
4. IF `session.json` is unreadable, malformed, larger than a size cap set in design, or lacks a string `lastModifiedAt`, THEN THE CLI_Package SHALL skip that Session_Dir.
5. THE CLI_Package SHALL list no IDE session in the Kiro_CLI_Drawer.
6. THE CLI_Package SHALL read Session_Dirs without blocking the event loop, and SHALL re-read a `session.json` only when its modification time or size changed.
7. WHERE a workspace filter is enabled (Open Question 10), THE CLI_Package SHALL list only Past_CLI_Sessions whose `workspacePaths[0]` equals the filter folder.

### Requirement 6: Approval detection

**User Story:** As a user, I want the deck to notice when a CLI session waits for my approval, so that I do not leave it waiting.

#### Acceptance Criteria

1. THE CLI_Package SHALL count Open_Approvals per Live_CLI_Session from that session's `messages.jsonl`.
2. THE CLI_Package SHALL count only `pending_interaction` records with `interactionType` equal to `tool_approval`, and SHALL ignore records with `interactionType` equal to `user_input`.
3. WHEN an `interaction_resolved` record carries the `toolCallId` of an earlier counted `pending_interaction`, THE CLI_Package SHALL remove that `toolCallId` from the count.
4. THE CLI_Package SHALL count unresolved records by `toolCallId`, and SHALL NOT decide from the type of the last record in the file.
5. IF a line of `messages.jsonl` is blank, malformed or partially written, THEN THE CLI_Package SHALL skip that line and count the remaining lines.
6. THE CLI_Package SHALL cache the count per file path, keyed by path, modification time and size, and SHALL read only the bytes appended since the last read while the size grows.
7. IF the size of a cached `messages.jsonl` shrinks, THEN THE CLI_Package SHALL discard the cache entry and re-read the file from the start.
8. THE CLI_Package SHALL count approvals only for Live_CLI_Sessions, and SHALL report a Past_CLI_Session as having no Open_Approval.
9. WHILE the Plugin runs, THE CLI_Package SHALL poll the `messages.jsonl` of every Live_CLI_Session at an interval set in design, also while the Kiro_CLI_Drawer is closed.

### Requirement 7: Card state

**User Story:** As a user, I want each card to show whether its session waits, works, is idle or is closed.

Source: spike `docs/spikes/phase2-cli-ide-signals.md`, section "CLI working signal" (commit 871739d, kiro-cli 3.3.0). The rule was derived from 10 finished CLI turns and the whole v3 store. No CLI turn was captured while running. A live owner test of one CLI turn (prompt, held approval, Ctrl+C) is still pending (Open Question 19).

#### Acceptance Criteria

1. WHEN a Live_CLI_Session has an Open_Turn and at least one Open_Approval, THE CLI_Package SHALL give it the Card_State `waiting`.
2. WHEN a Live_CLI_Session has an Open_Turn and no Open_Approval, THE CLI_Package SHALL give it the Card_State `working`.
3. WHEN a Live_CLI_Session has no Open_Turn, THE CLI_Package SHALL give it the Card_State `idle`.
4. THE CLI_Package SHALL give every Past_CLI_Session the Card_State `past`.
5. IF a Live_CLI_Session has no `messages.jsonl`, or its `messages.jsonl` holds no Turn_Record, THEN THE CLI_Package SHALL give it the Card_State `idle`.
6. IF the Lease `pid` of a session is not a running process, THEN THE CLI_Package SHALL treat the session as not live, whatever its `messages.jsonl` holds (Requirement 3.2).
7. THE CLI_Package SHALL decide `working` and `idle` from the Lease and the Last_Turn_Record, and SHALL NOT make a session `working` from a `session.json` `status` of `in_progress` alone. That `status` value is supporting evidence only.
8. THE CLI_Package SHALL find the Last_Turn_Record with the per-path cache and the appended-bytes read of Requirements 6.6 and 6.7, at the poll interval of Requirement 6.9, and SHALL keep the last seen Card_State between polls.
9. THE CLI_Package SHALL read the Turn_Records and Open_Approvals of a Live_CLI_Session from the Session_Dir whose name equals the Lease Session_Id and from the Session_Dir of each of its Tangent_Childs. Turns and approvals inside a tangent are written only to the Tangent_Child's `messages.jsonl` (check C2).
10. WHEN a `/compact` or `/tangent` command runs, THE CLI_Package SHALL leave the Card_State unchanged, because both commands write no Turn_Record (spike findings 7 and 8, check C2).
11. THE CLI_Package SHALL list no Tangent_Dir as a separate card, and SHALL show the state of each Tangent_Child only on the card of its parent Live_CLI_Session.
12. FOR ALL sequences of Turn_Records and approval records, THE Card_State SHALL equal the result of a reference model that applies the rules of criteria 1 to 3 to the whole sequence.
13. WHEN at least one member of the Session_Group of a Live_CLI_Session has an Open_Turn and at least one Open_Approval in its own `messages.jsonl`, THE CLI_Package SHALL give that Live_CLI_Session the Card_State `waiting`, and this rule SHALL take precedence over criteria 2, 3 and 5.
14. WHEN no member of the Session_Group meets criterion 13 and at least one member has an Open_Turn, THE CLI_Package SHALL give the Live_CLI_Session the Card_State `working`, and this rule SHALL take precedence over criteria 3 and 5.
15. WHEN no member of the Session_Group has an Open_Turn, THE CLI_Package SHALL give the Live_CLI_Session the Card_State `idle`.
16. THE CLI_Package SHALL count the Open_Approvals and find the Last_Turn_Record of each Tangent_Child with the rules of Requirements 6.2 to 6.7, cached per Tangent_Child file path, at the poll interval of Requirement 6.9, also while the Kiro_CLI_Drawer is closed. This adds the `session.json` of each CLI_Lease Session_Dir and the `messages.jsonl` of each Tangent_Child to the reads of Requirement 26.1.
17. IF the `parentSessionId` of a Tangent_Dir names no Live_CLI_Session, or the Tangent_Dir's CLI_Lease `pid` differs from the Lease `pid` of the named Live_CLI_Session, THEN THE CLI_Package SHALL ignore that Tangent_Dir: no card, no part in any Card_State, and no part in the Approval_Pulse (proposal).
18. FOR ALL Session_Groups and all sequences of Turn_Records and approval records per member, THE Card_State of the Live_CLI_Session SHALL equal the result of a reference model that applies criteria 13 to 15 to the members.
19. THE CLI_Package SHALL resolve no Session_TTY for a Tangent_Child, and a Tangent_Child SHALL add no session to the count of an Ambiguous_TTY. A Tangent_Child shares the Lease `pid`, and so the tty, of its parent (check C2).
20. THE CLI_Package SHALL use the Session_Dir of a Tangent_Child only for reading, and SHALL use the parent Live_CLI_Session for card presses (Requirement 12) and as the Send_Target (Requirement 16).

### Requirement 8: Kiro CLI drawer layout

**User Story:** As a user, I want a fixed drawer layout, so that my fingers learn where each key is.

#### Acceptance Criteria

1. THE Kiro_CLI_Drawer SHALL use the layout below.
2. THE Kiro_CLI_Drawer SHALL have exactly nine Session_Slots, in the order session 1 to session 9 shown in the table, with no paging.
3. WHERE fewer than nine sessions are listed, THE Kiro_CLI_Drawer SHALL render each unused Session_Slot as a plain dark tile that ignores presses.
4. THE New Session key SHALL use the art `new_session`, and THE Voice key SHALL use the art `voice` in its normal state (proposal, see Open Question 15).
5. THE Model, Compact and Tangent keys, the Voice `REC` state, the Tangent `TANGENT` state and the Model_Drawer Up and Down keys SHALL use generated placeholders (dark-purple tile, centered label of at most two lines) until finished art exists.

Kiro_CLI_Drawer layout:

| Row \ Col | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| 0 | BACK | New Session | session 1 | session 2 | session 3 |
| 1 | Voice | Model | session 4 | session 5 | session 6 |
| 2 | Compact | Tangent | session 7 | session 8 | session 9 |

### Requirement 9: Session ordering

**User Story:** As a user, I want the sessions that need me first, so that the most urgent card is always in slot 1.

#### Acceptance Criteria

1. THE CLI_Package SHALL order the listed sessions by Card_State group: `waiting`, then `working`, then `idle`, then `past`.
2. THE CLI_Package SHALL order the sessions inside each of the groups `waiting`, `working` and `idle` by Activity_Time, newest first.
3. THE CLI_Package SHALL order the sessions inside the group `past` by `lastModifiedAt`, newest first.
4. WHEN two sessions in one group have the same time, THE CLI_Package SHALL order them by Session_Id.
5. THE CLI_Package SHALL fill Session_Slots 1 to 9 with the first nine sessions of that order and SHALL show no further session.
6. THE CLI_Package SHALL list each Session_Id at most once.
7. WHILE the Kiro_CLI_Drawer is open, THE CLI_Package SHALL recompute the order at the refresh interval of Requirement 26.

### Requirement 10: Session card rendering

**User Story:** As a user, I want cards I can read at a glance, in the PhantomDeck style.

#### Acceptance Criteria

1. THE CLI_Package SHALL draw every session card inside the bone frame `assets/icons/frame.png`, as the Stats keys do.
2. THE CLI_Package SHALL draw on each card a short name from the session `title`, and SHALL use the base name of the session folder when `title` is empty.
3. WHERE a card name is wider than the card, THE CLI_Package SHALL scroll it as a frame-by-frame marquee while the Kiro_CLI_Drawer is open.
4. WHILE a card has the Card_State `waiting`, THE CLI_Package SHALL blink the whole card orange-red with two frames at an interval of about 500 ms, and SHALL draw a static `APPROVE?` label below the name in the place of the `WORKING` label. The label invites the user to answer in the terminal; the deck never approves.
5. WHILE a card has the Card_State `working`, THE CLI_Package SHALL draw a static `WORKING` label and a calm purple strip that slides along the bottom edge of the card.
6. WHILE a card has the Card_State `idle`, THE CLI_Package SHALL draw the label `idle`.
7. WHILE a card has the Card_State `past`, THE CLI_Package SHALL draw a time badge for the age of `lastModifiedAt` (Requirement 11).
8. WHEN the Kiro_CLI_Drawer closes, THE CLI_Package SHALL stop every card animation before the Core restores the parent Screen, and SHALL set no card image afterwards.
9. THE CLI_Package SHALL draw no prompt text on any card.
10. THE card text sizes and colours SHALL follow design ("Card rendering"): names at the Stats Model size, status and rate lines below them, and a gradient per model family on model cards, a shared gradient on Up and Down, and a slate gradient on past cards.

### Requirement 11: Time badge

**User Story:** As a user, I want a short age on past cards, so that I can tell an old session from a recent one.

#### Acceptance Criteria

1. THE time badge SHALL show the age as a whole number and one unit letter: `m` below 60 minutes, `h` below 24 hours, `d` below 7 days, and `w` from 7 days on (proposal; the owner examples are `2h` and `1w`).
2. THE time badge SHALL round the age down to the whole unit.
3. IF the age is below one minute or negative, THEN THE time badge SHALL show `now`.
4. FOR ALL pairs of ages a ≤ b, THE time badge of a SHALL NOT denote a longer age than the time badge of b.

### Requirement 12: Pressing a live session card

**User Story:** As a user, I want to press a live card to jump to that session's terminal tab.

#### Acceptance Criteria

1. WHEN a live session card is pressed, THE CLI_Package SHALL find the Terminal_Tab whose tty equals the Session_TTY, select that tab, raise its window and activate its Terminal_App.
2. IF the Session_TTY is an Ambiguous_TTY, THEN THE CLI_Package SHALL focus no tab and SHALL show a Native_Notification that names the reason.
3. IF no Terminal_Tab in iTerm2 or Terminal.app has the Session_TTY, or the session has no Session_TTY, THEN THE CLI_Package SHALL focus no tab and SHALL show a Native_Notification that the tab was not found.
4. WHEN a session card press has been handled, THE Kiro_CLI_Drawer SHALL stay open, whatever the result (owner decision after the deck check, 2026-11-16).
5. THE CLI_Package SHALL send no keystroke on a Short_Press of a session card. The Hold_Gesture of Requirement 32 is the only card gesture that sends a keystroke.

### Requirement 13: Pressing a past session card

**User Story:** As a user, I want to press a past card to resume that session in a new terminal window.

#### Acceptance Criteria

1. WHEN a past session card is pressed, THE CLI_Package SHALL open a new window in the Preferred_Terminal that changes to the session folder and runs `kiro-cli chat --resume-id <id>` (the id form is Open Question 13).
2. THE CLI_Package SHALL build that command only from fixed text, a Session_Id that passed the session id pattern, and the session folder quoted for the POSIX shell.
3. IF the session folder does not exist or is not an absolute path, THEN THE CLI_Package SHALL open no window and SHALL show a Native_Notification that names the reason.
4. IF the `kiro-cli` executable cannot be found, THEN THE CLI_Package SHALL open no window and SHALL show a Native_Notification.
5. WHEN a past session card press has been handled, THE Kiro_CLI_Drawer SHALL stay open, whatever the result.

### Requirement 14: Preferred terminal

**User Story:** As a user, I want new CLI windows to open in my terminal app.

#### Acceptance Criteria

1. THE Preferred_Terminal setting SHALL accept `iterm2` and `terminal`, with the default `iterm2`.
2. THE CLI_Package SHALL use the Preferred_Terminal if it is installed, else the other supported Terminal_App if that is installed. IF neither is installed, THEN THE CLI_Package SHALL open no window and SHALL show the Native_Notification `No supported terminal found. Supported: iTerm2 and Terminal.app.`
3. IF the Preferred_Terminal setting holds any other value, THEN THE CLI_Package SHALL use the default and log one warning.
4. THE Preferred_Terminal SHALL apply to new windows only. Live session card presses (Requirement 12) SHALL focus the tab in whichever Terminal_App holds it.
5. A new window for New Session or a past session is a user press and MAY launch the chosen Terminal_App when it is not running (Requirement 26.3 covers polling, tab listing, focus and sends only).

### Requirement 15: New Session key

**User Story:** As a user, I want to start a new CLI session in a folder I pick.

#### Acceptance Criteria

1. WHEN New Session is pressed, THE CLI_Package SHALL show a macOS folder chooser.
2. WHEN the user chooses a folder, THE CLI_Package SHALL open a new window in the Preferred_Terminal that changes to that folder, quoted for the POSIX shell, and runs `kiro-cli`.
3. IF the user cancels the folder chooser, THEN THE CLI_Package SHALL open no window and show no notification.
4. THE CLI_Package SHALL pass the chosen folder to the terminal command only as a shell-quoted argument, and to AppleScript only as an escaped string literal.
5. THE folder chooser's default location is set in design.

### Requirement 16: Send target and send guard

**User Story:** As a user, I want the command keys to type only into a real `kiro-cli` tab, so that a command never lands in another app or shell.

#### Acceptance Criteria

1. WHEN a command key (Voice, Compact, Tangent, or a Model_Drawer model card) is pressed and the Front_Tab of the frontmost Terminal_App is the Session_TTY of a Live_CLI_Session, THE CLI_Package SHALL use that session as the Send_Target.
2. WHEN a command key is pressed and the Front_Tab is not a Live_CLI_Session tab, THE CLI_Package SHALL use the Live_CLI_Session with the newest Activity_Time that has a Session_TTY as the Send_Target, and SHALL focus its tab as in Requirement 12.1.
3. IF no Live_CLI_Session with a Session_TTY exists, THEN THE CLI_Package SHALL send nothing and SHALL show a Native_Notification that no Kiro CLI session was found.
4. WHEN the CLI_Package is about to send a keystroke, THE CLI_Package SHALL run the Send_Guard for the Send_Target immediately before that keystroke.
5. IF the Send_Guard fails, THEN THE CLI_Package SHALL send nothing and SHALL show a Native_Notification that names the reason.
6. IF the Send_Target tty is an Ambiguous_TTY, THEN THE Send_Guard SHALL fail.
7. IF the frontmost app is not the Terminal_App that holds the Send_Target, THEN THE Send_Guard SHALL fail.

### Requirement 17: Fixed commands only

**User Story:** As the owner, I want the deck limited to a few fixed commands, so that it can never type or send my text.

#### Acceptance Criteria

1. THE CLI_Package SHALL type into a Terminal_Tab only the Fixed_Commands and, on a Hold_Gesture under the conditions of Requirement 32, the Interrupt_Key.
2. THE CLI_Package SHALL type no free text, no clipboard content and no prompt.
3. THE CLI_Package SHALL send Enter only as the last step of a Fixed_Command or as the Voice stop step of Requirement 18.3.
4. THE CLI_Package SHALL accept a Model_Id for `/model <model id>` only if the Model_Id is in the current Model_Catalogue and matches a strict pattern set in design (letters, digits, `.`, `-`, `_`, `:`, bounded length).
5. IF a keystroke call fails with a macOS permission error, THEN THE CLI_Package SHALL show a Native_Notification that names the permission (Accessibility or Automation) and the app, and the pressed key SHALL show `showAlert`.

### Requirement 18: Voice toggle
**User Story:** As a user, I want to dictate into my CLI session with one key, and still decide myself when to send.
#### Acceptance Criteria
1. WHILE the Voice key is in its normal state, WHEN Voice is pressed and the Send_Guard passes, THE CLI_Package SHALL check for a microphone, type `/voice` and Enter into the Send_Target and SHALL switch the Voice key to the `REC` state for that Send_Target.
2. IF the Send_Guard fails on the first press, THEN THE Voice key SHALL stay in its normal state.
3. WHILE the Voice key is in the `REC` state, WHEN Voice is pressed and the Send_Guard passes for the same Session_Id, THE CLI_Package SHALL send one Enter and SHALL switch the Voice key to the `SEND` state (pending). The transcribed text stays unsent in the input line.
4. WHILE the Voice key is in the `REC` or `SEND` state, IF the Send_Guard fails for the session that started the cycle, THEN THE CLI_Package SHALL send nothing and SHALL keep the state.
5. WHEN the Voice key has been in the `REC` state for 2 minutes, THE CLI_Package SHALL switch it to its normal state and SHALL send nothing.
6. WHEN the recording Live_CLI_Session ends, THE CLI_Package SHALL switch the Voice key to its normal state.
7. THE CLI_Package SHALL send at most one Enter per Voice press.
8. THE CLI Voice key SHALL be separate from the Core home Voice key (core Requirement 23), and SHALL NOT use macOS Dictation.
9. WHILE the Voice key is in the `SEND` state, WHEN Voice is pressed and the Send_Guard passes for the same Session_Id, THE CLI_Package SHALL send one Enter, which submits the user's own dictated text, and SHALL switch the Voice key to its normal state. THE CLI_Package SHALL never type `/voice` while dictated text is pending, because `/voice` works only on an empty input (owner check, kiro-cli 3.3.0).
10. THE `SEND` state SHALL clear with no send on a new `turn_start` in the session log, when the session ends, or after 10 minutes.
11. IF the microphone check of criterion 1 finds no audio input, THEN THE CLI_Package SHALL send nothing, keep the normal state, show the IDE no-microphone notification and give `alert`. A failed check SHALL count as available.

### Requirement 19: Model drawer

**User Story:** As a user, I want to pick the model of my CLI session from the deck.

#### Acceptance Criteria

1. WHEN Model is pressed, THE CLI_Package SHALL open the Model_Drawer with BACK at `(0,0)`, Up at `(1,0)`, Down at `(2,0)`, and model cards at columns 1 to 4 of rows 0 to 2, filled row by row.
2. THE Model_Drawer SHALL show 12 model cards per page, in Model_Catalogue order.
3. WHEN Down is pressed and a next page exists, THE Model_Drawer SHALL show the next page. WHEN Up is pressed and a previous page exists, THE Model_Drawer SHALL show the previous page.
4. WHILE the first page is shown, THE Up key SHALL render dimmed and ignore presses. WHILE the last page is shown, THE Down key SHALL render dimmed and ignore presses.
5. THE CLI_Package SHALL draw on each model card a short name and the rate multiplier, and SHALL scroll a short name that is wider than the card.
6. WHEN the Model_Drawer opens, THE CLI_Package SHALL highlight the card whose Model_Id equals `modelId` in the `session.json` of the Send_Target, and SHALL open on the page that holds it.
7. IF no Model_Id equals that `modelId`, THEN THE Model_Drawer SHALL highlight no card and open on the first page.
8. WHEN a model card is pressed and the Send_Guard passes, THE CLI_Package SHALL type `/model <Model_Id>` and Enter into the Send_Target, SHALL stay in the Model_Drawer and SHALL move the highlight to that card (owner decision 2026-11-18).
9. IF the Send_Guard fails on a model card press, THEN THE CLI_Package SHALL send nothing and SHALL stay in the Model_Drawer.
10. WHEN BACK is pressed in the Model_Drawer, THE CLI_Package SHALL return to the Kiro_CLI_Drawer (Requirement 31.6).
11. FOR ALL Model_Catalogue lengths n ≥ 0, THE Model_Drawer SHALL have max(1, ceil(n / 12)) pages, and every model SHALL appear on exactly one page.
12. THE Model_Drawer SHALL drop models listed in `chat.modelPicker.hiddenModels` of `~/.kiro/settings/cli.json` (read again on every open, never written), and SHALL keep and highlight the current model of the Send_Target even when it is hidden, because `--list-models` also lists hidden models (check C7).

### Requirement 20: Model catalogue

**User Story:** As a user, I want the model list to come from my own CLI, so that it matches what my account can use.

#### Acceptance Criteria

1. THE CLI_Package SHALL read the Model_Catalogue by running `kiro-cli chat --list-models -f json` as a child process with an argument array, with stdin closed and a timeout set in design.
2. THE CLI_Package SHALL parse the output as a JSON object with an array `models`, and SHALL keep from each item the string fields `model_id` and `model_name` and the field `rate_multiplier`.
3. IF an item lacks a string `model_id`, or its `model_id` does not match the Model_Id pattern, THEN THE CLI_Package SHALL skip that item.
4. IF the command fails, times out or prints output that does not parse, THEN THE Model_Drawer SHALL show no model card and THE CLI_Package SHALL show a Native_Notification.
5. THE CLI_Package SHALL cache the Model_Catalogue for a time set in design, and SHALL run the command at most once per Model_Drawer open.
6. WHILE the Model_Catalogue is loading, THE Model_Drawer SHALL render model cards as plain dark tiles that ignore presses.
7. FOR ALL valid Model_Catalogue values, serializing the catalogue to the `--list-models` JSON shape and parsing it again SHALL produce an equal catalogue (round trip).

### Requirement 21: Compact key

**User Story:** As a user, I want to compact my CLI session with one key.

#### Acceptance Criteria

1. WHEN Compact is pressed and the Send_Guard passes, THE CLI_Package SHALL type `/compact` and Enter into the Send_Target.
2. THE Compact key SHALL ask for no confirmation. The CLI compacts at once with no confirmation (spike, kiro-cli 3.3.0).
3. WHILE the Voice key is in the `SEND` state for the Send_Target, WHEN Compact is pressed, THE CLI_Package SHALL send nothing, focus nothing, show the Native_Notification `Send or clear the dictated text first.` and give `alert` (send pipeline refusal `dictation-pending`), because a slash command works only on an empty input line.

### Requirement 22: Tangent toggle

**User Story:** As a user, I want to enter and leave a side conversation with one key.

#### Acceptance Criteria

1. WHEN Tangent is pressed and the Send_Guard passes, THE CLI_Package SHALL type `/tangent` and Enter into the Send_Target and SHALL flip the deck's tangent flag for that Session_Id.
2. WHILE the tangent flag is set for the Send_Target of the drawer, THE Tangent key SHALL show the `TANGENT` state (the "on" state, marked ↯).
3. IF the Send_Guard fails, THEN THE CLI_Package SHALL leave the tangent flag unchanged.
4. WHEN a Live_CLI_Session ends, THE CLI_Package SHALL clear its tangent flag.
5. WHEN a `turn_start` record whose `timestamp` is later than the last change of the tangent flag of a Live_CLI_Session appears in the `messages.jsonl` of a Tangent_Child of that session or in the session's own `messages.jsonl`, THE CLI_Package SHALL set that tangent flag to on for a record in a Tangent_Child and to off for a record in the session's own `messages.jsonl`, in addition to the press flips of criterion 1 (owner decision 2026-11-17, Open Question 22, option 2). Entering or leaving a tangent writes no record and the Tangent_Child Lease stays alive (check C2), so a tangent entered or left by hand without a prompt is not visible on disk until the next `turn_start`.
6. THE README SHALL state that the Tangent key `TANGENT` state follows the deck's own Tangent presses and the next `turn_start` in the session or in its tangent, and that after the user enters or leaves a tangent by hand without sending a prompt, the state can be wrong until the next turn starts.
7. WHILE a Tangent_Child of the Send_Target of the drawer has an Open_Turn and at least one Open_Approval, THE Tangent key SHALL blink with the two orange-red frames and the interval of Requirement 10.4.
8. WHILE a Tangent_Child of the Send_Target of the drawer has an Open_Turn and no Tangent_Child of that Send_Target meets criterion 7, THE Tangent key SHALL draw the calm purple strip of Requirement 10.5 along its bottom edge.
9. WHILE no Tangent_Child of the Send_Target of the drawer has an Open_Turn, THE Tangent key SHALL show no blink and no strip.
10. THE Tangent key SHALL take the `TANGENT` state of criterion 2 from the tangent flag and the activity of criteria 7 to 9 from the Tangent_Child files, and SHALL show both at the same time when both apply.
11. WHEN the Kiro_CLI_Drawer closes, THE CLI_Package SHALL stop the Tangent key animation before the Core restores the parent Screen, and SHALL set no Tangent key image afterwards.
12. WHILE the Voice key is in the `SEND` state for the Send_Target, WHEN Tangent is pressed, THE CLI_Package SHALL send nothing, show `Send or clear the dictated text first.`, give `alert` and leave the tangent flag unchanged.
13. THE Tangent key SHALL show the owner's `tanjent` art in the off state with no activity; any blink or strip SHALL draw a generated tile (`Tangent` off, ↯ and `TANGENT` on) under the bone frame. `turn_start` events of one poll SHALL be applied sorted by time, and on an equal time a parent record before a child record.

### Requirement 23: Approval alert on the home key

**User Story:** As a user, I want the Kiro CLI key to pulse while any CLI session waits for approval, so that I notice it from across the desk, also while the IDE works.

The alert is a visual effect on the existing Kiro CLI key. It adds no new key (owner decision, 2026-11-14). The key sits at `(0,0)`, swapped with Screenshot on 2026-11-18 (owner decision), so that the always-live key sits in a corner of the working scene.

#### Acceptance Criteria

1. WHILE at least one Waiting_Session exists and the home page is shown, THE Home_CLI_Key SHALL play the Approval_Pulse.
2. WHEN no Waiting_Session exists, THE Kiro CLI key at `(0,0)` SHALL stop the Approval_Pulse within one poll interval of Requirement 6.9, and SHALL show its normal art on the home page.
3. WHEN the Home_CLI_Key is pressed, THE Core SHALL open the Kiro_CLI_Drawer, with or without a running Approval_Pulse.
4. WHEN an Open_Approval is written to `messages.jsonl` of a Live_CLI_Session with an Open_Turn, THE Approval_Pulse SHALL start within two poll intervals of Requirement 6.9.
5. WHILE the Working_Screen is shown, THE Core SHALL show the Working_CLI_Key at `(0,0)` in place of the scene tile and exclude that position from the scene animation, so that the Kiro_CLI_Drawer can be used while the IDE works (owner decision 2026-11-18). WHILE at least one Waiting_Session exists, the Working_CLI_Key SHALL play the Approval_Pulse (Core_Change, Requirement 31.5).
6. WHILE the Working_Screen is shown and no Waiting_Session exists, THE Working_CLI_Key SHALL show its normal art with no pulse.
7. WHEN the Working_CLI_Key is pressed, THE Core SHALL open the Kiro_CLI_Drawer from the Working_Screen, and BACK in the Kiro_CLI_Drawer SHALL return as in Requirement 25.1.
8. WHEN the last Waiting_Session leaves the Card_State `waiting` while the Working_Screen is shown, THE Working_CLI_Key SHALL stop the Approval_Pulse and show its normal art within one poll interval of Requirement 6.9.
9. THE Approval_Pulse SHALL fire only when the CLI writes an Open_Approval. In "approve for me" mode no alert fires (Open Question 6).
10. THE CLI_Package SHALL count a Live_CLI_Session as a Waiting_Session for the Home_CLI_Key and the Working_CLI_Key also when only an Open_Approval of one of its Tangent_Childs gives that Live_CLI_Session the Card_State `waiting` (Requirement 7.13).
11. WHEN an Open_Approval is written to the `messages.jsonl` of a Tangent_Child with an Open_Turn, THE Approval_Pulse SHALL start within two poll intervals of Requirement 6.9.
12. WHEN the last Open_Approval of every member of every Session_Group is resolved, THE Kiro CLI key at `(0,0)` SHALL stop the Approval_Pulse as in criteria 2 and 8.

### Requirement 24: CLI work stays off the IDE screens

**User Story:** As a user, I want CLI work to stay inside the Kiro CLI drawer, so that the ghost and Stats keep showing my IDE session.

#### Acceptance Criteria

1. THE CLI_Package SHALL dispatch no work-start or work-end event to the Core DeckStore.
2. WHEN a hook event arrives for a session whose Lease says `kiro-cli`, THE Core SHALL keep the Screen, the Mood, the work tracker and Stats unchanged (core deviation of 2026-11-14, commit 29ae31d).
3. THE CLI_Package SHALL show CLI work only on Kiro_CLI_Drawer cards and through the Approval_Pulse.

### Requirement 25: Navigation

**User Story:** As a user, I want the CLI drawers to follow the same navigation rules as every other drawer.

#### Acceptance Criteria

1. THE Kiro_CLI_Drawer SHALL have BACK at `(0,0)`, and BACK SHALL return to the Screen that opened the drawer.
2. WHEN IDE work starts while the Kiro_CLI_Drawer or the Model_Drawer is open, THE Core SHALL close the open drawer and show the working screen (core Requirement 5.5).
3. WHEN Voice, Compact or Tangent is pressed, THE Kiro_CLI_Drawer SHALL stay open.
4. WHEN a key of the Kiro_CLI_Drawer or the Model_Drawer disappears from the Deck, THE Core SHALL force-close the drawer (core Requirement 4.6), and THE CLI_Package SHALL stop its animations for that drawer.

### Requirement 26: Refresh and resource use

**User Story:** As the owner, I want the CLI watcher to stay light, so that the deck does not slow the Mac.

#### Acceptance Criteria

1. WHILE the Kiro_CLI_Drawer is closed, THE CLI_Package SHALL read only Leases, the process table and the `messages.jsonl` of Live_CLI_Sessions.
2. WHILE the Kiro_CLI_Drawer is open, THE CLI_Package SHALL also read Past_CLI_Sessions and Terminal_App tab ttys, at a refresh interval set in design.
3. THE CLI_Package SHALL start no AppleScript call to a Terminal_App that is not running, except the new window of Requirement 14.5.
4. THE CLI_Package SHALL start child processes only with argument arrays and no shell, except the command that a Terminal_App window runs (Requirements 13 and 15).
5. THE CLI_Package SHALL run at most one process-table read and one Lease scan at a time.

### Requirement 27: Security

**User Story:** As the owner, I want the CLI path to add no new attack surface.

#### Acceptance Criteria

1. THE CLI_Package SHALL open no network listener.
2. THE CLI_Package SHALL start child processes through `execFile` or `spawn` with an argument array, and SHALL pass untrusted values only as arguments or by stdin.
3. THE CLI_Package SHALL insert every value from a file, the process table or the user into AppleScript source only through one escaping function for AppleScript string literals.
4. FOR ALL strings s, evaluating the AppleScript literal produced by the escaping function SHALL yield s (round trip).
5. THE CLI_Package SHALL insert a folder path into a shell command only through one POSIX shell quoting function.
6. FOR ALL strings s without a NUL character, the POSIX shell SHALL read the quoted form of s as exactly one word equal to s (round trip).
7. THE CLI_Package SHALL validate every Session_Id against the session id pattern before using it in a path, an AppleScript string or a command line, and SHALL reject any other id.
8. THE CLI_Package SHALL resolve Session_Dir and Lease paths only under `~/.kiro/sessions/` and `~/.kiro/session-leases/`, and SHALL skip a path that resolves outside them.
9. THE CLI_Package SHALL resolve the `kiro-cli` executable to an absolute path through the Core executable resolver.

### Requirement 28: Privacy and logging

**User Story:** As the owner, I want logs that never leak my sessions.

#### Acceptance Criteria

1. THE CLI_Package SHALL log through the Stream Deck logger and SHALL write no log file.
2. THE CLI_Package SHALL log no prompt text, no `messages.jsonl` content, no Lease `token` and no Lease `instanceId` or `hostId`, at any level.
3. THE CLI_Package SHALL log session titles, folder paths and Session_Ids only at debug level.
4. THE CLI_Package SHALL log the text of a typed Fixed_Command only as its command name (`voice`, `compact`, `tangent`, `model`, `enter`), and an Interrupt_Key only as `interrupt`.

### Requirement 29: Tests

**User Story:** As the owner, I want the pure CLI logic covered by property tests, so that ordering, matching and safety rules cannot regress.

#### Acceptance Criteria

1. THE test suite SHALL use vitest and fast-check, SHALL run one-shot, and SHALL send no real keystroke, run no real AppleScript and start no real `kiro-cli`.
2. THE test suite SHALL have property tests for: the approval count against a simple reference model (Requirement 6), session ordering and slot filling (Requirement 9), the Owning_Process and Ambiguous_TTY rules (Requirement 4), the Card_State rule (Requirement 7.12), the Session_Group Card_State rule (Requirement 7.18), the Tangent_Child linking rule (the Tangent_Child glossary entry and Requirement 7.17), the time badge (Requirement 11), Model_Drawer paging (Requirement 19.11), the Voice and Tangent state machines (Requirements 18 and 22), the Tangent key display (Requirements 22.7 to 22.10), the Send_Guard decision (Requirement 16), hold to stop (Requirement 32.13), and the round trips of Requirements 20.7, 27.4 and 27.6.
3. THE test suite SHALL have a regression test that reads file A, then file B, then file A, and gets each file's own approval count.
4. THE test suite SHALL have a test that every keystroke the CLI_Package issues through a mocked Automation_Layer is a Fixed_Command, or an Interrupt_Key issued by a Hold_Gesture.
5. WHEN a property test finds a bug, THE owner SHALL record it in `docs/kiro-usage-journal.md` with the date.

### Requirement 30: Documentation

**User Story:** As a new user, I want the README to say honestly what the Kiro CLI drawer does.

#### Acceptance Criteria

1. THE README SHALL describe Model A: the deck watches and focuses terminal `kiro-cli` sessions in iTerm2 and Terminal.app, and approvals are answered in the terminal.
2. THE README SHALL list every Fixed_Command the deck types and the Interrupt_Key of Requirement 32, and SHALL state that the deck never types free text or sends a prompt.
3. THE README SHALL state that the deck has no CLI cancel key and no approve or deny key, that holding a working or waiting session card for about 1 s sends one Ctrl+C to that session's tab, and that the deck never sends a second Ctrl+C within the Stop_Cooldown, because a second Ctrl+C at an idle prompt exits `kiro-cli`.
4. THE README SHALL describe the Accessibility and Automation permissions that the CLI keys need.
5. THE README SHALL state that the approval alert depends on the CLI writing an approval record, and does not fire in "approve for me" mode.

### Requirement 31: Core extension points

**User Story:** As the owner, I want the core changes this spec needs stated as requirements, so that the core gains only generic extension points and stays free of CLI references.

Each criterion below is a Core_Change. The owner approved the list on 2026-11-14. The changes are implemented in this spec's tasks after design. Each deviation from the `phantomdeck-core` spec is recorded in `docs/spec-deviations.md` and folded into the core spec at its next checkpoint.

#### Acceptance Criteria

1. WHILE a contributed drawer is open, THE Core SHALL let the contributor set the image of each contributed key at runtime and run a frame-by-frame animation on those keys, and SHALL stop that animation before the Core restores the parent Screen (Core_Change; used by Requirements 10 and 19).
2. WHEN a contributed key is pressed, THE Core SHALL call the press handler that the contributor registered for that key id (Core_Change; used by Requirements 12, 13, 15, 18, 19, 21 and 22).
3. WHILE the home page is shown, THE Core SHALL let the contributor of a drawer set images and run a frame-by-frame animation on the home opener key of that drawer, and a press on that key SHALL still open the drawer (Core_Change; used by Requirement 23.1).
4. WHEN a contributed key handler requests a close, THE Core SHALL close the contributed drawer and show the parent Screen. This is an exception to core Requirement 5.10, which keeps drawers open after a leaf action (Core_Change; used by Requirements 12.4 and 13.5).
5. WHILE the Working_Screen is shown and the contributor of a drawer requests an alert, THE Core SHALL show that drawer's opener key at the opener's home position, excluded from the scene animation, SHALL let the contributor animate the key, and SHALL open the drawer from the Working_Screen on a press. This adds a conditional third live key to the two `excludeFromAnimation` keys of core Requirement 1.6 and to the live keys in `product.md` "Screens" (Core_Change; used by Requirement 23.5 to 23.8).
6. WHEN a contributed key handler opens a child drawer, THE Core SHALL show the child drawer with BACK at `(0,0)`, BACK in the child drawer SHALL return to the contributed drawer, and BACK in the contributed drawer SHALL still return to the Screen that opened the contributed drawer. Core Requirement 5.11 limits the parent depth to one, so the mechanism is set in design (Core_Change; used by Requirement 19).
7. WHEN IDE work starts while a child drawer of criterion 6 is open, THE Core SHALL close the child drawer and its parent drawer and show the Working_Screen (core Requirement 5.5).
8. THE Core extension points of criteria 1 to 7 and 10 SHALL name no CLI concept, and THE core R27.3 scan (`scanCliReferences`) SHALL report no violation for `packages/core/src` after each Core_Change.
9. WHERE no contributor uses an extension point of criteria 1 to 7 and 10, THE Core SHALL behave as specified in `phantomdeck-core` before the Core_Change.
10. WHERE a contributor declares a hold threshold for a contributed key, THE Core SHALL report to the contributor at most one hold per key-down when the key stays down for the threshold, and one release at the key-up that says whether a hold was reported, and SHALL report neither after the view in which the key-down happened has ended. Today the Core routes key-down presses only (Core_Change, added 2026-11-16; used by Requirement 32).

### Requirement 32: Hold to stop

**User Story:** As a user, I want to hold a working session card to stop its turn, so that I can stop a runaway CLI turn from the deck without it ever exiting my `kiro-cli`.

Source: owner decisions of 2026-11-16 after the CLI step 3 deck check (`docs/spikes/cli-acceptance.md`, "Follow-ups"). The owner check on kiro-cli 3.3.0 showed that one Ctrl+C at an idle `kiro-cli` prompt only prints the warning "press Ctrl+C or Ctrl+D again to exit", and that a second Ctrl+C exits the CLI. One Ctrl+C during a turn returned the card to `idle` (CLI step 3 deck check, item 3). What one Ctrl+C does while a tool approval waits is untested (Open Question 23).

#### Acceptance Criteria

1. WHEN a Short_Press on a live session card ends, THE CLI_Package SHALL run the live card press of Requirement 12 at the key-up, and the Kiro_CLI_Drawer SHALL stay open (fix 4e9e174, `docs/spec-deviations.md` 2026-11-16).
2. WHEN a Hold_Gesture on a live session card reaches the Hold_Threshold and the Card_State of that card is `working` or `waiting`, THE CLI_Package SHALL focus the Terminal_Tab of the card's Live_CLI_Session as in Requirement 12.1 and then send one Interrupt_Key to that Live_CLI_Session.
3. THE CLI_Package SHALL use the Live_CLI_Session of the held card as the Send_Target of the Interrupt_Key, and SHALL use neither the Front_Tab choice of Requirement 16.1 nor the newest session of Requirement 16.2.
4. WHEN the CLI_Package is about to send an Interrupt_Key, THE CLI_Package SHALL run the Send_Guard of Requirements 16.4, 16.6 and 16.7 for the Send_Target immediately before the keystroke.
5. IF the Send_Guard fails for an Interrupt_Key, THEN THE CLI_Package SHALL send nothing and SHALL show a Native_Notification that names the reason, as in Requirement 16.5.
6. WHEN the Send_Guard has passed for an Interrupt_Key, THE CLI_Package SHALL run a Fresh_Log_Read for the Session_Group of the Send_Target immediately before the keystroke.
7. IF the Fresh_Log_Read finds no Open_Turn in the Send_Target or in any of its Tangent_Childs, THEN THE CLI_Package SHALL send nothing.
8. IF the CLI_Package sent an Interrupt_Key to the same Session_TTY less than the Stop_Cooldown earlier, THEN THE CLI_Package SHALL send nothing.
9. THE CLI_Package SHALL send at most one Interrupt_Key per Hold_Gesture, and SHALL send no Enter and no text with an Interrupt_Key.
10. WHEN an Interrupt_Key has been sent, THE CLI_Package SHALL play the Stopped_Flash on the held card and SHALL then show the card's current Card_State.
11. IF a Hold_Gesture on a `working` or `waiting` card sends no Interrupt_Key, THEN THE CLI_Package SHALL play no Stopped_Flash and SHALL show the `showAlert` feedback on the held key.
12. WHEN a Hold_Gesture ends on a card whose Card_State at the Hold_Threshold is `idle` or `past`, or on an empty Session_Slot, THE CLI_Package SHALL send no keystroke and SHALL run the Short_Press behavior of that card at the key-up (Requirements 8.3, 12 and 13).
13. FOR ALL sequences of key-down and key-up times on session cards, Card_States, Send_Guard outcomes, Fresh_Log_Read results, view changes and clock values, THE CLI_Package SHALL send at most one Interrupt_Key per Hold_Gesture, only to the Session_TTY of the held card after a passing Send_Guard and a Fresh_Log_Read with an Open_Turn, never within the Stop_Cooldown of an earlier Interrupt_Key to the same Session_TTY, and none on a Short_Press (property).
14. WHEN a Hold_Gesture has been handled, THE Kiro_CLI_Drawer SHALL stay open.
15. WHEN the view that showed the held card ends before the Hold_Threshold, THE CLI_Package SHALL send no Interrupt_Key for that Hold_Gesture.

## Open questions

### Resolved steering conflicts

The conflicts between Model A and the steering files listed in commit d96d797 were resolved in commit 56a15a8 (2026-11-14), which updated `tech.md`, `product.md`, `reference-project.md` and `kiro-gotchas.md` to Model A: no ACP in this spec (ACP is deferred and may be revisited), no Approve, Deny or CLI Stop key, and the narrow keystroke exception for the Fixed_Commands. Core Requirement 24.4 still says `phantomdeck-cli` registers a `cli` Stop handler that sends `session/cancel`. Under Requirement 2.5 no such handler exists; this is recorded as a core spec deviation with this spec's tasks.

Requirement 32 (hold to stop, owner decision 2026-11-16) widens the keystroke exception by the Interrupt_Key. This document changes no steering file. These steering lines no longer match and need an edit by the owner or the orchestrator:

- `tech.md`, "Kiro CLI": "No approve, deny or cancel exists for the CLI" and the keystroke exception list (`/voice`, `/model <validated id>`, `/compact`, `/tangent` and Enter) need the Interrupt_Key: one Ctrl+C, only on a Hold_Gesture of a `working` or `waiting` card, through the Send_Guard, after a Fresh_Log_Read with an Open_Turn, never within the Stop_Cooldown for the same tty.
- `reference-project.md`, musedeck "Do not reuse", the keystroke exception (owner decision 2026-11-14): add Ctrl+C under the same conditions.
- `product.md`, "Stop": "The deck has no CLI cancel and no `session/cancel` key; the user cancels in the terminal" needs the hold gesture as the one deck stop for CLI turns. The rest stays true: no core Stop key for CLI work, no `session/cancel`.
- `product.md`, "Approvals": no change (still no approve or deny key). Whether a Ctrl+C at a waiting approval rejects it is Open Question 23.
- `kiro-gotchas.md`, "Owner decisions" ("The deck has no CLI cancel, Approve or Deny key (Model A)") and "Kiro CLI terminal commands": add the hold-to-stop rule and the owner check that one Ctrl+C at an idle prompt warns and a second exits (kiro-cli 3.3.0).

### Remaining open questions

Questions 1 to 4 and 9 were resolved by the owner on 2026-11-14 and removed: ACP (deferred, not used), drawer in drawer and core extension points (Requirement 31), the alert position (Requirement 23) and the Turn_Record rule (Requirement 7). Question 20 (tangent session directory) was resolved by check C2 (`docs/spikes/phase2-cli-checks.md`, commit d09b487) and the owner decision of 2026-11-15, and removed: a Tangent_Child gets no card of its own and adds its state to the parent card, the Approval_Pulse and the Tangent key (Requirements 7.9 to 7.11, 7.13 to 7.20, 22 and 23.10 to 23.12). The tangent part of question 16 was resolved by the same decision (Requirement 22.5 and 22.6). Question 22 (tangent drift correction) was resolved by the owner on 2026-11-17 with option 2, and removed: deck presses still flip the tangent flag, and a new `turn_start` in a Tangent_Child sets it on and a new `turn_start` in the parent sets it off (Requirement 22.5 and 22.6). The remaining numbers are kept so that references stay stable.

5. **Accessibility and Automation permission UX.** The spike host already had the permission. A fresh install may show a macOS prompt on the first keystroke or the first AppleScript call to iTerm2, Terminal.app or System Events. Options: a first-run check with a notification, or only the error path of Requirement 17.5.
6. **"Approve for me" mode.** The CLI status line showed this mode. Approvals may not be asked in it, so no Open_Approval is written and no alert fires. Is a README note (Requirement 30.5) enough?
7. **Injected hook output in CLI prompts.** The `/compact` summary showed an empty "Output:" and "Exit Code: 0" block on each CLI prompt, probably from hooks. Is it PhantomDeck's global hook? The core hook commands produce no output (core Requirement 8.6). Investigate before release.
8. **Hidden models.** Do models hidden through `/model edit` appear in `--list-models`? Untested. If they do, the Model_Drawer shows models the user hid.
10. **Workspace filter for past sessions.** The spike recommends filtering past sessions to the current workspace, as the CLI `/sessions` screen does. The deck has no current workspace. Show past CLI sessions from all folders (this spec's default), or filter?
11. **Past-session marker.** `_meta.kiro.executionTarget` marked 5 of 5 CLI sessions and no IDE session in the sample. It is not a documented client field. A fresh CLI session after a Kiro update should confirm it. Older CLI sessions without it are not listed.
12. **Other terminals.** Is a `kiro-cli` running in another terminal (for example the Kiro IDE integrated terminal) out of scope? Under this spec its card shows, but a press reports "tab not found" and the command keys refuse to send.
13. **Resume id form.** Does `kiro-cli chat --resume-id` accept the v3 `sess_<uuid>` form, the bare uuid, or both? The probe tested `--resume-id` only on a v2 session (kiro-cli 3.0.0). Untested on 3.3.0.
14. **Two `kiro-cli` processes on one tty.** Seen once on `ttys002` and not reproduced. Requirement 4.4 refuses to focus or send in that case. Confirm this is acceptable.
15. **Art.** No finished art exists for Model, Compact, Tangent, Up, Down, the `REC` and `TANGENT` states, the Approval_Pulse frames or the session cards. May New Session and Voice reuse the home art (`new_session`, `voice`), or do they need CLI variants?
16. **Voice state drift.** The Voice `REC` state is deck-side. If the user stops `/voice` by hand, the key shows the wrong state. Accept this, or add a reset (for example a long press)? The tangent part was resolved on 2026-11-15 and refined on 2026-11-17 (Requirement 22.5).
17. **Voice guard failure while recording.** Requirement 18.4 keeps `REC` when the second press fails the Send_Guard. Alternative: reset to normal. Confirm.
18. **Card name source.** Requirement 10.2 uses `title` and falls back to the folder name. Is the folder name more useful on a 144 px key?
19. **Live CLI turn test pending.** The Turn_Record rule of Requirement 7 has not been checked on a running CLI turn. The owner test in `docs/spikes/phase2-cli-ide-signals.md` ("Owner test") checks one prompt with a held approval and one Ctrl+C, and records whether `status` shows `in_progress`. Until it passes, the rule has medium confidence for a running CLI turn.
21. **Open turn with no end.** The earlier draft returned a working card to `idle` after a timeout. Requirement 7 drops that timeout, because a turn can stay open for minutes and a killed process is covered by the dead Lease `pid` (Requirement 7.6). A live process that leaves a turn open without a `turn_end` was not observed. Confirm that no timeout is wanted.
23. **Ctrl+C at a waiting approval.** Requirement 32 allows a Hold_Gesture on a `waiting` card. What one Ctrl+C does at the `kiro-cli` tool approval prompt (reject the tool, cancel the turn, or only print the exit warning) is untested on kiro-cli 3.3.0. The step 4 deck check observes it. If one Ctrl+C there does not end the turn, should holding a `waiting` card be refused?
24. **Hold timing on the deck.** The Hold_Threshold of 1000 ms and the Stop_Cooldown of 3000 ms are owner values. Whether a Short_Press handled at key-up instead of key-down feels slow on the MK.2 is checked in the step 4 deck check.

### Values deferred to design

Lease and `session.json` size caps; approval poll interval; drawer refresh interval; the mechanism of the child drawer (a generic second drawer level in the Router, or a page state inside the contributed drawer; Requirement 31.6); how a contributor registers images, animations, handlers and the Working_Screen alert (Requirement 31); Model_Catalogue cache time and command timeout; the Model_Id pattern; the Approval_Pulse frame count (4 to 6) and interval; card blink colors; the folder chooser default location; notification texts; the setting store for the Preferred_Terminal; the CLI_Package name and location; the mechanism of the hold extension point (Requirement 31.10); the Stopped_Flash frame count and colors.
