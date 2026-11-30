# PhantomDeck setup and configuration

This page holds the install, build and configuration details. The [README](../README.md) describes what each key does.

## Requirements

- macOS 13 or newer. PhantomDeck runs on macOS only. Windows is not supported.
- Elgato Stream Deck app and a classic 15-key Stream Deck MK.2. No other device is supported.
- Kiro IDE. The Cmd+L focus step was checked on Kiro 1.4.86 and 1.4.178, and the Sessions shortcuts on 1.4.178 (see [Chat focus](#chat-focus) and [Sessions drawer](../README.md#sessions-drawer)). The installed version on 2026-11-20 is 1.4.236, where only Next Tab and the tab order were checked.
- Node.js to build the plugin. The manifest declares Node.js 24 for the plugin runtime. The Node.js version for building is still open in the spec.
- ffmpeg, only if you use Phone Rec for videos.

## Install

1. Download `com.phantomdeck.deck.streamDeckPlugin` from the [Releases page](https://github.com/memetcircus/PhantomDeck/releases).
2. Double-click the file. The Stream Deck app installs the plugin.
3. Accept the bundled PhantomDeck profile if the app asks. PhantomDeck switches to it when Kiro IDE starts.
4. Install the Kiro hooks. This step needs a clone of this repository (see [Install the hooks](#4-install-the-hooks)).

## Uninstall

Remove the plugin in the Stream Deck app, delete the PhantomDeck profile by hand (it stays after the plugin is removed), delete `~/.kiro/hooks/phantomdeck-hooks.json`, and remove the two PhantomDeck lines from Kiro's `keybindings.json` (see [Session jump keys](#session-jump-keys)).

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

To go back to a dev build after a release install, remove the installed plugin in the Stream Deck app first, then link the built folder with the [Stream Deck CLI](https://docs.elgato.com/streamdeck/cli/):

```sh
streamdeck link packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin
```

### 3. Package a release file (optional)

To create the same installable file that the Releases page offers, install the [Stream Deck CLI](https://docs.elgato.com/streamdeck/cli/) (`npm install -g @elgato/cli`) and run this in the repository root. The build step runs first. The file is written to `dist/`, which is not committed.

```sh
npm run build:keys -w @phantomdeck/streamdeck-plugin
npm run pack -w @phantomdeck/streamdeck-plugin
```

### 4. Install the hooks

Kiro reports the start and end of each turn through hooks. PhantomDeck ships its hook definitions in [`packages/streamdeck-plugin/hooks/phantomdeck-hooks.json`](../packages/streamdeck-plugin/hooks/phantomdeck-hooks.json), in the v1 JSON format. The plugin installs them for you: each time it starts, it writes `~/.kiro/hooks/phantomdeck-hooks.json` with the HTTP port from your config, rewrites it when the port or the template changed, and leaves it alone when it is current. If a file with that name exists and has hooks not named `phantomdeck-*`, the plugin keeps it and logs a warning. The plugin never touches other files in `~/.kiro/hooks` or any workspace `.kiro/hooks`. To remove the hook, uninstall the plugin and delete `~/.kiro/hooks/phantomdeck-hooks.json`.

For a source install you can run the same step by hand:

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

### Session jump keys

The Sessions approval jump presses Ctrl+Option+Cmd+Right and Ctrl+Option+Cmd+Left. Kiro's own Next Tab and Previous Tab shortcuts work only while the chat has focus, and focusing the chat with Cmd+L attaches any editor selection as a chip. So each time the plugin starts, it adds two entries to `~/Library/Application Support/Kiro/User/keybindings.json` that run `kiroAgent.chat.nextSessionTab` and `kiroAgent.chat.previousSessionTab` with no focus condition. They sit under a `// PhantomDeck: session jump keys` comment.

- It keeps every other entry and comment, writes the file in one step with its own permissions, and follows a symlink.
- It changes nothing when the entries are already there, when the file is not a list it can read, or when either key is bound to something else. In the last two cases the jump stays off and the plugin logs a warning.
- It does nothing if Kiro has no user folder yet. Restart the plugin after the first Kiro start.

To remove them, delete those two entries and the comment from `keybindings.json`.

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

> The owner checked Phone Rec on the deck with an iPhone (task 20.3, [phase1-acceptance](spikes/phase1-acceptance.md), 2026-11-13). Check each step on your own iPhone.

Set up the official [PhantomDeck Record shortcut](https://www.icloud.com/shortcuts/915a40e23a8d4a309ca156d6ba22f858). Its name must be exactly `PhantomDeck Record`.

![PhantomDeck Record shortcut name](media/step_1.png)

![PhantomDeck Record video action](media/step_2.png)

![PhantomDeck Record upload and notification actions](media/step_3.png)

1. On the deck, hold the Phone Rec key for 750 ms. PhantomDeck shows a QR code with the Upload URL. The URL contains a secret token, so do not share the code or the URL. The URL uses your Mac's `.local` name when one is available, and a LAN address otherwise.
2. On the iPhone, scan the QR code and copy the Upload URL.
3. Open the [PhantomDeck Record shortcut](https://www.icloud.com/shortcuts/915a40e23a8d4a309ca156d6ba22f858) in the Shortcuts app and add it. Confirm that its name is exactly `PhantomDeck Record`.
4. If you build the Shortcut manually, add a Record Video step and a web request step that sends the recording to the Upload URL with POST as a file upload.
5. Press Phone Rec on the Mac, run `PhantomDeck Record` on the iPhone, and record a short clip. Stop recording and wait for PhantomDeck to paste the extracted frames into Kiro.

The receiver listens only while Phone Rec waits for an upload. It stops after the first valid upload or after 60 seconds. It is the only PhantomDeck listener that accepts connections from the network, because the iPhone must reach it over the LAN. The iPhone and the Mac must be on the same network.

Security note: the receiver accepts uploads from the local network over plain HTTP, protected only by the token in the QR code the deck generates. Use Phone Rec only on a trusted network, such as your home or office Wi-Fi, and not on shared public Wi-Fi in a cafe, hotel or airport.

### Chat focus

Some keys paste into or send to Kiro's chat. Every value of `chatFocus` first activates Kiro. Then it does one of the following.

| Value | What PhantomDeck presses after activating Kiro | Notes |
| --- | --- | --- |
| `cmdL` (default) | Cmd+L | Verified on Kiro 1.4.86 (spike S5, see [docs/spikes/S5-chat-focus.md](spikes/S5-chat-focus.md)): it focused the chat input of the current session and added no file to the chat. On Kiro 1.4.178 the owner checked it from a focused file tab before Next Tab: it focused the chat and added no file chip. On 1.4.178, Cmd+L attaches the editor selection when there is one. Pressing Cmd+L while the input already has focus works too (checked on the deck, 2026-11-30). |
| `assumeFocused` | Nothing | The chat input must already have focus. Click into it yourself before you use a key that pastes or sends. |
| `cmdShiftL` | Cmd+Shift+L | Opens a new Kiro chat session on every press, so the current chat is not focused. |

The Sessions keys use this setting too. Kiro applies its session shortcuts only while the chat has focus.

**Kiro Ops keys** attach the file of Kiro's active editor. They read its path from the Kiro window (macOS `AXDocument`, needs the Accessibility permission), focus the chat with the configured `chatFocus`, and paste `#[[file:<path>]]` followed by the prompt, then press Return. They press no editor keys and select nothing. With no saved file open, an Ops key sends nothing and shows a notification. If text is selected in the editor, Cmd+L may attach that selection as well.

## Kiro CLI drawer: permissions and settings

### Permissions for the CLI keys

- **Automation** for iTerm2, Terminal.app and System Events: PhantomDeck finds and focuses tabs and reads the front tab's tty.
- **Accessibility** for System Events keystrokes: PhantomDeck types the fixed commands, Enter and Ctrl+C.

The first-run permission prompts were not observed on a fresh permission state. If a CLI key shows a permission message, turn the permission on in System Settings, under Privacy & Security.

### CLI settings

PhantomDeck reads `~/.config/phantomdeck/cli.json`. Every field is optional. `preferredTerminal` (`iterm2`, the default, or `terminal`) sets the app for New Session and for resumed past sessions. PhantomDeck stores `lastFolder` itself.

## Kiro Crew requirements

- Kiro Crew 0.12.0 or newer, running locally. PhantomDeck reads sessions from the local Kiro Crew Gateway (`http://localhost:5476`). It signs in with a short-lived ticket from `kirocrew token` and keeps the ticket and cookies in memory only.
- PhantomDeck looks for the `kirocrew` command (on PATH, in `~/.local/bin` or in Homebrew) once, when the plugin starts. If you install Kiro Crew later, restart the plugin.
- When the Gateway is unreachable or older than 0.12.0, the Kiro Crew key shows dimmed and a press starts the Kiro Crew app instead of opening the drawer. See the [Kiro Crew drawer](../README.md#kiro-crew-drawer).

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
