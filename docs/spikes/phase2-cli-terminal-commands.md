# Phase 2 spike: Kiro CLI terminal commands and drawer decisions

Date: 2026-11-14. Kiro IDE 1.4.178, kiro-cli 3.3.0 (confirmed with `kiro-cli --version`), iTerm2 3.7.7, macOS.

## Motivation

The Kiro CLI drawer needs controls for the user's own terminal `kiro-cli` sessions (Model A): the deck watches and focuses those sessions. No hidden ACP session drives them. This spike tested which slash commands the deck can type and what they do.

## Method

The PhantomDeck-side test sent text through AppleScript:

1. In iTerm2, `select` the session whose `tty` matches the live `kiro-cli` process, found through its process tree.
2. `activate` iTerm2.
3. Check that the System Events frontmost process is "iTerm2".
4. `keystroke "<text>"`, then `key code 36` (Enter).

No Accessibility prompt appeared, because the host app already had the permission. A fresh install may need it.

The owner observed the screen. The agent checked only `session.json` and record counts.

## Results

### /voice

- `/voice` + Enter starts recording.
- Recording does not stop on silence. Escape does not stop it.
- Enter stops recording and leaves the transcribed text in the input line, unsent. A second Enter sends it.
- Earlier in testing, several dictated lines were sent as prompts. The cause is unclear, possibly extra Enter presses.

### /compact

`/compact` + Enter compacts immediately, with no confirmation, and prints a summary.

### /model

- `/model` + Enter opens the interactive model picker.
- `/model <id>` + Enter changes the model with no picker and no on-screen confirmation. Verified by `session.json` `modelId` changing from `auto` to `claude-sonnet-5.5` and back within 3 s.
- `kiro-cli chat --list-models -f json` takes about 1.2 s and costs no credits.
  - Top-level keys: `models`, `default_model`.
  - Item keys: `model_name`, `description`, `model_id`, `context_window_tokens`, `rate_multiplier`, `rate_unit`.
  - 23 models were listed.
  - Untested: whether models hidden through `/model edit` appear.

### /tangent

`/tangent` + Enter enters a side conversation named `tangent-1` directly, with no name prompt. The status line shows `↯ tangent-1`. The hint says `/tangent` goes back and `/tangent ls` lists tangents.

### Side observations

- The CLI status line showed "approve for me" mode. In that mode approvals may not be asked, so the approval alert would not fire.
- The `/compact` summary showed that each CLI prompt carried an empty "Output:" and "Exit Code: 0" block. This is probably injected hook output. Investigate later.

## Owner decisions for the Kiro CLI drawer

### Layout (5x3)

| Row | Col 0 | Col 1 | Col 2 | Col 3 | Col 4 |
| --- | --- | --- | --- | --- | --- |
| 0 | BACK | New Session | session 1 | session 2 | session 3 |
| 1 | Voice | Model | session 4 | session 5 | session 6 |
| 2 | Compact | Tangent | session 7 | session 8 | session 9 |

Nine session slots, no paging.

### Sessions

- Order: waiting for approval, working, live idle, then past sessions newest first.
- Live CLI sessions come from leases (`clientName` `kiro-cli`, live pid). Past CLI sessions come from `session.json` `_meta.kiro.executionTarget` (heuristic). Only CLI sessions are listed, no IDE sessions.
- Cards use the bone frame (`frame.png`):
  - Waiting for approval: the whole card blinks orange-red (two frames, about 0.5 s).
  - Working: static "WORKING" label and a calm purple strip sliding along the bottom.
  - Live idle: "idle".
  - Past: a time badge ("2h", "1w").
- Press a live card: focus its own iTerm2 or Terminal.app window or tab, matched by tty. If two live leases share a tty, focus neither.
- Press a past card: open a new window in the preferred terminal app (setting, default iTerm2, fallback Terminal.app). It runs `kiro-cli chat --resume-id <id>` in the session's folder, with a validated id and a shell-quoted path.
- The drawer closes after a press.

### Keys

- New Session: folder dialog (like musedeck), then a new window running `kiro-cli` in that folder.
- Voice: toggle. Press 1 sends `/voice` + Enter and the key shows REC. Press 2 sends Enter, which stops recording and keeps the text. The user presses Enter to send. A safety timeout returns the key to normal after 2 minutes.
- Model: opens a Model drawer.
  - BACK (0,0), Up (1,0), Down (2,0), 12 model cards per page in columns 1 to 4, from `--list-models`.
  - The current model (from `session.json` `modelId`) is highlighted.
  - A card shows the short name and rate multiplier. Long names scroll.
  - Press sends `/model <id>` + Enter and returns to the Kiro CLI drawer. BACK returns to the Kiro CLI drawer, which needs drawer-in-drawer support.
- Compact: sends `/compact` + Enter.
- Tangent: toggle. Both presses send `/tangent` + Enter. The key shows TANGENT while on.

### Send target and safety

- Target for Voice, Model, Compact and Tangent: the frontmost `kiro-cli` tab, else the most recently used live CLI session. If there is none, show a notification and send nothing.
- Before every send, verify that the frontmost app and tab tty match a live `kiro-cli` lease. Otherwise send nothing.

### Approval alert

- While any CLI session waits for approval, the home Kiro CLI key pulses (soft brightness pulse, 4 to 6 frames) and opens the Kiro CLI drawer.
- On the IDE working screen, the alert key appears only while a CLI approval is pending. Its position is to be decided in the spec.
- CLI work never drives the home working screen, the ghost or Stats (fixed in 29ae31d).

### Rejected

Status key, Last Answer, Next Waiting, and a separate Sessions sub-drawer.

### Rule change

This is a deliberate exception to the steering rule against keystroke automation on the CLI path. The deck types only the fixed slash commands above and Enter. It never types free text and never sends a prompt on its own.

## Open questions for the spec

1. Alert key position on the IDE working screen.
2. Drawer-in-drawer support.
3. Accessibility permission UX.
4. "Approve for me" mode, where approvals may not be asked.
5. Injected hook output in CLI prompts.
6. Models hidden through `/model edit`.
7. Whether ACP is dropped entirely. `tech.md` and `product.md` still say the CLI is driven over ACP with Approve, Deny and Stop.
