# PhantomDeck product

PhantomDeck is a Halloween-themed Elgato Stream Deck plugin for macOS. It turns the Stream Deck into a haunted physical control panel for Kiro IDE and Kiro CLI.

Built for Kiroween 2026, category Costume Contest. Licensed under Apache-2.0.

## Target user and device

- A developer who uses Kiro IDE, Kiro CLI, or both, on a Mac.
- Classic 15-key Elgato Stream Deck MK.2 (5x3 grid, DeviceType 0). No other device is in scope.

## Screens

- Home page with drawers. A drawer is a group of related actions, for example snippets, sessions or git.
- While Kiro works, a working screen replaces any open page or drawer. In Phase 1 only the Stop key stays live. In Phase 2 the Sessions key also stays live.
- CLI work never drives the home working screen, the ghost or Stats (29ae31d). The only CLI effect there is an alert on the existing Kiro CLI key position (2,3), shown on the working screen only while a CLI approval is pending.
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
- The IDE never gets approve or deny keys. It gets a warning-only approval alert, detected from unresolved `pending_interaction` records (verified live on Kiro 1.4.178).

## Sessions (Phase 2)

- The Sessions drawer holds shortcut keys only. New Session, Previous Tab, Next Tab and Close Session sit on row 0, columns 1 to 4. Find in Chat sits on row 1, column 0. BACK sits at (0,0). The drawer does not list sessions (Requirement 25.7).
- Every shortcut is unverified. Each one needs a manual check, with the Kiro version recorded in a repo document, before its key works. Until then the key shows its placeholder and ignores presses (Requirements 25.2 to 25.4).
- The candidate bindings come from the kiro-agent extension. The extension bundled with Kiro 1.4.154 declares the same bindings as the 1.4.86 list in requirements.md. A declared binding is not a tested one. Details are in `kiro-gotchas.md`.
- New Session must not attach the active editor file (Requirement 25.5). The requirements table lists Cmd+T as the candidate. On Kiro 1.4.86, Cmd+Shift+L opens a new session with no file chip (spike S5). The choice is left to design.
- The Sessions drawer opens from home and from the working screen (Requirement 25.6).

## Kiro CLI drawer (phantomdeck-cli)

- The home key at (2,3) opens the Kiro CLI drawer. It replaces the core Kiro CLI stub drawer.
- Layout: BACK (0,0), New Session (0,1), Voice (1,0), Model (1,1), Compact (2,0), Tangent (2,1), and nine session slots in columns 2 to 4.
- Slots hold live CLI session cards (idle, `WORKING`, `APPROVE?`), then past CLI sessions (dimmed, time badge). A press focuses the live tab or resumes the past session in a new window; the drawer stays open. A tangent adds its state to the parent card and has no card of its own.
- Holding a `working` or `waiting` card for about 1 s sends one Ctrl+C (see Stop).
- Model opens the Model drawer, a sub-page that lists the models of `--list-models` without the user's hidden models.
- Conditional live key: on the IDE working screen, (2,3) shows its scene tile, except while a CLI approval is pending. Then it shows the pulsing Kiro CLI key, which opens the drawer; BACK returns to the working screen.

## Ghost mood

- Three moods: normal, worried and onfire. They follow session health (context usage and media count) read from Kiro session logs.
- Health applies only while Kiro works.
- Scenes exist for normal, worried and onfire. The approval and error moods have no scenes yet.
- File-reference attachments do not count as media. Spike S6 (2026-11-12, Kiro 1.4.86) found that a Screenshot attachment added no item to the `images` array. See open question 7.

## Scope

- In scope: macOS, Kiro IDE, Kiro CLI, and the classic MK.2.
- Out of scope on purpose: Windows and Kiro Crew. MCP is out of scope for the product itself; a development-only capture MCP lives in tools/deck-capture-mcp.

## Specs

- Two specs: `phantomdeck-core` and `phantomdeck-cli`. Each runs requirements, then design, then tasks, with owner approval between phases.
- `phantomdeck-core` is in progress. On 2026-11-12, `tasks.md` had 123 checked and 29 unchecked items (counted with grep). Task 22.3 is in progress, and the Phase 1 checkpoint (task 23) is open.
- `phantomdeck-cli` has requirements, design and tasks approved. On 2026-11-18, CLI steps 0 to 9 are done and deck-checked (`docs/spikes/cli-acceptance.md`). Step 10 (docs, full verification and the final deck check) is in progress.
- Focused spec folders also exist under `.kiro/specs/`: `ask-kiro-physical-button`, `phone-rec-video-paste` and `stop-working-animation`.

## Open questions

1. Scenes for the CLI waiting-approval and error moods.
2. Whether drawers are in-app overlays (proposed) or Stream Deck profile pages. requirements.md treats them as overlays.
3. Whether media keys are refused near the media limit. The old code defined a block at 90 segments but never enforced it.
4. Results of the Sessions shortcut checks: Cmd+Opt+Left, Cmd+Opt+Right, Cmd+W, Cmd+F and Cmd+T. None is verified. Each result needs the Kiro version recorded (Requirement 25.3).
5. Node.js version and Stream Deck SDK patch version (see tech.md).
6. Resolved: the CLI engine is v3 (normal since CLI 3.0), and ACP is not used (Model A).
7. How media mood treats file-reference attachments (spike S6). Options: keep the current behavior and document it; add a verified attachment signal if Kiro exposes one; or change the mood design in an approved spec phase.
8. Phase 1 scope: approve the proposal in requirements.md (its Open Question 1), which puts the drawer engine into Phase 1.
9. Sessions content: add a session listing in the free slots, or keep the drawer shortcut-only (requirements.md Open Question 9). Also: should Close Session ask for a second press, because Cmd+W outside the chat may close an editor tab or a window?
10. New Session key: Cmd+T or Cmd+Shift+L. Left to design (Requirement 25 table).
