# PhantomDeck

A Halloween-themed Stream Deck MK.2 control panel for Kiro IDE, Kiro CLI and Kiro Crew on macOS. Built for Kiroween 2026, category Costume Contest.

<p align="center"><img src="docs/media/working-screen.gif" width="600" alt="Animation of the working screen on a Stream Deck MK.2: a pumpkin chases a ghost across the 15 keys"></p>

<p align="center"><em>The working screen on a real MK.2: a pumpkin chases a ghost across the 15 keys while Kiro works.</em></p>

## Why

Kiro works for minutes at a time, and you spend that time checking other apps to see whether it is still going, asking for approval, or running out of context. PhantomDeck puts that state and your most-used prompts on 15 physical keys. It does not replace Kiro. It reads Kiro's own session logs and hooks, and it sends only a few fixed keystrokes.

Key features:

1. **Working screen with mood scenes.** While a Kiro IDE turn runs, the whole deck plays a scene. The ghost's mood (normal, worried, on fire) follows the session's context usage and media count.
2. **Drawers.** Prompt snippets, Kiro Ops, Git, Specs, Rec, Sessions and Stats group related keys behind one home key.
3. **Kiro CLI drawer.** Shows the `kiro-cli` sessions you run yourself in iTerm2 or Terminal.app. It focuses their tabs, resumes past sessions and types a few fixed commands.
4. **Kiro Crew drawer.** Lists your active Kiro Crew sessions, starts a new one and stops a running turn on hold.
5. **Approval alerts.** The Kiro CLI, Kiro Crew and Sessions keys breathe while a session waits for a tool approval. A press on the Sessions key jumps to the waiting IDE tab.
6. **Stop and hold to stop.** Stop releases the deck from the IDE working screen. Holding a working CLI or Crew card stops that turn.
7. **Capture and input keys.** Screenshot, Screen Rec, Phone Rec (video from an iPhone), Voice dictation and an Ask Kiro basket.

The limits are deliberate. The deck has no approve or deny key, and Stop never cancels a Kiro IDE turn. See [Stop](#stop) and [Known limits](#known-limits).

## Home page

<p align="center"><img src="docs/media/main.png" width="560" alt="The PhantomDeck home page in the Stream Deck app, 15 keys in 3 rows"></p>

Positions are written (row, column), counted from 0 at the top left. Bold keys open drawers. Every drawer has BACK at (0, 0). The key layout lives in [`packages/core/src/layout/deck-layout.ts`](packages/core/src/layout/deck-layout.ts).

<div align="center">

| Position | Key | What it does |
| :---: | :--- | :--- |
| (0, 0) | **Kiro CLI** | Opens the [Kiro CLI drawer](#kiro-cli-drawer). Stays live on the working screen and pulses while a CLI session waits for an approval. |
| (0, 1) | Voice | Focuses the Kiro chat and sends the dictation shortcut (Control+Option+D by default). Shows a notification if the shortcut is not set up or no microphone is found. |
| (0, 2) | **Snippets** | Opens the [Snippets drawer](#snippets-drawer). |
| (0, 3) | **Kiro Ops** | Opens the [Kiro Ops drawer](#kiro-ops-drawer). |
| (0, 4) | **Sessions** | Opens the [Sessions drawer](#sessions-drawer). Stays live on the working screen and pulses while an IDE session waits for an approval. |
| (1, 0) | Term to Chat | Sends Kiro's terminal-to-chat shortcut (Cmd+Shift+R), removes the phrase Kiro adds in front, and leaves the terminal text in the chat input unsent. |
| (1, 1) | **Git** | Opens the [Git drawer](#git-drawer). |
| (1, 2) | **Specs** | Opens the [Specs drawer](#specs-drawer). |
| (1, 3) | Go! | Pastes the prompt "Go!" into the chat and submits it. |
| (1, 4) | Ask Kiro | Collects selected text into a basket. A press with nothing selected pastes the basket into the Kiro chat without submitting. See below. |
| (2, 0) | **Kiro Crew** | Opens the [Kiro Crew drawer](#kiro-crew-drawer). Stays live on the working screen. |
| (2, 1) | **Stats** | Opens the [Stats drawer](#stats-drawer). |
| (2, 2) | **Rec** | Opens the [Rec drawer](#rec-drawer). |
| (2, 3) | Screenshot | Starts an interactive screen capture, converts it to JPEG and pastes it into the chat as a file reference. Escape cancels. |
| (2, 4) | Stop | Live on the working screen. Returns the deck to the home page. See [Stop](#stop). |

</div>

Ask Kiro: each press copies the current selection. A non-empty selection is added to the basket. An empty selection with a non-empty basket pastes the basket items, separated by blank lines, after focusing the chat. It does this only while Kiro is the frontmost app. The basket is kept in memory only, and your clipboard is restored afterwards.

## Snippets drawer

<p align="center"><img src="docs/media/snippets_submenu.png" width="560" alt="Snippets drawer with prompt snippet keys"></p>

The snippet keys insert a short instruction into the chat input and do not submit it, so you can add your own text and press Return yourself. Each paste starts with one space. Struct is the only key here that submits.

- **(0, 0) BACK**: returns to the home page.
- **(0, 1) Be Honest**: inserts "be honest and critical, point out what is wrong".
- **(0, 2) Don't Code Yet**: inserts "outline the approach first, no implementation before review".
- **(0, 3) Show Options**: inserts "show 2-3 alternatives with tradeoffs".
- **(0, 4) Explain Why**: inserts "explain your reasoning and tradeoffs before acting".
- **(1, 0) Keep Short**: inserts "keep it focused, only what is needed".
- **(1, 1) No Tests**: inserts "skip tests for now, implementation only".
- **(2, 4) Struct**: selects the whole chat input, copies it, wraps it in a fixed "rewrite this rough input as a clear, structured prompt" instruction and submits that. It needs Kiro in front. An empty input gives an alert.

## Kiro Ops drawer

<p align="center"><img src="docs/media/kiro_ops_submenu.png" width="560" alt="Kiro Ops drawer with nine prompt keys"></p>

Every Ops key submits a one-line prompt about "this file". The deck reads the path of the file in Kiro's active editor from the Kiro window, focuses the chat, pastes a file reference followed by the prompt, then presses Return. With no saved file open, an Ops key sends nothing and shows a notification. Details are in [Chat focus](docs/setup.md#chat-focus).

- **(0, 0) BACK**: returns to the home page.
- **(0, 1) Criticize**: submits "criticize this file".
- **(0, 2) Refactor**: submits "refactor this file".
- **(0, 3) Write Tests**: submits "write tests for this file".
- **(0, 4) Explain**: submits "explain this file".
- **(1, 0) Fix Bug**: submits "find and fix the bug in this file".
- **(1, 1) Optimize**: submits "optimize this file".
- **(1, 2) Review**: submits "review this file".
- **(1, 3) Document**: submits "document this file".
- **(1, 4) Simplify**: submits "simplify this file".

## Git drawer

<p align="center"><img src="docs/media/git_submenu.png" width="560" alt="Git drawer with seven prompt keys"></p>

Every Git key submits a prompt to the Kiro chat. None attaches a file. The three read-only keys end with "Do not change anything".

- **(0, 0) BACK**: returns to the home page.
- **(0, 1) Commit**: submits "look at the current git changes, write a commit message and commit them".
- **(0, 2) Review Changes**: submits "review the current git changes and summarize what changed, why, and any issues".
- **(0, 3) PR Description**: submits "review the current changes and write a pull request description".
- **(0, 4) Resolve Conflicts**: submits "resolve the current merge conflicts, then explain what you changed".
- **(1, 0) Git Status**: submits a request for the working-tree status (staged, modified, untracked).
- **(1, 1) Git Diff**: submits a request for the raw diff of the uncommitted changes.
- **(1, 2) Git Log**: submits a request for the recent commit history, newest first.

## Specs drawer

<p align="center"><img src="docs/media/specs_submenu.png" width="560" alt="Specs drawer with seven spec-driven prompt keys"></p>

Six Specs keys submit a prompt. Bugfix Spec inserts a template and does not submit. None attaches a file.

- **(0, 0) BACK**: returns to the home page.
- **(0, 1) Start Spec**: submits "turn this into a structured spec: requirements, then design, then tasks, and wait for my approval".
- **(0, 2) Understand Workspace**: submits "analyze this workspace and summarize the project, key folders and the context you need".
- **(0, 3) Next Task**: submits "review the current spec and identify the next task to implement".
- **(0, 4) Update Spec**: submits "review the current implementation and update the spec to match".
- **(1, 0) Check Done**: submits "check which tasks in the current spec are complete and mark them in tasks.md".
- **(1, 1) Bugfix Spec**: inserts a bugfix-spec template with the headings Reproduction steps, Current behavior, Expected behavior, Must not change and Error or logs. You fill it in and submit it yourself.
- **(1, 2) Generate Spec**: submits "Generate spec".

## Rec drawer

<p align="center"><img src="docs/media/rec_submenu.png" width="560" alt="Rec drawer with the Screen Rec and Phone Rec keys"></p>

Neither key submits. They paste image frames into the chat input.

- **(0, 0) BACK**: returns to the home page.
- **(0, 1) Screen Rec**: asks for a mode (quick: 5 frames, 0.5 s apart; long: 10 frames, 0.8 s apart), captures the screen, converts the frames to JPEG and pastes each as a file reference.
- **(0, 2) Phone Rec**: receives a video from an iPhone Shortcut, extracts frames with `ffmpeg` and pastes them. A long press on this key starts the QR setup for the Shortcut. The owner checked Phone Rec on the deck with an iPhone ([docs/spikes/phase1-acceptance.md](docs/spikes/phase1-acceptance.md), 2026-11-13). The setup is in [iPhone Shortcut for Phone Rec](docs/setup.md#iphone-shortcut-for-phone-rec).

Every paste flow saves your clipboard first and restores it afterwards. Kiro IDE does not accept raw clipboard images, so the deck pastes file references.

## Sessions drawer

<p align="center"><img src="docs/media/sessions_submenu.png" width="560" alt="Sessions drawer with five Kiro IDE session shortcut keys"></p>

The Sessions key at row 0, column 4 of the home page opens the Sessions drawer. The drawer holds shortcut keys for Kiro IDE chat sessions. It does not list sessions.

- **(0, 0) BACK**: returns to the previous screen, the home page or the working screen.
- **(0, 1) New Session**: Cmd+T. Opens a new chat session and also blanks Stats until the next hook.
- **(0, 2) Previous Tab**: Cmd+Opt+Left. Switches to the previous session tab.
- **(0, 3) Next Tab**: Cmd+Opt+Right. Switches to the next session tab.
- **(0, 4) Close Session**: Cmd+W. Closes the current session tab.
- **(1, 0) Find in Chat**: Cmd+F. Opens the search in the chat.

Each key activates Kiro, focuses the chat with the [Chat focus](docs/setup.md#chat-focus) step (Cmd+L by default), then presses its Kiro shortcut once. All five shortcuts are verified, so no key in this drawer is a placeholder.

- The owner checked each shortcut by hand on Kiro 1.4.178 with the chat input focused, and then all five keys on the deck (2026-11-13). The results are in [docs/kiro-shortcut-verification.md](docs/kiro-shortcut-verification.md). On Kiro 1.4.236 only Next Tab and the tab order were checked (2026-11-20).
- Close Session closes the tab with one press and no confirmation. New Session attaches no file chip.
- The Sessions key stays live on the working screen. BACK then returns to the working screen.
- The Sessions key pulses while any Kiro IDE session waits for a tool approval. The deck never approves or denies. A session that waited longer than 30 minutes with no log activity does not pulse. No deck check of the pulse is recorded.
- While a session waits, a press on the Sessions key jumps to that session's tab: the deck focuses the chat, then presses Next Tab or Previous Tab one tab at a time and checks after each press that the focus moved. On any failure it opens the drawer and shows the alert. It sends no other key and never approves anything. The tab order was checked once on Kiro 1.4.236 (see [docs/spikes/phase2-session-tab-signal.md](docs/spikes/phase2-session-tab-signal.md)). No deck check of the jump itself is recorded.

## Stats drawer

<p align="center"><img src="docs/media/stats_submenu.png" width="560" alt="Stats drawer showing Context, Media, Credits and Model"></p>

The Stats key at row 2, column 1 of the home page shows four values for one Kiro IDE session: Context, Media, Credits and Model. There is no remaining-credits key, because no source for a credit balance was found. The keys draw their values as text on a bone frame at runtime. They are display keys: a press only refreshes the values at once.

- **(0, 0) BACK**: returns to the home page.
- **(0, 1) Context**: context usage of the session, in percent.
- **(0, 2) Media**: number of images in the session.
- **(0, 3) Credits**: credits used by the session so far.
- **(0, 4) Model**: the model of the session. A long name scrolls.

- Context is a percentage from `session_metadata` `contextUsage`. Media counts user `images`. Credits sums `usage_summary` items with `unit` `credit` (two decimals below 10, `--` before the first finished turn). Model comes from `session.json`. A value that cannot be read shows `--`. The sources were checked on Kiro 1.4.178 ([docs/spikes/phase2-stats-sources.md](docs/spikes/phase2-stats-sources.md)).
- Stats shows the working session, else the Kiro tab that has focus (read from undocumented workspace state), else the last hook session, then the newest session on disk. Kiro CLI and Kiro Crew sessions never drive Stats.

## Kiro CLI drawer

<p align="center"><img src="docs/media/kiro_cli_submenu.png" width="560" alt="Kiro CLI drawer with command keys and session cards"></p>

The Kiro CLI key at row 0, column 0 of the home page opens the Kiro CLI drawer. The drawer works with the `kiro-cli` sessions you run yourself in iTerm2 or Terminal.app (Model A). It reads the session leases in `~/.kiro/session-leases/` and the session logs in `~/.kiro/sessions/`, and finds each session's tab by its tty. PhantomDeck starts no hidden Kiro session and does not use ACP. You answer approvals and type prompts in your own terminal.

Each feature below passed a check on the Stream Deck MK.2 with kiro-cli 3.3.0 or 3.4.0 and iTerm2 3.7.7. The results, with the items that were not covered, are in [docs/spikes/cli-acceptance.md](docs/spikes/cli-acceptance.md). Terminal.app was checked for focusing tabs only.

- **(0, 0) BACK**: returns to the previous screen, the home page or the working screen.
- **(0, 1) New Session**: asks for a folder and opens a new terminal window that runs `kiro-cli` in it.
- **(1, 0) Voice**: see below.
- **(1, 1) Model**: opens the Model drawer.
- **(2, 0) Compact**: see below.
- **(2, 1) Tangent**: see below.
- **Session slots**: nine keys, filled in order at (0, 2), (0, 3), (0, 4), (1, 2), (1, 3), (1, 4), (2, 2), (2, 3), (2, 4). An unused slot stays empty.
- **Live cards** show one card per running `kiro-cli` session. A card shows `WORKING` with a sliding strip during a turn, and blinks `APPROVE?` while Kiro waits for a tool approval. **Past cards** fill the free slots with the most recently closed CLI sessions, dimmed with a time badge. A press focuses the live tab or resumes the past session in a new window with `kiro-cli chat --resume-id`. The drawer stays open. A `/tangent` gets no card of its own.
- **Voice** cycles through three presses: `/voice` and Enter (`REC`), Enter to stop and keep your dictated text unsent (`SEND`), Enter to submit your own dictated text. **Compact** types `/compact` and Enter. **Tangent** types `/tangent` and Enter. The Tangent flag follows the deck's own presses. If you type `/tangent` by hand, the key catches up when the next turn starts.
- **Model** opens the Model drawer, which lists the models from `kiro-cli chat --list-models -f json` (without the models you hid with `/model edit`). A model card types `/model <id>` and Enter, and the drawer stays open with the outline on the new model.

<p align="center"><img src="docs/media/kiro_cli_submenu_model.png" width="560" alt="Model drawer listing the Kiro CLI models"></p>

Model drawer keys:

- **(0, 0) BACK**: returns to the Kiro CLI drawer.
- **(1, 0) Up** and **(2, 0) Down**: move one page through the model list. They are dimmed and ignore presses at the first and last page.
- **Model cards**: twelve keys at (0, 1) to (0, 4), (1, 1) to (1, 4) and (2, 1) to (2, 4). A card shows one model, and the current model has an outline. A press types `/model <id>` and Enter into the target session's terminal tab, after the usual tab check. Unused cards stay empty.

### Hold to stop

Hold a `WORKING` or `APPROVE?` card for about 1 second to stop that turn. The deck sends one Ctrl+C to the session's tab and the card flashes `STOPPED`. A short press only focuses the tab. The deck sends Ctrl+C only after it has read the session log again and found a turn still running. The deck never sends a second Ctrl+C to the same tab within 3 seconds, because one Ctrl+C at an idle `kiro-cli` prompt only prints a warning and a second one exits `kiro-cli`. There is no CLI cancel key, no `session/cancel`, and no approve or deny key.

### What the deck types

PhantomDeck types only these fixed inputs into a terminal tab: `/voice`, `/model <id>` (an id from the model list), `/compact`, `/tangent`, Enter, and Ctrl+C for hold to stop. It never types free text and never sends a prompt of its own. Right before each keystroke it checks that iTerm2 or Terminal.app is the frontmost app and that the front tab's tty belongs to a live `kiro-cli` session. If the check fails, or two `kiro-cli` processes share that tty, it types nothing and shows a notification. Details: [docs/spikes/phase2-cli-terminal-commands.md](docs/spikes/phase2-cli-terminal-commands.md).

### Approval alert

The Kiro CLI key stays on the IDE working screen in place of its scene tile, so you can use the drawer while the IDE works. While a CLI session waits for a tool approval, the key pulses. The deck never approves or denies. You answer in the terminal. The alert needs the approval record that `kiro-cli` writes to its session log when it asks. In the "approve for me" mode most commands run without asking, so no record is written and no alert fires. CLI work never drives the IDE working screen, the ghost or Stats.

### Permissions

- **Automation** for iTerm2, Terminal.app and System Events: PhantomDeck finds and focuses tabs and reads the front tab's tty.
- **Accessibility** for System Events keystrokes: PhantomDeck types the fixed commands, Enter and Ctrl+C.

Settings and first-run notes are in [docs/setup.md](docs/setup.md#kiro-cli-drawer-permissions-and-settings).

## Kiro Crew drawer

<p align="center"><img src="docs/media/kiro_crew_submenu.png" width="560" alt="Kiro Crew drawer with session cards and a New Session key"></p>

The Kiro Crew key at row 2, column 0 opens a drawer of your active Kiro Crew sessions. PhantomDeck reads them from the local Kiro Crew Gateway (Kiro Crew 0.12.0 or newer), see [Kiro Crew requirements](docs/setup.md#kiro-crew-requirements).

- **(0, 0) BACK**: returns to the previous screen, the home page or the working screen.
- **(0, 1) New Session**: creates or reuses an empty Crew session and opens it. It is dimmed and ignores presses while Kiro Crew is offline.
- **Session cards**: thirteen keys, filled in order from (0, 2) to (2, 4).
- It shows up to 13 session cards: approvals first, then running sessions, then the 6 most recently active others. A card shows `APPROVE?` and blinks while the session waits for an approval or your input, and `WORKING` while it runs.
- The key pulses while a session waits for an approval, also on the working screen, where it replaces its scene tile.
- A press opens that session in the Kiro Crew app. Hold a `WORKING` or `APPROVE?` card for about 1 second to end that turn with one stop request.
- It never sends messages, approves, rejects or steers. Crew Bots get no card. Offline, the key is dimmed and a press starts the Kiro Crew app instead of opening the drawer. If the Gateway goes offline while the drawer is open, the drawer shows `offline`.
- Kiro Crew turns do not open the working screen, the ghost or Stats.
- The owner checked the approval blink, hold to stop, opening the right session, New Session and the offline key on the deck ([docs/spikes/crew-acceptance.md](docs/spikes/crew-acceptance.md), 2026-11-19 and 2026-11-20). Keeping Crew turns off the working screen (d0ed41d) has not been seen on the deck yet. The Crew app decides which sessions are awake from client-only state, so the deck's list can differ from the app's sidebar.

## Working screen

Full-speed video of the same screen:

https://github.com/user-attachments/assets/740a83e2-ab81-4c68-be83-f304054f0647

When a Kiro IDE turn starts, the working screen replaces any open page or drawer. A hook (`UserPromptSubmit`) starts it, and the `Stop` hook ends it. For spec sessions, which send no submit hook, a turn watcher reads `turn_start` and `turn_end` records instead. The deck plays one scene as a full-deck animation. A ghost flees across the keys while a pumpkin chases it. There are three scenes: normal, worried and on fire. The mood follows session health read from Kiro's session logs (context usage and media count) and applies only while Kiro works. Screenshot file references do not count as media.

Four keys stay live: Kiro CLI (0,0), Kiro Crew (2,0), Sessions (0,4) and Stop (2,4). When Kiro finishes, the deck returns to the home page.

## Stop

Stop stays live while Kiro works. What it does depends on where the work comes from.

- **Kiro IDE work (the only work Stop handles):** Stop returns the deck to the home page and marks the work as idle. It does not cancel Kiro. PhantomDeck sends no keystroke, so Kiro carries on with its current turn. No keyboard shortcut that cancels an IDE generation has been verified. The check was made on Kiro 1.3.0 and has not been repeated on a later version.
- **Kiro CLI work:** Stop does nothing for it, and CLI work never shows the working screen. The only way to stop a CLI turn from the deck is to hold its session card (see [Hold to stop](#hold-to-stop)).
- **Stop while the deck is idle:** the key shows an alert and does nothing else.
- For 5 seconds after Stop, new prompts do not switch the deck to the working screen.

## How we built it with Kiro

Every entry below is recorded in [docs/kiro-usage-journal.md](docs/kiro-usage-journal.md) or visible in the repository.

- **Spec-driven development.** Three main specs in [`.kiro/specs/`](.kiro/specs/): `phantomdeck-core`, `phantomdeck-cli` and `crew-sessions-drawer`, plus the focused specs `ask-kiro-physical-button`, `phone-rec-video-paste` and `stop-working-animation`. The core and CLI specs went requirements, then design, then tasks, with owner approval between phases. The CLI plan was rebuilt as one code task plus one physical deck check per button, and the crew spec was written with Quick Spec. In "fix mode", hardware findings are fixed directly and each deviation from the spec gets one line in [docs/spec-deviations.md](docs/spec-deviations.md). The deviations were folded into the core spec at the Phase 1 checkpoint (2026-11-13) and again on 2026-11-18 and 2026-11-20.
- **Steering.** Ten files in [`.kiro/steering/`](.kiro/steering/) carry product decisions, Kiro facts and do-not-repeat rules. The reference-project and tech rules against keystroke automation flagged the conflict with typing CLI commands before any CLI code existed (journal, 2026-11-14), which led to the narrow fixed-command exception. Steering and a core hygiene scan kept all Crew code out of `packages/core` across later fixes (2026-11-20).
- **Agent hooks.** Development hooks in [`.kiro/hooks/phantomdeck-dev.json`](.kiro/hooks/phantomdeck-dev.json): `phantomdeck-validate-manifest` and `phantomdeck-check-icons` (on file save) and `phantomdeck-run-tests` (after a task). The product's own hooks, `phantomdeck-working` (`UserPromptSubmit`) and `phantomdeck-idle` (`Stop`), are in [`packages/streamdeck-plugin/hooks/phantomdeck-hooks.json`](packages/streamdeck-plugin/hooks/phantomdeck-hooks.json) and report working and idle state to the deck. Running the icon hook locally showed that a first check passed a text file named `.png`, so it now checks the PNG signature.
- **Property-based testing.** fast-check properties cover the scene scheduler, the clipboard basket, the router, session parsing and the CLI drawer (29 correctness properties for the CLI spec). A crew ordering property failed first against the old code (1 failed, 6 passed) before its fix. One CLI property failed about 1 in 8 runs, and a fixed-seed replay showed a bug in the test model, not the product. A hardware check, not a property, found the Voice bug where the third press submitted `/voice` with the dictated text, because the test fakes did not model it.
- **MCP (development only).** [`tools/deck-capture-mcp/`](tools/deck-capture-mcp/) (setup in [docs/setup.md](docs/setup.md#development-tools)) gives Kiro one tool, `capture_deck`, which captures the Stream Deck app window. Kiro used it to read the deck state while building. It is not part of the plugin.
- **Kiro powers.** Context7 was queried for library APIs before code that depends on them (MCP SDK, fast-check, Vitest, Busboy, node-qrcode, the Stream Deck SDK). Markdownlint linted docs; on 2026-11-20 it found 21 issues in two new docs files and fixed 20 automatically.
- **Agents.** A context-gatherer agent traced code paths before several fixes (journal, 2026-11-11 and 2026-11-12), and a Kiro agent ran the read-only Crew Gateway investigation in [docs/spikes/crew-bots-spike.md](docs/spikes/crew-bots-spike.md) that the crew spec builds on.
- **Kiro CLI and Kiro Crew as targets.** The CLI drawer watches your own `kiro-cli` sessions (Model A), and the Crew drawer reads the local Kiro Crew Gateway. The CLI was first probed with Kiro itself ([docs/kiro-cli-probe.md](docs/kiro-cli-probe.md)).

## Quickstart

Requirements: macOS 13 or newer, a classic 15-key Stream Deck MK.2 with the Elgato Stream Deck app, and Kiro IDE (Kiro CLI and Kiro Crew are optional). Building needs Node.js. The manifest declares Node.js 24 for the plugin runtime, and no `engines` field or `.nvmrc` pins a build version.

Install from a release: download `com.phantomdeck.deck.streamDeckPlugin` from the [Releases page](https://github.com/memetcircus/PhantomDeck/releases) and double-click it.

Build from source in the repository root:

```sh
npm install
npm run build:keys -w @phantomdeck/streamdeck-plugin
npm run build
npm run install-hooks -w @phantomdeck/streamdeck-plugin
```

Then copy the built `packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin` folder into `~/Library/Application Support/com.elgato.StreamDeck/Plugins/` with the Stream Deck app closed. The full steps, configuration, macOS permissions, ffmpeg and the iPhone Shortcut are in [docs/setup.md](docs/setup.md).

## Testing

```sh
npm test                 # full suite (vitest and fast-check)
npm run test:fast        # skips the scene-build tests
npm run typecheck        # all three packages
npm run check:docs       # README and docs rules and links
npm run check-layout -w @phantomdeck/streamdeck-plugin
```

The last recorded full run, for the Phase 2 acceptance, passed 182 test files and 1825 tests on 2026-11-18 ([docs/spikes/phase2-acceptance.md](docs/spikes/phase2-acceptance.md)).

## Status

- **Done and checked on the deck:** every Phase 1 key (2026-11-13), the Sessions and Stats drawers and the Kiro CLI drawer (Phase 2 acceptance, 2026-11-18), and the Kiro Crew drawer (2026-11-19 and 2026-11-20). All tasks of the `phantomdeck-core`, `phantomdeck-cli` and `crew-sessions-drawer` specs are checked.
- **Changed since those checks, with no deck check recorded:** the Sessions key pulse and jump, and keeping Crew turns off the working screen.
- Open items are listed under [Known limits](#known-limits).

## Known limits

- PhantomDeck runs on macOS only.
- The Sessions shortcuts and the Stats sources were checked on Kiro 1.4.178. The installed Kiro is 1.4.236, where only Next Tab and the tab order were checked. Stats follows the focused Kiro tab through undocumented Kiro state.
- The Kiro CLI drawer supports iTerm2 and Terminal.app only. A `kiro-cli` in another terminal, such as the Kiro IDE terminal, gets a card, but the tab is not found and the command keys type nothing.
- The QR long-press time for Phone Rec is 750 ms in the code, while the notification says "1 second".
- Stop does not cancel Kiro IDE work. See [Stop](#stop).
- Screenshot keys attach images as file references. Kiro does not add these to the session's `images`, so they do not count toward Media in Stats or the ghost mood.
- The first Ask Kiro basket check was blocked on 2026-11-10 ([docs/spikes/phase1-basket.md](docs/spikes/phase1-basket.md)). The owner later tested every Phase 1 key on the deck, Ask Kiro included, and all passed (2026-11-13), but no separate record covers the two-selection flush and the clipboard restore.

## Prior work

PhantomDeck is a new project, built during the Kiroween 2026 Submission Period for the Elgato Stream Deck. Its author's earlier Kiro plugins served as references; code adapted from them was restructured and rewritten here.

## License

Apache License 2.0, see [LICENSE](LICENSE). Third-party attribution is listed in [NOTICE](NOTICE).
