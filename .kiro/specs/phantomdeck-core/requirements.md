# Requirements Document

## Introduction

PhantomDeck is a Halloween-themed Elgato Stream Deck plugin for macOS that turns a classic 15-key Stream Deck MK.2 (5x3, DeviceType 0) into a physical control panel for Kiro IDE. This spec, `phantomdeck-core`, covers the device-agnostic core (`packages/core`) and the Stream Deck surface (`packages/streamdeck-plugin`) for the IDE. The Kiro CLI drawer, ACP, approvals and real cancel belong to the separate spec `phantomdeck-cli`. This spec only reserves the CLI key and the drawer mechanism.

The requirements keep behavior that already works in two read-only references and add the new layout, working screen and mood scenes:

- `kirocan-streamdeck`: clipboard basket, session health parser, ghost animator design, screenshot, screen record and phone flows, prompt and snippet catalogue, profile auto-switch.
- `musedeck`: overlay drawers, input priority, BACK at (0,0), force-close, key-level `excludeFromAnimation`, state-machine-to-UI approach.

Facts in this document come from the steering files, `docs/kiro-cli-probe.md`, the reference source, the installed Kiro (`1.4.86`, its `kiro.kiro-agent/package.json` keybindings) and `~/.kiro/sessions` on the owner's machine. Anything not verified is marked **untested** or listed under "Open Questions". Nothing here is guessed.

### Delivery phases

Each phase leaves a working deck. The owner asked for a proposal on how to reach Phase 1 without throwaway work.

**Proposal for Phase 1 (needs owner approval, Open Question 1).** Phase 1 already uses the final home page and the final layout data. Almost every reference behavior lives inside a drawer (Snippets, Kiro Ops, Git Commit, Start Spec, Rec). A flat 15-key Phase 1 page would be thrown away in Phase 2. So Phase 1 also contains the data-driven drawer engine and a minimal router (home, drawer, working). Keys whose feature arrives in Phase 2 carry `availableFrom: 2` in the layout. They render as plain dark tiles with their label and ignore presses. Phase 2 removes the flag. No code is rewritten.

| Phase | Content |
|---|---|
| 1 | Final layout data and generated profile; icon pipeline and placeholders; drawer engine; minimal router; hook server and hook install; working screen with only Stop live; session health and mood; scene build and scene player; every reference behavior; new prompt keys in Git and Specs drawers; Voice; profile auto-switch. Drawers Snippets, Kiro Ops, Git, Specs and Rec are live. |
| 2 | Sessions drawer and its shortcut keys (each gated by manual verification); Stats drawer; Kiro CLI stub drawer; Sessions key live on the working screen with BACK returning to it; multi-session work tracking; full router property tests. |

**Alternative (strict reading of the brief).** Phase 1 is a flat page of the reference keys, and Phase 2 introduces the home page and drawers. This costs one throwaway layout, one throwaway profile and a second round of profile generation.

### Amendments after the deck results of 2026-11-09

Requirement 13 criteria 21 to 27, the glossary terms Scene scale, Edge band and Seam step, Requirement 30.11 and Open Question 18 and 19 follow the owner's test on the physical deck on 2026-11-09. The normal and worried scenes were accepted. The onfire scene showed a vertical seam inside the flame and smoke trail, a doubled pumpkin rim, a robotic feel, and a pumpkin and fire that look too big next to the other moods. Existing criteria are not renumbered. Task 8.16 (foreground priority) remains open until the owner confirms onfire on the deck. This document does not change `tasks.md`.

### Not carried over from the references

The following are excluded on purpose (see Requirement 32): Stop sending Cmd+Escape and claiming a verified cancel; direct Cmd+L presses in Struct, New Session and the file-paste flows (chat focus now comes only from the chat focus strategy, Requirement 16.7); unregistered route handlers (`onStruct`, `onAskKiro`, `onInlineChat`, `onTerminalToChat`, `onSnippet`, `onScroll`, `onSessionNavigate`, `onModelSwitch`); unused code (`navigateSession`, `scrollKiro`, `replaceChatInput`, `KiroAutomation.askKiro`, `AVAILABLE_MODELS`, the unstarted `WsServer`); `mediaBlocked` and `MEDIA_BLOCK_MIN`; HTTP servers bound to all interfaces (except the phone receiver, Requirement 21); clipboard overwrites without restore; seeded billing numbers; `PageManager`; unregistered `WebConsoleAction`, `PagePrevAction` and the duplicate `HaltAction`; `/tmp` logging with console overrides; keystroke automation as a CLI path; an unchecked state machine; the beam-animator race.

### Scope

In scope: macOS, Kiro IDE, classic MK.2. Out of scope on purpose: MCP, Windows, Kiro Crew, any CLI behavior (`phantomdeck-cli`), approve and deny keys.

## Glossary

- **Deck**: the physical classic 15-key Stream Deck MK.2.
- **Position**: a key location `(row, col)`, row 0-2 and col 0-4. Tile index is `row * 5 + col`.
- **Layout**: the single data declaration of every page and every key (Requirement 1).
- **Home page**: the 5x3 page shown while Kiro is idle.
- **Drawer**: a page that takes over all 15 positions and is opened by an opener key. Drawers are overlays rendered by the plugin, not Stream Deck profile pages (Open Question 2 in `product.md` is treated as "overlay" because it is proposed there).
- **Opener key**: a home key marked `>` that opens a drawer.
- **BACK key**: the up-arrow key at `(0,0)` in every drawer.
- **Screen**: the current state of the Deck: `home`, `drawer(id)` or `working`.
- **Router**: the pure reducer that owns the Screen (Requirement 5).
- **Working screen**: the full-deck mood scene with the live keys on top.
- **Live key**: a key that keeps its resting image and accepts presses on the working screen. Marked `excludeFromAnimation` in the Layout.
- **Resting image**: the image a position shows for the current Screen when no scene plays.
- **Scene**: the frame sequence for one mood, sliced into one tile per position.
- **Scene scale**: the per-mood factor `SCENE_SCALE` by which the build shrinks a normalized frame before slicing (Requirement 13.21).
- **Edge band**: the strip of `EDGE_BAND_PX` columns just inside each vertical edge of a scaled picture that lies inside the deck, in which content fades into the background (Requirement 13.25).
- **Seam step**: the brightness step across the boundary between a both-covered region and a strip covered by one frame in an in-between frame (Requirement 13.26).
- **Mood**: `normal`, `worried` or `onfire`.
- **Hook Server**: the local HTTP server that receives Kiro hook events.
- **Hook event**: `prompt-submit` (Kiro started a turn) or `agent-stop` (Kiro finished). Kiro's own names differ by hook format (Open Question 3).
- **Work session**: one Kiro IDE chat session, identified by the `session_id` in the hook payload.
- **Health**: context usage percent and media count read from a session's `messages.jsonl`.
- **Automation Layer**: the interface that wraps keystrokes, clipboard, frontmost-app query, notifications, screen capture, image conversion and child processes. Tests inject a mock.
- **Chat input**: the Kiro IDE chat text field.
- **File-oriented prompt**: a prompt about the active editor file (Kiro Ops keys only). No keystroke attaches the file: on Kiro 1.4.86 Kiro already sees the active editor file (spike S5).
- **Chat focus strategy**: the single component that puts keyboard focus in the chat input before a flow pastes. Its value is the config field `chatFocus`: `cmdL` (default), `assumeFocused` or `cmdShiftL`.
- **Basket**: the in-memory queue of the Ask Kiro key.
- **Action effect**: the single action request produced by the DeckStore for an accepted key press.
- **Native notification**: a user-visible macOS notification sent through the Automation Layer.
- **Key feedback**: the Stream Deck confirmation or alert shown on the pressed Position through `showOk` or `showAlert`.
- **Live plugin**: the running `packages/streamdeck-plugin` process that connects the DeckStore, ActionRunner, SlotAction and Automation Layer.
- **Receiver**: the temporary LAN HTTP server of the Phone Rec key.
- **Receiver token**: the persistent secret required by the Receiver's upload URL to authorize a Phone Rec upload; the token remains unchanged across captures.
- **Upload URL**: the complete Receiver URL, including the Receiver token, that the iPhone Shortcut uses for Phone Rec uploads.

## Requirements

### Requirement 1: Single-source deck layout

**User Story:** As the owner, I want the whole layout declared as data in one place, so that the router, the renderer, the profile and the tests can never disagree.

#### Acceptance Criteria

1. THE Layout SHALL be one plain-data module in `packages/core` that declares the home page and every drawer, and every consumer (Router, renderer, profile generator, tests) SHALL read positions and key identities only from it.
2. THE Layout SHALL declare for each key: `id`, `label`, `kind` (`action`, `opener`, `back`, `stat`, `empty`, and `custom`, which is allowed only on a page contributed by `phantomdeck-cli`; rule `custom-placement`), `art` (an icon file name or none), `action` or `opens`, `excludeFromAnimation`, and `availableFrom` (phase number).
3. THE Layout SHALL define exactly 15 positions for the home page and for each drawer, and every unused position SHALL be an explicit `empty` key rendered as a plain dark tile.
4. THE Layout SHALL place a `back` key at `(0,0)` of every drawer, and no other key at `(0,0)` of any drawer.
5. THE Layout SHALL define the home page as in the table below, and each drawer as in the tables that follow.
6. THE Layout SHALL set `excludeFromAnimation` to true on exactly two keys: Sessions at `(0,4)` and Stop at `(2,4)`.
7. IF the Layout contains a duplicate key id, an opener to an unknown drawer, a page that does not have 15 positions, a drawer without BACK at `(0,0)`, or an `art` file that does not exist in `assets/icons`, THEN the build and the test run SHALL fail with the offending id.

Home page (`>` opens a drawer):

| Row \ Col | 0 | 1 | 2 | 3 | 4 |
|---|---|---|---|---|---|
| 0 | Kiro CLI > | Voice | Snippets > | Kiro Ops > | Sessions > |
| 1 | Struct | Git > | Specs > | Go! | Ask Kiro |
| 2 | Term to Chat | Stats > | Rec > | Screenshot | Stop |

Drawers (BACK is at `(0,0)` in all; slots not listed are `empty`):

| Drawer | Row 0 (cols 1-4) | Row 1 | Behavior |
|---|---|---|---|
| Snippets | Be Honest, Don't Code Yet, Show Options, Explain Why | Keep Short, No Tests | paste text, do not send |
| Kiro Ops | Criticize, Refactor, Write Tests, Explain | Fix Bug, Optimize, Review, Document, Simplify | file-context prompts, sent after the chat focus step |
| Rec | Screen Rec, Phone Rec | none | capture flows |
| Git | Commit, Review Changes, PR Description, Resolve Conflicts | Git Status, Git Diff, Git Log | Commit, Review Changes, PR Description and Resolve Conflicts use plain prompts, sent; Git Status, Git Diff and Git Log are read-only prompts, sent |
| Sessions (Phase 2) | New Session, Previous Tab, Next Tab, Close Session | Find in Chat | keyboard shortcuts, all untested |
| Specs | Start Spec, Understand Workspace, Next Task, Update Spec | Check Done, Bugfix Spec, Generate Spec | plain prompts, sent, quality untested; Bugfix Spec pastes a template and does not send |
| Stats (Phase 2) | Context %, Media count, Credits this session, Model | none | live values drawn on the key |
| Kiro CLI (Phase 2 stub) | one placeholder key at `(0,1)` | none | contents come from `phantomdeck-cli` |

### Requirement 2: Shipped profile matches the layout

**User Story:** As the owner, I want the shipped Stream Deck profile to match the Layout, so that a key never does something different from what the Layout says.

#### Acceptance Criteria

1. THE build SHALL generate the profile entries (action UUID per position, profile name, DeviceType 0) from the Layout, and SHALL NOT rely on hand-edited position lists.
2. THE test suite SHALL read the generated profile and compare it with the Layout position by position, and SHALL fail on any difference in position count, action identity or device type.
3. THE guarantee SHALL be the comparison test, not the generator: IF the profile format cannot be produced programmatically (Open Question 6), THEN a hand-made profile SHALL be committed and the same test SHALL parse it and compare it.
4. WHEN the Layout changes, THE build SHALL fail until the profile is regenerated or updated to match.
5. THE profile SHALL contain a PhantomDeck action on all 15 positions, because a drawer takes over all 15 keys.

### Requirement 3: Key images, icons and placeholders

**User Story:** As a user, I want every key to show Halloween art or a clear placeholder, so that the deck is readable and consistent.

#### Acceptance Criteria

1. THE build SHALL downscale each source icon in `assets/icons` (472x472) to 144x144 PNG into a generated folder, and SHALL NOT modify or write into `assets/`.
2. WHERE a key has an `art` entry, THE renderer SHALL show that icon, and SHALL clear the Stream Deck title so that the label baked into the art is not doubled.
3. WHERE a key has no art and is not `empty`, THE renderer SHALL generate a 144x144 placeholder: a dark-purple tile with a centered text label of at most two lines, legible at key size, taken from the Layout `label`.
4. THE renderer SHALL render `empty` keys as a plain dark tile without a label.
5. THE renderer SHALL render the BACK key from `back.png`.
6. WHERE a key is `availableFrom` a later phase than the shipped phase, THE renderer SHALL render it as a dark tile with its label and THE Router SHALL ignore its presses.
7. THE Layout SHALL use art and placeholders exactly as listed below.

Keys with finished art (use the file by name; image content was not visually checked here):

| Page | Keys |
|---|---|
| Home | Screenshot (`screenshot`), Struct (`struct`), Go! (`go`), Ask Kiro (`ask_kiro`), Term to Chat (`term_to_chat`), Stop (`stop`), Voice (`voice`), Snippets (`snippets`), Kiro Ops (`kiro_ops`), Sessions (`sessions`), Git (`git`), Specs (`specs`), Stats (`stats`), Rec (`rec`), Kiro CLI (`kiro_cli`) |
| All drawers | BACK (`back`) |
| Snippets | Be Honest (`be_honest`), Don't Code Yet (`dont_code_yet`), Show Options (`show_options`), Explain Why (`explain_why`), Keep Short (`keep_short`), No Tests (`no_tests`) |
| Kiro Ops | Criticize (`criticize`), Refactor (`refactor`), Write Tests (`write_tests`), Explain (`explain`), Fix Bug (`fix_bug`), Optimize (`optimize`), Review (`review`), Document (`document`), Simplify (`simplify`) |
| Rec | Screen Rec (`screen_rec`), Phone Rec (`phone_rec`) |
| Git | Commit (`commit`), Review Changes (`review_changes`), PR Description (`pr_description`), Resolve Conflicts (`resolve_conflicts`), Git Status (`git_status`), Git Diff (`git_diff`), Git Log (`git_log`) |
| Specs | Start Spec (`start_spec`), Understand Workspace (`understand`), Next Task (`next_task`), Update Spec (`update_spec`), Check Done (`check_done`), Bugfix Spec (`bugfix_spec`), Generate Spec (`generate_spec`) |
| Sessions | New Session (`new_session`) |

Keys that need a generated text placeholder:

| Page | Keys |
|---|---|
| Sessions | Previous Tab, Next Tab, Close Session, Find in Chat |
| Kiro CLI stub | the stub key at `(0,1)` |

Display keys (not art, not placeholders): Stats Context %, Media count, Credits this session and Model draw live values (Requirement 26).

Note: `new_session.png` exists, so the Sessions drawer's New Session key uses art, although the brief listed Sessions drawer keys as placeholders.

### Requirement 4: Drawer mechanism

**User Story:** As a user, I want drawers that take over the whole deck and always let me go back, so that I never get stuck.

#### Acceptance Criteria

1. THE drawer engine SHALL be one data-driven implementation that renders any drawer from the Layout, and SHALL NOT use one hand-written class per drawer.
2. WHEN a drawer opens, THE engine SHALL set the drawer image on all 15 visible positions in one pass.
3. WHEN a drawer opens, THE engine SHALL stop or suspend any running scene before the first drawer image is set, and no scene frame SHALL be applied after that point.
4. WHILE a drawer is open, THE Router SHALL give every key press to the drawer before any page action runs.
5. WHEN BACK at `(0,0)` is pressed, THE Router SHALL close the drawer and restore the parent Screen's resting images on all positions.
6. WHEN a drawer is open and any of its 15 keys disappears from the Deck, THE engine SHALL force-close the drawer so that no stuck state remains.
7. WHEN a key appears while a drawer is open, THE engine SHALL render that key's drawer image, not the home image.
8. WHEN an `empty` or unavailable key is pressed in a drawer, THE engine SHALL do nothing.
9. THE drawer definition SHALL support an optional auto-close condition evaluated on each state change, so that `phantomdeck-cli` can close its drawer when the agent leaves the waiting-approval state. THE core SHALL define no approval drawer.
10. THE drawer engine SHALL accept key contributions for a drawer id from outside the core, and SHALL validate them against the invariants of Requirement 1 (BACK at `(0,0)`, 15 positions).
11. THE core SHALL offer the extension points X1 to X10 that `phantomdeck-cli` defines in its design ("Core extension points"): drawer contributions with their own press, image, show and hide handlers (X1), a key surface for contributed keys (X2), opener animation hooks (X3), a `CLOSE_DRAWER` event (X4), Working_Screen alerts (X5), one sub-page level inside a contributed drawer (X6), the Renderer order on a view change (X7), `resolveTool` for named executables (X8), a Renderer built from the frozen registry layout (X9) and a hold gesture for contributed keys (X10). Without a contribution, core behavior SHALL be unchanged.

### Requirement 5: Navigation router

**User Story:** As the owner, I want one pure router that owns the Screen, so that navigation is predictable and testable.

#### Acceptance Criteria

1. THE Router SHALL be a pure function `(state, event) -> state` with no I/O. Rendering and automation SHALL be derived from state changes outside it.
2. THE Router state SHALL hold exactly one current Screen (`home`, `drawer(id)` or `working`) and, for a drawer opened from the working screen, the working parent.
3. WHEN an opener key is pressed on `home`, THE Router SHALL move to `drawer(id)` with parent `home`.
4. WHEN BACK is pressed in `drawer(id)`, THE Router SHALL move to the parent Screen.
5. WHEN a work-start event arrives in any Screen, THE Router SHALL move to `working` and discard any open drawer.
6. WHEN a work-end event arrives in any Screen, THE Router SHALL move to `home` and discard any open drawer.
7. WHILE the Screen is `working`, THE Router SHALL accept presses only on Live keys, and SHALL ignore all others without calling any automation.
8. WHEN Sessions is pressed on `working` (Phase 2), THE Router SHALL move to `drawer(sessions)` with parent `working`.
9. WHEN BACK is pressed in `drawer(sessions)` whose parent is `working` and work is still active, THE Router SHALL move to `working`.
10. WHEN a leaf action key is pressed in a drawer, THE Router SHALL keep the drawer open unless the action starts work (Open Question 8). Exception: a `CLOSE_DRAWER` event for the open drawer SHALL clear the drawer and keep the mode, so the Deck shows home when idle and the working screen when working; for any other drawer it SHALL change nothing.
11. FOR ALL event sequences, THE Router SHALL end in exactly one valid Screen, SHALL keep a parent depth of at most one (two inside a contributed drawer that opens a sub-page: `SUB_OPEN` and `SUB_CLOSE`, where BACK in a sub-page clears only the sub-page and every rule that clears or changes the drawer also clears it), and SHALL NOT lose or duplicate the work flag or the open drawer.
12. THE Router SHALL map a press at a position, given the state, to exactly one result: navigate, run action id, or ignore.

### Requirement 6: Hook Server security and routes

**User Story:** As the owner, I want the hook server to be local-only and hard to abuse from a browser, so that a web page cannot drive my deck.

#### Acceptance Criteria

1. THE Hook Server SHALL listen on `127.0.0.1` only, passing the host explicitly, and SHALL NOT listen on any other interface.
2. THE default ports SHALL be HTTP 9958 and WebSocket 9957 (reserved, Open Question 11), and the HTTP port SHALL be configurable.
3. THE Hook Server SHALL accept state-changing routes (`prompt-submit`, `agent-stop`) by POST only, and SHALL answer any other method on them with 405 and an `Allow` header without changing state.
4. THE Hook Server SHALL NOT change state on any GET request.
5. IF a request carries an `Origin` header, THEN THE Hook Server SHALL reject it with 403 before routing, on every route.
6. IF the `Host` header is not `127.0.0.1:<port>` or `localhost:<port>`, THEN THE Hook Server SHALL reject the request with 403 (DNS rebinding).
7. THE Hook Server SHALL NOT require a token, because hook files are committed to the repository.
8. THE Hook Server SHALL cap the request body size, answer 400 for malformed JSON, 404 for unknown routes, and SHALL NOT crash on any input.
9. THE Hook Server SHALL accept a `session_id` only if it matches a strict pattern (letters, digits, `_`, `-`, bounded length), because the id is later used to build a file path. Otherwise it SHALL reject the event with 400.
10. THE read-only health route SHALL return only a status flag, and SHALL NOT return session ids, prompt text or paths.
11. IF the HTTP port is already in use, THEN THE plugin SHALL log the error and keep all non-hook keys working, and SHALL NOT crash.

### Requirement 7: Work state from hooks

**User Story:** As a user, I want the deck to enter the working state only when Kiro really starts a turn, so that it never lies about what Kiro is doing.

#### Acceptance Criteria

1. WHEN a valid `prompt-submit` event arrives, THE core SHALL mark that Work session as working.
2. THE core SHALL NOT enter working because a deck key was pressed (no optimistic working state).
3. WHEN a valid `agent-stop` event arrives, THE core SHALL mark that Work session as idle.
4. IF no `agent-stop` event arrives for a working Work session within a timeout, THEN THE core SHALL mark it idle. The timeout value is set in design, and a new `prompt-submit` for the same session SHALL restart it.
5. WHEN Stop is pressed, THE core SHALL mark all Work sessions idle and SHALL ignore `prompt-submit` events for the following suppression window (reference: 5000 ms; the value is set in design).
6. THE core SHALL tolerate duplicate, repeated and out-of-order hook events: a repeated `prompt-submit` SHALL only restart the timeout, and an `agent-stop` for an idle session SHALL be a no-op.
7. WHEN a key that submits a prompt fires, THE core SHALL ignore further prompt-submitting keys until the `prompt-submit` event arrives or a guard timeout elapses (value set in design), and SHALL NOT change the Screen during that time.
8. IF the guard timeout elapses without a `prompt-submit` event, THEN THE core SHALL log one warning that the hooks may not be installed.
9. WHEN a hook event belongs to a Kiro CLI session (its lease in `~/.kiro/session-leases` has `clientName` `kiro-cli`), THE core SHALL drop it before the store: no working screen, mood, Work session, Stats hook session or New Session marker change. IDE and unknown origins SHALL pass through. Kiro hooks also fire for CLI v3 sessions.
10. BECAUSE Spec sessions send no `prompt-submit` hook, THE core SHALL also read turn records in `messages.jsonl` as a fallback: a `turn_start` with no later `turn_end` of the same `turnId`, in a file modified within the last 60 s, SHALL be reported once as `prompt-submit` and its end once as `agent-stop`, through the same origin gate. A turn SHALL never be reported twice, so Stop is not undone. Sessions whose `session.json` carries `_meta.kiro.executionTarget` SHALL be skipped.

### Requirement 8: Hook definitions and install step

**User Story:** As the owner, I want the hooks shipped in the repo and installed globally without touching my other hooks.

#### Acceptance Criteria

1. THE repository SHALL contain the PhantomDeck hook template at `packages/streamdeck-plugin/hooks/phantomdeck-hooks.json`, not under `.kiro/hooks`, so that the placeholder copy never runs in this workspace. `.kiro/hooks` holds only the development hooks (`phantomdeck-dev.json`).
2. THE install step SHALL copy them to `~/.kiro/hooks`, because hooks there are global and fire in every workspace.
3. THE install step SHALL create or overwrite only the files it owns (name prefix `phantomdeck`), and SHALL NOT read, modify or delete any other file in `~/.kiro/hooks`, including `mxkiro-bridge.json`.
4. THE install step SHALL be idempotent, SHALL offer a dry run, and SHALL offer an uninstall that removes only the files it owns.
5. THE working hook SHALL deliver the `session_id` from the hook's stdin JSON to the Hook Server, the way the existing `mxkiro-bridge` hook obtains it (the transport is set in design; forwarding the raw stdin avoids a Python dependency).
6. THE hook commands SHALL call `127.0.0.1` by literal address, use POST, use a short curl timeout, produce no output, and exit 0 even when PhantomDeck is not running, so that Kiro is never blocked.
7. THE installed hook commands SHALL use the configured HTTP port.
8. IF the hook formats differ between `.kiro/hooks` and `~/.kiro/hooks`, THEN THE repo SHALL ship each file in the format its location accepts (Open Question 3).
9. WHEN a hook in the workspace and the global copy both fire, THE core SHALL handle the duplicates by Requirement 7.6.

### Requirement 9: Working screen

**User Story:** As a user, I want the whole deck to become a haunted scene while Kiro works, with only the keys I need still live.

#### Acceptance Criteria

1. WHEN Kiro starts working, THE Deck SHALL leave the open page or drawer and show the working screen.
2. THE working screen SHALL play the current Mood scene across all 15 positions except Live keys.
3. THE Live keys SHALL be Sessions at `(0,4)` and Stop at `(2,4)`, shown with their normal icons. In Phase 1 only Stop is live, because the Sessions drawer ships in Phase 2, and the Sessions position shows its scene tile. A contributed drawer that alerts (extension X5) SHALL make its home opener a third live key while the alert lasts. `phantomdeck-cli` keeps its alert on at all times (owner decision 2026-11-18), so the Kiro CLI opener at `(0,0)` is always live on the working screen and pulses only during a pending CLI approval. A press opens the drawer and BACK returns to the working screen. The rule of exactly two `excludeFromAnimation` keys is unchanged.
4. WHEN a non-live key is pressed on the working screen, THE Deck SHALL ignore the press, and SHALL NOT send any keystroke or prompt.
5. WHEN Sessions is pressed on the working screen (Phase 2), THE Deck SHALL open the Sessions drawer with all its keys live and the scene suspended.
6. WHEN Kiro becomes idle, THE Deck SHALL stop the scene, restore every key and show the home page.
7. WHEN the working screen starts, THE Deck SHALL pick the Mood from an immediate health read, and SHALL start playing without waiting for that read.
8. THE working screen SHALL NOT display prompt text.
9. Example: GIVEN the user opened Git and pressed Review Changes WHEN Kiro submits the prompt THEN the Git drawer closes AND every position shows scene tiles AND only Sessions (Phase 2) and Stop remain visible with their normal icons AND pressing any other key does nothing.

### Requirement 10: Work state across multiple sessions

**User Story:** As a user with several Kiro chats, I want the deck to stay honest when I switch between them.

#### Acceptance Criteria

1. THE core SHALL track working state per Work session id.
2. WHILE at least one Work session is working, THE Deck SHALL show the working screen.
3. WHEN `agent-stop` arrives for one Work session, THE core SHALL remove only that session. THE Deck SHALL return to the home page only when no Work session is working.
4. THE Mood SHALL follow the health of the most recently prompt-submitted Work session that is still working.
5. THE core SHALL NOT depend on knowing which chat tab is in the foreground, because Kiro gives no signal for it.
6. THE timeout of Requirement 7.4 SHALL apply per Work session.

Proposal: when the user switches to another chat while one session works, the deck keeps the working screen for the session that works. The Deck does not follow the foreground tab. See Open Question 7.

### Requirement 11: Session health reading

**User Story:** As a user, I want the ghost mood to follow real context usage and media count of the working session.

#### Acceptance Criteria

1. THE health reader SHALL parse `messages.jsonl` lines of the form `{"payload": ...}`, SHALL keep the last `payload.value.usagePercentage` where `payload.key == "contextUsage"`, and SHALL sum `payload.images.length` over records with `payload.type == "user"`.
2. THE health reader SHALL skip blank and malformed lines, including a partially written last line.
3. THE health reader SHALL locate the file by globbing `~/.kiro/sessions/*/sess_<id>/messages.jsonl` for the exact validated session id, and SHALL NOT compute the workspace hash.
4. THE health reader SHALL cache per file path, keyed by path with the file's mtime and size, so that switching to an older session shows that session's own health.
5. IF no session id was provided, THEN THE health reader SHALL use the most recently modified `sess_*/messages.jsonl`. IF a provided id is not found, THEN it SHALL report unknown health, shown as `normal`.
6. THE health reader SHALL re-read a file only when its mtime or size changed, and SHALL NOT block the event loop for a large file.
7. WHILE a Work session is working, THE health reader SHALL poll its file at an interval (reference: 3000 ms) and SHALL read once immediately at work start.
8. THE health reader SHALL NOT log file contents.

### Requirement 12: Mood selection

**User Story:** As a user, I want the scene to show a worried or burning ghost when my session is getting too long.

#### Acceptance Criteria

1. THE mood function SHALL be pure and map `(contextPercent, mediaCount)` to `normal`, `worried` or `onfire`.
2. THE context rule SHALL be: 60 percent or more is `worried`, 75 percent or more is `onfire`. These match the reference and are consistent with the 80 percent `summarizationThreshold` seen in the probe notes (`kiro-cli-probe.md`).
3. THE media rule SHALL be: 50 or more is `worried`, 70 or more is `onfire`. These are the reference values. The reference limit of 100 media segments is **unverified**.
4. THE mood SHALL be the more severe of the context result and the media result.
5. THE mood function SHALL be monotonic: raising either input SHALL NOT lower the mood.
6. THE thresholds SHALL be constants in one place.
7. THE mood SHALL apply only while Kiro works, and SHALL NOT change the idle deck.
8. THE core SHALL NOT refuse media keys near the media limit in this spec (`product.md` open question 3). The reference constants `MEDIA_BLOCK_MIN` and `mediaBlocked` are dropped.

### Requirement 13: Scene asset build

**User Story:** As the owner, I want the scene frames converted into clean per-key tiles at build time.

#### Acceptance Criteria

1. THE build SHALL process the frames of `assets/normal` (6), `assets/worried` (5) and `assets/onfire` (6) in this order: trim dark border artifacts on every edge, normalize every frame to one size at the 5:3 deck ratio (720x432), correct background color, slice into 15 tiles of 144x144, write to a generated folder.
2. THE build SHALL derive the source frame count S of each scene from the number of source files, accept any S of at least one, and fail with a clear message for zero source frames. The frame count of the played loop is defined in criterion 9.
3. THE build SHALL reach 5:3 by cropping or by letterboxing, as chosen in design (Open Question 5), and SHALL apply the same choice to all scenes.
4. THE build SHALL correct per-frame background color drift so that, within one scene, the background color measured in a defined region differs between any two frames by no more than a tolerance set in design.
5. THE build SHALL name tiles by mood, frame and tile index `row * 5 + col`.
6. THE build SHALL be deterministic: the same inputs SHALL produce byte-identical outputs.
7. THE build SHALL NOT modify or write into `assets/`, and the generated folder SHALL NOT be committed.
8. FOR ALL synthetic images, slicing and re-stitching the 15 tiles SHALL reproduce the normalized frame.
9. THE build SHALL produce for each mood one alternating loop made of a mirrored pass and a forward pass, rotated so that it starts with the clean frame of criterion 20. THE mirrored pass SHALL be the S normalized frames in source order, each flipped horizontally, so that the ghost enters from the right edge and runs to the left while the pumpkin chases it. THE forward pass SHALL be the S normalized frames in source order, so that the ghost runs from left to right. THE base sequence of a loop is therefore: clean frame, the S mirrored frames, clean frame, the S forward frames, cyclic. Loop position 0 is the first clean frame, and the first stored frame of every loop is the clean frame. THE loop SHALL repeat as mirrored pass, forward pass, mirrored pass, and so on. THIS rule SHALL apply to the moods `normal`, `worried` and `onfire`.
10. THE build SHALL insert k in-between frames between every pair of consecutive frames of the base sequence, including the wrap-around from the last forward frame to the first clean frame, where k is defined per pair in criterion 11. EACH in-between frame SHALL be motion-compensated, computed on the full 720x432 frames before slicing, as defined in criteria 15 to 17.
11. THE build SHALL choose the number k of in-between frames per pair so that the creatures move at a constant speed. FOR a pair with a usable shift dx (dx is not 0 and the margin rule of criterion 17 does not select the fallback) and for an in-pass pair that uses the substitute shift dx of criterion 17, THE build SHALL insert k = max(1, round(|dx| / PX_PER_FRAME) - 1) in-between frames, rounding half up, where PX_PER_FRAME = 44 is a build-time constant in one place (44 px per image at 66 ms, about 667 px per second, the same speed as the previous 55 px per image at 83 ms). FOR an in-pass pair of a pass that has no usable pair (criterion 17) and for every pass-end junction pair (the pair from the last frame of a pass to the clean frame), THE build SHALL insert K0 cross-dissolve in-between frames, where K0 = 2 is a build-time constant in one place. K0 replaces the former constant K. FOR every entry junction pair (the pair from the clean frame to the first frame of a pass), THE build SHALL insert m slide-in in-between frames as defined in criterion 20.
12. THE number of stored frames F of a mood loop SHALL be the sum over all 2 x S + 2 pairs n of the cyclic base sequence (including the wrap-around pair) of (1 + k_n), where each pair contributes its earlier frame and its k_n in-between frames, so that both clean frames of criterion 20 are included in F once each. THE build SHALL slice and name all F stored frames by mood, frame and tile index as in criterion 5, SHALL write F to `scenes.json` (criterion 19), and SHALL fail if the number of generated frame files differs from F. Example: with S = 6 and every k_n = 2, F = 14 x 3 = 42. THE number of loop positions N that the player plays is defined in criterion 18 and is not the number of stored frames.
13. THE mirrored pass and the in-between frames SHALL be computed from the normalized frames only, SHALL NOT modify or write into `assets/`, and SHALL be deterministic as in criterion 6.
14. FOR ALL synthetic images, the mirrored frame flipped horizontally again SHALL equal the forward frame, and a cross-dissolve of two identical frames SHALL equal that frame. FOR ALL synthetic frame pairs with dx = 0, the in-between frames SHALL equal the plain linear cross-dissolve of the pair under the K0 rule (criterion 17), not the narrow-window weight of criterion 16. FOR ALL values of t, THE weight w SHALL satisfy w(t) = 0 for t <= 0.5 - HALF_WINDOW, w(t) = 1 for t >= 0.5 + HALF_WINDOW, w(0.5) = 0.5, and SHALL be non-decreasing, and wA + wB SHALL equal 256. FOR a synthetic pair in which a block leaves the deck (the block is present in A and absent in B), THE in-between frames with t <= 0.5 - HALF_WINDOW (before the middle of the pair) SHALL show the block at full opacity (pixel color equal to the source color). FOR ALL synthetic pairs in which a block exists in A but not in B (leaving) or in B but not in A (entering), for K = 1..3 in-between frames and both directions of motion, THE visible width of the block in every in-between frame SHALL equal the block width minus the columns clipped by the deck edge, so that the block is never cut inside the deck. FOR a synthetic pair in which a block is present in both frames and aligned, THE silhouette of the block in every in-between frame SHALL equal one block within 1 px of fringe. FOR a synthetic frame pair in which a block is moved by a known horizontal shift, THE in-between frame i SHALL show the block at the interpolated position, within 1 px. FOR a synthetic pair in which a block leaves the deck at one side (the later frame holds only the part of the block that lies inside its own frame), NO in-between frame SHALL show a vertical edge of the block at a column other than the deck edge: in every in-between frame the rightmost block column (block leaving at the right side) or the leftmost block column (block leaving at the left side) SHALL be the last or first deck column respectively, or the block SHALL lie fully inside the deck. FOR a synthetic pair in which the block stays inside both frames, THE result SHALL equal the previous behavior (block positions within 1 px, as above, and the narrow-window weight unchanged). FOR ALL values of S and all k_n, the hold frames of criterion 18 SHALL NOT increase the number of stored frame files, which SHALL stay F. FOR ALL pairs whose |dx| is at least PX_PER_FRAME and that use the shift (not the fallback), THE displacement per image |dx| / (k + 1) SHALL be within 0.5 x to 1.5 x PX_PER_FRAME. THE clean frame SHALL be uniform: all of its pixels SHALL equal the scene background color. FOR ALL loop positions in a hold, THE position SHALL map to the clean frame. THE stored frame that directly precedes a clean frame in the loop SHALL be a dissolve toward the clean frame (the last in-between frame of the pair from the last source frame of the pass to the clean frame). THE first stored frame of every loop SHALL be the clean frame, and its pixels SHALL all equal the scene background color. THE clean frame and every held position SHALL contain no foreground pixel inside the deck, and THE first image after the first hold SHALL show foreground pixels only within one displacement step of the entering edge (the creatures have just reached the deck edge). FOR ALL entry pairs, THE displacement per image D / (m + 1) SHALL be within 0.5 x to 1.5 x PX_PER_FRAME. FOR ALL synthetic frames, sliding the entry frame by its full shift D SHALL give back the original frame in all columns that the shift did not uncover, and the position of the last entry image SHALL differ from the first source image by about one step D / (m + 1). FOR a synthetic pass of three frames in which the first pair and the last pair each move a block by a known horizontal shift, and in which the middle pair has the same moving block plus a second element that leaves the frame so that the own estimate of the middle pair is rejected, THE middle pair SHALL use the substitute shift of criterion 17 (the rounded mean of the shifts of the two neighbouring pairs), and its in-between frames SHALL show the moving block at the interpolated position of the substitute shift within the tolerance of the neighbouring pairs. FOR a synthetic pass in which no pair has a usable shift, THE rejected in-pass pairs SHALL still use the plain cross-dissolve with K0 in-between frames.
15. THE build SHALL estimate, for each pair of consecutive loop frames A (earlier) and B (later), one horizontal shift dx as an integer number of pixels. THE estimate SHALL be the dx that minimizes the sum of absolute differences (SAD) between A translated by dx and B over the full 720x432 frames, searched over the range -DX_MAX to +DX_MAX, where DX_MAX is a build constant set in design. IF several values of dx give the same SAD, THEN THE build SHALL choose the one with the smaller absolute value, and IF those are equal, the negative one. THE estimate SHALL be deterministic as in criterion 6. THE same rule SHALL apply to the pairs of the mirrored pass, using the mirrored frames. THE junction pairs (those that contain a clean frame) SHALL NOT be estimated. THE pass-end junction pairs SHALL use the cross-dissolve of criterion 11, and THE entry junction pairs SHALL use the slide-in of criterion 20. A rejected in-pass estimate SHALL be handled as defined in criterion 17.
16. THE build SHALL build in-between frame i (1 to k) of a pair, with k as defined for that pair in criterion 11, by translating A horizontally by round(dx x i / (k + 1)) and B horizontally by -round(dx x (k + 1 - i) / (k + 1)), and blending the two translated frames by coverage. A pixel of the in-between frame is covered by the translated A if its source column (the output column minus the translation of A) lies inside A, and likewise covered by the translated B if its source column (the output column plus the shift of B back) lies inside B. WHERE both translated frames cover the pixel, THE build SHALL first apply the foreground-priority rule and then, only if that rule does not decide, blend them with the narrow-window weight w(t) for B and 1 - w(t) for A, where t = i / (k + 1). FOREGROUND-PRIORITY RULE: a pixel of a translated frame is foreground if the sum of the absolute differences of its R, G and B channels to the scene background color of that frame (bgA for A, bgB for B, the background color of the scene as measured on that frame) exceeds FOREGROUND_THRESHOLD, the foreground threshold of criterion 20 (value 48, set in design). IF exactly one of the two covering pixels is foreground, THEN THE build SHALL use that pixel unchanged, regardless of the weight. IF both or neither of the two covering pixels are foreground, THEN the narrow-window weight applies as described above. The rule applies only to columns covered by both translated frames; columns covered by only one frame and the background fallback are unchanged. Consequently a creature that is present in only one of the two frames is shown whole, cut only by the deck edge, whatever the position of the seam between the two sources, because the background of the other frame can no longer cut it at that seam. WHERE both frames show the same creature but misaligned, the silhouette is the union of the two sprites for the pixels where only one of them is foreground, which can make it up to the misalignment wider; this is accepted. (AMENDED by criterion 26 for moods with the soft seam weight enabled.) WHERE only one translated frame covers the pixel, THE build SHALL use that frame's pixel unchanged, without blending and without background fill. WHERE neither covers the pixel, THE build SHALL use the scene background color; this cannot happen when |dx| < 720 (the frame width), because the columns that one translation leaves uncovered are always covered by the other. Consequently the columns left uncovered by one translation never show background or a cut edge inside the deck, and a creature that leaves the deck is cut only by the deck edge. The covered/uncovered boundary of a translated frame can still lie inside the deck, and that boundary column is where the content of that frame ends (for B it is the cut of the source frame boundary). THEREFORE pixels within BOUNDARY_GUARD = 2 columns of an uncovered strip that lies inside the deck SHALL be treated as uncovered for that frame, so that a one-pixel antialiased or dark edge never shows. BOUNDARY_GUARD is a build-time constant in one place. IF the guard would leave a pixel uncovered by both frames, THEN THE build SHALL ignore the guard for that pixel and use the coverage without the guard. w(t) = 0 for t <= 0.5 - HALF_WINDOW, w(t) = 1 for t >= 0.5 + HALF_WINDOW, and w is linear in between, so that w(0.5) = 0.5. HALF_WINDOW is a build-time constant in one place, with the value 1/8, so that the cross-fade covers only the middle quarter of the interval. THE weight SHALL be computed with integer arithmetic on a 0..256 scale: wB = clamp(round(256 x (t - (0.5 - HALF_WINDOW)) / (2 x HALF_WINDOW)), 0, 256), wA = 256 - wB, and each blended channel value = (wA x A + wB x B + 128) >> 8, so that the output is deterministic. Consequently, content that leaves the deck keeps full opacity until the middle of the pair, and a pixel that is foreground in only one of the two translated frames is shown whole by the foreground-priority rule, whatever the weight. THIS foreground-priority rule and narrow-window weight SHALL apply to every motion-compensated pair (a pair with a usable shift and an in-pass pair with a substitute shift). THE plain cross-dissolve of criterion 11 and criterion 17 (K0 pairs: dx = 0, no usable pair in the pass, and pass-end junction pairs) SHALL stay linear, with the weight i / (K0 + 1) for B, because those pairs have no motion to preserve.
17. IF the best dx is 0, or IF the SAD at the best dx is not lower than the SAD at dx = 0 by at least a margin set in design, THEN the estimate of that pair is rejected and the pair has no usable shift of its own. A pair whose estimate is not rejected is a usable pair. FOR a rejected IN-PASS pair (a pair that does not contain a clean frame), WHEN the same pass has at least one usable pair, THE build SHALL NOT use the cross-dissolve and SHALL use a substitute shift: the integer mean of the shifts of the nearest earlier usable in-pass pair and the nearest later usable in-pass pair of the same pass, rounded half away from zero, or the shift of the one that exists if only one of them exists. THE number of in-between frames of that pair SHALL follow from the substitute shift by the constant-speed rule of criterion 11, and THE in-between frames SHALL be motion-compensated with the substitute shift as in criterion 16. IF the whole pass has no usable pair, THEN THE build SHALL use the plain cross-dissolve for each of its rejected in-pass pairs, with K0 in-between frames and the blend weight of in-between frame i equal to i / (K0 + 1). Pass-end and entry junction pairs are not affected by this criterion.
18. THE build and THE player SHALL share one loop layout. THE frame interval SHALL be the constant SCENE_FRAME_INTERVAL_MS = 66 (about 15 images per second), and SHALL NOT be derived from a source step or from the number of in-between frames. THE build constant PAUSE_MS SHALL be 800. THE number of hold frames H SHALL be round(PAUSE_MS / SCENE_FRAME_INTERVAL_MS) = round(800 / 66) = 12, computed once in the build. THE loop SHALL hold the clean frame of each pass (forward and mirrored) for H loop positions, inserted directly after that clean frame and before the in-between frames that follow it. Loop position 0 is the first clean frame, so the first hold is the opening blank pause of every working screen. THE number of loop positions SHALL be N = F + 2 x H. Held positions SHALL map to the stored frame of the held clean frame, and no stored frame, file or tile SHALL be added for them.
19. THE build SHALL write the scene index `scenes.json` with, for each mood, the stored frame count F, the hold count H, the loop length N and the stored frame indices `holdAfter` of the two clean frames, after each of which one hold is inserted. `holdAfter` SHALL be [0, index of the second clean frame]. THE player SHALL derive its loop position to stored frame mapping only from these `scenes.json` values and SHALL NOT recompute H from its own interval, so that the build and the player cannot disagree. IF F + 2 x H does not equal N, THEN THE player SHALL refuse to load that mood and log an error.
20. FOR each mood, THE build SHALL create one synthetic clean frame of 720x432, filled with the corrected background color of the scene, which is the per-scene median background target used by the background correction (criterion 4). THE clean frame SHALL be stored once per pass, so twice per loop (the two entries of `holdAfter`), and SHALL be sliced and named like every other stored frame. THE pair from the last source frame of a pass to the clean frame is a pass-end junction pair and SHALL use the K0 cross-dissolve (the dust fades out). THE pair from the clean frame to the first frame of the pass is an entry junction pair and SHALL NOT be a cross-dissolve. ITS m in-between frames SHALL be the first frame of the pass translated horizontally from fully off the deck to its own position at constant speed: for the mirrored pass the frame starts shifted to the right, for the forward pass shifted to the left, and the columns left uncovered SHALL be filled with the scene background color. THE start shift D SHALL be the smallest shift that places every foreground pixel of the frame outside the 720 px deck, where foreground means pixels that differ from the scene background by more than a threshold set in design, measured on the corrected frame. THE number of in-between frames SHALL be m = max(1, round(D / PX_PER_FRAME) - 1), rounding half up, so that the entry has the same speed as the rest of the pass. In-between frame i (1 to m) SHALL be shifted by round(D x (m + 1 - i) / (m + 1)) away from the deck, so that the clean frame stands for the shift D and the creatures reach their own position after the last in-between frame. THE rule SHALL be deterministic as in criterion 6.
21. THE build SHALL scale the normalized, background-corrected frames of each mood by the factor `SCENE_SCALE[mood]` before slicing. `SCENE_SCALE` SHALL be one named constant in one place with the values `normal` 1.0, `worried` 1.0 and `onfire` 0.90 (owner decision after the deck test of 2026-11-09, judged against the deck in Open Question 18b; the first draft used 0.80 and the owner changed it to 0.90 on 2026-11-09 after the measurement correction in criterion 24). THE scaling step SHALL run after the background correction of criterion 4 and before the shift search (criterion 15), the in-between frames (criteria 10 to 17), the slide-in entries (criterion 20) and the slicing, so that all of them operate on the scaled frames.
22. THE scaled picture SHALL have the size round(720 x s) by round(432 x s) for scale s, SHALL be centered horizontally and anchored at the bottom edge of the 720x432 frame, so that the ground line of the creatures stays at the same row in every mood. THE build SHALL fill the new margins with the corrected scene background color of that same frame, so that within one scene the margins differ between any two frames by no more than the tolerance of criterion 4. THE result SHALL be 720x432 and SHALL be sliced into 15 tiles of 144x144 as in criterion 1. THE clean frame of criterion 20 is uniform and SHALL be unaffected by the scale. THE build SHALL NOT modify or write into `assets/`.
23. WHERE `SCENE_SCALE[mood]` is 1.0, THE scaling step SHALL be a no-op: FOR the moods `normal` and `worried`, with the edge fade of criterion 25 and the soft seam weight of criterion 26 disabled, THE stored frame files SHALL be byte-identical to the output of the build before this amendment. FOR ALL synthetic frames, scale 1.0 SHALL return the input unchanged.
24. THE creature group height, defined as the height of the bounding box of the foreground pixels (summed RGB distance to the corrected scene background above 120) of a normalized, scaled frame, taken as the median over the source frames of the mood and measured the same way for every mood, SHALL for `onfire` be within 10 percent of the same value for `normal`. (Measured over ALL source frames of each mood, unscaled, with a cover fit to 720x432, with the height defined as the lowest minus the highest foreground row plus 1 and, for an even frame count, the median taken as the rounded mean of the two middle values: the medians are 286 px in normal, 317 px in worried and 291 px in onfire. The per-frame heights are normal [336, 336, 235, 432, 235, 200], worried [330, 243, 331, 243, 317] and onfire [286, 297, 292, 296, 289, 271]. The pumpkin body has about the same size in all three moods; the flames, sparks and the long fire trail make onfire look bigger. At scale 0.90 the onfire median is about 262 px, about 8 percent below normal, which satisfies the limit of 10 percent. The limit stays at 10 percent. An earlier draft used the figures 235, 243 and 297, which came from a subset of the frames and were wrong.) THE build test SHALL check this on the real frames of the three moods.
25. WHERE a scaled picture has a vertical edge inside the deck (the left edge when the horizontal margin is greater than 0, the right edge likewise), THE build SHALL fade content into the scene background color over an Edge band of `EDGE_BAND_PX` columns at that edge, so that content touching the edge (the flame and the smoke trail) does not end in a vertical cut inside the deck. `EDGE_BAND_PX` SHALL be a named constant in one place with the proposed value 40 (an open value, Open Question 18a). THE fade weight SHALL be 0 at the outermost picture column, SHALL be non-decreasing toward the inside, SHALL reach 1 at `EDGE_BAND_PX` columns from the edge, and SHALL be computed with integer arithmetic so that the output is deterministic as in criterion 6. Background pixels SHALL be unchanged by the fade, and a faded pixel SHALL NOT be farther from the background than its source pixel. A picture edge that coincides with the deck edge (scale 1.0) SHALL get no fade. THE fade SHALL run once per frame on the scaled picture, before the shift search and the in-between frames. Acceptance: FOR ALL frames of a mood with a scale below 1.0, every pixel in the outermost picture column at each such edge SHALL lie within `EDGE_CUT_TOLERANCE` of the corrected scene background in summed RGB distance (proposal 8). FOR ALL stored frames of such a mood, THERE SHALL be no vertical cut inside the deck at a column where a contributing scaled picture ends, where a vertical cut is a run of at least `EDGE_CUT_RUN_MIN` consecutive rows (proposal 24) in which the foreground mask of that column differs from the mask of its neighbour on the outside of the edge. THE design phase SHALL define how the edge column of each contributing source is located after translation. FOR a synthetic frame with a foreground block touching the picture edge, the faded frame SHALL satisfy both limits above.
26. AMENDMENT of criterion 16 (foreground priority). THE decision in the both-covered columns SHALL NOT depend on the hard `FOREGROUND_THRESHOLD` alone. FOR the purpose of this criterion a pixel is `clear` if its summed RGB distance to its frame's background exceeds `FOREGROUND_THRESHOLD`, `faint` if the distance exceeds `FAINT_FLOOR` (proposal 12) and does not exceed `FOREGROUND_THRESHOLD`, and `none` otherwise. WHERE exactly one of the two covering pixels is `clear`, THE build SHALL use that pixel unchanged (the behavior of criterion 16). WHERE one covering pixel is `faint` and the other is `none` (smoke, flame edge, sparks), THE build SHALL NOT fade the faint pixel out on its side of a coverage boundary while the strip covered by one frame shows it at full brightness. WHERE both or neither covering pixels are `clear` and the pair is not faint-and-none, THE narrow-window blend of criterion 16 SHALL apply unchanged. THE seam step limit is the testable form: FOR ALL in-between frames, at each boundary between a both-covered region and a strip covered by one translated frame (after the `BOUNDARY_GUARD` of criterion 16), the seam step S_seam SHALL satisfy S_seam <= `SEAM_STEP_FACTOR` x max(S_ref, `SEAM_STEP_FLOOR`). S_seam is the mean over all rows of the summed absolute RGB difference between the two composite columns adjacent to the boundary. S_ref is the mean over the same rows of the summed absolute RGB difference between the two horizontally adjacent columns of the covering source frame at that place. `SEAM_STEP_FACTOR` (proposal 2.0) and `SEAM_STEP_FLOOR` (proposal 6, summed RGB) SHALL be named constants in one place, marked as proposals. FOR a synthetic pair in which a faint trail (distance 20 to 40 from the background) exists in frame A only and frame B is background, THE seam step limit SHALL hold for every in-between frame and both directions of motion. THE exact weighting formula belongs to the design phase. THE soft weight SHALL be enabled per mood by a named constant `SOFT_SEAM_ENABLED` with the values `normal` false, `worried` false and `onfire` true, so that the accepted scenes stay byte-identical (Open Question 19). Where this criterion and criteria 14 or 16 conflict for a mood with the soft weight enabled, this criterion prevails.
27. THE build SHALL offer a preview command that writes a video of the complete loop of one mood to a private directory (mode 0700, unique per run) under `/tmp`, so that the owner can judge a mood before testing it on the deck. THE video SHALL contain one image per loop position, N images in total (criterion 18), holds included, mapped to stored frames only through `scenes.json` (criterion 19). EACH image SHALL be the 15 tiles of its stored frame stitched into 720x432. THE video SHALL play at the real frame interval of `SCENE_FRAME_INTERVAL_MS` (66 ms, about 15.15 images per second). THE command SHALL print the output path. IF the target path is not under `/tmp`, THEN THE command SHALL fail with a clear message and write nothing. IF `ffmpeg` is not installed, THEN THE command SHALL fail with a message that names it. THE preview SHALL NOT be written into the repository, SHALL NOT be committed, SHALL NOT be part of the plugin bundle, and SHALL NOT run as part of the normal build or the test run. FOR ALL moods, the list of stored frames that the preview command would encode SHALL equal the loop position to stored frame mapping of the scene player (Requirement 14.1).

### Requirement 14: Scene player

**User Story:** As a user, I want a smooth full-deck animation that never flashes blank and always cleans up.

#### Acceptance Criteria

1. THE scene SHALL be a pure function of `(mood, row, col, frame)`, returning the tile of the stored frame that loop position `frame mod N` maps to, where N is the number of loop positions of that mood's alternating loop (Requirement 13.18: stored frames plus hold positions) and N is at least 1. Loop position 0 maps to the first clean frame. THE player SHALL start every scene at loop position 0, both at work start and for a restart after a drawer closes. A Mood change SHALL NOT restart the counter (criterion 5).
2. WHEN a tick fires, THE scheduler SHALL set exactly one tile on each animated position and none on Live keys or on positions outside the 5x3 grid.
3. THE scheduler SHALL animate by `setImage` calls on a timer, because the Deck has no GIF support. The interval is set in design after measuring the achievable rate (Open Question 5).
4. THE scheduler SHALL use an injected clock and timer, so that tests do not wait.
5. WHEN the Mood changes while the scene plays, THE scheduler SHALL use the new Mood from the next tick and SHALL NOT show a blank, cleared or placeholder frame.
6. IF a tile is missing, THEN THE scheduler SHALL keep the key's current image, log once, and SHALL NOT clear the key.
7. THE scheduler SHALL read each tile from disk once and cache it.
8. IF the previous `setImage` calls have not completed, THEN THE scheduler SHALL skip the tick instead of queuing.
9. WHEN the scene stops, THE scheduler SHALL set the Resting image of the current Screen on every visible key, including keys inside an open drawer, and no tick SHALL set an image after that.
10. WHEN a key appears while a scene plays, THE scheduler SHALL show that key's scene tile. WHEN a key appears while no scene plays, THE renderer SHALL show its Resting image.
11. WHEN the Sessions drawer opens over the working screen, THE scheduler SHALL suspend, and WHEN BACK returns to the working screen, it SHALL restart the scene at loop position 0.
12. THE scheduler SHALL use the constant frame interval SCENE_FRAME_INTERVAL_MS = 66 ms of Requirement 13.18. THE default of the config field `sceneFrameIntervalMs` SHALL be 66 ms (previously 83 ms, then 133 ms, and 150 ms before that), and the field SHALL stay configurable. THE pause length is not taken from this field (Requirement 13.19).
13. THE rules of criteria 5 (mood change without a blank frame), 8 (skip a tick while writes are pending), 9 (restore on stop) and 10 (keys that appear) SHALL apply unchanged to the alternating loop.
14. RISK: the real `setImage` rate over USB for 15 keys at 66 ms (about 15 images per second) is not measured (spike S2, task 11.4). The interval of 83 ms ran without visible stutter on the owner's deck (observed by the owner, not measured). The interval of 66 ms is not tested. THE skip rule of criterion 8 SHALL remain the safety net. IF the Deck cannot keep up, THEN the fallback is the interval of 83 ms with PX_PER_FRAME = 55 (two constants).
15. THE player SHALL play the hold positions of Requirement 13.18 by setting the held stored frame's tile on every animated position at each held tick, using the same tick, skip and restore rules as for other positions.

### Requirement 15: Prompt, snippet and command keys

**User Story:** As a developer, I want one-press prompts and snippets for Kiro.

#### Acceptance Criteria

1. THE core SHALL hold all prompt, snippet and command texts in one catalogue, keeping the reference texts for Criticize, Refactor, Write Tests, Explain, Fix Bug, Optimize, Review, Document, Simplify, Commit, Git Status, Git Diff, Git Log, Start Spec, Understand Workspace and the six snippets.
2. WHEN a Snippets key is pressed, THE core SHALL obtain focus with activation-only focus (Requirement 16.9), paste the snippet text prefixed with one space at the cursor, and SHALL NOT press Enter.
3. WHEN a Kiro Ops key is pressed, THE core SHALL activate Kiro, send Cmd+1, Cmd+A and Cmd+L (150 ms apart) whatever `chatFocus` says, so that the whole open file is attached and the chat is focused, then paste the prompt and press Enter. No other key SHALL attach a file. Reason: on Kiro 1.4.178, Cmd+L alone attaches nothing without a selection (owner hand test, 2026-11-14). THE prompt texts SHALL refer to the open file in words, for example "this file".
4. WHEN a Specs key of row 0 (Start Spec, Understand Workspace, Next Task, Update Spec) is pressed, THE core SHALL activate Kiro, obtain chat focus through the chat focus strategy (Requirement 16.7), paste the text and press Enter. WHEN a Git key or Go! is pressed, THE core SHALL obtain focus with activation-only focus (Requirement 16.9), paste the text and press Enter. Go! sends the literal text `Go!`.
5. THE catalogue SHALL mark Review Changes, PR Description, Resolve Conflicts, Next Task and Update Spec as `verified: false` (quality untested). Their texts are written in design.
6. THE catalogue SHALL mark the Kiro Ops entries `fileContext: true`, meaning only that the prompt text refers to the active file. The flag SHALL NOT change any keystroke. A test SHALL fail if any flow sends Cmd+L or Cmd+Shift+L other than through the chat focus strategy or the Kiro Ops file-attach step of criterion 3.
7. EACH of these flows SHALL follow Requirement 16.
8. WHEN Git Status is pressed, THE core SHALL obtain focus with activation-only focus (Requirement 16.9), paste a read-only request to show the repository working-tree status, and press Enter. THE request SHALL NOT ask Kiro to attach or inspect the active editor file.
9. WHEN Git Diff is pressed, THE core SHALL obtain focus with activation-only focus (Requirement 16.9), paste a read-only request to inspect the current raw repository diff, and press Enter. THE request SHALL NOT ask Kiro to attach or inspect the active editor file.
10. WHEN Git Log is pressed, THE core SHALL obtain focus with activation-only focus (Requirement 16.9), paste a read-only request to inspect recent repository commit history, and press Enter. THE request SHALL NOT ask Kiro to attach or inspect the active editor file.
11. Removed on 2026-11-12. Open Repo is not provided: Kiro gives no reliable signal for the focused workspace, so the key either opened nothing or risked opening the wrong repository (owner decision).
12. Removed on 2026-11-12, together with criterion 11.
13. Git Status, Git Diff and Git Log SHALL be read-only capabilities. THE Git drawer SHALL preserve the existing Git Commit, Review Changes, PR Description and Resolve Conflicts behavior.
14. THE Git drawer SHALL not provide Pull, Push, Discard, Stash or branch-switching actions, because those actions mutate or publish repository state.
15. THE Specs drawer SHALL hold three more keys on row 1, after the row 0 keys Start Spec, Understand Workspace, Next Task and Update Spec: Check Done at `(1,0)` (art `check_done`), Bugfix Spec at `(1,1)` (art `bugfix_spec`, file `assets/icons/bugfix_spec.png`) and Generate Spec at `(1,2)` (art `generate_spec`). THE catalogue SHALL hold one entry for each of them. Their exact texts are written in design.
16. WHEN Check Done is pressed, THE core SHALL activate Kiro, paste a complete prompt that asks Kiro to check which tasks of the current spec are already implemented and to mark those tasks complete, and press Enter. Kiro's documentation at kiro.dev names this chat request "Check which tasks are already complete".
17. WHEN Bugfix Spec is pressed, THE core SHALL activate Kiro, paste a bug-report template into the chat input WITHOUT the leading space that snippets add, and SHALL NOT press Enter, otherwise following the snippet paste behavior of criterion 2, so that the user fills in the template and sends it. THE template SHALL have four labelled parts: reproduction steps, current behavior, expected behavior, and behavior that must not change, followed by an optional part for error messages or logs.
18. WHEN Generate Spec is pressed, THE core SHALL activate Kiro, paste the literal text `Generate spec` and press Enter, so that Kiro offers to turn the current vibe session into a spec.
19. Check Done, Bugfix Spec and Generate Spec SHALL obtain focus by activating Kiro only, the same activation-only focus used for Go!, Git and snippets. They SHALL NOT press Cmd+L or Cmd+Shift+L, SHALL NOT go through the configured chat focus strategy of Requirement 16.7, and SHALL NOT attach the active editor file. For these three keys this criterion prevails over criterion 4. EACH of the three flows SHALL save and restore the clipboard as in Requirement 16.
20. THE catalogue SHALL mark Check Done, Bugfix Spec and Generate Spec as `verified: false`, because their quality is untested on hardware.
21. THE Specs drawer SHALL NOT provide keys for Run all Tasks, Sync Files, Analyze Requirements, Quick Spec or Design-First workflow selection, or `#spec` references. These are Kiro UI controls or pickers that a key cannot press, or their chat behavior is untested. They are out of scope.

### Requirement 16: Chat focus and clipboard safety

**User Story:** As a user, I want my clipboard back after every key, and no key that attaches a file I did not mean.

#### Acceptance Criteria

1. WHEN a flow writes the clipboard, THE Automation Layer SHALL snapshot all pasteboard items and types first, and SHALL restore them afterwards on success, failure and cancellation.
2. THE restore SHALL preserve non-text content (images, files), not only plain text.
3. THE Automation Layer SHALL run one clipboard flow at a time. WHEN a second flow is requested while one runs, THE core SHALL ignore the second request without a notification and without key feedback, and the running flow SHALL complete. A flow SHALL hold the clipboard only while it writes and pastes, not during later cleanup delays.
4. THE flow SHALL wait for the paste to complete before restoring the clipboard. The wait is set in design (reference: 200 ms).
5. THE core SHALL deliver text to the clipboard through a pipe or the pasteboard API, and SHALL NOT splice prompt, clipboard or path text into AppleScript or shell source.
6. IF Kiro is not running, THEN THE flow SHALL show a notification and send no keystroke.
7. THE core SHALL obtain chat focus only through the chat focus strategy, selected by the config field `chatFocus`: `cmdL` presses Cmd+L (default), `assumeFocused` presses nothing, and `cmdShiftL` presses Cmd+Shift+L. On Kiro 1.4.86 (kiro-agent 1.1.718) Cmd+L focuses the chat input of the current session and adds no file chip. Cmd+Shift+L runs the same command with `newSession: true`, so every press opens a new session. No flow SHALL press either shortcut directly.
8. WHERE `chatFocus` is `assumeFocused`, THE documentation SHALL state that the chat input must already have focus. THE documentation SHALL state that `cmdL` was verified on Kiro 1.4.86 only, that `cmdShiftL` opens a new session on each press, and that Cmd+L while the chat input already has focus is untested (Open Question 2).

9. THE core SHALL provide activation-only focus: it activates Kiro and presses neither Cmd+L nor Cmd+Shift+L. Snippets, Go!, the Git keys, Check Done, Bugfix Spec, Generate Spec, Struct, Voice, Screenshot, Screen Rec and Phone Rec SHALL use it. The Ask Kiro basket, the row 0 Specs keys and the Sessions keys keep the configured strategy of criterion 7. Kiro Ops uses its own file-attach step (Requirement 15.3). Reason: on the owner's deck (2026-11-12) every flow that pressed Cmd+L attached the active editor file as a context chip, except the row 0 Specs keys, which the owner verified attach no file. The Kiro version of that observation was not recorded; Kiro 1.4.178 was installed on 2026-11-13.

### Requirement 17: Ask Kiro clipboard basket

**User Story:** As a developer, I want to collect text from several apps and paste it into Kiro in one go.

#### Acceptance Criteria

1. WHEN Ask Kiro is pressed, THE Basket SHALL save the clipboard, clear it, send Cmd+C, wait briefly, and read the clipboard.
2. IF the clipboard now holds non-empty text, THEN THE Basket SHALL append it to the queue, restore the original clipboard, show the notification `Added to basket (n)`, and show `showOk`.
3. IF the clipboard is empty and the Basket is empty, THEN THE Basket SHALL restore the clipboard, show `Nothing selected`, and show `showAlert`.
4. IF the clipboard is empty and the Basket has items and Kiro is not frontmost (`dev.kiro.desktop`), THEN THE Basket SHALL keep the items, restore the clipboard, show `Switch to Kiro first`, and show `showAlert`.
5. IF the clipboard is empty and the Basket has items and Kiro is frontmost, THEN THE Basket SHALL join the items with a blank line, obtain chat focus through the chat focus strategy (Requirement 16.7), paste them at the cursor with Cmd+V, wait for the paste, restore the original clipboard, clear the queue, show a flushed notification, and show `showOk`.
6. IF the paste fails, THEN THE Basket SHALL put the items back in their original order, restore the clipboard, and show `showAlert`.
7. WHILE a press is in progress, THE Basket SHALL reject a second press.
8. THE Basket SHALL be in memory only, and SHALL log counts and lengths, never text.
9. FOR ALL sequences of add, flush and failure events, THE Basket SHALL neither lose nor duplicate an item, SHALL keep item order, and SHALL restore the clipboard exactly once per press.

### Requirement 18: Struct

**User Story:** As a developer, I want my rough chat input rewritten into a clean prompt.

#### Acceptance Criteria

1. WHEN Struct is pressed and Kiro is frontmost, THE core SHALL obtain focus with activation-only focus (Requirement 16.9), select all in the chat input, copy it, and read the text.
2. IF the text is empty, THEN THE core SHALL restore the clipboard, do nothing else, and show `showAlert`.
3. IF the text is not empty, THEN THE core SHALL replace the chat input with the fixed rewrite instruction followed by the quoted text, press Enter, and restore the clipboard.
4. IF Kiro is not frontmost, THEN THE core SHALL show `Switch to Kiro first` and send no keystroke.

### Requirement 19: Screenshot

**User Story:** As a developer, I want to grab a screen region and attach it to the chat.

#### Acceptance Criteria

1. WHEN Screenshot is pressed, THE core SHALL invoke macOS interactive region capture with `screencapture -i` and a unique output path inside a private temporary directory (mode 0700) for the current run.
2. WHEN interactive region capture succeeds, THE core SHALL use the image written to the requested private output path, regardless of the image format produced by macOS, and continue the JPEG attachment flow.
3. IF interactive region capture returns exit code 0 without writing an image (user pressed Escape), THEN THE core SHALL leave the output directory empty, leave the clipboard unchanged, and show no error beyond `showAlert`.
4. WHEN capture writes an image to the private output path, THE core SHALL convert it to JPEG at a maximum width of 1920 px and quality 80, and paste it into the chat as a file reference.
5. THE core SHALL NOT use raw clipboard images, because the IDE does not accept them.
6. THE core SHALL delete the temporary files after Kiro has had time to read them, and SHALL remove stale PhantomDeck temporary directories at startup.
7. THE paste step SHALL follow Requirement 16.

### Requirement 20: Screen Rec

**User Story:** As a developer, I want a few screen frames sent to the chat.

#### Acceptance Criteria

1. WHEN Screen Rec is pressed, THE core SHALL show a dialog with Quick, Long and Cancel.
2. WHEN Quick is chosen, THE core SHALL capture 5 frames at 500 ms intervals. WHEN Long is chosen, THE core SHALL capture 10 frames at 800 ms intervals. (These are the values the reference code uses; its comments state different numbers.)
3. THE core SHALL convert each frame to JPEG at a maximum width of 1280 px and quality 70, in a private temporary directory.
4. THE core SHALL paste each frame into the chat as a file reference, one after the other, following Requirement 16, with activation-only focus (Requirement 16.9).
5. WHEN Cancel is chosen, THE core SHALL do nothing.
6. THE core SHALL delete the frames after a delay and at the next startup.
7. IF the macOS Screen Recording permission is missing, THEN THE core SHALL show a notification that names the permission.

### Requirement 21: Phone Rec and LAN receiver

**User Story:** As a developer, I want to send a photo or short video from my iPhone to the chat.

#### Acceptance Criteria

1. WHEN Phone Rec is pressed, THE core SHALL start the one-shot Receiver on its own configurable port, separate from the Hook Server, wait for the existing iPhone Shortcut upload, and show the notification `Open Shortcuts and run “PhantomDeck Record”. Record a short clip, then stop recording. To set up the Shortcut, hold Phone Rec for 1 second to show the QR code.` THE notification SHALL NOT show the host name, addresses or Upload URL; the QR setup of criterion 4 shows the URL.
2. THE Receiver token SHALL remain persistent across captures and plugin restarts, and THE core SHALL NOT regenerate the Receiver token for each capture.
3. THE Upload URL SHALL use the stable Mac `.local` hostname when available and SHALL use a LAN IPv4 address as the fallback when the hostname is unavailable. THE Upload URL SHALL remain unchanged between Phone Rec runs unless the configuration or network identity changes.
4. THE core SHALL provide a one-time setup presentation of the complete tokenized Upload URL as a QR code so that the owner can scan the Upload URL into the iPhone Shortcut. The requirements SHALL NOT prescribe how the QR code is presented.
5. THE Receiver is the only listener allowed on a LAN interface. Binding to all interfaces is a conscious exception, needed because the iPhone connects over the LAN. This requirement is the spec decision for it.
6. THE Receiver SHALL listen only while a transfer is awaited, SHALL close after the first valid upload or after 60 seconds, and SHALL accept only one start at a time.
7. THE Receiver SHALL require the Receiver token for every upload and SHALL reject an upload with a missing or incorrect token before processing media.
8. THE Receiver SHALL accept POST only, accept `multipart/form-data`, `image/*` and `video/*`, cap the body at 50 MB, and answer a bad type with 415. WHEN a multipart file part declares a generic type such as `application/octet-stream`, THE Receiver SHALL infer the media type from the file name extension (for example `.MOV`), because the iPhone Shortcut sends recordings this way. THE stored file name SHALL still be generated by the Receiver.
9. THE Receiver SHALL store the upload in a private temporary directory, and SHALL NOT use the client's file name.
10. WHEN a photo arrives, THE core SHALL paste it as a file reference.
11. WHEN a video arrives, THE core SHALL extract frames with ffmpeg at 1 frame per second, scale to a width of 1280 px, rotate portrait video to landscape, cap at 8 frames spread evenly including the first and last, and paste each as a file reference.
12. IF `ffmpeg` is not installed, THEN THE core SHALL show a notification that names it and gives the install command `brew install ffmpeg`. THE core SHALL find `ffprobe` and `ffmpeg` on the plugin PATH and in `/opt/homebrew/bin` and `/usr/local/bin`, because Stream Deck does not inherit the Terminal PATH. `ffprobe` only detects portrait orientation: IF it fails, THEN THE core SHALL still extract frames with `ffmpeg` without rotation.
13. THE paste steps SHALL follow Requirement 16, and THE core SHALL delete all temporary files afterwards.
14. WHILE the Receiver waits or a received video is being processed, a second Phone Rec press SHALL NOT start a second Receiver or extend the timer. THE core SHALL show `Phone Rec is already waiting for your iPhone. Run “PhantomDeck Record” or wait for the timeout.` while waiting, or `Phone Rec is still processing the previous video.` while processing, and show `showAlert`.
15. IF no upload arrives within 60 seconds, THEN THE core SHALL show `No media was received from the iPhone within 60 seconds. Open Shortcuts and run “PhantomDeck Record”, then try again.` and show `showAlert`.
16. IF a received video cannot be extracted or pasted, THEN THE core SHALL show a notification naming the failed stage, show `showAlert`, and SHALL NOT report success.

### Requirement 22: Term to Chat

**User Story:** As a developer, I want to send terminal output to the Kiro chat.

#### Acceptance Criteria

1. WHEN Term to Chat is pressed, THE core SHALL send Cmd+Shift+R (`kiroAgent.sendTerminalToChat`) to Kiro, wait for Kiro to insert the terminal block, and remove the exact leading phrase `Help me with this terminal output` that Kiro adds, leaving `#[[terminal]]` and the terminal contents in the chat input, unsent. IF the terminal block is not found, THEN THE core SHALL leave the chat input unchanged and show `showAlert`. The phrase is visible for a moment, because Kiro inserts it before the core can remove it.
2. THE shortcut was verified on Kiro 1.4.154 (spike S8a): it inserts terminal text into the chat input without sending it.
3. THE flow SHALL NOT use a chat focus step and SHALL NOT log terminal contents. Because it reads and rewrites the chat input through the clipboard, it SHALL follow Requirement 16.1 to 16.5.

### Requirement 23: Voice

**User Story:** As a user, I want to dictate into Kiro with one key.

#### Acceptance Criteria

1. WHEN Voice is pressed, THE core SHALL obtain focus with activation-only focus (Requirement 16.9) so that dictation goes to the current Kiro chat session and not to Terminal or another frontmost app, and SHALL then send the Dictation shortcut. IF Kiro is not running, THEN THE core SHALL show the Kiro-not-running notification and send no keystroke.
2. THE default Dictation shortcut SHALL be Control+Option+D (`ctrl+opt+d`). WHEN the config file has no valid `dictationShortcut`, THE core SHALL write the default into it, keeping every other field. IF macOS reports no audio input, THEN THE core SHALL show `No microphone was found. Connect a microphone and try again.`, show `showAlert`, and send no keystroke. A failed microphone check SHALL NOT block Voice.
3. THE documentation SHALL describe the one-time setup: set Control+Option+D as the Dictation shortcut in macOS Keyboard settings. The user does not edit the PhantomDeck config.
4. Where the shortcut is stored is decided in design (Open Question 13).

### Requirement 24: Stop

**User Story:** As a user, I want Stop to be honest about what it does.

#### Acceptance Criteria

1. WHEN Stop is pressed on the working screen, THE core SHALL mark all Work sessions idle and return the Deck to the home page. It SHALL NOT send Cmd+Escape, Ctrl+C or any other keystroke.
2. THE core SHALL NOT display, log or document Stop as a cancel for IDE work, because Kiro has no cancel shortcut in 1.3.0 (re-check on 1.4.86, Open Question 4).
3. WHEN Stop is pressed while idle, THE core SHALL do nothing except `showAlert`.
4. THE core SHALL expose a Stop handler per work source (`ide`, `cli`) and SHALL implement only `ide`. `phantomdeck-cli` registers no `cli` handler: Model A runs no ACP session and sends no `session/cancel`. The only deck stop for a CLI turn is the hold gesture on a CLI session card (phantomdeck-cli Requirement 32).
5. THE core SHALL contain no approve or deny key.
6. THE next README update SHALL describe this behavior, as required by `product.md`.

### Requirement 25: Sessions drawer (Phase 2)

**User Story:** As a user, I want session shortcut keys, gated by verification so that none does something unexpected.

#### Acceptance Criteria

1. THE Sessions drawer SHALL contain New Session, Previous Tab, Next Tab, Close Session at row 0 and Find in Chat at row 1 col 0, with BACK at `(0,0)`.
2. THE catalogue SHALL mark every shortcut `verified: false` for Kiro 1.3.0. The candidates from Kiro 1.4.86's `package.json` are listed below and are **untested**.
3. BEFORE a shortcut key is implemented, THE tasks SHALL contain a manual verification step that records the result and the Kiro version in a repo document.
4. UNTIL its verification is recorded, THE key SHALL render with its placeholder and ignore presses.
5. THE New Session key SHALL NOT attach the active editor file.
6. THE keys SHALL work on the Sessions drawer opened from home and from the working screen.
7. THE Sessions drawer SHALL NOT claim to list sessions. `product.md` says "read-only listing"; the new layout has no listing keys (Open Question 9).
8. EVERY Sessions key SHALL first focus the chat through the chat focus strategy (Requirement 16.7, default Cmd+L) and then send its shortcut once, because the bindings apply only with chat focus (with a file tab focused, Next Tab switched the file tab). All five shortcuts are verified on Kiro 1.4.178 with the chat focused (`docs/kiro-shortcut-verification.md`).
9. WHILE at least one Kiro IDE session has an unresolved tool approval, THE Sessions key SHALL pulse with the Approval_Pulse of `phantomdeck-cli` on the home page and on the Working_Screen. An approval is unresolved when `messages.jsonl` holds a `pending_interaction` record with `interactionType` `tool_approval` and no `interaction_resolved` record for the same `toolCallId`. Records are counted by `toolCallId`; `user_input` interactions are ignored; CLI and Kiro Crew sessions are excluded; approvals of sub-agents that Kiro writes to the parent log count for the parent; a log that has been quiet for more than 30 minutes is dropped. The pulse is a warning only: THE core SHALL NOT approve, deny, run, trust or reject anything (Requirement 24.5).
10. WHEN the Sessions key is pressed while an approval waits, THE core SHALL jump to the sidebar tab of the waiting session: it SHALL run the chat focus step of criterion 8, then press Next Tab or Previous Tab one at a time along the shortest wrapped way (Next Tab on a tie), re-read `sessionPanels.focused` after each press for up to 1.5 s, require Kiro to stay frontmost, and press at most n times. IF the session is already focused, THEN THE core SHALL only run the chat focus step. IF any step fails, the tab is missing, or the id appears in two workspaces, THEN THE core SHALL open the Sessions drawer and show `showAlert` on the key. IF no session waits, THEN THE Sessions key SHALL open the Sessions drawer as before. THE jump SHALL send no shortcut other than the chat focus step, Next Tab and Previous Tab. Requirement 25.7 is unchanged: the drawer still lists no sessions, and only the opener press differs.

Candidates (declared bindings, macOS, from `kiro.kiro-agent/package.json` 1.4.86):

| Key | Candidate | Declared `when` | Concern |
|---|---|---|---|
| Previous Tab | Cmd+Opt+Left (`kiroAgent.chat.previousSessionTab`) | `kiroAgent.chatFocus && !kiroAgent.attachedSessionWindow` | needs chat focus |
| Next Tab | Cmd+Opt+Right (`kiroAgent.chat.nextSessionTab`) | same | needs chat focus |
| Close Session | Cmd+W (`kiroAgent.chat.closeSessionTab`) | same | outside chat focus, Cmd+W may close an editor tab or a window |
| Find in Chat | Cmd+F (`kiroAgent.chat.openSearch`) | `kiroAgent.chatFocus` | needs chat focus |
| New Session | Cmd+T (`kiroAgent.newSession`) | `kiroAgent.chatFocus && !kiroAgent.attachedSessionWindow` | needs chat focus first |
| Chat focus | Cmd+L (`kiroAgent.focusChatInput`) | none | verified on Kiro 1.4.86 (spike S5): focuses the chat input of the current session, adds no file chip. Used by the chat focus strategy, not a Sessions key |
| New Session (alternative) | Cmd+Shift+L (`kiroAgent.focusChatInput` with `newSession: true`) | none | observed on Kiro 1.4.86 (spike S5): opens a new session, adds no file chip. Not a focus helper. Choosing between this and Cmd+T is left to design |

### Requirement 26: Stats drawer (Phase 2)

**User Story:** As a user, I want live numbers about my session on the keys.

#### Acceptance Criteria

1. THE Stats drawer SHALL contain Context %, Media count, Credits this session and Model at row 0 cols 1-4, with BACK at `(0,0)`.
2. THE Context % and Media count keys SHALL draw the values from the health reader (Requirement 11) as a value on the key image.
3. THE Credits key SHALL draw the credits spent in the session. The candidate source is the sum of `payload.promptTurnSummaries[].usage` in `usage_summary` records of `messages.jsonl`. Only items with `unit` `credit` count (verified on Kiro 1.4.178, `docs/spikes/phase2-stats-sources.md`). Before the first finished turn the key draws `--`.
4. THE Model key SHALL draw the model of the session from `session.json`: `contextSnapshotModelDisplay.display`, else `modelId` (verified on Kiro 1.4.178). A label too long for the key SHALL scroll as a frame-by-frame marquee while the Stats drawer is open.
5. WHEN a value is unknown, THE key SHALL draw `--`.
6. WHILE the Stats drawer is open, THE core SHALL refresh the values at the health poll interval.
7. THE Stats drawer SHALL NOT contain a remaining-credits key, because no balance source was found.
8. WHEN a Stats key is pressed, THE core SHALL refresh the values at once.
9. THE session shown SHALL be, in order: the working session; else the focused Kiro session tab (`sessionPanels.focused` in the workspace `state.vscdb`, read with `/usr/bin/sqlite3` only while the drawer is open; a focused session with no folder yet draws `--`); else the more recent of the last hook session (by hook time) and the newest `sess_*` by activity (newest mtime of `session.json`, `messages.jsonl` and the directory). A hook id that is not found SHALL draw `--`. CLI sessions SHALL never be shown. The focus signal is undocumented Kiro state; when it is unreadable the older rules apply.
10. AFTER the deck's New Session key sends its keystroke, all four Stats keys SHALL draw `--` until the next hook event or until a `sess_*` newer than the press appears on disk. A working session still wins.
11. THE four Stats keys SHALL sit inside the bone frame (`assets/icons/frame.png`), with each value line drawn as its own SVG `<text>` at runtime.

### Requirement 27: Kiro CLI reserved key and stub drawer (Phase 2)

**User Story:** As the owner, I want the CLI key reserved so that `phantomdeck-cli` can plug in without touching the core.

#### Acceptance Criteria

1. THE home page SHALL contain the Kiro CLI opener at `(0,0)` (swapped with Screenshot, owner decision 2026-11-18). On home, `(0,0)` is not BACK; BACK at `(0,0)` exists only in drawers.
2. WHEN it is pressed, THE Router SHALL open a stub drawer with BACK at `(0,0)` and one placeholder key at `(0,1)`.
3. THE core SHALL contain no ACP code, no `kiro-cli` process, no approval logic and no cancel.
4. THE drawer contribution mechanism of Requirement 4.10 SHALL be the only way `phantomdeck-cli` replaces the stub.

### Requirement 28: Profile auto-switch

**User Story:** As a user, I want the PhantomDeck profile to appear when Kiro launches.

#### Acceptance Criteria

1. THE manifest SHALL list `dev.kiro.desktop` under `ApplicationsToMonitor` for macOS, because `onApplicationDidLaunch` only fires for listed apps.
2. WHEN Kiro launches, THE plugin SHALL switch every connected device of DeviceType 0 to the PhantomDeck profile.
3. IF the switch fails, THEN THE plugin SHALL log a warning and continue.
4. THE plugin SHALL react to launch only, as in the reference. The SDK does not report focus.

### Requirement 29: Automation layer, process hygiene and logging

**User Story:** As the owner, I want automation to be testable and safe.

#### Acceptance Criteria

1. THE Automation Layer SHALL be an interface covering keystrokes, clipboard, frontmost-app query, notifications, screen capture, image conversion, file-reference paste and child processes, and tests SHALL inject a mock.
2. THE implementation SHALL start child processes with argument arrays (no shell string), and SHALL pass untrusted values as arguments or by stdin.
3. THE core SHALL create temporary files only in private, unique directories, and SHALL remove them on success, failure and startup.
4. WHEN a macOS permission error occurs (Accessibility, Automation, Screen Recording), THE core SHALL show a notification that names the permission and the key SHALL show `showAlert`.
5. THE core SHALL log through the Stream Deck logger, SHALL NOT write log files to `/tmp`, and SHALL NOT override `console`.
6. THE core SHALL NOT log prompt text, clipboard text, file contents or secrets at info level, and SHALL log session ids only at debug level.
7. THE core SHALL NOT crash on an unhandled rejection from any key action.

### Requirement 30: Tests

**User Story:** As the owner, I want property-based tests on the pure logic, so that regressions of the known reference bugs are caught.

#### Acceptance Criteria

1. THE test suite SHALL use vitest and fast-check, SHALL run one-shot, and SHALL NOT send a real keystroke or touch the real clipboard.
2. THE basket state machine SHALL have property tests for Requirement 17.9.
3. THE Router SHALL have property tests: BACK from a drawer returns to its parent; `working` overrides any drawer; during `working` only Live keys are accepted; work-end always lands on `home`; home to drawer to working and back never loses or duplicates state (Requirement 5.11).
4. THE scene scheduler SHALL have property tests: for any frame count of at least 1 the frame index wraps; each animated position gets exactly one tile per tick; excluded positions get none; after stop every key holds its Resting image; a mood switch never produces a blank frame.
5. THE mood function SHALL have a monotonicity property test.
6. THE health reader SHALL have a regression test: reading file A, then B, then A returns each file's own values (the reference global-mtime bug).
7. THE Hook Server tests SHALL check the `127.0.0.1` bind, POST-only state routes, Origin rejection, Host rejection and malformed bodies.
8. THE Layout tests SHALL check Requirement 1.7 and Requirement 2.2.
9. THE tile slicer SHALL have the slice and re-stitch property test of Requirement 13.8.
10. WHEN a property test finds a bug, THE owner SHALL record it in `docs/kiro-usage-journal.md` with the date.
11. THE scene build SHALL have tests for Requirement 13.21 to 13.27: the scale geometry and the no-op at scale 1.0 on synthetic frames, the creature group height of the three real moods (13.24), the edge fade limits on synthetic frames with a block touching the picture edge, the seam step limit on synthetic pairs with a faint trail, and the equality of the preview frame list with the player mapping. THESE tests SHALL NOT encode a video.

### Requirement 31: Setup documentation and attribution

**User Story:** As a new user, I want clear setup steps.

#### Acceptance Criteria

1. THE documentation SHALL describe: installing the plugin, installing the hooks, the Dictation shortcut, macOS permissions (Accessibility, Automation, Screen Recording, Notifications), installing ffmpeg for Phone Rec videos, and the iPhone Shortcut for Phone Rec.
2. THE documentation SHALL describe Stop honestly (Requirement 24).
3. THE documentation SHALL state macOS only. The current README says "macOS and Windows"; this conflicts with `product.md` (Open Question 14).
4. WHERE code is adapted from a reference project, THE repository SHALL keep the attribution that Apache-2.0 requires (both reference `LICENSE` files are Apache License 2.0 by header; the copyright holder lines were not recorded yet) in `NOTICE`.

### Requirement 32: Dead code is not carried over

**User Story:** As the owner, I want only working code taken from the references.

#### Acceptance Criteria

1. THE repository SHALL NOT contain any item listed in "Not carried over from the references".
2. THE core SHALL NOT call `kiro-cli serve`.
3. THE repository SHALL NOT contain seeded usage or billing values.

### Requirement 33: Live Ask Kiro action integration

**User Story:** As a developer, I want the Ask Kiro key connected to the live plugin action path, so that one key press performs one basket operation and reports the result once.

#### Acceptance Criteria

1. WHEN the Live plugin starts, THE Live plugin SHALL register exactly one Basket under the `ask-kiro` action id in the ActionRunner catalogue.
2. WHEN one valid key-down event produces one Action effect, THE Live plugin SHALL invoke DeckStore.press exactly once and SHALL deliver the resulting Action effect to exactly one ActionRunner invocation.
3. WHEN the ActionRunner receives the `ask-kiro` action id, THE ActionRunner SHALL invoke the registered Basket exactly once for that Action effect.
4. WHEN the Basket produces an outcome that has a notification message under Requirement 17, THE Live plugin SHALL present exactly one Native notification through the Automation Layer with the message defined by Requirement 17.
5. WHEN the ActionRunner returns `ok`, THE SlotAction SHALL present exactly one `showOk` Key feedback for the pressed Position.
6. WHEN the ActionRunner returns `alert`, THE SlotAction SHALL present exactly one `showAlert` Key feedback for the pressed Position.
7. WHEN the ActionRunner returns `ignored`, THE SlotAction SHALL present no Key feedback and the Live plugin SHALL perform no second ActionRunner invocation.
8. IF an ActionRunner invocation handles a Basket failure, THEN THE ActionRunner SHALL return one `alert` result, the Live plugin SHALL present at most one Native notification for that failure, and the SlotAction SHALL present exactly one `showAlert` Key feedback.
9. IF a key-down event has no valid Position or produces no Action effect, THEN THE Live plugin SHALL invoke neither ActionRunner nor the Basket.

## Open Questions

1. **Phase 1 scope.** Approve the proposal (final home page and drawer engine in Phase 1), or choose the strict alternative with a throwaway flat page. See "Delivery phases".
2. **How to focus the chat input without attaching the active file. Resolved by spike S5 (Kiro 1.4.86, kiro-agent 1.1.718).** Cmd+L focuses the chat input of the current session and adds no file chip, so the default strategy is `cmdL` (Requirement 16.7). Cmd+Shift+L opens a new session and is not a focus helper. Kiro answered a question about the open editor file with no chip, so Kiro Ops needs no attachment step (Requirement 15.3). **Still untested:** Cmd+L while the chat input already has focus, Cmd+L with the chat panel closed or no open session, whether an editor selection is sent, behavior on other Kiro versions, and one test question is thin evidence for how well Kiro Ops prompts work.
3. **Hook formats.** `.kiro/hooks/*.kiro.hook` examples in other projects use `when: promptSubmit` / `agentStop` and `then: runCommand`. The global `~/.kiro/hooks/mxkiro-bridge.json` uses `UserPromptSubmit` / `Stop` and reads `session_id` from stdin. Not verified: which format each location reads, and whether a `.kiro.hook` command receives stdin JSON.
4. **Kiro version.** `kiro-gotchas.md` was verified on 1.3.0; the installed Kiro is 1.4.86. The Cmd+L facts were re-checked on 1.4.86 in spike S5 (Open Question 2). Stop and the other shortcut facts still need a re-check.
5. **Scene values.** Crop or letterbox to 5:3. The constant interval of 66 ms, PX_PER_FRAME = 44 (px per image, sets the in-between count per pair), K0 = 2 (cross-dissolve in-betweens for pairs without a usable shift and for pass-end junction pairs), the clean pause frame, and the slide-in entry (the in-betweens from the clean frame to the first frame of a pass slide the frame in from off the deck, start shift D, m = max(1, round(D / PX_PER_FRAME) - 1)) (Requirements 13.9 to 13.20 and 14.12). The owner saw no visible stutter at 83 ms in the second test; 66 ms is not tested and neither rate is measured. The real `setImage` rate over USB for 15 keys must be measured in spike S2 (task 11.4); fallback: 83 ms with PX_PER_FRAME = 55. Also open: the foreground threshold of the slide-in entry, DX_MAX, the SAD margin of 13.17, the blend rounding rule, background tolerance, trim threshold. An estimate that alternates between creatures with different speeds (for example worried: 139, 251, 105, 258) can still leave faint double images; if the owner still sees jumps, a per-creature motion model is the next step.
6. **Profile generation.** Whether the `.streamDeckProfile` can be generated programmatically, or must be hand-made and tested (Requirement 2.3). A profile of 15 identical generic slot actions would make the match trivial. That is a design decision.
7. **Multi-session behavior.** Approve the proposal in Requirement 10. Which session Stats shows at idle when the user switches tabs (no signal exists).
8. **Drawers after a leaf action.** Proposal: the drawer stays open, so snippets can be stacked. Also: when Kiro becomes idle while the Sessions drawer is open from the working screen, the owner's rule returns to home and closes the drawer. Confirm.
9. **Sessions drawer content.** `product.md` says Sessions is a read-only listing; the new layout has only shortcut keys. Update `product.md`, or add a listing in the free slots? Also confirm a double-press confirmation for Close Session, because Cmd+W outside the chat closes an editor tab or window. Spike S5 showed that Cmd+Shift+L opens a new session on Kiro 1.4.86, so it is a second New Session candidate next to Cmd+T.
10. **Stats sources.** Resolved on Kiro 1.4.178 (`docs/spikes/phase2-stats-sources.md`): IDE sessions write `usage_summary` with `unit` `credit`; the Model key prefers `contextSnapshotModelDisplay.display` over `modelId` (Requirement 26.3, 26.4).
11. **WebSocket server.** Port 9957 is reserved in `tech.md`, but nothing in this spec needs it. The reference `WsServer` was dead code.
12. **Phone Rec exposure.** Port number (reference used 9849, which could clash). A random URL path segment per run would limit upload by other LAN devices. Does a `video` upload via the iPhone Shortcut work with the content types in Requirement 21.4?
13. **Voice.** Where the Dictation shortcut is stored (global plugin settings). Whether Kiro should be activated before the shortcut.
14. **README.** It says macOS and Windows. Windows is out of scope.
15. **Media count validity.** Whether file-reference attachments (used by all paste flows) appear as `images` in `user` records. If not, the media count and the media mood cannot reflect PhantomDeck's own media. One manual test answers it. **Resolved (owner decision 2026-11-18):** Screenshot file references do not count as Media (spike S6). The code stays as it is and the README notes it.
16. **Tooling versions.** Node.js version and Stream Deck SDK patch version are still open (`tech.md`).
17. **Several workspaces or sessions at once.** The hooks are installed globally on purpose, so the deck reacts to Kiro in every workspace (owner decision). Spike S1 showed that a global hook receives events from all workspaces, and the payload carries `cwd`. Open: what the deck shows when workspace A is still working and workspace B stops (Requirement 10 covers sessions by id; this adds the `cwd` dimension); which session's health drives the mood; whether Stats follows the most recently active workspace; whether a hook event from a workspace the deck has never seen should start the working screen. Decide before task 25.2. The hook server is not changed until then.
18. **Onfire scene values (deck result of 2026-11-09).**
    - (a) Edge band width `EDGE_BAND_PX` = 40 px is a proposal. Judge it on a preview video (Requirement 13.27) and on the deck. The related values `EDGE_CUT_TOLERANCE` (8), `EDGE_CUT_RUN_MIN` (24), `FAINT_FLOOR` (12), `SEAM_STEP_FACTOR` (2.0) and `SEAM_STEP_FLOOR` (6) are proposals as well.
    - (b) The onfire scale 0.90 is an owner decision (changed from 0.80 on 2026-11-09). Judge it against the deck and the preview video of Requirement 13.27. Lowering it again is a one-constant change.
    - (b2) The first draft of Requirement 13.24 used the figures about 235, 243 and 297, which came from a subset of frames. The corrected measure over all source frames is in Requirement 13.24.
    - (c) The robotic feel of onfire may need a further step once the per-pair alignment numbers are printed: a slower onfire pass, a cross-dissolve of poorly aligned pairs, or per-creature motion. This amendment does not promise to fix it. The doubled pumpkin rim is likewise not addressed by name; it is not covered by criteria 21 to 27 and may belong to the same alignment problem.
    - (d) On the physical deck the background looks brighter blue than in the PNG tiles. The cause is unexplained and out of scope here.
19. **Scope of the soft seam weight.** Requirement 13.26 enables it for onfire only, so that the accepted normal and worried scenes stay byte-identical (13.23). Decide whether it should apply to all moods. In that case normal and worried must be re-checked on the deck.
20. **Floating screenshot thumbnail.** The behavior of the macOS floating screenshot thumbnail after `screencapture -i <private output path>` is untested. Determine whether the thumbnail appears, delays capture completion, or changes the output-path flow before finalizing the screenshot implementation.

### Values deferred to design

Working timeout; Stop suppression window; prompt guard timeout; clipboard restore delay; frame interval; health poll interval confirmation; request body cap; configuration source for ports, thresholds and the Dictation shortcut; hook transport (stdin forwarding); texts of the five new prompts.
