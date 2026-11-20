# PhantomDeck product

PhantomDeck is a Halloween-themed Elgato Stream Deck plugin for macOS. It turns the Stream Deck into a haunted physical control panel for Kiro IDE and Kiro CLI.

Built for Kiroween 2026, category Costume Contest. Licensed under Apache-2.0.

## Target user and device

- A developer who uses Kiro IDE, Kiro CLI, or both, on a Mac.
- Classic 15-key Elgato Stream Deck MK.2 (5x3 grid, DeviceType 0). No other device is in scope.

## Screens

- Home page with drawers. A drawer is a group of related actions, for example snippets, sessions or git.
- While Kiro works, a working screen replaces any open page or drawer. In Phase 1 only the Stop key stays live. In Phase 2 the Sessions key also stays live, and the Kiro CLI key (0,0) stays live too.
- CLI work never drives the home working screen, the ghost or Stats (29ae31d). The Kiro CLI key (0,0) stays live on the working screen (owner decision 2026-11-18) and pulses while a CLI approval is pending; that pulse is the only CLI effect there.
- The Kiro Crew key (2,0) also stays live on the working screen (owner decision 2026-11-19), like the CLI key: it always shows its opener image (normal, dimmed offline, or approval pulse). A press opens the Crew drawer, BACK returns to the working screen, and WORK_END closes the drawer and returns home. Kiro Crew turns themselves never open the working screen (owner decision 2026-11-20, see Open question 11).
- When Kiro finishes, the deck returns to the home page.
- The ghost mood animation plays as a full-deck scene.

## Phases

The phases follow the "Delivery phases" section of `.kiro/specs/phantomdeck-core/requirements.md`.

- Phase 1: the final layout data and generated profile; icon pipeline and placeholders; drawer engine; minimal router; hook server and hook install; working screen with only Stop live; session health and mood; scene build and scene player; the reference behaviors (clipboard basket, screenshot, screen rec, prompt keys); Voice; profile auto-switch. The Snippets, Kiro Ops, Git, Specs and Rec drawers are live. Keys whose feature belongs to Phase 2 show a dark placeholder tile and ignore presses.
- Phase 2: the Sessions drawer and its shortcut keys, each gated by a manual check; the Stats drawer; the Kiro CLI stub drawer (replaced by the `phantomdeck-cli` Kiro CLI drawer); the Sessions key live on the working screen, with BACK returning to it; multi-session work tracking; full router property tests.
- requirements.md still presents the Phase 1 scope as a proposal that needs owner approval (its Open Question 1).

## Stop

- Stop is a live key on the working screen.
- For IDE work, Stop only releases the deck to idle. It never claims to cancel. On Kiro 1.3.0, no keyboard shortcut cancelled an IDE generation: Ctrl+C and Cmd+Escape both failed when pressed by hand. This was not rechecked on 1.4.86 or 1.4.154. See `kiro-gotchas.md`.
- Stop applies to IDE work only. Holding a `working` or `waiting` Kiro CLI session card for about 1 s stops the turn with one Ctrl+C. This is the only deck stop for CLI turns. There is still no core Stop key for CLI work and no `session/cancel`.
- The README describes this behavior (Stop and Kiro CLI drawer sections, 2026-11-18). `npm run check:docs` guards it.

## Approvals

- No approve or deny keys exist. For CLI approvals the deck alerts and the user answers in the terminal.
- The IDE never gets approve or deny keys. It gets a warning-only approval alert, detected from unresolved `pending_interaction` records (verified live on Kiro 1.4.178). Since 2026-11-20 the alert is the Sessions key pulsing (home and working screen) while any IDE session has an unresolved `tool_approval` (by `toolCallId`; CLI and Crew sessions excluded; logs quiet over 30 min dropped). The pulse breathes from dim to bright with no orange (phantomdeck-core Requirement 25.9).

## Sessions (Phase 2)

- The Sessions drawer holds shortcut keys only. New Session, Previous Tab, Next Tab and Close Session sit on row 0, columns 1 to 4. Find in Chat sits on row 1, column 0. BACK sits at (0,0). The drawer does not list sessions (Requirement 25.7).
- All five shortcuts are verified by the owner on Kiro 1.4.178 with the chat focused (2026-11-13, `docs/kiro-shortcut-verification.md`): New Session Cmd+T, Previous Tab Cmd+Opt+Left, Next Tab Cmd+Opt+Right, Close Session Cmd+W, Find in Chat Cmd+F. A key whose catalogue entry is not verified still shows its placeholder and ignores presses (Requirements 25.2 to 25.4). Not rechecked on 1.4.215.
- Every Sessions key first focuses the chat through the configured `chatFocus` step (default Cmd+L), then sends its shortcut once (086a94f). Without chat focus the bindings hit editor tabs.
- New Session uses Cmd+T and attaches no file chip (Requirement 25.5). Close Session is a single press with no confirmation.
- The Sessions drawer opens from home and from the working screen (Requirement 25.6).
- While an IDE approval waits, a Sessions-key press (2026-11-20) jumps to that session's tab: chat focus, then Next or Previous Tab one at a time (shortest wrapped way, Next on a tie), each verified through `sessionPanels.focused`. Any failure opens the drawer with an alert; with no waiting session the press opens the drawer. No approve, run, trust or reject shortcut is ever sent (Requirement 25.10).

## Stats (Phase 2)

- The Stats drawer shows Context, Media, Credits and Model for one IDE session. There is no remaining-credits key (Requirement 26.7).
- Sources (verified on Kiro 1.4.178, `docs/spikes/phase2-stats-sources.md`): Context from `session_metadata` `contextUsage`, Media from user `images`, Credits from `usage_summary` `promptTurnSummaries[].usage` with `unit` `credit` (2 decimals below 10, whole numbers from 10, `--` before the first turn), Model from `session.json` `contextSnapshotModelDisplay.display`, else `modelId`.
- Session choice: the working session, then the focused Kiro tab (`docs/spikes/phase2-session-tab-signal.md`), then the last hook session, then the newest session on disk. The deck's New Session key blanks Stats until the next hook. CLI sessions never drive Stats.
- Stats keys use the bone frame with text drawn as SVG at runtime.

## Kiro CLI drawer (phantomdeck-cli)

- The home key at (0,0) opens the Kiro CLI drawer (swapped with Screenshot, now at (2,3), owner decision 2026-11-18, so the always-live key sits in a corner of the working scene). It replaces the core Kiro CLI stub drawer.
- Layout: BACK (0,0), New Session (0,1), Voice (1,0), Model (1,1), Compact (2,0), Tangent (2,1), and nine session slots in columns 2 to 4.
- Slots hold live CLI session cards (idle, `WORKING`, `APPROVE?`), then past CLI sessions (dimmed, time badge). A press focuses the live tab or resumes the past session in a new window; the drawer stays open. A tangent adds its state to the parent card and has no card of its own.
- Holding a `working` or `waiting` card for about 1 s sends one Ctrl+C (see Stop).
- Model opens the Model drawer, a sub-page that lists the models of `--list-models` without the user's hidden models.
- Live key: on the IDE working screen, (0,0) always shows the Kiro CLI key instead of its scene tile (owner decision 2026-11-18), so the CLI drawer can be used while the IDE works. It pulses while a CLI approval is pending. A press opens the drawer; BACK returns to the working screen. WORK_END still closes the drawer and returns home.
- After a model card press, the Model drawer stays open and the outline moves to the chosen model (owner decision 2026-11-18).

## Ghost mood

- Three moods: normal, worried and onfire. They follow session health (context usage and media count) read from Kiro session logs.
- Health applies only while Kiro works.
- Scenes exist for normal, worried and onfire. The approval and error moods get no scenes (owner decision 2026-11-18).
- File-reference attachments do not count as media. Spike S6 (2026-11-12, Kiro 1.4.86) found that a Screenshot attachment added no item to the `images` array. Accepted as is (open question 7).

## Scope

- In scope: macOS, Kiro IDE, Kiro CLI, and the classic MK.2.
- In scope since 2026-11-19 (owner decision): Kiro Crew, limited to the Crew sessions drawer (spec `crew-sessions-drawer`): it shows active Crew sessions, blinks on approval, stops a turn on hold and has a New Session key that creates or reuses an empty session and opens it. It never sends messages, approves, rejects or steers. Crew Bots are not shown. Crew turns never open the IDE working screen, the ghost or Stats (owner decision 2026-11-20).
- Out of scope on purpose: Windows. MCP is out of scope for the product itself; a development-only capture MCP lives in tools/deck-capture-mcp.

## Specs

- Two specs: `phantomdeck-core` and `phantomdeck-cli`. Each runs requirements, then design, then tasks, with owner approval between phases.
- `phantomdeck-core` is in progress. On 2026-11-12, `tasks.md` had 123 checked and 29 unchecked items (counted with grep). Task 22.3 is in progress, and the Phase 1 checkpoint (task 23) is open.
- `phantomdeck-cli` has requirements, design and tasks approved. On 2026-11-18, CLI steps 0 to 9 are done and deck-checked (`docs/spikes/cli-acceptance.md`). Step 10 (docs, full verification and the final deck check) is in progress.
- Focused spec folders also exist under `.kiro/specs/`: `ask-kiro-physical-button`, `phone-rec-video-paste` and `stop-working-animation`.

## Open questions

1. Resolved (owner decision 2026-11-18): the CLI waiting-approval and error moods get no scenes.
2. Whether drawers are in-app overlays (proposed) or Stream Deck profile pages. requirements.md treats them as overlays.
3. Whether media keys are refused near the media limit. The old code defined a block at 90 segments but never enforced it.
4. Resolved: all five Sessions shortcuts are verified on Kiro 1.4.178 with the chat focused (2026-11-13, `docs/kiro-shortcut-verification.md`).
5. Node.js version and Stream Deck SDK patch version (see tech.md).
6. Resolved: the CLI engine is v3 (normal since CLI 3.0), and ACP is not used (Model A).
7. Resolved (owner decision 2026-11-18): Screenshot file references do not count as Media. The code stays as it is and the README notes it.
8. Phase 1 scope: approve the proposal in requirements.md (its Open Question 1), which puts the drawer engine into Phase 1.
9. Resolved: the drawer stays shortcut-only (Requirement 25.7), and Close Session is a single press with no confirmation (owner decision, `docs/kiro-shortcut-verification.md`).
10. Resolved: New Session uses Cmd+T (owner choice, verified on Kiro 1.4.178 with no file chip).
11. Resolved (owner decision 2026-11-20, reverses 2026-11-18 for Kiro Crew only): Kiro Crew sessions (`session.json` `agentMode` starting with `kirocrew`, or a `kirocrew*` entry in `_meta.kiro.customAgents`) are ignored by the hook origin gate, the turn watcher and Stats. Kiro IDE sub-agent sessions (for example `wf-coder`, `wf-planner`) have other agent modes, are distinguishable and still open the working screen, as do spec sessions. Core gets the rule as an injected predicate from the plugin.
