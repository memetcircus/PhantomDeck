# PhantomDeck

A Halloween-themed Elgato Stream Deck MK.2 control panel for Kiro IDE, Kiro CLI and Kiro Crew on macOS.

<p align="center"><img src="docs/media/working-screen.gif" width="600" alt="Animation of the working screen on a Stream Deck MK.2: a pumpkin chases a ghost across the 15 keys"></p>

<p align="center"><em>The working screen on a real MK.2: a pumpkin chases a ghost across the 15 keys while Kiro works.</em></p>

## Why

PhantomDeck turns a Stream Deck MK.2 into a haunted control panel built for Kiro. One deck drives Kiro IDE, Kiro CLI and Kiro Crew together. You see at a glance when Kiro is working, when a session needs your approval and how full its context is, and one press takes you to that session. Prompts, screenshots, screen and phone recordings, voice and Ask Kiro go straight into the chat, so you stay in flow instead of switching apps.

## What makes it different

- **Built only for Kiro**: Kiro IDE, Kiro CLI and Kiro Crew on one deck.
- **One-click install**: one `.streamDeckPlugin` file installs the plugin, its profile and the Kiro hook. No extra app or background service.
- **Sends work into Kiro, not just status**: prompts, screenshots, recordings, voice, Ask Kiro and Term to Chat land in the chat.
- **Reads Kiro's own session data**: context, media, credits and model on the Stats keys, and a scene mood that follows them.
- **A haunted working screen**: a full-deck ghost-and-pumpkin scene with normal, worried and on-fire moods.
- **You stay in control**: approvals are always your call; the CLI, Crew and Sessions keys breathe when one waits and take you there.

## Key features

1. **Working screen with mood scenes.** While a Kiro IDE turn runs, the whole deck plays a scene. The ghost's mood follows the session's context usage and media count.
2. **Drawers.** Prompt snippets, Kiro Ops, Git, Specs, Rec, Sessions and Stats group related keys behind one home key.
3. **Kiro CLI drawer.** Shows the `kiro-cli` sessions you run in iTerm2 or Terminal.app, focuses their tabs, resumes past sessions and runs a few fixed commands.
4. **Kiro Crew drawer.** Lists your active Kiro Crew sessions, starts a new one and stops a running turn on hold.
5. **Approval alerts.** The Kiro CLI, Kiro Crew and Sessions keys breathe while a session waits for a tool approval. A press on the Sessions key jumps to the waiting IDE tab.
6. **Stop and hold to stop.** Stop returns the deck from the IDE working screen to home. Holding a working CLI or Crew card stops that turn.
7. **Capture and input keys.** Screenshot, Screen Rec, Phone Rec (video from an iPhone), Voice dictation and an Ask Kiro basket.

See [Stop](#stop) and [Known limits](#known-limits) for what the deck does not do. See [System architecture](#system-architecture).

## Home page

<p align="center"><img src="docs/media/main.png" width="560" alt="The PhantomDeck home page in the Stream Deck app, 15 keys in 3 rows"></p>

Positions are written (row, column), counted from 0 at the top left. Bold keys open drawers. Every drawer has BACK at (0, 0). The key layout lives in [`packages/core/src/layout/deck-layout.ts`](packages/core/src/layout/deck-layout.ts).

<div align="center">

| Position | Key | What it does |
| :---: | :--- | :--- |
| (0, 0) | **Kiro CLI** | Opens the [Kiro CLI drawer](#kiro-cli-drawer). Stays live on the working screen and pulses while a CLI session waits for an approval. |
| (0, 1) | Voice | Starts macOS dictation into the Kiro chat input (Control+Option+D by default). See [Voice](#voice). |
| (0, 2) | **Snippets** | Opens the [Snippets drawer](#snippets-drawer). |
| (0, 3) | **Kiro Ops** | Opens the [Kiro Ops drawer](#kiro-ops-drawer). |
| (0, 4) | **Sessions** | Opens the [Sessions drawer](#sessions-drawer). Stays live on the working screen and pulses while an IDE session waits for an approval. |
| (1, 0) | Term to Chat | Puts the selected Kiro terminal text into the chat input, unsent. See [Term to Chat](#term-to-chat). |
| (1, 1) | **Git** | Opens the [Git drawer](#git-drawer). |
| (1, 2) | **Specs** | Opens the [Specs drawer](#specs-drawer). |
| (1, 3) | Go! | Pastes the prompt "Go!" into the chat and submits it. |
| (1, 4) | Ask Kiro | Adds the selected text to a basket. A press with nothing selected pastes the basket into the chat. See [Ask Kiro](#ask-kiro). |
| (2, 0) | **Kiro Crew** | Opens the [Kiro Crew drawer](#kiro-crew-drawer). Stays live on the working screen. |
| (2, 1) | **Stats** | Opens the [Stats drawer](#stats-drawer). |
| (2, 2) | **Rec** | Opens the [Rec drawer](#rec-drawer). |
| (2, 3) | Screenshot | Captures part of the screen and pastes it into the chat as a file reference. See [Screenshot](#screenshot). |
| (2, 4) | Stop | Live on the working screen. Returns the deck to the home page. See [Stop](#stop). |

</div>

## Using the keys

Steps for the keys that need more than one press. Drawer keys that only submit a fixed prompt are covered by [Prompt keys](#prompt-keys-kiro-ops-git-and-specs).

Most keys that paste into Kiro bring Kiro to the front but do not move the cursor, so click into the chat input first. This applies to Voice, Go!, Struct, Screenshot, Screen Rec, Phone Rec, the Ask Kiro paste, the snippet keys, the Git keys, and Check Done, Bugfix Spec and Generate Spec. The Kiro Ops keys and the other Specs keys focus the chat themselves with the `chatFocus` setting (Cmd+L by default, see [Chat focus](docs/setup.md#chat-focus)). Every paste flow restores your clipboard afterwards.

### Voice

1. One time: in macOS open System Settings > Keyboard > Dictation and set the Dictation shortcut to Control+Option+D. To use another shortcut, set the same value in macOS and in `dictationShortcut` in `~/.config/phantomdeck/config.json` ([Dictation shortcut](docs/setup.md#dictation-shortcut-voice-key)).
2. Connect a microphone and click into Kiro's chat input.
3. Press Voice. The deck brings Kiro to the front and sends the shortcut, so macOS starts dictation.
4. Speak. macOS types the words into the chat input. The deck sends nothing: read the text, then press Return yourself.

A notification appears if the shortcut is not valid or no microphone is found. The deck sends the shortcut once per press and does not watch dictation. Press the Voice key again to stop dictation (checked on the deck, see [docs/spikes/final-deck-checks.md](docs/spikes/final-deck-checks.md)).

### Term to Chat

1. In Kiro, select the text in the terminal that you want to send. With nothing selected, Kiro sends the terminal's output instead (checked on the deck).
2. Keep the chat input empty. Kiro must be the frontmost app.
3. Press Term to Chat. The deck sends Cmd+Shift+R, then selects all the chat input, removes the phrase "Help me with this terminal output" that Kiro adds in front, and pastes the cleaned text back.
4. Add your question and press Return yourself.

The terminal text lands in the chat input and is not sent. If the input does not start with Kiro's phrase, the key shows an alert and the notification "Kiro terminal text was not found". The deck pastes over the whole input, so text that was already there is replaced.

### Go! key

1. Click into the chat input.
2. Press Go!.

The deck pastes "Go!" and presses Return. Text already in the input is sent with it.

### Ask Kiro

1. Select text in any app: the editor, a browser, a terminal. The deck copies the selection with Cmd+C in the frontmost app.
2. Press Ask Kiro. The selection is added to the basket. You see a checkmark on the key and a notification "Added to basket (1)".
3. Select another piece of text, in the same or another app, and press Ask Kiro again. The count goes up. The code has no basket size limit.
4. Switch to Kiro and click into the chat input, with nothing selected.
5. Press Ask Kiro. The deck brings Kiro to the front and pastes every item in order, separated by blank lines, where the cursor is. It presses no chat focus key, so the text you selected last is not attached a second time as a chip. It shows "Flushed N item(s)" and empties the basket.
6. Type your question and press Return yourself. The deck never submits.

With an empty selection and an empty basket, the key shows an alert and the notification "Nothing selected". With items in the basket, an empty selection and Kiro not frontmost, you get "Switch to Kiro first" and the basket is kept. If the paste fails, the items go back into the basket. The basket lives in memory, so restarting the plugin empties it. With the editor focused and nothing selected, no line is copied (checked on the deck). The first deck check of this key was blocked on 2026-11-10; it works on the deck since, see [Known limits](#known-limits).

### Screenshot

1. Click into the chat input.
2. Press Screenshot. The macOS crosshair appears (`screencapture -i`). The Screen Recording permission is needed.
3. Drag to select an area, or press Space and click a window, then release.
4. The deck converts the image to JPEG (at most 1920 px wide), brings Kiro to the front and pastes it as a file reference. The chat input shows the attachment. Nothing is submitted.

Escape cancels: nothing is pasted and the key shows an alert. The picture is stored in a private temporary folder (`phantomdeck-` plus a random suffix under the system temp directory, not a fixed path) and deleted about 30 seconds after the paste. The flow holds the key busy until then. The clipboard is restored after the paste.

### Struct

1. Type a rough prompt in the chat input. Do not press Return.
2. Make sure Kiro is the frontmost app and press Struct (in the Snippets drawer).
3. The deck selects the whole input, copies it, wraps it in a fixed "rewrite this as a clear, structured prompt" instruction and submits that.

Kiro answers with the rewritten prompt in the chat. The input is not rewritten in place. An empty input gives an alert. If Kiro is not in front, you get an alert and the notification "Switch to Kiro first".

### Snippet keys

1. Click into the chat input.
2. Open Snippets and press a key, for example Be Honest.
3. The instruction is pasted at the cursor, with one space in front. Add your own text and press Return yourself.

Press several snippet keys to combine them. Only Struct submits.

### Prompt keys (Kiro Ops, Git and Specs)

1. Open the drawer and press a key. The deck pastes a one-line prompt and presses Return.
2. Kiro Ops keys need a saved file open in Kiro's editor. The deck pastes a reference to that file in front of the prompt. With no file open, nothing is sent and a notification explains why.
3. Git keys and Specs keys attach no file. Bugfix Spec is the exception that does not submit: it pastes a template for you to fill in.

Click into the chat input first for the keys listed at the top of this section. The result shows in the Kiro chat. If the chat input already holds text, the prompt is added to it and the whole input is submitted.

### Stop key

1. While Kiro works, the working screen is up. Press Stop at (2, 4).
2. The deck returns to the home page and treats the work as idle.

Kiro keeps working: Stop sends no keystroke and cancels nothing. To stop a Kiro CLI turn, hold its card instead ([Kiro CLI keys](#kiro-cli-keys)). Pressing Stop while the deck is idle shows an alert. More in [Stop](#stop).

### Screen Rec

1. Click into the chat input, then open Rec and press Screen Rec.
2. A dialog asks for a mode: quick (5 frames, 0.5 s apart, about 2 s) or long (10 frames, 0.8 s apart, about 7 s). Cancel the dialog to do nothing.
3. Do what you want to show on screen while the deck captures the frames. Each frame is a whole-screen capture.
4. The deck converts the frames to JPEG (at most 1280 px wide) and pastes them one after another as file references. Nothing is submitted.

### Phone Rec

1. One time: set up the iPhone Shortcut ([iPhone Shortcut for Phone Rec](docs/setup.md#iphone-shortcut-for-phone-rec)). Hold Phone Rec for about 0.75 s to show the QR code. `ffmpeg` must be installed.
2. Click into the chat input, open Rec and press Phone Rec. A notification tells you to run the Shortcut "PhantomDeck Record".
3. On the iPhone run the Shortcut and record a short clip, then stop recording. It uploads over your local network.
4. The deck extracts frames from the video and pastes up to 8 of them, spread over the clip, as file references. A photo is pasted as it is. Nothing is submitted.

The deck waits 60 seconds for the upload, then gives up. A second press while it waits or processes shows an alert.

**Network exposure.** Phone Rec is the only PhantomDeck feature that listens on your local network. After you press it, the deck opens an HTTP port (default 9959) on all network interfaces for at most 60 seconds, or until one upload arrives, whichever comes first. The upload path carries a 256-bit secret token that is stored in your PhantomDeck config and stays the same between uses, so the iPhone Shortcut works without scanning a new QR code each time. The transfer is plain HTTP, so use Phone Rec only on a network you trust. The deck accepts one file of at most 50 MB and keeps it only if its leading bytes are a real JPEG, PNG, GIF, HEIC, MOV, MP4 or WebM file. Every other PhantomDeck server listens on `127.0.0.1` only.

### Sessions keys

1. Click anywhere in Kiro. Open the Sessions drawer.
2. Press New Session, Previous Tab, Next Tab, Close Session or Find in Chat.
3. The deck brings Kiro to the front, focuses the chat (Cmd+L by default) and sends the shortcut once.

The drawer stays open, so you can press Next Tab several times. Close Session closes the tab at once with no confirmation.

### Sessions approval jump

1. When a Kiro IDE session waits for a tool approval, the Sessions key pulses, also on the working screen.
2. Press the Sessions key. The deck brings the Kiro window of the waiting session's workspace to the front, then presses Ctrl+Option+Cmd+Right or Left by the shortest way round and checks the focus once at the end. It presses no chat focus key, so nothing is attached to the chat.
3. Approve or reject in Kiro yourself. The deck never answers.

The plugin adds those two keys to Kiro's `keybindings.json` when it starts (see [Session jump keys](docs/setup.md#session-jump-keys)). If they are bound to something else there, or a window manager such as Rectangle takes them, the jump sends no key: the drawer opens and the key shows an alert. The jump also works with the terminal panel focused (checked on the deck). With no waiting session, a press opens the drawer. See [System architecture](#system-architecture).

### Kiro CLI keys

These work on `kiro-cli` sessions you run in iTerm2 or Terminal.app. The deck types only into a tab it has verified.

- **New Session:** press it, choose a folder in the dialog, and a new terminal window opens with `kiro-cli` in that folder. Its card appears after about 15 seconds.
- **Card press:** a short press on a live card focuses that terminal tab. A press on a dimmed past card resumes that session in a new window. The drawer stays open.
- **Voice:** press 1 starts recording (`REC`). Speak. Press 2 stops and keeps your text unsent (`SEND`). Press 3 submits it with Enter. If you do not want to send it, do not press a third time.
- **Model:** press Model, then a model card. The deck types `/model <id>` into the target tab. Up and Down page through the list.
- **Compact:** types `/compact` and Enter. It compacts at once, with no confirmation.
- **Tangent:** types `/tangent` and Enter. Press again to leave the tangent.
- **Hold to stop:** hold a `WORKING` or `APPROVE?` card for about 1 second. The card shows `STOPPED` after one Ctrl+C. A hold on an idle card only focuses the tab.

A command key types into the session of the frontmost terminal tab when that tab runs one live `kiro-cli`. Otherwise it picks the live session with the newest activity and focuses its tab first. The safety checks are in [What the deck types](#what-the-deck-types). Approvals are answered in your terminal.

### Kiro Crew keys

1. Press the Kiro Crew key and then a session card to open that session in the Kiro Crew app.
2. Hold a `WORKING` or `APPROVE?` card for about 1 second to end that turn with one stop request.
3. Press New Session to create or reuse an empty Crew session and open it.
4. If Kiro Crew is offline the key is dimmed. Press it to launch the Kiro Crew app, then press it again once it is running.

The deck never sends messages, approves, rejects or steers.

## Snippets drawer

<p align="center"><img src="docs/media/snippets_submenu.png" width="560" alt="Snippets drawer with prompt snippet keys"></p>
Steps: [Snippet keys](#snippet-keys) and [Struct](#struct).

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
Steps: [Prompt keys](#prompt-keys-kiro-ops-git-and-specs).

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
Steps: [Prompt keys](#prompt-keys-kiro-ops-git-and-specs).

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
Steps: [Prompt keys](#prompt-keys-kiro-ops-git-and-specs).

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
Steps: [Screen Rec](#screen-rec) and [Phone Rec](#phone-rec).

Neither key submits. They paste image frames into the chat input.

- **(0, 0) BACK**: returns to the home page.
- **(0, 1) Screen Rec**: asks for a mode (quick: 5 frames, 0.5 s apart; long: 10 frames, 0.8 s apart), captures the screen, converts the frames to JPEG and pastes each as a file reference.
- **(0, 2) Phone Rec**: receives a video from an iPhone Shortcut, extracts frames with `ffmpeg` and pastes them. A long press on this key starts the QR setup ([iPhone Shortcut for Phone Rec](docs/setup.md#iphone-shortcut-for-phone-rec)). The owner checked Phone Rec on the deck with an iPhone ([docs/spikes/phase1-acceptance.md](docs/spikes/phase1-acceptance.md), 2026-11-13).

Every paste flow saves your clipboard first and restores it afterwards. Kiro IDE does not accept raw clipboard images, so the deck pastes file references.

## Sessions drawer

<p align="center"><img src="docs/media/sessions_submenu.png" width="560" alt="Sessions drawer with five Kiro IDE session shortcut keys"></p>
Steps: [Sessions keys](#sessions-keys) and [Sessions approval jump](#sessions-approval-jump).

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
- The Sessions key pulses while any Kiro IDE session waits for a tool approval. The deck never approves or denies. A session that waited longer than 30 minutes with no log activity does not pulse. Checked on the deck ([docs/spikes/final-deck-checks.md](docs/spikes/final-deck-checks.md)).
- While a session waits, a press on the Sessions key jumps to that session's tab ([steps](#sessions-approval-jump)). The deck sends no other key and never approves anything. The tab order was checked once on Kiro 1.4.236 (see [docs/spikes/phase2-session-tab-signal.md](docs/spikes/phase2-session-tab-signal.md)). The jump itself was checked on the deck, also with the terminal panel focused ([docs/spikes/final-deck-checks.md](docs/spikes/final-deck-checks.md)).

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
Steps: [Kiro CLI keys](#kiro-cli-keys).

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

Hold a `WORKING` or `APPROVE?` card for about 1 second to stop that turn. The deck sends one Ctrl+C to the session's tab and the card flashes `STOPPED`. A short press only focuses the tab. The deck sends Ctrl+C only after it has read the session log again and found a turn still running. The deck never sends a second Ctrl+C to the same tab within 3 seconds. One Ctrl+C at an idle `kiro-cli` prompt only prints a warning, and a second one exits `kiro-cli`. There is no CLI cancel key, no `session/cancel`, and no approve or deny key.

### What the deck types

PhantomDeck types only these fixed inputs into a terminal tab: `/voice`, `/model <id>` (an id from the model list), `/compact`, `/tangent`, Enter, and Ctrl+C for hold to stop. It never types free text and never sends a prompt of its own. Right before each keystroke it checks that iTerm2 or Terminal.app is the frontmost app and that the front tab's tty belongs to a live `kiro-cli` session. If the check fails, or two `kiro-cli` processes share that tty, it types nothing and shows a notification. Details: [docs/spikes/phase2-cli-terminal-commands.md](docs/spikes/phase2-cli-terminal-commands.md). See [System architecture](#system-architecture).

### Approval alert

The Kiro CLI key stays on the IDE working screen in place of its scene tile, so you can use the drawer while the IDE works. While a CLI session waits for a tool approval, the key pulses. The deck never approves or denies. You answer in the terminal. The alert needs the approval record that `kiro-cli` writes to its session log when it asks. In the "approve for me" mode most commands run without asking, so no record is written and no alert fires. CLI work never drives the IDE working screen, the ghost or Stats.

### Permissions

- **Automation** for iTerm2, Terminal.app and System Events: PhantomDeck finds and focuses tabs and reads the front tab's tty.
- **Accessibility** for System Events keystrokes: PhantomDeck types the fixed commands, Enter and Ctrl+C.

Settings and first-run notes are in [docs/setup.md](docs/setup.md#kiro-cli-drawer-permissions-and-settings).

## Kiro Crew drawer

<p align="center"><img src="docs/media/kiro_crew_submenu.png" width="560" alt="Kiro Crew drawer with session cards and a New Session key"></p>
Steps: [Kiro Crew keys](#kiro-crew-keys).

The Kiro Crew key at row 2, column 0 opens a drawer of your active Kiro Crew sessions. PhantomDeck reads them from the local Kiro Crew Gateway (Kiro Crew 0.12.0 or newer), see [Kiro Crew requirements](docs/setup.md#kiro-crew-requirements).

- **(0, 0) BACK**: returns to the previous screen, the home page or the working screen.
- **(0, 1) New Session**: creates or reuses an empty Crew session and opens it. It is dimmed and ignores presses while Kiro Crew is offline.
- **Session cards**: thirteen keys, filled in order from (0, 2) to (2, 4).
- Card order: approvals first, then running sessions, then the 6 most recently active others. A card shows `APPROVE?` and blinks while the session waits for an approval or your input, and `WORKING` while it runs.
- The key pulses while a session waits for an approval, also on the working screen, where it replaces its scene tile.
- A press opens that session in the Kiro Crew app. Hold a `WORKING` or `APPROVE?` card for about 1 second to end that turn with one stop request.
- It never sends messages, approves, rejects or steers. Crew Bots get no card. Offline, the key is dimmed and a press starts the Kiro Crew app instead of opening the drawer. If the Gateway goes offline while the drawer is open, the drawer shows `offline`.
- Kiro Crew turns do not open the working screen, the ghost or Stats.
- The owner checked the approval blink, hold to stop, opening the right session, New Session and the offline key on the deck ([docs/spikes/crew-acceptance.md](docs/spikes/crew-acceptance.md), 2026-11-19 and 2026-11-20). Keeping Crew turns off the working screen (d0ed41d) has not been seen on the deck yet. The Crew app keeps its awake sessions in client-only state, so the deck's list can differ from the app's sidebar. See [System architecture](#system-architecture).

## Working screen

Full-speed video of the same screen:

https://github.com/user-attachments/assets/740a83e2-ab81-4c68-be83-f304054f0647

When a Kiro IDE turn starts, the working screen replaces any open page or drawer. A hook (`UserPromptSubmit`) starts it, and the `Stop` hook ends it. For spec sessions, which send no submit hook, a turn watcher reads `turn_start` and `turn_end` records instead. The deck plays one scene as a full-deck animation. A ghost flees across the keys while a pumpkin chases it. There are three scenes: normal, worried and on fire. The mood follows session health read from Kiro's session logs (context usage and media count) and applies only while Kiro works. Screenshot file references do not count as media.

Four keys stay live: Kiro CLI (0,0), Kiro Crew (2,0), Sessions (0,4) and Stop (2,4). When Kiro finishes, the deck returns to the home page. See [System architecture](#system-architecture).

## Stop

Stop stays live while Kiro works. What it does depends on where the work comes from.

- **Kiro IDE work (the only work Stop handles):** Stop returns the deck to the home page and marks the work as idle. It does not cancel Kiro. PhantomDeck sends no keystroke, so Kiro carries on with its current turn. No keyboard shortcut that cancels an IDE generation has been verified. The check was made on Kiro 1.3.0 and has not been repeated on a later version.
- **Kiro CLI work:** Stop does nothing for it, and CLI work never shows the working screen. The only way to stop a CLI turn from the deck is to hold its session card (see [Hold to stop](#hold-to-stop)).
- **Stop while the deck is idle:** the key shows an alert and does nothing else.
- For 5 seconds after Stop, new prompts do not switch the deck to the working screen.

## System architecture

How the pieces fit together. Every box below exists in the code, and the file names are in the [Packages](#packages) table.

### System overview

```mermaid
flowchart TD
  subgraph HW["Hardware"]
    DECK["Stream Deck MK.2<br/>15 keys"]
    MAC["Mac screen and mic"]
    PHONE["iPhone<br/>(Phone Rec)"]
  end
  subgraph PD["PhantomDeck plugin"]
    SURF["Stream Deck surface<br/>packages/streamdeck-plugin"]
    subgraph CORE["packages/core"]
      ROUTER["Router and drawer engine"]
      HOOK["Hook server<br/>127.0.0.1:9958"]
      TW["Turn watcher"]
      HEALTH["Health and mood"]
      SCENE["Scene player"]
      FLOWS["Flows"]
    end
    CLI["CLI drawer<br/>packages/cli-drawer"]
    CREW["Crew drawer<br/>streamdeck-plugin/src/crew"]
  end
  subgraph AUTO["macOS automation"]
    OSA["osascript and JXA"]
    CLIP["Clipboard<br/>save and restore"]
    TOOLS["screencapture and ffmpeg"]
  end
  subgraph KIRO["Kiro"]
    IDE["Kiro IDE<br/>and global hook"]
    SESS["~/.kiro/sessions<br/>messages.jsonl, session.json"]
    LEASE["~/.kiro/session-leases"]
    VSC["Workspace state.vscdb"]
    KCLI["kiro-cli in<br/>iTerm2 or Terminal.app"]
    GW["Kiro Crew app<br/>Gateway localhost:5476"]
  end
  DECK -->|"key presses"| SURF
  SURF --> ROUTER
  SCENE -->|"setImage frames"| DECK
  IDE -->|"hook POST"| HOOK
  HOOK -->|"working or idle"| ROUTER
  SESS -->|"turn_start, turn_end,<br/>pending_interaction"| TW
  SESS -->|"context usage, images"| HEALTH
  TW --> ROUTER
  HEALTH -->|"mood"| SCENE
  ROUTER --> SCENE
  VSC -->|"focused tab"| FLOWS
  ROUTER --> FLOWS
  FLOWS --> CLIP
  FLOWS --> TOOLS
  MAC --> TOOLS
  PHONE -->|"video upload, LAN"| FLOWS
  CLIP -->|"paste file reference"| IDE
  FLOWS -->|"chat focus, tab shortcuts"| OSA
  OSA --> IDE
  LEASE --> CLI
  SESS -->|"turns, approvals"| CLI
  CLI -->|"focus tab by tty,<br/>fixed commands"| OSA
  OSA --> KCLI
  SURF --> CLI
  SURF --> CREW
  CREW -->|"poll slots, stop"| GW
  CREW -->|"kirocrew open"| GW
```

The hook server is the only listener that runs all the time, and it binds to loopback. The phone receiver listens on the LAN only while Phone Rec waits for an upload.

### From a Kiro turn to the working screen

```mermaid
flowchart LR
  SUB["UserPromptSubmit hook"] --> GATE
  TWS["Turn watcher:<br/>turn_start"] --> GATE
  GATE{"Origin gate<br/>drops CLI and Crew sessions"} --> WORK["Work state: working"]
  WORK --> VIEW["Router: working screen<br/>replaces page or drawer"]
  WORK --> POLL["Health poller<br/>reads messages.jsonl"]
  POLL --> MOOD["Mood: normal,<br/>worried or onfire"]
  VIEW --> PLAYER["Scene player"]
  MOOD --> PLAYER
  PLAYER -->|"setImage per key"| KEYS["Deck keys"]
  subgraph LIVE["Live on the working screen"]
    K1["Kiro CLI (0,0)"]
    K2["Kiro Crew (2,0)"]
    K3["Sessions (0,4)"]
    K4["Stop (2,4)"]
  end
  PLAYER -.- LIVE
  STOPH["Stop hook or turn_end"] --> IDLE["Work state: idle"]
  K4 -->|"release only"| IDLE
  IDLE --> HOME["Home page"]
```

The Stop key only releases the deck to idle. It does not cancel Kiro. See [Working screen](#working-screen) and [Stop](#stop).

### Approval alert and jump

```mermaid
sequenceDiagram
  participant IDE as Kiro IDE
  participant TW as Turn watcher
  participant KEY as Sessions key
  actor U as User
  participant J as Session jump
  participant DB as state.vscdb
  IDE->>IDE: write pending_interaction (tool_approval)
  TW->>IDE: poll messages.jsonl
  TW->>KEY: unresolved toolCallIds, newest first
  KEY->>KEY: pulse
  U->>KEY: press
  KEY->>J: run(waiting session ids)
  J->>DB: read sessionPanels
  J->>IDE: chatFocus step (Cmd+L by default)
  loop until the waiting tab is focused
    J->>IDE: Next or Previous Tab
    J->>DB: verify sessionPanels.focused
  end
  Note over J,IDE: The deck never approves, runs, trusts or rejects.
  U->>IDE: answer the approval in Kiro
  IDE->>IDE: write interaction_resolved
  TW->>IDE: poll messages.jsonl
  TW->>KEY: no unresolved toolCallId
  KEY->>KEY: pulse stops
```

If a check fails, the jump falls back: the Sessions drawer opens and the key shows an alert.

### Hold to stop a CLI turn

```mermaid
flowchart LR
  HOLD["Hold about 1 s on a<br/>WORKING or APPROVE? card"] --> CD{"Same tty stopped<br/>within 3 s?"}
  CD -->|"yes"| NO1["Nothing sent"]
  CD -->|"no"| TTY{"tty known and<br/>not shared?"}
  TTY -->|"no"| NO2["Nothing sent"]
  TTY -->|"yes"| FOCUS["Focus the card's tab"]
  FOCUS --> GUARD{"Send_Guard:<br/>frontmost app and tab tty<br/>match a live kiro-cli lease"}
  GUARD -->|"no"| NO3["Nothing sent"]
  GUARD -->|"yes"| LOG{"Fresh log read<br/>finds an open turn?"}
  LOG -->|"no"| NO4["Nothing sent"]
  LOG -->|"yes"| CTRL["One Ctrl+C"]
```

### Packages

| Package | Role | Key files |
| --- | --- | --- |
| `packages/core` | Device-agnostic logic: routing, drawers, hooks, health, scenes, flows. No CLI or Crew code. | `src/router/router.ts`, `src/layout/drawer-registry.ts`, `src/hooks/server.ts`, `src/hooks/origin-gate.ts`, `src/work/turn-watcher.ts`, `src/health/mood.ts`, `src/scene/scheduler.ts`, `src/flows/session-jump.ts`, `src/stats/focus-signal.ts` |
| `packages/streamdeck-plugin` | Stream Deck surface: wires core, the CLI drawer and Crew to the deck, and talks to macOS. | `src/plugin.ts`, `src/hook-ensure.ts`, `src/mac-automation.ts`, `src/sessions-pulse.ts`, `src/crew/gateway-client.ts`, `src/crew/poller.ts` |
| `packages/cli-drawer` | The Kiro CLI drawer. Plugs into the core drawer registry. | `src/drawer/watcher.ts`, `src/mac/terminal-port.ts`, `src/mac/keystroke-port.ts`, `src/drawer/hold-stop.ts`, `src/model/guard.ts` |

### Design rules

- The hook server binds to `127.0.0.1`, accepts state changes by POST only and rejects any request with an `Origin` header.
- `packages/core/src` has no Kiro CLI, ACP or Crew references. A hygiene scan in the tests (`scanCliReferences`) enforces it.
- Every paste flow saves the clipboard first and restores it afterwards.
- The deck runs no ACP session and never uses `kiro-cli serve`. It reads session files and leases of your own terminal sessions.
- Keystrokes, clipboard, screenshots and AppleScript calls sit behind an automation interface, so tests inject a mock.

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

### Option A: one-click install (recommended)

1. Download `com.phantomdeck.deck.streamDeckPlugin` from the [latest GitHub release](https://github.com/memetcircus/PhantomDeck/releases/latest).
2. Double-click it. The Stream Deck app asks whether to install the preconfigured profile. Click "Install Profile(s)".
3. Start a prompt in Kiro IDE. The working screen should open, and the deck returns home when the turn ends.

The plugin installs the global Kiro hook (`~/.kiro/hooks/phantomdeck-hooks.json`) itself on first start and updates it on later starts. macOS may ask for Automation or Accessibility permission the first time a key controls Kiro or the terminal. See the macOS permissions section in [docs/setup.md](docs/setup.md#macos-permissions).

### Option B: build from source

Build from source in the repository root:

```sh
npm install
npm run build:keys -w @phantomdeck/streamdeck-plugin
npm run build
npm run install-hooks -w @phantomdeck/streamdeck-plugin
```

Then copy the built `packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin` folder into `~/Library/Application Support/com.elgato.StreamDeck/Plugins/` with the Stream Deck app closed. The full steps, configuration, macOS permissions, ffmpeg and the iPhone Shortcut are in [docs/setup.md](docs/setup.md).

### Uninstall

1. Remove the PhantomDeck plugin in the Stream Deck app.
2. Delete the PhantomDeck profile by hand. It stays in the app after the plugin is removed.
3. Delete `~/.kiro/hooks/phantomdeck-hooks.json`.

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
- **Changed since those checks, then checked on the deck ([docs/spikes/final-deck-checks.md](docs/spikes/final-deck-checks.md)):** the Sessions key pulse and jump, the approval pulse look, and keeping Crew turns off the working screen.
- Open items are listed under [Known limits](#known-limits).

## Known limits

- PhantomDeck runs on macOS only.
- PhantomDeck reads Kiro's session logs and hooks. It does not replace Kiro.
- The deck types only fixed commands into a verified Kiro CLI tab and never types prompt text. See [What the deck types](#what-the-deck-types).
- Stop releases the deck for IDE work. It does not cancel an IDE turn. See [Stop](#stop).
- The deck never approves or denies. You answer approvals in Kiro or in your terminal.
- Phone Rec needs `ffmpeg` and an iPhone Shortcut. See [docs/setup.md](docs/setup.md).
- The Sessions shortcuts and the Stats sources were checked on Kiro 1.4.178. The installed Kiro is 1.4.236, where only Next Tab and the tab order were checked. Stats follows the focused Kiro tab through undocumented Kiro state.
- The Kiro CLI drawer supports iTerm2 and Terminal.app only. A `kiro-cli` in another terminal, such as the Kiro IDE terminal, gets a card, but the tab is not found and the command keys type nothing.
- The QR long-press time for Phone Rec is 750 ms in the code, while the notification says "1 second".
- Screenshot keys attach images as file references. Kiro does not add these to the session's `images`, so they do not count toward Media in Stats or the ghost mood.
- The first Ask Kiro basket check was blocked on 2026-11-10 ([docs/spikes/phase1-basket.md](docs/spikes/phase1-basket.md)). The owner later tested every Phase 1 key on the deck, Ask Kiro included, and all passed (2026-11-13). The owner confirmed on 2026-11-30 that the basket works on the deck ([docs/spikes/final-deck-checks.md](docs/spikes/final-deck-checks.md)).

## Prior work

PhantomDeck is a new project, built during the Kiroween 2026 Submission Period for the Elgato Stream Deck. Its author's earlier Kiro plugins served as references; code adapted from them was restructured and rewritten here. The Kiro Crew Gateway contract (auth flow, slot list, stop and create routes) was learned from the author's sibling Kiro Crew project and a read-only spike (`docs/spikes/crew-bots-spike.md`); no code was copied from it.

PhantomDeck is an independent project. Kiro is a product of AWS and Stream Deck is a trademark of Elgato; neither endorses this project.

## License

Apache License 2.0, see [LICENSE](LICENSE). Third-party attribution is listed in [NOTICE](NOTICE).
