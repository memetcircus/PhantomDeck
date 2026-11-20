# PhantomDeck

A Halloween-themed Elgato Stream Deck plugin for macOS. It turns a classic 15-key Stream Deck (MK.2) into a haunted control panel for Kiro IDE and Kiro CLI. A ghost runs across the keys while Kiro works.

Built for Kiroween 2026, category Costume Contest.

> Work in progress. The [Sessions drawer](#sessions-drawer), the [Stats drawer](#stats-drawer) and the [Kiro CLI drawer](#kiro-cli-drawer) are built and were checked on the deck. The [Kiro Crew drawer](#kiro-crew-drawer) is built and waits for its deck check. Open checks are marked where they apply.

## Requirements

- macOS 13 or newer. PhantomDeck runs on macOS only. Windows is not supported.
- Elgato Stream Deck app and a classic 15-key Stream Deck MK.2. No other device is supported.
- Kiro IDE. The Cmd+L focus step was checked on Kiro 1.4.86 and 1.4.178, and the Sessions shortcuts on 1.4.178 (see [Chat focus](#chat-focus) and [Sessions drawer](#sessions-drawer)). The installed version on 2026-11-18 is 1.4.215, where these checks were not repeated.
- Node.js to build the plugin. The manifest declares Node.js 24 for the plugin runtime. The Node.js version for building is still open in the spec.
- ffmpeg, only if you use Phone Rec for videos.

## Home page

| Row \ Column | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| 0 | Kiro CLI | Voice | Snippets | Kiro Ops | Sessions |
| 1 | Term to Chat | Git | Specs | Go! | Ask Kiro |
| 2 | Kiro Crew | Stats | Rec | Screenshot | Stop |

Kiro CLI, Snippets, Kiro Ops, Sessions, Git, Specs, Kiro Crew, Stats and Rec open drawers. The other keys act at once.

The Snippets drawer holds the snippet keys after BACK, and Struct sits apart from them at row 2, column 4:

| Row \ Column | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| 0 | BACK | Be Honest | Don't Code Yet | Show Options | Explain Why |
| 1 | Keep Short | No Tests | | | |
| 2 | | | | | Struct |

## Stop

Stop stays live while Kiro works. What it does depends on where the work comes from.

- **Kiro IDE work (the only work Stop handles):** Stop returns the deck to the home page and marks the work as idle. It does not cancel Kiro. PhantomDeck sends no keystroke, so Kiro carries on with its current turn. No keyboard shortcut that cancels an IDE generation has been verified. The check was made on Kiro 1.3.0 and has not been repeated on a later version.
- **Kiro CLI work:** Stop does nothing for it, and CLI work never shows the working screen. The only way to stop a CLI turn from the deck is to hold its session card (see [Hold to stop](#hold-to-stop)).
- **Stop while the deck is idle:** the key shows an alert and does nothing else.
- For 5 seconds after Stop, new prompts do not switch the deck to the working screen.

## Install

1. Download `com.phantomdeck.deck.streamDeckPlugin` from the [Releases page](https://github.com/memetcircus/PhantomDeck/releases).
2. Double-click the file. The Stream Deck app installs the plugin.
3. Accept the bundled PhantomDeck profile if the app asks. PhantomDeck switches to it when Kiro IDE starts.
4. Install the Kiro hooks. This step needs a clone of this repository (see [Install the hooks](#4-install-the-hooks)).

## Build from source

### 1. Build the plugin

Run these commands in the repository root:

```sh
npm install
npm run build:keys -w @phantomdeck/streamdeck-plugin
npm run build
```

`build:keys` writes the key icons and scene frames into `imgs/generated/` inside the plugin folder. That folder is not committed. `build` writes the plugin bundle to `bin/plugin.js`. Run `build` after each source change, and run `build:keys` again when files in `assets/` change.

### 2. Install the plugin in Stream Deck

1. Quit the Stream Deck app.
2. Replace the folder `com.phantomdeck.deck.sdPlugin` in `~/Library/Application Support/com.elgato.StreamDeck/Plugins/` with the built folder from `packages/streamdeck-plugin/`.
3. Start the Stream Deck app.

Repeat these steps after each build. The Stream Deck app may ask you to install the bundled PhantomDeck profile. Accept it. PhantomDeck switches to that profile when Kiro IDE starts.

### 3. Package a release file (optional)

To create the same installable file that the Releases page offers, install the [Stream Deck CLI](https://docs.elgato.com/streamdeck/cli/) (`npm install -g @elgato/cli`) and run this in the repository root. The build step runs first. The file is written to `dist/`, which is not committed.

```sh
npm run build:keys -w @phantomdeck/streamdeck-plugin
npm run pack -w @phantomdeck/streamdeck-plugin
```

### 4. Install the hooks

Kiro reports the start and end of each turn through hooks. PhantomDeck ships its hook definitions in [`packages/streamdeck-plugin/hooks/phantomdeck-hooks.json`](packages/streamdeck-plugin/hooks/phantomdeck-hooks.json), in the v1 JSON format. The installer copies them to `~/.kiro/hooks/phantomdeck-hooks.json` and writes the HTTP port from your config into the copy.

```sh
npm run install-hooks -w @phantomdeck/streamdeck-plugin -- --dry-run
npm run install-hooks -w @phantomdeck/streamdeck-plugin
npm run install-hooks -w @phantomdeck/streamdeck-plugin -- --uninstall
```

- `--dry-run` prints what would change and writes nothing.
- Running the install again is safe. When the file is already up to date, the installer reports `unchanged`.
- `--uninstall` removes only `~/.kiro/hooks/phantomdeck-hooks.json`.
- The installer touches only that one file. If that file exists and contains hooks not named `phantomdeck-*`, the installer refuses to change it and exits with status 1.
- The global hook runs in every Kiro workspace, not only this repository.
- The copy in this repository keeps the `__PORT__` placeholder, so its requests cannot reach PhantomDeck. Use the installer instead of copying the file by hand.
- The hook commands call `127.0.0.1` only. They exit with status 0 even when PhantomDeck is not running, so Kiro is never blocked.
- PhantomDeck uses the v1 `.json` hook format. The `.kiro.hook` format did not fire on Kiro 1.4.86.

### 5. Configuration

PhantomDeck reads `~/.config/phantomdeck/config.json` when the plugin starts. A missing file means defaults. Restart the plugin after you edit the file. Each invalid field falls back to its default by itself, and the plugin log names that field.

```json
{
  "httpPort": 9958,
  "receiverPort": 9959,
  "dictationShortcut": "ctrl+opt+d",
  "chatFocus": "cmdL"
}
```

| Field | Default | Meaning |
| --- | --- | --- |
| `httpPort` | 9958 | Port of the local hook server. The installer uses it for the hook commands. |
| `receiverPort` | 9959 | Port of the Phone Rec receiver. |
| `dictationShortcut` | `ctrl+opt+d` | Shortcut that the Voice key sends. PhantomDeck creates this field automatically if it is missing or invalid. See [Dictation shortcut](#dictation-shortcut-voice-key). |
| `chatFocus` | `cmdL` | How PhantomDeck focuses Kiro's chat input. See [Chat focus](#chat-focus). |

`wsPort` is reserved and not used yet. PhantomDeck writes `receiverToken` itself on first Phone Rec use. Do not share that token. The file is written with mode 0600.

### Dictation shortcut (Voice key)

PhantomDeck uses **Control+Option+D** for Voice by default. On first start, PhantomDeck writes `dictationShortcut: "ctrl+opt+d"` to its own `~/.config/phantomdeck/config.json` automatically. It preserves an existing valid shortcut and does not change macOS settings.

1. In macOS, open **System Settings > Keyboard > Dictation** and set Dictation to **Control+Option+D** once.
2. Make sure a microphone is connected and available to macOS.
3. Click into Kiro's chat input, then press Voice. PhantomDeck checks for a microphone and sends Control+Option+D to the frontmost app.

If you choose a different valid shortcut, set the same value in macOS Dictation and in `dictationShortcut`. The config format is at least one modifier (`ctrl`, `opt`, `shift` or `cmd`), then `+`, then one key. The key is a letter, a digit, or one of `up`, `down`, `left`, `right`, `return`, `escape`, `tab`, `space`, `delete` or `f1` to `f12`.

### macOS permissions

macOS asks for most permissions the first time a key needs them. You can also set them in System Settings, under Privacy & Security.

- **Accessibility:** PhantomDeck sends keystrokes, such as Cmd+L, paste and the Voice shortcut.
- **Automation:** PhantomDeck runs scripts that control System Events and Kiro, and for the Kiro CLI drawer also iTerm2 and Terminal.app (see [Permissions for the CLI keys](#permissions-for-the-cli-keys)).
- **Screen Recording:** Screenshot and Screen Rec capture the screen.
- **Notifications:** PhantomDeck shows setup and error messages.

If a key shows a permission message, check that the permission is on. The app that macOS lists can differ by setup. This has not been checked on every macOS version.

### ffmpeg (Phone Rec videos)

Phone Rec reads frames from a video with `ffmpeg` and `ffprobe`. Both come from one Homebrew package:

```sh
brew install ffmpeg
```

Restart the Stream Deck app after you install it, so the plugin can find the tools.

### iPhone Shortcut for Phone Rec

> Not yet verified on hardware. The Phone Rec check with an iPhone (task 20.3) is still pending. Check each step on your own iPhone.

1. On the deck, hold the Phone Rec key for 750 ms. PhantomDeck shows a QR code with the Upload URL. The URL contains a secret token, so do not share the code or the URL. The URL uses your Mac's `.local` name when one is available, and a LAN address otherwise.
2. On the iPhone, scan the QR code and copy the Upload URL into a Shortcut.
3. In the Shortcuts app, create a Shortcut named exactly `PhantomDeck Record`. Phone Rec asks for this name.
4. Add a Record Video step. Then add a web request step that sends the recording to the Upload URL with POST, as a file upload.
5. On the Mac, press Phone Rec. Run the Shortcut on the iPhone and record a short clip. PhantomDeck then pastes the frames into Kiro.

The receiver listens only while Phone Rec waits for an upload. It stops after the first valid upload or after 60 seconds. It is the only PhantomDeck listener that accepts connections from the network, because the iPhone must reach it over the LAN. The iPhone and the Mac must be on the same network.

Security note: the receiver accepts uploads from the local network over plain HTTP, protected only by the token in the QR code the deck generates. Use Phone Rec only on a trusted network, such as your home or office Wi-Fi, and not on shared public Wi-Fi in a cafe, hotel or airport.

### Chat focus

Some keys paste into or send to Kiro's chat. Every value of `chatFocus` first activates Kiro. Then it does one of the following.

| Value | What PhantomDeck presses after activating Kiro | Notes |
| --- | --- | --- |
| `cmdL` (default) | Cmd+L | Verified on Kiro 1.4.86 (spike S5, see [docs/spikes/S5-chat-focus.md](docs/spikes/S5-chat-focus.md)): it focused the chat input of the current session and added no file to the chat. On Kiro 1.4.178 the owner checked it from a focused file tab before Next Tab: it focused the chat and added no file chip. On 1.4.178, Cmd+L attaches the editor selection when there is one. Pressing Cmd+L while the input already has focus is untested. |
| `assumeFocused` | Nothing | The chat input must already have focus. Click into it yourself before you use a key that pastes or sends. |
| `cmdShiftL` | Cmd+Shift+L | Opens a new Kiro chat session on every press, so the current chat is not focused. |

The Sessions keys use this setting too. Kiro applies its session shortcuts only while the chat has focus.

**Kiro Ops keys** attach the file of Kiro's active editor. They read its path from the Kiro window (macOS `AXDocument`, needs the Accessibility permission), focus the chat with the configured `chatFocus`, and paste `#[[file:<path>]]` followed by the prompt, then press Return. They press no editor keys and select nothing. With no saved file open, an Ops key sends nothing and shows a notification. If text is selected in the editor, Cmd+L may attach that selection as well.

## Sessions drawer

The Sessions key at row 0, column 4 of the home page opens the Sessions drawer. The drawer holds shortcut keys for Kiro IDE chat sessions. It does not list sessions.

| Row \ Column | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| 0 | BACK | New Session | Previous Tab | Next Tab | Close Session |
| 1 | Find in Chat | | | | |

Each key activates Kiro, focuses the chat with the [Chat focus](#chat-focus) step (Cmd+L by default), then presses one Kiro shortcut once.

| Key | Shortcut | What it did in the owner's check |
| --- | --- | --- |
| New Session | Cmd+T | Opened a new session with no file chip, so the active editor file is not attached. |
| Previous Tab | Cmd+Opt+Left | Switched to the previous session tab. |
| Next Tab | Cmd+Opt+Right | Switched to the next session tab. |
| Close Session | Cmd+W | Closed the session tab. One press closes it. There is no second-press confirmation. |
| Find in Chat | Cmd+F | Opened search in the chat. |

- The owner checked each shortcut by hand on Kiro 1.4.178 with the chat input focused, and then all five keys on the deck (2026-11-13). The results are in [docs/kiro-shortcut-verification.md](docs/kiro-shortcut-verification.md). Kiro 1.4.215 was not checked.
- Without chat focus, Kiro sends these shortcuts to the editor. For example, Cmd+W may close an editor tab or a window. The focus step prevents that. Only Next Tab was rechecked from a focused file tab.
- The Sessions key stays live on the working screen. BACK then returns to the working screen.
- The Sessions key pulses while any Kiro IDE session waits for a tool approval, on the home page and on the working screen. The deck never approves or denies. The pulse reads unresolved approval records from the session logs (IDE sub-agent approvals included), so a session that waited longer than 30 minutes with no log activity, or whose approval was written before the plugin saw the log, does not pulse. It is not verified on the deck yet.
- While a session waits, a press on the Sessions key jumps to that session's tab instead of opening the drawer. The deck reads the tab list and the focused tab from Kiro's workspace state, focuses the chat, then presses Next Tab or Previous Tab (the shorter way, Next Tab on a tie) one tab at a time and checks after each press that the focus moved to the expected tab. It sends no other key and never approves anything. On success the deck stays where it is. If the session has no tab (for example a sub-agent session), the tab cannot be found, the focus does not move as expected or Kiro loses the front, the deck opens the Sessions drawer and shows the alert on the key. The tab order was checked once on Kiro 1.4.236 (see `docs/spikes/phase2-session-tab-signal.md`); Previous Tab wrap, editor-located sessions, several Kiro windows and reordered tabs were not tested.
- After the deck's New Session key, the [Stats drawer](#stats-drawer) shows `--` until the new session's first prompt.

## Stats drawer

The Stats key at row 2, column 1 of the home page opens the Stats drawer. It shows four values for one Kiro IDE session. There is no remaining-credits key, because no source for a credit balance was found.

| Row \ Column | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| 0 | BACK | Context | Media | Credits | Model |

| Key | Source in the session folder | Shown as |
| --- | --- | --- |
| Context | `messages.jsonl`, `session_metadata` records with `key` `contextUsage` (`value.usagePercentage`) | A percentage with a bar. The colour changes at the ghost mood thresholds. |
| Media | `messages.jsonl`, the `images` of user records | A count with a bar. File-reference attachments, such as Screenshot, add no item and are not counted (spike S6). |
| Credits | `messages.jsonl`, the sum of `promptTurnSummaries[].usage` in `usage_summary` records, counting only items with `unit` `credit` | Two decimals below 10 (`0.42`), a whole number from 10 up (`51`), and `--` before the first finished turn. |
| Model | `session.json`, `contextSnapshotModelDisplay.display`, else the top-level `modelId` | The model name, for example `Claude Opus 5.5`. A long name scrolls. `--` when both are missing. |

A value that cannot be read shows `--`. The keys draw the values as text on the bone frame at runtime. The sources were checked on Kiro 1.4.178 ([docs/spikes/phase2-stats-sources.md](docs/spikes/phase2-stats-sources.md)).

**Which session Stats shows:**

1. The session that is working, from the hook events.
2. The session tab that has focus in Kiro. PhantomDeck reads `sessionPanels.focused` from the `kiro.kiroAgent` entry in the workspace `state.vscdb`, read-only and only while the Stats drawer is open. Stats follows a tab switch within 1 to 2 seconds (owner check on Kiro 1.4.178, [docs/spikes/phase2-session-tab-signal.md](docs/spikes/phase2-session-tab-signal.md)). A new tab shows `--` until its first prompt, because Kiro writes the session folder only then.
3. When that value cannot be read: the session of the last hook event, then the newest session on disk.

- The focused-tab value is undocumented Kiro state. A Kiro update can change or remove it. Stats then falls back to step 3. Recheck it after each Kiro update ([docs/release-checklist.md](docs/release-checklist.md)).
- Stats with more than one Kiro window open was not tested.
- Stats reads the values again every 3 seconds while the drawer is open. Pressing a Stats key reads them at once.
- Kiro CLI sessions never drive Stats (see [Kiro CLI drawer](#kiro-cli-drawer)).
- How `modelId` looks when Auto is selected in Kiro's model menu was not checked.

## Kiro CLI drawer

The Kiro CLI key at row 0, column 0 of the home page opens the Kiro CLI drawer. The drawer works with the `kiro-cli` sessions you run yourself in iTerm2 or Terminal.app (Model A). It reads the session leases in `~/.kiro/session-leases/` and the session logs in `~/.kiro/sessions/`, and finds each session's tab by its tty. PhantomDeck starts no hidden Kiro session and does not use ACP. You answer approvals and type prompts in your own terminal.

Each feature below passed a check on the Stream Deck MK.2 with kiro-cli 3.3.0 or 3.4.0 and iTerm2 3.7.7. The results, with the items that were not covered, are in [docs/spikes/cli-acceptance.md](docs/spikes/cli-acceptance.md). Terminal.app was checked for focusing tabs only ([check C5](docs/spikes/phase2-cli-checks.md#c5-focus-by-tty-and-first-run-permissions)).

### Layout

| Row \ Column | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| 0 | BACK | New Session | session 1 | session 2 | session 3 |
| 1 | Voice | Model | session 4 | session 5 | session 6 |
| 2 | Compact | Tangent | session 7 | session 8 | session 9 |

- **New Session** asks for a folder and opens a new terminal window that runs `kiro-cli` in it. Cancel does nothing. The next press starts at the last folder.
- **BACK** returns home.
- Unused session slots are dark and ignore presses.

### Session cards

- **Live cards** show one card per running `kiro-cli` session, with the session name, newest first. A card shows `WORKING` with a sliding strip during a turn, and blinks `APPROVE?` while Kiro waits for a tool approval. IDE sessions get no card.
- **Past cards** fill the free slots after the live cards with the most recently closed CLI sessions, newest first. They are dimmed and carry a time badge.
- **Press a live card** to bring its iTerm2 pane or Terminal.app tab to the front. **Press a past card** to open a new terminal window that resumes that session with `kiro-cli chat --resume-id`. The drawer stays open in both cases.
- A `/tangent` gets no card of its own. Its turns and approvals show on the parent card.

### Hold to stop

Hold a `WORKING` or `APPROVE?` card for about 1 second to stop that turn. The deck sends one Ctrl+C to the session's tab and the card flashes `STOPPED`. A short press only focuses the tab.

- The deck sends Ctrl+C only after it has read the session log again and found a turn still running. A hold on an idle card only focuses the tab.
- The deck never sends a second Ctrl+C to the same tab within 3 seconds. One Ctrl+C at an idle `kiro-cli` prompt only prints a warning, and a second one exits `kiro-cli`.
- What one Ctrl+C does at a tool approval prompt was not recorded in detail (open question 23 of the CLI spec).
- There is no CLI cancel key, no `session/cancel`, and no approve or deny key. The Stop key on the working screen does not act on CLI work.

### Command keys

- **Voice** cycles through three presses. Press 1 types `/voice` and Enter and shows `REC`. Press 2 sends Enter, which stops recording and leaves your dictated text unsent, and shows `SEND`. Press 3 sends Enter, which submits your own dictated text. PhantomDeck never types prompt text. If macOS reports no microphone, press 1 types nothing and shows a notification instead (not checked on the deck, because the test Mac has a built-in microphone).
- **Compact** types `/compact` and Enter. Kiro compacts at once with no confirmation.
- **Tangent** types `/tangent` and Enter. The key shows `↯ TANGENT` while the tangent is on, and shows the tangent's working strip and approval blink. The flag follows the deck's own presses. If you type `/tangent` by hand, the key catches up when the next turn starts. Entering or leaving a tangent by hand without sending a prompt leaves no trace on disk, so the key can be wrong until then.
- **Model** opens the Model drawer. It lists the models from `kiro-cli chat --list-models -f json`, outlines the current model, and pages with Up and Down. Models you hid with `/model edit` are left out; the current model always shows. A model card types `/model <id>` and Enter, and the Model drawer stays open with the outline on the new model. BACK returns to the Kiro CLI drawer.
- While Voice shows `SEND`, Compact and Tangent type nothing and ask you to send or clear the dictated text first.

Command keys type into the session whose tab is in front. If no `kiro-cli` tab is in front, they bring the most recently active session's tab to the front first.

### What the deck types

PhantomDeck types only these fixed inputs into a terminal tab: `/voice`, `/model <id>` (an id from the model list), `/compact`, `/tangent`, Enter, and Ctrl+C for hold to stop. It never types free text and never sends a prompt of its own. Right before each keystroke it checks that iTerm2 or Terminal.app is the frontmost app and that the front tab's tty belongs to a live `kiro-cli` session. If the check fails, or two `kiro-cli` processes share that tty, it types nothing and shows a notification. The command details are in [docs/spikes/phase2-cli-terminal-commands.md](docs/spikes/phase2-cli-terminal-commands.md).

### Approval alert

The Kiro CLI key at row 0, column 0 stays on the IDE working screen in place of its scene tile, so you can open the Kiro CLI drawer and work with your CLI sessions while the IDE works. When the IDE turn ends, the deck returns home and closes the drawer. While a CLI session waits for a tool approval, the key pulses, on the home page and on the working screen. Pressing it opens the drawer, and BACK returns to where you were. The deck never approves or denies. You answer in the terminal.

The alert needs the approval record that `kiro-cli` writes to its session log when it asks. In the "approve for me" mode most commands run without asking, so no record is written and no alert fires. The alert fires only when Kiro actually asks.

CLI work never drives the IDE working screen, the ghost or Stats. The approval pulse is the only CLI effect outside the drawer.

### Permissions for the CLI keys

- **Automation** for iTerm2, Terminal.app and System Events: PhantomDeck finds and focuses tabs and reads the front tab's tty.
- **Accessibility** for System Events keystrokes: PhantomDeck types the fixed commands, Enter and Ctrl+C.

The first-run permission prompts were not observed on a fresh permission state. If a CLI key shows a permission message, turn the permission on in System Settings, under Privacy & Security.

### CLI settings

PhantomDeck reads `~/.config/phantomdeck/cli.json`. Every field is optional. `preferredTerminal` (`iterm2`, the default, or `terminal`) sets the app for New Session and for resumed past sessions. PhantomDeck stores `lastFolder` itself.

## Kiro Crew drawer

The Kiro Crew key at row 2, column 0 of the home page opens the Kiro Crew drawer. It shows your active Kiro Crew sessions. PhantomDeck reads them from the local Kiro Crew Gateway (`http://localhost:5476`, Kiro Crew 0.12.0 or newer). It signs in with a short-lived ticket from `kirocrew token` and keeps the ticket and cookies in memory only.

| Row \ Column | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| 0 | BACK | New Session | session 1 | session 2 | session 3 |
| 1 | session 4 | session 5 | session 6 | session 7 | session 8 |
| 2 | session 9 | session 10 | session 11 | session 12 | session 13 |

What the drawer does:

- It shows up to 13 session cards: sessions waiting for an approval first, then running sessions, then only the 6 most recently active of the other sessions (pinned ones first among those). A card shows `APPROVE?` and blinks while the session waits for an approval or for your input, and `WORKING` while it runs.
- The Kiro Crew key pulses while a session waits for an approval, on the home page and on the working screen. On the working screen the key always replaces its scene tile, dimmed while offline, so you can open the drawer while the IDE works. Pressing it opens the drawer, and BACK returns to the working screen. When the IDE turn ends, the deck returns home and closes the drawer.
- Press a card to open that session in the Kiro Crew app (`kirocrew open`). The drawer stays open.
- The New Session key creates or reuses an empty Crew session and opens it in the Kiro Crew app. It reuses a session that still has the title `New Session...`, no messages and no running work. Otherwise it creates one named `phantomdeck-<date>-<time>`. A second press within 3 seconds is ignored, and the key is dimmed and does nothing while offline. The deck sends no message to the new session.
- Hold a `WORKING` or `APPROVE?` card for about 1 second to end that turn. The deck sends one stop request to the Gateway and the card flashes `STOPPED`. It sends at most one request per session every 3 seconds. A hold on an idle card acts as a press.
- PhantomDeck checks the Gateway every 2.5 seconds while the plugin runs, also while the drawer is closed.

What the drawer does not do:

- It never sends messages, approves, rejects or steers. You answer approvals in the Kiro Crew app.
- Bot threads are hidden. Crew Bots get no card.
- The Kiro Crew app's own sidebar also uses unread and open state that the deck cannot read, so the two lists can differ. The approval blink still reads every session that is not a Bot, even ones the drawer does not show.
- When the Gateway is unreachable or older than 0.12.0, the key shows dimmed with no label and the drawer shows `offline`, and card presses and holds do nothing. PhantomDeck tries again every 15 seconds. Pressing the dimmed Kiro Crew key opens the Kiro Crew app instead of the drawer (at most once every 5 seconds), and the deck then checks every 2 seconds for 30 seconds so the key returns to normal quickly.
- PhantomDeck looks for `kirocrew` (on PATH, in `~/.local/bin` or in Homebrew) once, when the plugin starts. If you install Kiro Crew later, restart the plugin.
- Whether a press opens the right session in the Kiro Crew app has not been checked on the deck yet.

## Known limits

- PhantomDeck runs on macOS only.
- The Sessions shortcuts and the Stats sources were checked on Kiro 1.4.178, not on the installed 1.4.215.
- Stats follows the focused Kiro tab through undocumented Kiro state. See [Stats drawer](#stats-drawer).
- The Kiro CLI drawer supports iTerm2 and Terminal.app only. A `kiro-cli` in another terminal, such as the Kiro IDE terminal, gets a card, but a press reports that the tab was not found and the command keys type nothing. This follows from the design and was not checked on the deck.
- The iPhone Shortcut for Phone Rec is not yet verified on hardware.
- The QR long-press time is 750 ms in the code. The Phone Rec notification says "1 second". This mismatch is still open.
- Stop does not cancel Kiro IDE work. See [Stop](#stop).
- Screenshot keys attach images as file references. Kiro does not add these to the session's `images`, so they do not count toward Media in Stats or the ghost mood.
- Kiro Crew turns do not open the working screen, the ghost or Stats. Kiro IDE sub-agent and spec sessions still can. This Crew filter has not been seen on the deck yet.

## Development tools

`tools/deck-capture-mcp/` is an optional MCP server that lets Kiro see the Stream Deck app while it builds PhantomDeck. It is development-only, is not part of the plugin bundle and is not a product feature.

It has one tool, `capture_deck`. The tool brings the "Elgato Stream Deck" app to the front and captures only that app's main window, never the full screen. Captures are saved under `/tmp/phantomdeck-shots/` with a name the server chooses.

A capture shows one frame of the app window. It does not show the physical deck.

Requirements: macOS, Node.js 22.18 or newer, and Screen & System Audio Recording permission for Kiro (System Settings > Privacy & Security).

```sh
cd tools/deck-capture-mcp
npm install
npm start
```

Kiro starts the server by itself from `.kiro/settings/mcp.json`, so `npm start` is only needed to run it by hand.

## Prior work

PhantomDeck is a new project, built during the Kiroween 2026 Submission Period for the Elgato Stream Deck. Its author's earlier Kiro plugins served as references; code adapted from them was restructured and rewritten here.

## License

Apache License 2.0, see [LICENSE](LICENSE). Third-party attribution is listed in [NOTICE](NOTICE).
