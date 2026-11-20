# Design Document

## Overview

This document designs `phantomdeck-cli`: the Kiro CLI drawer that replaces the core stub drawer (core Requirement 27). It implements the approved `requirements.md` of this spec (commit 5f1441e, with the tangent session update of commit d51b267 and the hold-to-stop update of commit e8a3b7e). Requirement numbers of this spec appear as `R<n>`. Core requirement numbers appear as `core R<n>`.

The drawer follows Model A. The deck reads leases, session directories, the process table and terminal tab ttys. It focuses the user's own terminal `kiro-cli` tabs, opens new terminal windows for new and resumed sessions, and types only the Fixed_Commands (`/voice`, `/compact`, `/tangent`, `/model <id>`, Enter) into a tab that passed the Send_Guard. It runs no `kiro-cli acp` and no `kiro-cli serve`, and it has no approve, deny or cancel key. The one deck stop for a CLI turn is the Hold_Gesture on a `working` or `waiting` session card, which sends one Ctrl+C (the Interrupt_Key) through the same Send_Guard (R32, "Hold to stop").

Sources used for this design:

- `requirements.md` of this spec (approved).
- `.kiro/specs/phantomdeck-core/design.md` and `requirements.md`: Router, view, Renderer, `DrawerRegistry`, `SceneScheduler`, `KeyRegistry`, key image resolver, marquee, gauge and bone frame.
- `docs/spikes/phase2-cli-terminal-commands.md` (kiro-cli 3.3.0, iTerm2 3.7.7) and `docs/spikes/phase2-cli-ide-signals.md` (leases, tty rule, approvals, past-session marker, CLI working signal).
- `docs/spec-deviations.md`, in particular the 2026-11-14 row that drops CLI hook events in core.
- `docs/spikes/phase2-cli-checks.md`, check C2 (2026-11-15, kiro-cli 3.3.0, iTerm2 3.7.7): `/tangent` creates a child `sess_*` directory with its own lease, the same lease pid as the parent and `parentSessionId` pointing to the parent. The tangent's turns and approvals go only to the child `messages.jsonl`. Leaving the tangent writes nothing and the child lease stays alive.
- The existing code: `packages/core/src/work/session-origin.ts` (lease reading with a 4096-byte cap), `packages/streamdeck-plugin/src/focus-wiring.ts` (`createNodeLeaseFs`, name pattern `^[A-Za-z0-9_.-]{1,140}$`), `packages/core/src/stats/marquee.ts`, `packages/core/src/images/gauge.ts`, `packages/core/src/router/*`, `packages/core/src/renderer.ts`, `packages/core/src/store.ts`, `packages/core/src/layout/drawer-registry.ts`, `packages/core/src/automation/osa-error.ts` and `packages/streamdeck-plugin/src/executable-resolver.ts`.
- `docs/spikes/cli-acceptance.md`, "CLI step 3", "Follow-ups" (owner decisions of 2026-11-16): hold to stop, the `STOPPED` flash, and the owner check on kiro-cli 3.3.0 that one Ctrl+C at an idle prompt prints "press Ctrl+C or Ctrl+D again to exit" and a second Ctrl+C exits the CLI.
- `packages/streamdeck-plugin/src/slot-action.ts` (2026-11-16): `onKeyDown` calls `store.press` and hands a `KEY` effect to `ContributionHost.press`; `onKeyUp` reaches only the phone-gesture tracker. Contributed keys get no key-up today.
- `kiro-cli chat --help` on kiro-cli 3.3.0 (run on 2026-11-14, read-only) lists `--resume-id <SESSION_ID>`. It does not say which id form it accepts.
- The musedeck reference (`~/Projects/musedeck/musedeck`, Apache License 2.0 by its `LICENSE` header and `package.json`). Only its behavior is reused: a folder chooser with a remembered default location, then a new terminal window. Its code builds `osascript -e` shell strings with interpolated paths and is not copied.

### Terms

The design uses the glossary of `requirements.md`. The tangent update adds three terms:

- **Tangent_Dir**: a Session_Dir whose `session.json` has a string `parentSessionId` and no `_meta.kiro.executionTarget` object. It is never a Live_CLI_Session and never a Past_CLI_Session.
- **Tangent_Child**: a Tangent_Dir whose `parentSessionId` names a Live_CLI_Session P and whose CLI_Lease `pid` is running and equals the Lease `pid` of P.
- **Session_Group**: a Live_CLI_Session with all its Tangent_Childs. Each card stands for one Session_Group.

### Design decisions the owner should know about

These go beyond or sharpen the approved requirements.

1. **New workspace package `packages/cli-drawer`** (`@phantomdeck/cli-drawer`). It depends only on the public `@phantomdeck/core` entry point and Node built-ins. The plugin imports it and calls `installCliDrawer()` once before the `DeckStore` is created. Rationale in "Package layout".
2. **Generic second drawer level in the Router** (R31.6). `RouterState` gains a field `sub` (a sub-page id of the open drawer). The Model_Drawer is the sub-page `model` of the `kiro-cli` drawer. This changes core R5.11 from "parent depth at most one" to "at most two, and the second level exists only inside a contributed drawer". The alternative, a page state hidden inside the contributor, was rejected because BACK at `(0,0)` belongs to the Router and would close the whole drawer.
3. **Core owns contributed-key animation.** A new core `KeyAnimator` plays frame functions on contributed keys and on a contributed drawer's opener key. The Renderer stops it before it draws any new view, in the same step that stops the scene. A contributor never owns a timer that writes to the deck, so a late frame cannot land on a restored screen (R10.8, R31.1, R31.3).
4. **No value is ever spliced into script source.** Every AppleScript or JXA call of the CLI package is a static script constant run as `osascript -l JavaScript -e <constant> <arg...>`, and values arrive through `argv`. R27.3 then holds by construction. The escaping function of R27.3 and R27.4 (`appleScriptLiteral`) still exists as the only sanctioned way to put a value into script source. A source scan test fails if any other code builds script text. Its round trip is checked against a pure reference decoder, because the test suite runs no real AppleScript (R29.1).
5. **New windows get their command through the terminal's own scripting API**, not through System Events keystrokes: Terminal.app `doScript(command)` and iTerm2 `createWindowWithDefaultProfile()` followed by `write text` to that new session. This is the "kiro-cli command run inside a visible Terminal_App window" of R2.2 and the shell exception of R26.4. The Fixed_Command rule of R17 applies to the existing `kiro-cli` tabs that command keys type into. The new-window command is built only from fixed text, the resolved absolute `kiro-cli` path, a validated Session_Id and a shell-quoted folder.
6. **Separate settings file** `~/.config/phantomdeck/cli.json` (mode 0600, atomic write) for `preferredTerminal`, `resumeIdForm`, `pastSessionsFolder` and `lastFolder`. The core config loader stays unchanged and names no CLI setting.
7. **Resume id form is a setting** (`resumeIdForm`: `session-id` sends `sess_<uuid>`, `uuid` sends the bare uuid). The default is `session-id`, because lease names, directory names and the ACP `session/list` ids all use the directory name. Check task C3 decides the final default (Open Question 13).
8. **Two extra core changes outside the R31 list**, both generic and both recorded as deviations: the executable resolver gains `resolveTool(name, { extraDirs })` for any validated tool name (R27.9 needs `kiro-cli` in `~/.local/bin`), and the Renderer is built from the frozen registry layout instead of the static `LAYOUT` (today a contributed page would be routed but not drawn).
9. **Hold gesture in the core host (X10, R31.10).** A contribution may declare a hold threshold per key. For such a key the `ContributionHost` does not call `onPress` at key-down. It starts a core timer, calls `onHold` at most once if the key stays down for the threshold, and calls `onRelease` once at the key-up with `held` telling whether `onHold` ran. It calls neither once the view of the key-down ended. The Router is unchanged: key-down still produces the same `KEY` effect, so Property 23 is not affected. The timer lives in the core, so a contributor still owns no timer that writes to the deck, and the feedback of `onHold` reaches the held key through the same `applyFlowFeedback` path as a press.
10. **All nine Session_Slot keys use the hold gesture**, whatever their Card_State. This answers the "idle or past card" choice: every card acts on key-up for a Short_Press, and a hold on an `idle`, `past` or empty slot is handled as a Short_Press at key-up (R32.12). The rule is the same for every card, so a card that changes state while it is held never switches between key-down and key-up behavior. The cost is that a card press now acts on key-up instead of key-down (Open Question 24). Every other contributed key keeps key-down `onPress`.
11. **The Interrupt_Key is a separate keystroke method**, `KeystrokePort.sendInterrupt(expect)`, with its own static script constant `SEND_INTERRUPT`. It is not a `FixedCommand`, because every Fixed_Command ends with exactly one Enter (R17.3) and Ctrl+C must not. Keeping two methods keeps both rules checkable by a source scan.

### Resolved values (deferred to design by the requirements)

| Value | Choice | Reason |
|---|---|---|
| Package name and location | `@phantomdeck/cli-drawer` in `packages/cli-drawer` | See "Package layout". |
| Lease size cap | 4096 bytes | Same as core `LEASE_MAX_BYTES`. A lease is a JSON object of 8 short fields. |
| `session.json` size cap | 64 KiB | All 583 `session.json` files on the owner's disk are below 16 KiB (`find -size`, 2026-11-14). |
| `messages.jsonl` line cap | 1 MiB | A line longer than this is dropped and the reader resyncs at the next newline. Approval and turn records are small. |
| `messages.jsonl` read chunk | 256 KiB per read, with a yield to the event loop between chunks | A first read of a large log must not block (R5.6, R6.6). |
| Watch poll interval (always on) | 2000 ms | Leases, liveness, the `session.json` of each CLI_Lease Session_Dir (cached, to find Tangent_Dirs) and the `messages.jsonl` of every Session_Group member (R6.9, R7.16). The pulse then starts within 4 s of an approval record (R23.4). The IDE live test saw 4 to 5 s with a 1 s logger, so 2 s adds at most one poll. |
| Process-table read | on demand: when a new CLI lease pid appears, and at most every 10 s for a lease whose owner is unresolved | The owner and tty of a live pid do not change, so they are cached per `(sessionId, pid)`. Liveness uses `process.kill(pid, 0)`, which starts no process. |
| Drawer refresh interval | 2000 ms for ordering and live `session.json` reads; 10 s for the past-session scan and the terminal tab list | R9.7 and R26.2. The past list changes only when a session closes, and the tab list is used only to choose which Terminal_App to ask first. A press always reads fresh tab data. |
| Contributed-key animation tick | 100 ms | Blink is 5 ticks per frame (500 ms, R10.4). The marquee moves `MARQUEE_STEP_PX` (5 px) per tick. Identical consecutive frames are not written, so static cards cost no writes. |
| Working strip | 36 x 6 px bar, `#8a4dff` at opacity 0.8, at y = 80, moving 4 px per tick inside the marquee window (x 24 to 120, 24 positions), then wrapping; the part past x 120 is drawn as a second rect from x 24, so no `clip-path` is needed | Calm motion (R10.5). A card's frame list is padded with resting name frames to a multiple of the state period (10 ticks for the blink, 24 for the strip), so `tick mod length` keeps both phases. |
| Card blink colors | frame A fill `#ff5a1f`, frame B fill `#6e1406`, both under the bone frame | Orange-red two-frame blink (R10.4). |
| Approval_Pulse | 8 frames, 165 ms per frame (1320 ms cycle): the opener art breathing from dim to bright: a black overlay on the inner area only (no `<tspan>`, no `clip-path`) at opacity 0.55, 0.42, 0.2, 0.06, 0, 0.06, 0.2, 0.42, plus a white glow of 0.16 at the peak only (frame 4), no orange (2026-11-20) | R23. Runs on the core opener surface at its own interval. Tuned on the deck: 900 ms was too fast and faint, 1800 ms too slow. |
| Model_Id pattern | `^[A-Za-z0-9._:-]{1,64}$` | R17.4. Covers the observed ids (for example `auto`, `claude-sonnet-5.5`) and forbids spaces, quotes and control characters. |
| `--list-models` timeout and output cap | 8000 ms, 1 MiB stdout | Observed 1.2 s. |
| Model_Catalogue cache | 10 minutes, and at most one command run per Model_Drawer open (R20.5) | A model list changes rarely. A failed run is not cached. |
| Folder chooser default location | `lastFolder` from `cli.json` if it is an existing directory, else `~/Projects` if it exists, else the home directory | Same idea as musedeck. The chosen folder is saved as `lastFolder`. |
| Preferred_Terminal store | `cli.json` field `preferredTerminal` | Decision 6. |
| Voice REC reset | 120 000 ms | R18.5. |
| Focus settle delay | 150 ms after a focus call, before the Send_Guard reads the front tab | The spike activated iTerm2 and then checked the frontmost process. Same delay as core's Ops key spacing. |
| Hold_Threshold | 1000 ms from key-down, by a core timer while the key is down, or by `heldMs >= 1000` at a key-up that arrives before the timer fired | Owner value (R32). The key-up check covers a late timer. |
| Stop_Cooldown | 3000 ms per Session_TTY, from the moment `sendInterrupt` is called, whatever its result | Owner value. A second Ctrl+C at an idle prompt exits `kiro-cli`. Starting the cooldown at the call, not at a `sent` result, also covers a call that typed but then failed or timed out. |
| Stopped_Flash | 10 ticks of the 100 ms key tick (1000 ms): white `#ffffff` fill with a red `#c00000` `STOPPED` label for 2 ticks, then red `#c00000` fill with a white label for 2 ticks, repeated, under the bone frame; then the card's normal frames | Owner description: white and red, about 1 s. One label, font 20, bold, inside x 24 to 120. |

## Architecture

```mermaid
flowchart LR
  subgraph Disk["~/.kiro (read only)"]
    L["session-leases/*.lease"]
    S["sessions/*/sess_*/session.json, messages.jsonl"]
  end
  subgraph OS["macOS"]
    PS["/bin/ps"]
    T2["iTerm2"]
    TA["Terminal.app"]
    SE["System Events"]
    KC["kiro-cli chat --list-models -f json"]
  end
  subgraph Cli["packages/cli-drawer"]
    W["CliWatcher (poll loop)"]
    LR["LeaseReader"]
    PR["ProcessResolver"]
    SR["SessionDirReader + PastScanner"]
    TR["LogTracker (per path)"]
    M["pure model: cardState, order, badge, guard, voice, tangent, paging, commands"]
    D["CliDrawer (DrawerContribution)"]
    CR["CardRenderer (SVG)"]
    TP["TerminalPort, KeystrokePort, FolderPort (JXA constants)"]
    MC["ModelCatalogue"]
  end
  subgraph Core["packages/core (no CLI names)"]
    REG["DrawerRegistry.contributeDrawer"]
    RT["Router (sub-page level, alerts)"]
    ST["DeckStore"]
    RN["Renderer + KeyAnimator"]
    HOST["ContributionHost"]
    AP["AutomationPort.notify"]
  end
  subgraph Plugin["packages/streamdeck-plugin"]
    PL["plugin.ts"]
    SA["SlotAction"]
  end

  L --> LR --> W
  PS --> PR --> W
  S --> SR --> W
  S --> TR --> W
  W --> M --> D
  D --> CR
  D --> TP
  TP --> T2
  TP --> TA
  TP --> SE
  D --> MC --> KC
  PL -- "installCliDrawer before store" --> REG
  REG --> RT
  SA -- "press" --> ST --> RT
  ST -- "KEY effect" --> SA --> HOST --> D
  D -- "setAlert, nav.close, nav.openSub" --> HOST --> ST
  RN -- "surfaces: show, hide" --> D
  D -- "notify" --> AP
```

Dependency rules:

- `packages/core` never imports `packages/cli-drawer`. The core `package.json` has no dependency on it, and the R27.3 scan (`scanCliReferences`) still runs over `packages/core/src` (R1.2, R1.3, R31.8).
- `packages/cli-drawer` imports only `@phantomdeck/core` (public entry point) and Node built-ins. It never imports `@elgato/streamdeck`, so its tests run in plain Node.
- `packages/streamdeck-plugin` wires the two together in `plugin.ts`.

### Runtime flow

At start-up `plugin.ts` creates the `DrawerRegistry`, calls `installCliDrawer({ registry, host, automation, logger, ... })`, and only then creates the `DeckStore` (R1.1). `installCliDrawer` contributes the Kiro_CLI_Drawer page and the `model` sub-page and returns a handle that starts the `CliWatcher`.

The watcher polls every 2000 ms. It scans leases, checks pid liveness, reads the cached `session.json` facts of each CLI_Lease Session_Dir, splits the leases into Live_CLI_Sessions and Tangent_Childs, resolves new Live_CLI_Session pids through one `ps` read, and feeds the `messages.jsonl` of every Session_Group member through its per-path `LogTracker`. It derives every Card_State from the Session_Group. When the set of Waiting_Sessions becomes non-empty or empty, it calls `host.setAlert('kiro-cli', on)`. The core then shows or hides the Working_CLI_Key on the Working_Screen. The contributor plays or stops the Approval_Pulse through the opener surface that the core hands it while the opener key is visible.

While the drawer is open, the watcher also reads live `session.json` files, scans past sessions every 10 s, and recomputes the order. The `CliDrawer` turns the ordered list into the nine slots and draws them through the drawer surface. A press on a contributed key reaches the core Router, which returns a `KEY` effect. `SlotAction` hands that effect to the `ContributionHost`, which calls `CliDrawer.onPress(keyId, nav)`. The handler focuses, opens a window, or runs the Send_Guard and types one Fixed_Command. It then asks the core to close the drawer, to open or close the `model` sub-page, or to stay.

## Package layout

### Choice: a new workspace package

| Option | For | Against |
|---|---|---|
| **`packages/cli-drawer` (chosen)** | The boundary is structural: core cannot import it, and the plugin imports only `installCliDrawer`. Its tests need no Stream Deck SDK. The hygiene scan (`scanSources` walks `packages/*/src`) covers it with no change. R1.2 is a package fact, not a convention. | One more workspace entry, `tsconfig` and typecheck step. |
| Module under `packages/streamdeck-plugin/src/cli/` | No new package. | Mixes SDK code and CLI logic. Nothing stops a plugin file from reaching into CLI internals. Tests would load the plugin test setup (SWC decorators). |
| Module under `packages/core/src` | None. | Forbidden by R1.2 and core R27.3. |

### Files

```text
packages/cli-drawer/
  package.json            name @phantomdeck/cli-drawer, type module, main src/index.ts, dependency @phantomdeck/core
  tsconfig.json
  src/
    index.ts              installCliDrawer, public types
    install.ts            builds pages, contributes, wires watcher, drawer, ports
    model/                pure, no I/O
      ids.ts              isSessionId (core isValidSessionId), toResumeId, isModelId
      lease.ts            parseLease
      process-tree.ts     parsePs, owningProcess, resolveTtys, normalizeTty
      log-records.ts      parseLine, applyRecord, reference model helpers
      card-state.ts       cardState, groupCardState
      past.ts             classifySessionJson
      groups.ts           isTangentDir, linkGroups
      order.ts            orderCards, fillSlots
      badge.ts            timeBadge
      guard.ts            guardDecision, chooseSendTarget
      stop.ts             stopDecision, hold threshold and Stop_Cooldown constants
      commands.ts         FixedCommand, buildKeystrokes, buildNewSessionCommand, buildResumeCommand
      voice.ts            voiceStep
      tangent.ts          tangentStep, tangentKeyView
      paging.ts           modelPages, pageOfModel
      catalogue.ts        parseCatalogue, formatCatalogue
      quoting.ts          shellQuote, appleScriptLiteral
      terminal-choice.ts  chooseTerminal
    io/                   file and process I/O behind small ports
      lease-reader.ts     readdir + per-name cache, pid liveness
      process-resolver.ts single-flight ps read, per (id, pid) cache
      session-locator.ts  Session_Dir by id, per-id cache
      log-tracker.ts      per-path incremental reader (approvals, last turn)
      session-json.ts     per-path cached session.json reads
      past-scanner.ts     glob without hash, dirent checks, per-path cache
      settings.ts         cli.json load and atomic save
      exec.ts             execFile wrapper: argv only, timeout, maxBuffer, stdin ignored
    mac/
      scripts.ts          static JXA source constants (no template literals with substitutions)
      terminal-port.ts    listTtys, focusTty, frontTab, openWindow
      keystroke-port.ts   sendFixed (guard re-check and keystroke in one script)
      folder-port.ts      chooseFolder
      errors.ts           maps osascript failures through core classifyOsaError
    drawer/
      layout.ts           Kiro_CLI_Drawer page and model sub-page (KeyDef arrays)
      cli-drawer.ts       DrawerContribution: onPress, onShow, onHide, imageFor, opener hooks
      watcher.ts          CliWatcher poll loop, single-flight, snapshot
      card-renderer.ts    card, model card, toggle, pulse and Stopped_Flash SVG frames
      hold-stop.ts        onHold and onRelease of the slot keys, cooldown map, flash state
      notifications.ts    fixed notification texts
      logging.ts          redacting log helpers
  test/                   vitest + fast-check
```

Root changes: add `packages/cli-drawer` to `workspaces`, add its `tsconfig` to the `typecheck` script, and add `@phantomdeck/cli-drawer` to the plugin dependencies. The vitest `include` pattern `packages/*/test/**/*.test.ts` already covers it. Rollup bundles it into `bin/plugin.js` like core.

## Components and Interfaces

### Core extension points (Requirement 31)

Every change below is a Core_Change. Each names no CLI concept, so `scanCliReferences` stays clean (R31.8). Each change is recorded as one row in `docs/spec-deviations.md` in the task that implements it. The table shows how each one keeps current core behavior when nothing uses it (R31.9).

| Id | Requirement | Change | Behavior when unused |
|---|---|---|---|
| X1 | R31.2 | `KeyKind` gains `custom`. `route` returns `{ type: 'KEY', drawer, sub, keyId }` for an available `custom` key. `SlotAction` hands a `KEY` effect to `ContributionHost.press`. | The core Layout has no `custom` key (validator rule: `custom` only in contributed pages), so no `KEY` effect is ever produced. |
| X2 | R31.1 | `DrawerContribution.onShow(view, surface)` and `onHide()`. A `KeySurface` sets images and plays frame functions on the drawer's `custom` keys through the core `KeyAnimator`. | No contribution, no surface, `KeyAnimator` idle. |
| X3 | R31.3 | `onOpenerShow(surface)` and `onOpenerHide()`. An `OpenerSurface` animates the opener key of the contributed drawer while that key is a visible key cell. | No contribution, opener drawn by `imageFor` as today. |
| X4 | R31.4 | `DrawerNav.close()` dispatches `CLOSE_DRAWER { drawer }`, guarded by the open token. | Event never dispatched. |
| X5 | R31.5 | `ContributionHost.setAlert(drawer, on)` dispatches `ALERT { drawer, on }`. `RouterState.alerts` holds the alerting drawers. `resolveView` shows an alerting drawer's home opener as a live key on the Working_Screen, and `route` accepts a press on it. | `alerts` stays empty, so view and route are unchanged. |
| X6 | R31.6, R31.7 | `RouterState.sub: SubPageId \| null`. `DrawerRegistry.contributeDrawer` accepts `subPages`. `DrawerNav.openSub(id)` and `closeSub()` dispatch `SUB_OPEN` and `SUB_CLOSE`. BACK in a sub-page clears `sub`. Every transition that closes or changes the drawer clears `sub`. | `sub` stays null. With `sub === null` every rule is the old rule. |
| X7 | R31.1 to R31.3 | Renderer order on a view change: stop `KeyAnimator`, call `onHide` and `onOpenerHide`, stop the scene if needed, bump the epoch, draw key cells, start the scene if needed, then call `onShow` and `onOpenerShow`. | With no contribution the order equals today's order. |
| X8 | R27.9 | `ExecutableResolver.resolveTool(name, { extraDirs })` for any name matching `^[A-Za-z0-9._-]{1,64}$`. The existing `resolve(MediaExecutableName)` is unchanged. | Media resolution is unchanged. |
| X9 | R1.1 | `plugin.ts` builds the Renderer from `drawers.freeze()`, not from `LAYOUT`. | Without a contribution the frozen layout equals `LAYOUT`. |
| X10 | R31.10 | `DrawerContribution.holdMsFor(keyId)`, `onHold` and `onRelease`. `ContributionHost.keyDown(effect, pos)` and `keyUp(pos)` replace the direct `press` call from `SlotAction`; for a key with a hold threshold the host defers, starts a timer, calls `onHold` at most once at the threshold and `onRelease` once at key-up. `SlotAction.onKeyUp` forwards every key-up to the host as well as to the phone-gesture tracker. | No contribution declares `holdMsFor`, so `keyDown` calls `onPress` at once, exactly as `press` does today, and `keyUp` does nothing. The Router, the store and the phone gesture are unchanged. |

Core R24.4 says `phantomdeck-cli` registers a `cli` Stop handler. Under R2.5 it registers none. The core `StopHandlers` map is unchanged. This is recorded as a deviation with no code change.

#### Router state and events (X1, X4, X5, X6)

```ts
// packages/core/src/router/types.ts
export type SubPageId = string;                       // validated ^[a-z][a-z0-9-]{0,31}$
export interface RouterState {
  mode: Mode;
  drawer: DrawerId | null;
  sub: SubPageId | null;                              // only with drawer !== null
  alerts: readonly DrawerId[];                        // sorted, unique; drawers asking for a working-screen opener
}
export type RouterEvent =
  | { type: 'PRESS'; pos: Pos }
  | { type: 'WORK_START' } | { type: 'WORK_END' }
  | { type: 'KEYS_LOST' } | { type: 'AUTO_CLOSE'; drawer: DrawerId }
  | { type: 'CLOSE_DRAWER'; drawer: DrawerId }          // X4
  | { type: 'SUB_OPEN'; drawer: DrawerId; sub: SubPageId } // X6
  | { type: 'SUB_CLOSE'; drawer: DrawerId }              // X6
  | { type: 'ALERT'; drawer: DrawerId; on: boolean };    // X5
export type Effect =
  | { type: 'RUN'; action: ActionId }
  | { type: 'KEY'; drawer: DrawerId; sub: SubPageId | null; keyId: string }  // X1
  | null;
```

Rules added to the core transition rules, in evaluation order. Rules 1 to 5 of the core design keep their meaning, with `sub` cleared wherever `drawer` becomes null or changes.

1. `WORK_START` from idle: `{ mode: 'working', drawer: null, sub: null }` (R25.2, R31.7). From working: unchanged.
2. `WORK_END`: `{ mode: 'idle', drawer: null, sub: null }`. `alerts` is kept.
3. `KEYS_LOST`, `AUTO_CLOSE(d)` with `drawer == d`, and `CLOSE_DRAWER(d)` with `drawer == d`: `drawer = null`, `sub = null`, `mode` unchanged. So the parent Screen is home when idle and the Working_Screen when working (R31.4, R25.1).
4. `SUB_OPEN(d, s)`: if `drawer == d` and `s` is a registered sub-page of `d`, then `sub = s`. Otherwise no change.
5. `SUB_CLOSE(d)`: if `drawer == d`, then `sub = null`.
6. `ALERT(d, on)`: add or remove `d` in `alerts`. No other field changes. An open drawer stays open when its alert ends.
7. `PRESS pos`: the current page is `subPages[drawer][sub]` when `sub` is set, else `drawers[drawer]`, else home.
   - BACK with `sub` set: `sub = null`. BACK with only `drawer` set: `drawer = null`, as today (R31.6).
   - Working, no drawer: a press is accepted if the key is `excludeFromAnimation`, or if it is an `opener` whose `opens` is in `alerts` (R23.7, R31.5).
   - An available `custom` key: effect `KEY { drawer, sub, keyId }`, state unchanged.

#### View (X5, X6)

```ts
export function resolveView(state: RouterState, layout: Layout, phase: number): Cell[];
```

- `sub` set: every cell is a key of `layout.subPages[drawer][sub]` with `page: { drawer, sub }`.
- Drawer open, no `sub`: as today.
- Working, no drawer: a home key stays a key cell if it is `excludeFromAnimation` and available, **or** it is an available opener whose `opens` is in `alerts`. Every other cell is a scene cell. So the scheduler never draws over the Working_CLI_Key, and the key returns to the scene on the first tick after the alert ends (R23.5, R23.6, R23.8).
- Idle, no drawer: all home keys.

`Layout` gains `subPages: Partial<Record<DrawerId, Readonly<Record<SubPageId, Page>>>>`, empty in `LAYOUT`.

#### DrawerRegistry (X1, X6)

```ts
export interface DrawerContribution {
  readonly drawer: DrawerId;
  readonly page: Page;
  readonly subPages?: Readonly<Record<SubPageId, Page>>;
  onPress(keyId: string, nav: DrawerNav): Promise<FlowResult> | FlowResult;
  onShow?(view: { sub: SubPageId | null }, surface: KeySurface): void;
  onHide?(): void;
  /** Current static image of a custom key, read whenever the core draws the key (appear, view change). */
  imageFor?(keyId: string): string | undefined;
  onOpenerShow?(surface: OpenerSurface): void;
  onOpenerHide?(): void;
}
class DrawerRegistry {
  contribute(id: DrawerId, page: Page): void;               // unchanged
  contributeDrawer(c: DrawerContribution): void;            // validates page and every sub-page
  contribution(id: DrawerId): DrawerContribution | undefined;
}
```

Validation of a contribution: every page has 15 entries and BACK at index 0. Key ids are unique across the whole layout, sub-pages included. A `custom` key appears only in a contributed page or sub-page. A sub-page id matches `^[a-z][a-z0-9-]{0,31}$`. The core design rule "exactly two `excludeFromAnimation` keys" is unchanged, because the alert key is not flagged; it is shown by state (R1.5).

#### ContributionHost, DrawerNav and surfaces (X1 to X5)

```ts
// packages/core/src/contrib/host.ts
export interface DrawerNav {
  close(): void;                    // X4: close the drawer, show the parent Screen
  openSub(sub: SubPageId): void;    // X6
  closeSub(): void;                 // X6
}
export interface KeySurface {
  isLive(): boolean;                                          // false once this view ended
  setImage(keyId: string, image: string): void;               // dropped when not live or key not on the shown page
  play(keyId: string, anim: { intervalMs: number; frame(tick: number): string }): void;
  stop(keyId?: string): void;                                 // stop one or all; the key keeps its last image
}
export interface OpenerSurface {
  isLive(): boolean;
  play(anim: { intervalMs: number; frame(tick: number): string }): void;
  stop(): void;                                               // stop and redraw the opener's normal image
}
export class ContributionHost {
  press(effect: Extract<Effect, { type: 'KEY' }>): Promise<FlowResult>;
  setAlert(drawer: DrawerId, on: boolean): void;              // X5
}
```

- `press` builds a `DrawerNav` bound to the open token of the current view. A `nav` call from an older view (for example after an async focus that outlived a `WORK_START`) is ignored, so a late close cannot close a drawer opened later.
- Surfaces are bound to the render epoch at `onShow` time. `setImage` checks the epoch immediately before each `DeckPort.setImage`, like the scheduler (core R14.9).
- `KeyAnimator` (`packages/core/src/contrib/key-animator.ts`) runs one interval per distinct `intervalMs` and one tick counter per key. It writes a frame only if the string differs from the last one written to that key, and it skips a tick while the previous writes of that interval are pending. `stopAll()` clears every interval at once.
- Hold gesture (X10): see the next section.
- Order on a view change (X7): `keyAnimator.stopAll()`, then `onHide` and `onOpenerHide` for the views that end, then the existing scene-stop and epoch bump, then the key cells are drawn (a `custom` key through `imageFor`, then art, then placeholder), then the scene starts if needed, then `onShow` and `onOpenerShow` for the new views. A key that appears later draws `imageFor(keyId)` (core R4.7).

#### Hold gesture (X10, R31.10)

```ts
// packages/core/src/layout/drawer-registry.ts, added to DrawerContribution
/** Hold threshold for a custom key, read at key-down. Undefined keeps key-down onPress. */
holdMsFor?(keyId: string): number | undefined;
/** The key stayed down for the threshold. Called at most once per key-down. */
onHold?(keyId: string, nav: DrawerNav): Promise<FlowResult> | FlowResult;
/** Key-up of a deferred key. `held` is true when onHold already ran for this key-down. */
onRelease?(keyId: string, nav: DrawerNav, info: { heldMs: number; held: boolean }): Promise<FlowResult> | FlowResult;

// packages/core/src/contrib/host.ts
export interface ContributionHostOptions {
  registry: DrawerRegistry;
  store: ContributionHostStore;
  logger?: Logger;
  timer?: PollTimer;            // injected; default the core timer
  now?: () => number;           // injected clock
}
export class ContributionHost {
  press(effect: KeyEffect): Promise<FlowResult>;                     // unchanged, used by keyDown
  keyDown(effect: KeyEffect, pos: Pos, feedback: (r: FlowResult) => void): void;
  keyUp(pos: Pos): void;
  cancel(pos: Pos): void;                                            // key disappeared
}
```

- `keyDown`: if the contribution has no `holdMsFor`, or it returns `undefined` or a value that is not a positive integer up to 10 000, the host calls `press(effect)` and hands the result to `feedback`. This is today's path.
- Otherwise the host stores one gesture per position `{ effect, downAt, token, holdMs, held: false }` (`token` is the store epoch, as for `DrawerNav`) and starts a one-shot timer for `holdMs`. A second key-down on the same position replaces the gesture and clears its timer.
- Timer fires while the gesture exists and the epoch still equals `token`: set `held`, call `onHold(keyId, nav)` with a nav bound to `token`, hand its result to `feedback`.
- `keyUp(pos)`: take and delete the gesture, clear its timer. If the epoch differs from `token`, do nothing (R32.15). If `held` is false and `now() - downAt >= holdMs`, the timer was late: call `onHold` first, then set `held`. Then call `onRelease(keyId, nav, { heldMs, held })` and hand its result to `feedback`.
- `cancel(pos)` (from `SlotAction.onWillDisappear`) and any epoch change drop the gesture; a later key-up finds nothing. The host checks the epoch at every step, so a gesture never survives a `WORK_START`, `KEYS_LOST` or drawer close.
- Errors in `onHold` or `onRelease` map to `alert` with one warning, as in `press`.
- `SlotAction`: `onKeyDown` calls `contributions.keyDown(effect, pos, feedback)` for a `KEY` effect; `onKeyUp` calls `contributions.keyUp(pos)` and then the phone-gesture `release(pos)`; `onWillDisappear` calls `contributions.cancel(pos)`. `feedback` is `applyFlowFeedback(deck, pos, result)`.
- The host names no CLI concept. A contribution with no `holdMsFor` sees exactly one `onPress` per key-down at key-down, as before (R31.9).

### CLI package components

#### `installCliDrawer`

```ts
export interface CliDrawerDeps {
  registry: DrawerRegistry;
  host: ContributionHost;
  notify: (title: string, message: string) => Promise<void>;   // core AutomationPort.notify
  resolveTool: ExecutableResolver['resolveTool'];
  logger: Logger;
  timer: PollTimer;                                            // core injected timer
  now: () => number;
  fs?: CliFs;                    // default: node:fs/promises adapter
  exec?: ExecPort;               // default: execFile adapter
  home?: string;                 // default os.homedir()
}
export function installCliDrawer(deps: CliDrawerDeps): { start(): void; stop(): void };
```

`install` contributes the drawer synchronously (R1.1). `start()` is called after the store exists and starts the watcher.

#### Drawer pages (R8, R19.1)

Kiro_CLI_Drawer (`kiro-cli`):

| Row \ Col | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| 0 | `kiro-cli.back` (back) | `cli.new-session` (custom, art `new_session`) | `cli.slot-1` | `cli.slot-2` | `cli.slot-3` |
| 1 | `cli.voice` (custom, art `voice`) | `cli.model` (custom, placeholder `Model`) | `cli.slot-4` | `cli.slot-5` | `cli.slot-6` |
| 2 | `cli.compact` (custom, placeholder `Compact`) | `cli.tangent` (custom, placeholder `Tangent`) | `cli.slot-7` | `cli.slot-8` | `cli.slot-9` |

Model sub-page (`model`):

| Row \ Col | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| 0 | `cli.model.back` (back) | `cli.model.card-1` | `cli.model.card-2` | `cli.model.card-3` | `cli.model.card-4` |
| 1 | `cli.model.up` (custom, placeholder `Up`) | `cli.model.card-5` | ... | ... | `cli.model.card-8` |
| 2 | `cli.model.down` (custom, placeholder `Down`) | `cli.model.card-9` | ... | ... | `cli.model.card-12` |

Every slot and card key is `custom`. An unused slot draws `emptyTileSvg()` and its press returns `ignored` (R8.3). The labels and the art names are fixed data (R8.4, R8.5). All keys are `availableFrom: 2`.

#### LeaseReader (R3)

```ts
interface LiveLease { sessionId: string; pid: number; parentPid: number | null }
function parseLease(name: string, text: string | null): LiveLease | null;
```

- Reads `~/.kiro/session-leases/` with `readdir`. A name is considered only if it ends in `.lease` and the stem passes `isValidSessionId` (core `^[A-Za-z0-9_-]{1,128}$`, R3.4). A dirent that is not a regular file (for example a symlink) is skipped (R27.8).
- Each file is read at most once per `(name, mtimeMs, size)`. A file larger than 4096 bytes is not read (R3.3).
- `parseLease` keeps only `clientName`, `pid` and `parentPid` (R3.5). It returns null for invalid JSON, a non-object, a `clientName` other than `kiro-cli`, or a `pid` that is not a positive safe integer. `token`, `instanceId` and `hostId` are never copied into any object, so they cannot reach a log (R28.2).
- Liveness: `process.kill(pid, 0)` each poll. `ESRCH` is dead. `EPERM` is alive (another user's process). A dead pid drops the lease (R3.2, R7.6).

#### ProcessResolver (R4)

```ts
interface ProcRow { pid: number; ppid: number; tty: string | null; comm: string }
function parsePs(stdout: string): Map<number, ProcRow>;
function owningProcess(leasePid: number, rows: Map<number, ProcRow>): ProcRow | null;
function normalizeTty(raw: string): string | null;     // '/dev/ttys007' | 'ttys007' -> 'ttys007'; '??' -> null
function resolveTtys(leases: readonly { sessionId: string; pid: number }[], rows: Map<number, ProcRow>):
  Map<string, { tty: string | null; ambiguous: boolean }>;
```

- One `execFile('/bin/ps', ['-axo', 'pid=,ppid=,tty=,comm='])` at a time (R26.5), timeout 3000 ms, output cap 4 MiB. `comm` is the rest of the line after three columns, so names with spaces parse. The match uses the base name of `comm` equal to `kiro-cli`.
- `owningProcess` walks parents of the lease pid (strict ancestors, R4.1, R4.2) with a visited set and a depth limit of 64. It returns the **topmost** ancestor whose base name is `kiro-cli` ("nearest the shell"). No such ancestor, or a null tty, gives a session with no Session_TTY (R4.3).
- `resolveTtys` groups live sessions by tty. A tty with two or more sessions is Ambiguous_TTY for each of them (R4.4). The map is keyed by Session_Id (R4.6).
- The watcher passes only Live_CLI_Sessions to `resolveTtys`, never a Tangent_Child or an ignored Tangent_Dir. A Tangent_Child shares the parent's Lease `pid` and so its tty; passing it would mark every parent with a tangent as Ambiguous_TTY. A Tangent_Child gets no Session_TTY and no `ps` read (R7.19).
- Results are cached per `(sessionId, pid)`. A new pair triggers a `ps` read on the next poll. An unresolved pair retries at most every 10 s.
- `normalizeTty` accepts `^(?:/dev/)?(tty[A-Za-z0-9]{1,12})$` and returns the bare name. Tab ttys from iTerm2 and Terminal.app pass through the same function before comparison (R4.5).

#### SessionLocator and session.json reader (R5, R7.9, R7.11, R7.16)

- `locate(sessionId)` lists the workspace directories of `~/.kiro/sessions` (dirents that are directories, names other than `cli`, not starting with `.`) and returns the first `<ws>/<sessionId>` that is a directory. The hash is never computed (R5.1). Found paths are cached per id. A miss is retried on the next poll.
- `readSessionJson(dir)` reads `session.json` at most once per `(path, mtimeMs, size)`, refuses files over 64 KiB, and extracts only: `title` (string), `lastModifiedAt` (string), `workspacePaths[0]` (string), `modelId` (string), `parentSessionId` (a string that passes `isValidSessionId`, else null), and whether `_meta.kiro.executionTarget` is a non-null, non-array object.
- The watcher calls `readSessionJson` for the Session_Dir of every CLI_Lease with a running pid on every poll, also while the drawer is closed, because a Tangent_Dir is known only from its `session.json` (R7.16). The cache keeps this to one `stat` per lease per poll while the file is unchanged.
- A missing or unreadable `session.json` gives no `parentSessionId`, so the lease counts as a Live_CLI_Session until a readable file says otherwise.

#### Tangent linking (R7.9, R7.11, R7.17, R7.19, R7.20)

```ts
interface LeaseFacts { sessionId: string; pid: number; parentSessionId: string | null; hasMarker: boolean }
function isTangentDir(f: Pick<LeaseFacts, 'parentSessionId' | 'hasMarker'>): boolean;  // parentSessionId !== null && !hasMarker
function linkGroups(leases: readonly LeaseFacts[]):
  { groups: ReadonlyMap<string, readonly string[]>; ignored: readonly string[] };       // parent Session_Id -> child Session_Ids
```

- Input: every CLI_Lease whose pid is running, with its `session.json` facts.
- Every lease that is not a Tangent_Dir is a Live_CLI_Session and gets a group, at first with no children.
- A Tangent_Dir T joins the group of P only if `T.parentSessionId` equals the Session_Id of a Live_CLI_Session P and `T.pid === P.pid` (Tangent_Child glossary entry). Otherwise T goes to `ignored`: no card, no part in any Card_State, no part in the Approval_Pulse (R7.17). A tangent whose parent is itself a Tangent_Dir names no Live_CLI_Session and is ignored too. Nested tangents were not observed in check C2.
- Children are sorted by Session_Id, so the result does not depend on the readdir order.
- Only Live_CLI_Sessions become cards, enter the live list of the Send_Guard and `chooseSendTarget`, and receive card presses. A Tangent_Child Session_Dir is read and never written, focused or sent to; the parent stands in for it (R7.11, R7.20).
- A Tangent_Child whose lease ends, or whose pid stops matching, leaves the group on the next poll. Its LogTracker entry is deleted.

#### PastScanner (R5)

```ts
type PastEntry = { sessionId: string; title: string; folder: string | null; lastModifiedMs: number; dir: string };
function classifySessionJson(text: string, maxBytes: number): Omit<PastEntry, 'sessionId' | 'dir'> | null;
```

- Runs on drawer open and at most every 10 s while open (R26.2), never while closed (R26.1). It fills only the free Session_Slots (9 minus the live cards); with no free slot nothing is scanned (R5.1).
- Lists `~/.kiro/sessions/<ws>/` dirents that are directories with names starting `sess_` that pass `isValidSessionId` (skipping `cli`, dot names, symlinks and every CLI_Lease Session_Id), sorts them by directory mtime (stat only), and reads `<dir>/session.json` newest first until enough CLI sessions are found. Unchanged `(path, mtimeMs, size)` reuses the cached classification (R5.6). All reads are async. Reason: the owner's disk held 583 `session.json` files, so statting all of them every 10 s was wasted work.
- `classifySessionJson` returns an entry only if the text is at most 64 KiB, parses to an object, has `_meta.kiro.executionTarget` as an object, and has a string `lastModifiedAt` that `Date.parse` accepts (R5.2, R5.4). It ignores `status`, `.lock` files and `source` (R5.2). A Tangent_Dir has no marker, so it fails the marker test and never becomes a past card, whether its lease is alive or not (R7.11).
- A Session_Id that is also live is not listed as past (Past_CLI_Session definition, R9.6).
- `pastSessionsFolder` in `cli.json` (absolute path, default absent) enables the workspace filter of R5.7: only entries with `folder === pastSessionsFolder` are kept. With no setting, past CLI sessions from all folders are shown (Open Question 10).

#### LogTracker (R6, R7)

```ts
interface LogState {
  openApprovals: ReadonlySet<string>;
  lastTurn: 'turn_start' | 'turn_end' | null;
  lastTurnStartAt: number | null;   // epoch ms of the latest dated turn_start (R22.5)
}
function parseLine(line: string): LogRecord | null;   // null for blank, malformed or irrelevant lines
function applyRecord(s: LogState, r: LogRecord): LogState;
```

`LogRecord` is one of `{ kind: 'pending'; toolCallId }` (only `payload.type == 'pending_interaction'` and `payload.interactionType == 'tool_approval'` with a string `toolCallId`), `{ kind: 'resolved'; toolCallId }` (`payload.type == 'interaction_resolved'`), or `{ kind: 'turn'; type: 'turn_start' | 'turn_end'; at: number | null }`, where `at` is `Date.parse` of the record's top-level `timestamp` string, or null when it is missing or not parseable. `user_input` interactions return null (R6.2). No other field is kept, so prompt text never leaves the parser (R10.9, R28.2).

`applyRecord`: `pending` adds the id, `resolved` deletes the id (R6.3), `turn` sets `lastTurn`, and a `turn_start` with a non-null `at` sets `lastTurnStartAt` to the larger of the old value and `at` (R22.5). `lastTurnStartAt` feeds only the tangent flag; the Card_State rules do not read it. The count is `openApprovals.size`. No rule looks at the type of the last record in the file (R6.4).

The tracker keeps per absolute path `{ mtimeMs, size, offset, remainder, state }` (R6.6):

- Unchanged `mtimeMs` and `size`: no read.
- `size > offset`: read only `[offset, size)` in 256 KiB chunks with a yield between chunks, prepend `remainder`, apply complete lines, keep the last partial line as `remainder` (R6.5). A remainder over 1 MiB is dropped and the reader skips to the next newline.
- `size < offset`, or the same size with a new `mtimeMs`: discard the entry and read from the start (R6.7).
- A missing file gives `{ openApprovals: ∅, lastTurn: null, lastTurnStartAt: null }` (R7.5).

The tracker reads, for each Session_Group, `<located dir of the lease Session_Id>/messages.jsonl` and `<located dir of each Tangent_Child>/messages.jsonl` (R7.9). Check C2 showed that a tangent's turns and approvals are written only to the child file. Each child file has its own cache entry keyed by its absolute path, with the same rules as above (R7.16), so a parent and its children never share an offset or a state. The tracker reads no file of a past session (R6.8) and no file of an ignored Tangent_Dir (R7.17). It runs every watch poll, also while the drawer is closed (R6.9, R7.16). An entry is deleted when its session stops being live or a child leaves its group, so the cache does not grow.

#### Card state (R7)

```ts
type CardState = 'waiting' | 'working' | 'idle' | 'past';
function cardState(i: { live: boolean; lastTurn: LogState['lastTurn']; openApprovals: number }): CardState;
```

`live === false` gives `past` (only for entries from the PastScanner; a dead lease is not live, R7.6). Live with `lastTurn === 'turn_start'` gives `waiting` when `openApprovals > 0`, else `working`. Live otherwise gives `idle` (R7.1 to R7.5). `session.json` `status` is not an input (R7.7). The state is kept between polls because it is derived from the cached tracker state (R7.8). `/compact` and `/tangent` write no turn record, so they leave the state unchanged with no special rule (R7.10). No timeout returns a working card to idle (Open Question 21).

```ts
function groupCardState(members: readonly LogState[]): Exclude<CardState, 'past'>;  // members[0] is the parent
```

The Card_State of a Live_CLI_Session is the combined state of its Session_Group (R7.13 to R7.15). Each member's own `messages.jsonl` state goes through `cardState` with `live: true`. The group is `waiting` if any member is `waiting`, else `working` if any member is `working`, else `idle`. So an approval in a tangent makes the parent card blink, and an open turn in either file makes it show `WORKING`. A member counts as `waiting` only when its own file has an Open_Turn and an Open_Approval; an open approval in one file never combines with an open turn in another. With no children, `groupCardState([s])` equals `cardState(s)`, so the single-session rule above is unchanged. The watcher uses `groupCardState` for every card and for the Waiting_Session set.

#### Ordering and slots (R9)

```ts
interface CardInput { sessionId: string; state: CardState; timeMs: number }  // Activity_Time, or lastModifiedAt for past
function orderCards(cards: readonly CardInput[]): CardInput[];
function fillSlots<T>(ordered: readonly T[]): (T | null)[];   // always length 9
```

Group rank `waiting` 0, `working` 1, `idle` 2, `past` 3. Inside a group, newer `timeMs` first, then Session_Id ascending (R9.1 to R9.4). Duplicate Session_Ids keep the first after sorting (R9.6). `fillSlots` takes the first nine and pads with null (R9.5, R8.2, R8.3). Activity_Time is the newest `mtimeMs` of `session.json`, `messages.jsonl` and the Session_Dir, read only while the drawer is open.

#### Time badge (R11)

```ts
function timeBadge(ageMs: number): string;
```

`ageMs < 60 000` (including negative and `NaN`): `now`. Below 60 minutes: `floor(ageMs / 60 000) + 'm'`. Below 24 hours: `floor(h) + 'h'`. Below 7 days: `floor(d) + 'd'`. Otherwise `floor(ageMs / 604 800 000) + 'w'` (R11.1 to R11.3). The unit order `now < m < h < d < w` with the floored number gives the monotonicity of R11.4.

#### Card rendering (R10)

`CardRenderer` builds SVG strings with core helpers (`escapeXml`, `estimateWidth`, `valueLine`, `emptyTileSvg`, the cached bone frame data URI from `createStatsFrameLoader` for `frame.png`):

- Layers: background (state color; past cards a slate gradient), name line (font 28, the Stats Model size, marquee window x 24 to 120 like the Stats Model key), working strip (y 80), status line (y 114, font 22: `WORKING`, `idle`, the time badge, or `APPROVE?` at font 20 on a `waiting` card, R10.4), then the bone frame on top (R10.1). Each line is one `<text>`.
- Name: `title` trimmed, else the base name of `workspacePaths[0]`, else `CLI` (R10.2). No other session text is drawn (R10.9).
- A name wider than the window scrolls with the core marquee constants (`MARQUEE_STEP_PX`, `MARQUEE_GAP_PX`, `MARQUEE_HOLD_FRAMES`) while the drawer is open (R10.3).
- `frame(tick)` for a card combines the name offset `tick mod nameFrames`, the blink phase `floor(tick / 5) mod 2` for `waiting` (R10.4), and the strip phase `tick mod stripFrames` for `working` (R10.5). Frames are cached per `(name, state, offsets)`, so a tick builds no new SVG after the first cycle.
- Model cards use the same builder with the short name (`model_name`, else `model_id`) and the rate line (font 22, `formatRate(rate_multiplier)`, for example `1.3x`; unknown draws nothing), on a gradient chosen by the `model_id` family. Up and Down share a dark-gold gradient (R10.10). The current model gets a lavender `#c9a7ff` inner outline (R19.5, R19.6).
- Stopped_Flash: `stoppedFrame(phase)` builds the white and red `STOPPED` frames of "Resolved values" with the bone frame on top, cached like the other frames (R32.10).
- Voice shows the `voice` art in the normal state and a placeholder `REC` with a red dot in the REC state. Tangent shows the owner's `tanjent` art in the off state with no activity; any blink or strip draws a generated tile (`Tangent` off, `↯ TANGENT` on) with the card blink fills or the working strip and the bone frame on top (R8.5, R22.2, R22.13). Voice shows `SEND` in the pending state (R18.3). The ↯ mark is drawn as an SVG path, not as a text glyph, because the key font may lack U+21AF. The Tangent key reuses the card blink frames and the working strip (see "Tangent toggle").

#### Terminal adapters (R12, R13, R14, R16)

```ts
type TerminalApp = 'iterm2' | 'terminal';
interface TerminalPort {
  running(): Promise<ReadonlySet<TerminalApp>>;                 // from the process table, no AppleScript
  installed(app: TerminalApp): Promise<boolean>;                // /Applications or ~/Applications bundle exists
  listTtys(app: TerminalApp): Promise<string[]>;                // normalized
  focusTty(app: TerminalApp, tty: string): Promise<'focused' | 'not-found'>;
  frontTab(): Promise<{ bundleId: string | null; tty: string | null }>;
  openWindow(app: TerminalApp, command: string): Promise<void>;
}
interface KeystrokePort {
  sendFixed(cmd: FixedCommand, expect: { bundleId: string; tty: string }): Promise<'sent' | GuardFailure>;
  /** One Ctrl+C, no text, no Enter (R32). Same in-script guard re-check as sendFixed. */
  sendInterrupt(expect: { bundleId: string; tty: string }): Promise<'sent' | GuardFailure>;
}
interface FolderPort { chooseFolder(defaultLocation: string): Promise<string | 'cancelled'> }
```

Every method runs `execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SCRIPT, ...args])` with a 5000 ms timeout (the folder chooser has no timeout), stdin ignored, and output cap 64 KiB. `SCRIPT` is one of the static constants in `mac/scripts.ts`. Each script reads only `argv` and returns JSON text on stdout.

| Script | iTerm2 (`com.googlecode.iterm2`) | Terminal.app (`com.apple.Terminal`) |
|---|---|---|
| `LIST_TTYS` | every `windows[].tabs[].sessions[].tty()` | every `windows[].tabs[].tty()` |
| `FOCUS_TTY` | find the session with that tty, `select()` the session, its tab and its window, then `activate()` | find the tab, set `selectedTab` of its window, set the window `index` to 1, then `activate()` |
| `FRONT_TAB` | System Events frontmost process `bundleIdentifier()`; then `currentWindow().currentSession().tty()` | same, then `windows[0].selectedTab().tty()` |
| `SEND_FIXED` | re-reads frontmost bundle id and front tab tty, compares with `argv`, and returns `guard-failed:<reason>` without typing on a mismatch; else System Events `keystroke(text)` when `text` is non-empty, then `keyCode(36)` | same |
| `SEND_INTERRUPT` | the same re-read and comparison as `SEND_FIXED`, returning `guard-failed:<reason>` without typing on a mismatch; else exactly one System Events `keyCode(8, { using: 'control down' })` (Ctrl+C), no text and no Enter | same |
| `OPEN_WINDOW` | `createWindowWithDefaultProfile()`, then `currentSession().write({ text: command })`, then `activate()` | `doScript(command)`, then `activate()` |
| `CHOOSE_FOLDER` | System Events `chooseFolder({ withPrompt: 'Choose a folder for the new Kiro CLI session', defaultLocation: Path(argv[0]) })`; error -128 means cancelled | same |

- `running()` reads the process table rows (`comm` ending in `/iTerm.app/Contents/MacOS/iTerm2` or `/Terminal.app/Contents/MacOS/Terminal`). No AppleScript call goes to an app that is not running (R26.3).
- Live card press (R12), run at key-up as a Short_Press since the hold gesture (R32.1, "Hold to stop"): fresh `running()`, then `focusTty` in the app whose cached tab list holds the tty, then the other running app. Ambiguous or missing tty: no focus call and a notification (R12.2, R12.3). The press never sends a keystroke (R12.5) and the drawer stays open (R12.4).
- Preferred terminal (R14): `chooseTerminal(setting, { iterm2, terminal })` takes the installed flags of both apps and returns the preferred app if installed, else the other if installed, else `none`, which gives the "No terminal" notification and no window (R14.2). Any other setting value uses the default `iterm2` path with one warning (R14.3). `installed('terminal')` checks `/System/Applications/Utilities`, `/Applications/Utilities` and `~/Applications`. It applies only to `openWindow` (R14.4), which may launch the chosen app when it is not running (R14.5).
- The JXA syntax for the iTerm2 and Terminal.app calls is implementation detail. Check task C5 confirms focus on real windows, because the spike only read ttys and tested `select` in iTerm2.

#### Send target and Send_Guard (R16)

```ts
interface LiveView { sessionId: string; tty: string | null; ambiguous: boolean; activityMs: number; app: TerminalApp | null }
function chooseSendTarget(front: { bundleId: string | null; tty: string | null }, live: readonly LiveView[]):
  { kind: 'front'; target: LiveView } | { kind: 'focus'; target: LiveView } | { kind: 'none' };
type GuardFailure = 'not-terminal' | 'wrong-app' | 'wrong-tab' | 'lease-gone' | 'ambiguous' | 'no-tty';
function guardDecision(i: {
  frontBundleId: string | null; frontTty: string | null;
  target: { sessionId: string; tty: string | null; app: TerminalApp | null };
  liveNow: readonly { sessionId: string; tty: string | null }[];   // re-read immediately before the send
}): 'pass' | GuardFailure;
```

- `chooseSendTarget`: if the front bundle id is a Terminal_App and its tty equals the tty of a live, non-ambiguous session, that session is the target (R16.1). Otherwise the live session with the newest Activity_Time that has a tty is the target and must be focused first (R16.2). With no live session with a tty: `none`, a notification, and no send (R16.3).
- Command press sequence: `frontTab()`, `chooseSendTarget`, optional `focusTty` plus the 150 ms settle delay, then a fresh lease scan and liveness check for the target, a fresh `frontTab()`, then `guardDecision` (R16.4). On `pass`, `sendFixed` repeats the frontmost and tty comparison inside the same osascript process right before the keystroke. Any failure sends nothing and shows a notification with the reason (R16.5).
- `guardDecision` passes only if: the target has a tty; the target Session_Id is in `liveNow`; no other `liveNow` session has the same tty (R16.6); the front bundle id is the Terminal_App that holds the target (`app`), and the front tty equals the target tty (R16.7).

#### Fixed commands (R17)

```ts
type ModelId = string & { readonly __brand: 'ModelId' };
type FixedCommand =
  | { name: 'voice' } | { name: 'compact' } | { name: 'tangent' }
  | { name: 'model'; id: ModelId } | { name: 'enter' };
function toModelId(raw: string, catalogue: readonly CatalogueItem[]): ModelId | null;  // pattern + membership (R17.4)
function buildKeystrokes(cmd: FixedCommand): { text: string; enter: true };
```

`buildKeystrokes` maps `voice` to `/voice`, `compact` to `/compact`, `tangent` to `/tangent`, `model` to `/model <id>`, and `enter` to the empty text. Every result ends with exactly one Enter (R17.3). `KeystrokePort.sendFixed` is the only method of the CLI package that types, and it accepts only a `FixedCommand` (R17.1, R17.2). A source scan test asserts that `keystroke(` and `keyCode(` appear only in the `SEND_FIXED` and `SEND_INTERRUPT` script constants, and that `SEND_INTERRUPT` contains exactly one `keyCode(` call and no `keystroke(` call. Logs name only the command name, and `interrupt` for the Interrupt_Key (R28.4).

#### Hold to stop (R32)

```ts
type StopRefusal = 'not-active' | 'cooldown' | 'no-open-turn' | GuardFailure | 'focus-failed';
function stopDecision(i: {
  cardState: CardState | null;                 // state of the held slot from the snapshot at the Hold_Threshold
  guard: 'pass' | GuardFailure;                // guardDecision for the card's session, fresh
  fresh: readonly LogState[];                  // Fresh_Log_Read: parent first, then Tangent_Childs
  lastInterruptAt: number | undefined;         // per Session_TTY
  now: number;
}): 'send' | StopRefusal;
```

`model/stop.ts` holds `stopDecision` and the cooldown rule as pure code. The order of its checks is the order of the flow below, so a refusal names the first failing step.

- **Gesture keys.** `holdMsFor(keyId)` returns 1000 for `cli.slot-1` to `cli.slot-9` and `undefined` for every other key (decision 10). The slot keys therefore have no `onPress` path any more.
- **`onRelease(slot, nav, { held })`.** If `held` is false, or `held` is true and the hold was not consumed (below), run the existing card press flow for that slot: live card focus (R12, R32.1), past card resume (R13, task 9.1), empty slot `ignored` (R8.3). If the hold was consumed, return `ignored`. The drawer stays open (R32.14, fix 4e9e174).
- **`onHold(slot, nav)`.** Read the slot's card from the current snapshot with `fillSlots`. If the card is not a live card in `working` or `waiting`, the hold is not consumed and `onHold` returns `ignored`; the key-up then runs the Short_Press (R32.12). Otherwise mark the hold consumed for this slot (synchronously, before any await) and run the stop flow for the card's Live_CLI_Session, never a Tangent_Child (R32.3, R7.20):
  1. Cooldown: if `now - lastInterruptAt[tty] < 3000`, refuse `cooldown` (R32.8).
  2. Ambiguous or missing tty: refuse with the R12.2 or R12.3 notification.
  3. Focus the card's tab with the live card focus code (fresh `running()`, `focusTty` in the cached app, then the other running app) and wait the 150 ms settle delay. `not-found` refuses `focus-failed` with the R12.3 notification (R32.2).
  4. Fresh lease scan and liveness for the target, fresh `frontTab()`, `guardDecision` with the card's session as the target (R32.4). A failure refuses with the R16.5 notification (R32.5).
  5. Fresh_Log_Read: `LogTracker.refresh(paths)` for the `messages.jsonl` of the parent and of each Tangent_Child (R32.6). If no member has `lastTurn === 'turn_start'`, refuse `no-open-turn` with no notification (R32.7).
  6. Set `lastInterruptAt[tty] = now`, then call `sendInterrupt({ bundleId, tty })` once (R32.9). `SEND_INTERRUPT` repeats the frontmost and tty check inside the same osascript process. A `guard-failed:*` result refuses with the R16.5 notification.
  7. On `sent`: start the Stopped_Flash on that slot and return `ignored`, so the flash is the only feedback (R32.10).
- Every refusal plays no flash and returns `alert`, which shows `showAlert` on the held key (R32.11). Guard, ambiguous and focus failures also show their notification; `cooldown` and `no-open-turn` show none, because the user is looking at the deck.
- `LogTracker.refresh(paths)` runs the same per-path incremental read as a poll (stat, appended bytes, reset on shrink) right now, and waits for a poll read of the same path that is already running instead of starting a second one. It updates the shared cache entry, so the next poll sees the same state. It reads no file the poll would not read (R26.1, Property 11).
- The `lastInterruptAt` map is keyed by normalized tty and pruned of entries older than 3000 ms on each use. It is not persisted.
- The core host calls `onHold` at most once per key-down, and the flow calls `sendInterrupt` at most once per `onHold`, so one Hold_Gesture sends at most one Ctrl+C (R32.9). A view change before the threshold drops the gesture in the core (R32.15). A view change after step 6 cannot undo the send; the flash then drops its writes through the dead surface.
- **Stopped_Flash.** The drawer keeps `flashUntil[slot] = now + 1000` and the slot's frame function draws the flash frames of "Resolved values" until then, then the card's normal frames for its current Card_State (R32.10). The flash runs on `KeySurface.play` like every card animation, so it stops on a view change (Property 24). A flash belongs to the slot position for its 1000 ms; if the order of cards changes in that time the flash stays on the slot, which is acceptable for a 1 s cue.
- The Interrupt_Key is not a Fixed_Command and does not change the Voice or Tangent state. A Voice `REC` state for the stopped session stays as it is (Open Question 16 covers drift).

#### Voice toggle (R18)
```ts
type VoiceState =
  | { kind: 'normal' }
  | { kind: 'rec'; sessionId: string; since: number }
  | { kind: 'pending'; sessionId: string; since: number };   // key shows SEND
type VoiceEvent =
  | { type: 'press'; target: string | null; guard: 'pass' | 'fail' }
  | { type: 'tick'; now: number }
  | { type: 'turnStart'; sessionId: string }
  | { type: 'ended'; sessionId: string };
function voiceStep(s: VoiceState, e: VoiceEvent, now: number): [VoiceState, FixedCommand[]];
```
- `normal` + press: first `hasAudioInput`; with no microphone nothing is sent, the state stays `normal`, the IDE no-microphone notification shows and the key gives `alert` (a failed check counts as available, R18.11). With `pass`: send `[voice]`, go to `rec { sessionId: target, since: now }` (R18.1). With `fail`: stay `normal`, send nothing (R18.2).
- `rec` + press: the target is forced to the recording session. With `pass`: send `[enter]` (recording stops, the text stays), go to `pending` (R18.3). With `fail`: stay, send nothing (R18.4).
- `pending` + press: the target is forced to the session that started the cycle. With `pass`: send `[enter]`, which submits the user's own dictated text, go to `normal` (R18.9). With `fail`: stay, send nothing. `/voice` is never sent while `pending`, because it works only on an empty input (owner check, kiro-cli 3.3.0).
- `rec` + tick with `now - since >= 120 000`: `normal`, nothing sent (R18.5). `pending` clears with no send on a new `turn_start` in the session log, on `ended`, or after 10 minutes (R18.10). The watcher poll delivers the tick and the `turnStart` events.
- `rec` or `pending` + `ended` for its session: `normal` (R18.6).
- Each press yields at most one command, so at most one Enter (R18.7). The key is separate from the core home Voice key and never uses macOS Dictation (R18.8).
#### Tangent toggle (R22)

```ts
type TangentFlags = ReadonlyMap<string, { on: boolean; changedAt: number }>;  // keyed by Session_Id
type TangentEvent =
  | { type: 'seen'; sessionId: string; now: number }                            // first poll that lists the session
  | { type: 'press'; target: string; guard: 'pass' | 'fail'; now: number }
  | { type: 'turnStart'; sessionId: string; source: 'parent' | 'child'; at: number }
  | { type: 'ended'; sessionId: string };
function tangentStep(flags: TangentFlags, e: TangentEvent): [TangentFlags, FixedCommand[]];
```

- `seen` adds `{ on: false, changedAt: now }` when the session has no entry, and changes nothing otherwise. This is the baseline for "after the last flag change": `turn_start` records written before the deck first listed the session do not set the flag.
- A passing press sends `[tangent]`, flips `on` and sets `changedAt = now` (R22.1). A session with no entry counts as `{ on: false }` here. A failing press changes nothing and sends nothing (R22.3).
- `turnStart` with `at > changedAt` sets `on = (source === 'child')` and `changedAt = at`, and sends nothing (R22.5). A `turnStart` with `at <= changedAt`, or for a session with no entry, changes nothing.
- `ended` removes the entry (R22.4).
- The key shows `TANGENT` when the flag of the display target is on: the last Send_Target if it is still live, else the newest live session with a tty (R22.2). The target is always a Live_CLI_Session, never a Tangent_Child (R7.20).

The watcher builds the `turnStart` events on every poll from the LogTracker states: one event with `source: 'parent'` from the parent's `lastTurnStartAt`, and one with `source: 'child'` from the `lastTurnStartAt` of each Tangent_Child, skipping null values, in ascending `at` order, and on an equal `at` a parent record before a child record, so the child wins a tie (R22.13). The display target also follows the last Send_Target of Voice and Compact. Because `turnStart` applies only when `at > changedAt`, sending the same values again on the next poll changes nothing, and the result of one poll does not depend on the order of its events. Presses use `Date.now()` and records use the CLI's `timestamp` from the same Mac clock. A `turn_start` written just before a press but read on the next poll is older than the press and is ignored.

The flag follows deck presses and is corrected from disk on the next `turn_start` (R22.5, owner decision 2026-11-17, Open Question 22, option 2). Check C2 showed that entering or leaving a tangent writes no record and the child lease stays alive. A tangent entered or left by hand without a prompt therefore stays invisible, and the flag can be wrong until the next turn starts in the parent or in a child. The README states this (R22.6). After a plugin restart the flag starts off for every session until the next `turn_start` or press.

```ts
interface TangentKeyView { on: boolean; activity: 'blink' | 'strip' | 'none' }
function tangentKeyView(i: {
  flag: boolean;                                   // tangent flag of the display target
  children: readonly LogState[];                   // Tangent_Childs of the display target
}): TangentKeyView;
```

- `on` is the flag (R22.2).
- `activity` is `blink` when any child has an Open_Turn and an Open_Approval (R22.7), else `strip` when any child has an Open_Turn (R22.8), else `none` (R22.9). It is computed from the child files only; the parent's own turns do not light the Tangent key.
- `on` and `activity` are independent, so the key can show `↯ TANGENT` together with a blink or a strip (R22.10). `activity` can also be set while `on` is false, for example after drift.
- Rendering: `blink` uses the two card blink frames at 5 ticks per frame (500 ms, R10.4), with the label on top. `strip` uses the card working strip (R10.5). `none` is a static image.
- The drawer plays the key through `KeySurface.play('cli.tangent', ...)` while the Kiro_CLI_Drawer page is shown, and replaces the animation on each watcher snapshot that changes the view. The Renderer's `keyAnimator.stopAll()` runs before the parent Screen is restored, and the surface drops writes once its view ended, so no Tangent key image is set after close (R22.11, decision 3).

#### Compact (R21)

A press resolves the target, runs the guard and sends `[compact]`, with no confirmation (R21). While the Voice key is `pending` for the Send_Target, the send pipeline refuses with `dictation-pending`: nothing is sent or focused, the "Dictation pending" notification shows and the key gives `alert` (R21.3). Tangent uses the same refusal and leaves its flag unchanged (R22.12). The drawer stays open after Voice, Compact and Tangent (R25.3).

#### Model drawer and catalogue (R19, R20)

```ts
interface CatalogueItem { model_id: string; model_name: string | null; rate_multiplier: number | null }
function parseCatalogue(stdout: string): CatalogueItem[] | null;    // null when not an object with a models array
function formatCatalogue(items: readonly CatalogueItem[]): string;  // the --list-models JSON shape
function modelPages(n: number): number;                             // max(1, ceil(n / 12))
function pageOfModel(items: readonly CatalogueItem[], currentId: string | null): number;  // 0 when not found
function pageSlots<T>(items: readonly T[], page: number): (T | null)[];  // always length 12
```

- Hidden models (R19.12, check C7): on every open the sub-page reads `chat.modelPicker.hiddenModels` (a flat dotted key) from `~/.kiro/settings/cli.json`, never writes it, and drops those ids from the catalogue, except the Send_Target's current model, which stays and is highlighted.
- Model press: `nav.openSub('model')` at once. `onShow` for the sub-page resolves the display target, reads its `session.json` `modelId` fresh, and starts one catalogue load unless a cached catalogue younger than 10 minutes exists (R20.5). Cards render as plain dark tiles that ignore presses while loading (R20.6).
- The load runs `execFile(kiroCliPath, ['chat', '--list-models', '-f', 'json'], { cwd: home, timeout: 8000, maxBuffer: 1 MiB })` with stdin ignored (R20.1). `kiroCliPath` comes from `resolveTool('kiro-cli', { extraDirs: ['~/.local/bin' expanded] })` (R27.9).
- `parseCatalogue` keeps items with a string `model_id` that matches the Model_Id pattern, a string-or-null `model_name`, and a finite-number-or-null `rate_multiplier`, in output order (R20.2, R20.3). Failure, timeout or a parse result of null: no model card and one notification (R20.4).
- Paging: Up and Down move one page and render dimmed at the first and last page (R19.3, R19.4). The sub-page opens on `pageOfModel(items, modelId)` and highlights that card; an unknown id opens page 0 with no highlight (R19.6, R19.7).
- Model card press: resolve the target, run the guard, send `{ name: 'model', id }`. On success the sub-page stays open and the outline moves to the sent model (R19.8). On guard failure the sub-page stays (R19.9). BACK returns to the Kiro_CLI_Drawer through the Router (R19.10).

#### New Session and resume (R13, R15)

```ts
function shellQuote(s: string): string;   // "'" + s.replaceAll("'", "'\\''") + "'"
function buildNewSessionCommand(folder: string, kiroCliPath: string): string;
  // cd -- <q(folder)> && <q(kiroCliPath)>
function buildResumeCommand(folder: string, kiroCliPath: string, sessionId: string, form: 'session-id' | 'uuid'): string | null;
  // cd -- <q(folder)> && <q(kiroCliPath)> chat --resume-id <q(resumeId)>
function toResumeId(sessionId: string, form: 'session-id' | 'uuid'): string | null;
```

- New Session (R15): `chooseFolder(defaultLocation)`. Cancel: nothing, no notification (R15.3). A chosen folder is validated (absolute, at most 1024 characters, no control characters, an existing directory), saved as `lastFolder`, and passed to `buildNewSessionCommand` (R15.2, R15.4). The drawer stays open afterwards, because R15 asks for no close.
- Past card press (R13): the folder is `workspacePaths[0]`. It must be absolute, free of control characters and an existing directory, else a notification and no window (R13.3). A missing `kiro-cli` gives a notification and no window (R13.4). `toResumeId` returns the Session_Id for `session-id`; for `uuid` it strips `sess_` and requires `^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`. The drawer stays open after the press (R13.5).
- Folder paths with control characters are refused, because the command is written into an interactive shell, where a newline would split it.

#### Watcher loop and resource limits (R26)

```ts
interface CliSnapshot {
  live: readonly LiveSession[];      // lease-backed, with tty, ambiguous flag, state
  past: readonly PastEntry[];        // empty while the drawer is closed
  waiting: boolean;
}
```

- One poll at a time (`singleFlight`). A tick that finds the previous poll still running is skipped (R26.5).
- Closed drawer: lease scan, liveness, the cached `session.json` of each CLI_Lease Session_Dir, `ps` on new Live_CLI_Session pids, and `messages.jsonl` tracking for every Session_Group member (R26.1 as extended by R7.16). The `session.json` read keeps only the tangent facts while the drawer is closed; no title or folder is used then.
- Open drawer: additionally live `session.json`, Activity_Time stats, the past scan and the tab list at the intervals above (R26.2).
- Child processes: `/bin/ps`, `/usr/bin/osascript` and `kiro-cli chat --list-models`, all with argv arrays and no shell (R26.4, R27.2). The only shell command is the one the new terminal window runs (R13, R15).
- `start()` calls `host.setAlert('kiro-cli', true)` once and the alert stays on, so the opener is always live on the Working_Screen (R23.5, owner decision 2026-11-18). Changes in the waiting set only play or stop the Approval_Pulse (R23.1, R23.2, R23.4, R23.6, R23.8). The watcher dispatches no work event to the store (R24.1).

#### Approval_Pulse (R23)

- `onOpenerShow(surface)`: if `waiting`, `surface.play(pulse)`; otherwise nothing. The core calls it whenever the opener key becomes visible: on the home page, and on the Working_Screen while the alert is set.
- A watcher change to `waiting === false` calls `surface.stop()` within the same poll, so the pulse ends within one poll interval (R23.2). On the Working_Screen the key stays in the view and shows its normal art (R23.6, R23.8).
- A press on the opener opens the drawer with or without a running pulse, because the opener keeps `kind: 'opener'` (R23.3, R23.7).
- `waiting` is true when any Live_CLI_Session has the group Card_State `waiting`, so an Open_Approval in a Tangent_Child counts (R23.10). Child files are polled at the same 2000 ms interval as parent files, also while the drawer is closed, so the pulse starts within two poll intervals of a child approval record (R23.11). The pulse stops when no member of any Session_Group still meets R7.13 (R23.12).

#### Settings (R14, R5.7, Open Question 13)

`~/.config/phantomdeck/cli.json`, all fields optional:

```json
{
  "preferredTerminal": "iterm2",
  "resumeIdForm": "session-id",
  "pastSessionsFolder": "/absolute/folder",
  "lastFolder": "/absolute/folder"
}
```

Invalid fields fall back to defaults with one warning that names the field, never its value. The file is written atomically (temp file in the same directory, mode 0600, rename) only when `lastFolder` changes.

#### Notifications

Title `Kiro CLI`. Texts are fixed and contain no session data:

| Case | Message |
|---|---|
| No live CLI session | `No Kiro CLI session found.` |
| Tab not found | `Could not find the terminal tab. Supported: iTerm2 and Terminal.app.` |
| Ambiguous tty | `Two Kiro CLI sessions share this tab. Nothing was sent.` |
| Guard failure | `Kiro CLI tab is not in front. Nothing was sent.` |
| Session ended | `That Kiro CLI session has ended. Nothing was sent.` |
| Permission | `PhantomDeck needs <Accessibility \| Automation> permission for <app>.` |
| Folder invalid | `The session folder is missing or invalid.` |
| kiro-cli missing | `kiro-cli was not found.` |
| Models failed | `Could not load the Kiro CLI model list.` |
| No terminal | `No supported terminal found. Supported: iTerm2 and Terminal.app.` |
| Dictation pending | `Send or clear the dictated text first.` |

## Data Models

| Model | Shape | Where |
|---|---|---|
| `RouterState` (core) | `{ mode; drawer; sub: SubPageId \| null; alerts: readonly DrawerId[] }` | `packages/core/src/router/types.ts` |
| `Layout` (core) | `{ home; drawers; subPages }` | `packages/core/src/layout/types.ts` |
| `DrawerContribution` (core) | see Components | `packages/core/src/layout/drawer-registry.ts` |
| `LiveLease` | `{ sessionId; pid; parentPid }` | `model/lease.ts` |
| `ProcRow` | `{ pid; ppid; tty; comm }` | `model/process-tree.ts` |
| `LogState` cache entry | per absolute path `{ mtimeMs; size; offset; remainder; state: { openApprovals: Set<toolCallId>; lastTurn; lastTurnStartAt } }` | `io/log-tracker.ts` |
| `SessionJsonFacts` cache entry | per absolute path `{ mtimeMs; size; title; lastModifiedAt; folder; modelId; parentSessionId: string \| null; hasMarker }` | `io/session-json.ts` |
| `LeaseFacts` | `{ sessionId; pid; parentSessionId; hasMarker }` | `model/groups.ts` |
| `LiveSession` | `{ sessionId; pid; tty; ambiguous; app; state; activityMs; title; folder; modelId; children: readonly { sessionId; log: LogState }[] }`; `state` is the group Card_State | `drawer/watcher.ts` |
| `PastEntry` | `{ sessionId; title; folder; lastModifiedMs; dir }` | `model/past.ts` |
| `CatalogueItem` | `{ model_id; model_name; rate_multiplier }` | `model/catalogue.ts` |
| `VoiceState` | `normal` or `{ rec; sessionId; since }` | `model/voice.ts` |
| Tangent flags | `ReadonlyMap<SessionId, { on: boolean; changedAt: number }>` | `model/tangent.ts` |
| `CliSettings` | `{ preferredTerminal; resumeIdForm; pastSessionsFolder?; lastFolder? }` | `io/settings.ts` |
| Drawer UI state | `{ modelPage: number; lastSendTarget: SessionId \| null; catalogue: { items; at } \| null; loading: boolean }` | `drawer/cli-drawer.ts` |
| Hold state | `{ consumed: Set<slotKeyId>; lastInterruptAt: Map<tty, number>; flashUntil: Map<slotKeyId, number> }`, in memory only | `drawer/hold-stop.ts` |
| Core gesture | per position `{ effect; downAt; token; holdMs; held; timer }` | `packages/core/src/contrib/host.ts` |

Session ids, titles and folders exist only in memory and in the read-only Kiro files. The only file the CLI package writes is `cli.json`.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The prework classified each acceptance criterion. Criteria that only describe wiring, art or README text become example or smoke tests (see "Testing Strategy"). Redundant candidates were merged: the per-criterion approval rules (R6.1 to R6.5) and the cache rules (R6.6, R6.7, R7.8) form one model-based property over arbitrary chunking; the four Send_Guard failure cases form one decision property; the Router rules for close, sub-pages, BACK and work start form one safety property; the keystroke rules of R12.5, R17.1 to R17.3 and R18.7 form one sequence property.

### Property 1: Lease reading keeps exactly the live CLI leases

*For any* directory of lease files (random names, random JSON or garbage, random sizes, random `clientName`, `pid`, `token`, `instanceId` and `hostId` values) and *for any* liveness oracle, the LeaseReader SHALL return exactly the leases whose name stem passes the session id pattern, whose size is at most 4096 bytes, whose text parses to an object with `clientName` equal to `kiro-cli` and a positive integer `pid`, and whose pid the oracle reports alive; each returned object SHALL have only the fields `sessionId`, `pid` and `parentPid`; and no `token`, `instanceId` or `hostId` value SHALL appear in the output.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 7.6**

### Property 2: Owning process and ambiguous ttys

*For any* process forest (random pids, parents, ttys and command names, including cycles and missing parents) and *for any* set of live leases, `resolveTtys` SHALL give each session the tty of the topmost strict ancestor of its lease pid whose command base name is `kiro-cli`, or no tty when no such ancestor exists or it has no tty; SHALL never use the tty of the lease pid itself; SHALL mark a session ambiguous if and only if another session resolves to the same tty; SHALL return one entry per Session_Id and none for a process without a lease; and SHALL terminate.

**Validates: Requirements 3.6, 4.1, 4.2, 4.3, 4.4, 4.6**

### Property 3: tty normalization

*For any* tty name t accepted by `normalizeTty`, `normalizeTty('/dev/' + t)` SHALL equal `normalizeTty(t)`, and `normalizeTty` applied to its own result SHALL return the same value.

**Validates: Requirements 4.5**

### Property 4: Past-session classification

*For any* `session.json` text (random objects with or without `_meta.kiro.executionTarget`, random `status`, `source`, `parentSessionId`, `title`, `lastModifiedAt` and `workspacePaths`, plus garbage and oversize texts) and *for any* workspace filter setting, the PastScanner SHALL list the session if and only if the text is at most 64 KiB, parses to an object, has `_meta.kiro.executionTarget` as an object, has a string `lastModifiedAt` that parses as a date, and matches the filter when one is set; the listed name, time and folder SHALL come from `title`, `lastModifiedAt` and `workspacePaths[0]`; and changing `status`, `source` or the presence of a `.lock` file SHALL NOT change the result.

**Validates: Requirements 5.2, 5.3, 5.4, 5.5, 5.7, 7.11**

### Property 5: Incremental log tracking equals the whole-file reference

*For any* sequence of `messages.jsonl` lines (approval records with random `toolCallId`s, `user_input` interactions, `interaction_resolved` records, `turn_start` and `turn_end`, other record types such as `tombstone` and `assistant`, blank and malformed lines), *for any* split of the byte stream into append steps (including splits inside a line and inside a multi-byte character), *for any* interleaving of several such files, and *for any* truncate-and-rewrite step, the tracker state of each path after each step SHALL equal the reference model applied to the complete lines currently in that file: the open set is the `toolCallId`s of `tool_approval` pending records with no later `interaction_resolved` of the same id, and the last turn is the type of the last turn record.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 7.8, 7.10, 7.16, 29.3**

### Property 6: Card state rule

*For any* liveness flag, last turn value (`turn_start`, `turn_end` or none), open approval count and `session.json` `status`, `cardState` SHALL return `waiting` exactly when the session is live, the last turn is `turn_start` and the count is above zero; `working` exactly when it is live, the last turn is `turn_start` and the count is zero; `idle` for every other live session; and `past` for every entry that is not live; and the result SHALL NOT depend on `status`.

**Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 7.12**

### Property 7: Session ordering and slots

*For any* list of card inputs (random states, times and Session_Ids, with duplicates), `fillSlots(orderCards(list))` SHALL have length 9; SHALL hold each Session_Id at most once; SHALL place every `waiting` card before every `working` card, every `working` before every `idle`, and every `idle` before every `past`; SHALL order cards inside a group by time, newest first, then by Session_Id; SHALL contain the first nine cards of that order; and SHALL pad with empty slots only after the last card.

**Validates: Requirements 8.2, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6**

### Property 8: Time badge

*For any* age a in milliseconds (including negative values), `timeBadge(a)` SHALL be `now` when a is below 60 000, otherwise the floored count of the largest unit that the thresholds of R11.1 allow followed by its unit letter; and *for any* ages a ≤ b, the duration denoted by `timeBadge(a)` SHALL NOT exceed the duration denoted by `timeBadge(b)`.

**Validates: Requirements 11.1, 11.2, 11.3, 11.4**

### Property 9: Send target and Send_Guard decision

*For any* front tab (bundle id and tty), *for any* set of live sessions (random ttys, shared ttys, missing ttys, apps and activity times) and *for any* fresh re-read of the live set, `chooseSendTarget` SHALL pick the front session when the front bundle is a Terminal_App and its tty belongs to exactly one live session, else the live session with a tty and the newest activity time, else none; and `guardDecision` SHALL return `pass` if and only if the target has a tty, is still in the fresh live set, shares its tty with no other fresh live session, the front bundle id is the Terminal_App that holds the target, and the front tty equals the target tty.

**Validates: Requirements 16.1, 16.2, 16.3, 16.5, 16.6, 16.7**

### Property 10: Only Fixed_Commands are typed

*For any* sequence of key presses on the Kiro_CLI_Drawer and the Model_Drawer (live cards, past cards, empty slots, New Session, Voice, Model cards, Compact, Tangent, Up, Down), *for any* sequence of guard outcomes, focus results and session endings from the mocked ports, every call to `KeystrokePort.sendFixed` SHALL carry a Fixed_Command; the only other keystroke call SHALL be `sendInterrupt`, issued only from `onHold` of a session card; a Short_Press on a live or past card SHALL cause no keystroke call; each press SHALL cause at most one keystroke call; and a keystroke call SHALL happen only after a `pass` from `guardDecision` for the same target.

**Validates: Requirements 12.5, 16.4, 17.1, 17.2, 17.3, 18.7, 29.4**

### Property 11: Process and file access allow list

*For any* sequence of watcher polls, drawer opens and closes, and key presses with mocked ports, every child process SHALL be `/bin/ps` with the fixed argument list, `/usr/bin/osascript` with `-l JavaScript -e <static script constant>` and data arguments, or the resolved `kiro-cli` path with exactly `chat --list-models -f json`; no process SHALL be started through a shell; no osascript call SHALL address a Terminal_App that the process table shows as not running; and while the drawer is closed, the only files read SHALL be lease files, the `session.json` of each CLI_Lease Session_Dir with a running pid, and the `messages.jsonl` files of Live_CLI_Sessions and their Tangent_Childs.

**Validates: Requirements 2.2, 2.3, 7.16, 26.1, 26.3, 26.4, 27.2**

### Property 12: Model_Id acceptance

*For any* string s and *for any* catalogue, `toModelId(s, catalogue)` SHALL return a value if and only if s matches `^[A-Za-z0-9._:-]{1,64}$` and equals the `model_id` of a catalogue item, and the keystroke text built from that value SHALL be `/model`, one space, then s.

**Validates: Requirements 17.4**

### Property 13: Voice toggle state machine

*For any* sequence of Voice events (presses with random targets and guard outcomes, clock ticks, new `turn_start` records, session endings), `voiceStep` SHALL send `/voice` only on a passing press in the normal state and then be in REC for that session; SHALL send exactly one Enter on a passing press in REC for the recording session and then be pending (`SEND`); SHALL send exactly one Enter on a passing press in pending for the same session and then be normal; SHALL never send `/voice` while pending; SHALL send nothing and keep its state on a failing press; SHALL return to normal with nothing sent once 120 000 ms have passed since REC began, once 10 minutes have passed in pending, on a new `turn_start` while pending, or when its session ends; and SHALL never send more than one command per event.

**Validates: Requirements 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.9, 18.10**

### Property 14: Tangent flag state machine

*For any* sequence of `seen` events, Tangent presses (random targets, guard outcomes and times), `turnStart` events from the parent and from Tangent_Childs (random times before, equal to and after the last flag change) and session endings, the flags from `tangentStep` SHALL equal those of a reference model in which: a passing press flips the flag of its target, records the press time and sends exactly `/tangent`; a failing press sends nothing and changes no flag; a `turnStart` whose time is later than the session's last flag change sets the flag on for a child source and off for a parent source, records that time and sends nothing; a `turnStart` at or before the last flag change changes nothing; and an ended session has no flag. In addition, *for any* batch of `turnStart` events delivered between two presses, every delivery order and a repeated delivery of the same batch SHALL give the same flags as one delivery in ascending time order.

**Validates: Requirements 22.1, 22.2, 22.3, 22.4, 22.5**

### Property 15: Model drawer paging

*For any* catalogue of length n ≥ 0 and *for any* current model id (in the catalogue or not), the Model_Drawer SHALL have max(1, ceil(n / 12)) pages; every model SHALL appear on exactly one page, in catalogue order, 12 per page; the opening page SHALL be the page that holds the current model, or the first page when it is absent, with exactly that card highlighted or none; and for any sequence of Up and Down presses the page SHALL stay within range, with Up inert on the first page and Down inert on the last.

**Validates: Requirements 19.2, 19.3, 19.4, 19.6, 19.7, 19.11**

### Property 16: Model catalogue round trip

*For any* valid catalogue (items with a pattern-valid `model_id`, a string or null `model_name` and a finite number or null `rate_multiplier`), `parseCatalogue(formatCatalogue(c))` SHALL equal c; and *for any* catalogue JSON with additional invalid items mixed in, parsing SHALL return exactly the valid items in their original order.

**Validates: Requirements 20.2, 20.3, 20.7**

### Property 17: AppleScript literal round trip

*For any* string s, decoding `appleScriptLiteral(s)` with the reference AppleScript string-literal decoder SHALL yield s, and the literal SHALL contain no unescaped double quote between its delimiters.

**Validates: Requirements 27.3, 27.4**

### Property 18: POSIX shell quoting round trip

*For any* string s without a NUL character, the reference POSIX word splitter SHALL read `shellQuote(s)` as exactly one word equal to s, and `/bin/sh -c 'printf %s ' + shellQuote(s)` SHALL print exactly s.

**Validates: Requirements 27.5, 27.6**

### Property 19: New-window commands are built from fixed parts

*For any* folder string, executable path and Session_Id, `buildNewSessionCommand` and `buildResumeCommand` SHALL either refuse the input (folder not absolute, folder with a control character, Session_Id failing the pattern, or a `uuid` resume form whose id is not a uuid) or return a command that the reference POSIX splitter reads as exactly the words `cd`, `--`, the folder, `&&`, the executable path and, for resume, `chat`, `--resume-id` and the resume id.

**Validates: Requirements 13.2, 15.2, 15.4, 27.7**

### Property 20: Session id validation and path containment

*For any* string used as a lease name, a session directory name or a Session_Id, the CLI package SHALL accept it only if it matches the core session id pattern; and *for any* fake directory tree (including symlinks and names such as `..`), every path that the LeaseReader, SessionLocator and PastScanner open SHALL lie under `~/.kiro/session-leases/` or `~/.kiro/sessions/` after normalization.

**Validates: Requirements 3.4, 27.7, 27.8**

### Property 21: Router safety with sub-pages and close requests

*For any* layout with a contributed drawer and sub-pages, and *for any* sequence of PRESS, WORK_START, WORK_END, KEYS_LOST, AUTO_CLOSE, CLOSE_DRAWER, SUB_OPEN, SUB_CLOSE and ALERT events, the router state SHALL satisfy: `sub` is set only while `drawer` is set and names a sub-page of that drawer; WORK_START from idle leaves no drawer and no sub-page; BACK in a sub-page clears only `sub`; BACK in a drawer, KEYS_LOST and CLOSE_DRAWER clear `drawer` and `sub` and keep `mode`; a press on an available `custom` key returns exactly one `KEY` effect naming that key and changes no state; and the work flag is never lost or duplicated.

**Validates: Requirements 19.10, 25.1, 25.2, 31.2, 31.4, 31.6, 31.7**

### Property 22: Working-screen alert key

*For any* router state on the Working_Screen with no drawer, and *for any* alert set, the view SHALL show the home opener of a drawer as a key cell if and only if that drawer is in the alert set or the key is `excludeFromAnimation`, every other cell SHALL be a scene cell, and a press on that opener SHALL open its drawer if and only if it is shown as a key; after that press, BACK SHALL return to the Working_Screen.

**Validates: Requirements 23.3, 23.5, 23.6, 23.7, 31.5**

### Property 23: Unused extension points keep core behavior

*For any* layout without `custom` keys and without sub-pages, and *for any* sequence of the pre-existing router events (PRESS, WORK_START, WORK_END, KEYS_LOST, AUTO_CLOSE), the new `route` and `resolveView` SHALL produce the same `mode`, `drawer`, effect and cells as the pre-change implementation kept as a test oracle, with `sub` null and `alerts` empty throughout.

**Validates: Requirements 31.9**

### Property 24: Contributed animations never outlive their view

*For any* interleaving of view changes (drawer open, sub-page open and close, BACK, CLOSE_DRAWER, KEYS_LOST, WORK_START, alert on and off), contributor calls (`setImage`, `play`, `stop`) and animator ticks, with deck writes that resolve in random order, the recording deck SHALL receive no write to a contributed key or opener key that carries a render epoch older than the view in which that write is issued, and after a view that showed a contributed page ends, no write for that page's keys SHALL be issued.

**Validates: Requirements 10.8, 22.11, 25.4, 31.1, 31.3**

### Property 25: Logs carry no session data above debug

*For any* generated session data (titles, folder paths, Session_Ids, lease tokens, `instanceId`s, `hostId`s, prompt and message text) run through the watcher and every key flow with a recording logger, no info, warn or error line SHALL contain any of these values; no line at any level SHALL contain a token, `instanceId`, `hostId`, prompt text or `messages.jsonl` content; a log line about a typed command SHALL name only `voice`, `compact`, `tangent`, `model` or `enter`; and no card image SHALL contain message text.

**Validates: Requirements 10.9, 28.2, 28.3, 28.4**

### Property 26: Session_Group card state

*For any* Session_Group (a parent and zero or more Tangent_Childs) and *for any* sequence of Turn_Records and approval records per member, the Card_State of the parent SHALL be `waiting` if and only if at least one member has an Open_Turn and at least one Open_Approval in its own `messages.jsonl`; otherwise `working` if and only if at least one member has an Open_Turn; otherwise `idle`; a group with no children SHALL get the same state as `cardState` of the parent alone; and the parent SHALL be a Waiting_Session if and only if its group state is `waiting`.

**Validates: Requirements 7.13, 7.14, 7.15, 7.18, 23.10**

### Property 27: Tangent_Child linking

*For any* set of live CLI leases with `session.json` facts (random Session_Ids, pids, `parentSessionId` values that name a live parent, a Tangent_Dir, a dead session or nothing, with and without the `_meta.kiro.executionTarget` marker), `linkGroups` SHALL make every lease that is not a Tangent_Dir a Live_CLI_Session with its own group; SHALL put a Tangent_Dir into the group of P if and only if its `parentSessionId` equals the Session_Id of the Live_CLI_Session P and its Lease `pid` equals the Lease `pid` of P; SHALL ignore every other Tangent_Dir; SHALL give no Tangent_Dir a card, a past entry or a place in the live list used by `chooseSendTarget` and `guardDecision`; SHALL return the same groups for any order of the input; and adding Tangent_Childs to the input SHALL NOT change the ttys or Ambiguous_TTY flags that `resolveTtys` reports for the Live_CLI_Sessions.

**Validates: Requirements 7.9, 7.11, 7.17, 7.19, 7.20**

### Property 28: Tangent key display

*For any* tangent flag value and *for any* list of Tangent_Child log states of the display target, `tangentKeyView` SHALL report `on` equal to the flag; SHALL report `blink` if and only if at least one child has an Open_Turn and an Open_Approval; SHALL report `strip` if and only if no child qualifies for `blink` and at least one child has an Open_Turn; SHALL report `none` otherwise; and the activity SHALL NOT depend on the flag, nor the flag on the activity.

**Validates: Requirements 22.2, 22.7, 22.8, 22.9, 22.10**

### Property 29: Hold to stop sends at most one Ctrl+C, only to a verified tab with an Open_Turn

*For any* sequence of key-down and key-up events on the Session_Slot keys with random times (including key-ups before, at and after 1000 ms, and late timers), *for any* snapshot Card_States (`working`, `waiting`, `idle`, `past`, empty), focus results, Send_Guard outcomes, Fresh_Log_Read results for the parent and its Tangent_Childs, `sendInterrupt` results, view changes (drawer close, `KEYS_LOST`, `WORK_START`) and clock values, run through the core `ContributionHost` gesture tracker with a fake timer and the hold-stop flow with mocked ports: each key-down SHALL lead to at most one `onHold` and at most one `onRelease` call, and to no call after its view ended; `sendInterrupt` SHALL be called at most once per key-down; it SHALL be called only when the key stayed down for at least 1000 ms, the held card was a live card in `working` or `waiting` at the threshold, the target was that card's Live_CLI_Session, `guardDecision` passed for that session's tty, and the Fresh_Log_Read showed an Open_Turn in at least one member; no two `sendInterrupt` calls for the same tty SHALL be less than 3000 ms apart; a key-up before 1000 ms SHALL cause no keystroke call and exactly one card press flow; and the Stopped_Flash SHALL start if and only if `sendInterrupt` returned `sent`.

**Validates: Requirements 31.10, 32.1, 32.2, 32.3, 32.4, 32.6, 32.7, 32.8, 32.9, 32.10, 32.11, 32.12, 32.13, 32.15**

## Error Handling

| Condition | Detection | Behavior |
|---|---|---|
| No Live_CLI_Session with a tty on a command press | `chooseSendTarget` returns `none` | Notification "No Kiro CLI session found.", key feedback `alert`, nothing sent (R16.3). |
| Front tab is another app or another shell | `guardDecision` failure, or `SEND_FIXED` returns `guard-failed:*` | Nothing sent, notification with the reason, `alert` (R16.5). Voice in REC keeps REC (R18.4). Model sub-page stays open (R19.9). |
| Lease vanished or pid died between target choice and send | fresh lease scan and `process.kill(pid, 0)` before `guardDecision` | `lease-gone`, notification "That Kiro CLI session has ended.", Voice and Tangent receive `ended`. |
| Ambiguous tty | `resolveTtys` | No focus and no send, notification (R12.2, R16.6). |
| Tab not found (other terminal, closed tab) | `focusTty` returns `not-found` in every running Terminal_App | Notification naming the supported terminals (R12.3, Open Question 12). |
| Accessibility missing | `classifyOsaError` (core) on the `SEND_FIXED` failure: `PermissionError('accessibility')` | Notification "PhantomDeck needs Accessibility permission for System Events.", `showAlert` on the pressed key (R17.5). No retry. |
| Automation missing for iTerm2, Terminal.app or System Events | `PermissionError('automation')`; the app is the one the failing script addressed | Notification naming the app, `alert` (R17.5). The watcher stops calling that app's tab list for 60 s to avoid repeated prompts. |
| iTerm2 not installed | `installed('iterm2')` false | `chooseTerminal` uses Terminal.app (R14.2). Live card focus tries only running apps. |
| Terminal_App not running | process table | No AppleScript call to it (R26.3). |
| `kiro-cli` not found | `resolveTool` returns `missing` | New Session, resume and the Model_Drawer load show "kiro-cli was not found." and open nothing (R13.4). |
| `--list-models` fails, times out, or prints unparsable output | exit code, timeout, `parseCatalogue` null | No model cards, one notification, nothing cached (R20.4). |
| Folder chooser cancelled | error -128 | Nothing happens, no notification (R15.3). |
| Session folder missing, relative or with control characters | validation and `stat` at press time | Notification "The session folder is missing or invalid.", no window (R13.3). |
| Lease or `session.json` oversize, unreadable or malformed | reader caps and JSON parse | The entry is skipped, other entries continue (R3.3, R5.4). One debug line per path and cause, not repeated while the file is unchanged. |
| Malformed or partial `messages.jsonl` lines | `parseLine` | Skipped; a partial last line waits in `remainder` (R6.5). |
| `messages.jsonl` truncated or rewritten | size shrink or same size with new mtime | Cache entry reset, file re-read (R6.7). |
| `ps` fails or times out | exit code, 3000 ms timeout | Previous tty cache is kept, unresolved sessions stay without tty, retry on the next poll. One warning per 10 minutes. |
| A poll is still running at the next tick | `singleFlight` | The tick is skipped (R26.5). |
| A contributor throws in `onPress`, `onShow` or `imageFor` | `ContributionHost` try/catch | `onPress` maps to `alert` with one warning; a throwing `imageFor` falls back to the placeholder. The core keeps running. |
| `cli.json` invalid | settings validator | Invalid fields use defaults, one warning naming the field (R14.3). |
| Two `kiro-cli` processes on one tty | Ambiguous_TTY | Refuse focus and send (Open Question 14, check task C6). |
| Hold on a card whose turn ended between the poll and the hold | Fresh_Log_Read finds no Open_Turn | No Ctrl+C, no flash, `alert` on the key, no notification (R32.7, R32.11). |
| Second hold on the same tty within 3000 ms | `lastInterruptAt` | No Ctrl+C, no flash, `alert`, no notification (R32.8). This is what keeps a double hold from exiting `kiro-cli`. |
| Hold refused by the Send_Guard, an Ambiguous_TTY or a missing tab | `guardDecision`, `SEND_INTERRUPT` `guard-failed:*`, `focusTty` | No Ctrl+C, no flash, `alert` and the matching notification (R32.5, R32.11). |
| View ends during a hold | epoch check in the core gesture tracker | Gesture dropped before the threshold: no `onHold`, no send (R32.15). After the send the flash writes are dropped by the dead surface. |
| Tangent_Dir whose parent is not live, or whose Lease `pid` differs from the parent's | `linkGroups` | Ignored: no card, no part in any Card_State or the Approval_Pulse, no file read beyond its `session.json` (R7.17). One debug line per Session_Id, not repeated while unchanged. |

Errors never carry stderr text, arguments, titles or paths into a notification or an info-level log. `classifyOsaError` already returns messages with the exit code only.

## Testing Strategy

### Tooling

vitest one-shot (`npm test`, `npm run test:fast`) and fast-check, as in core. Tests live in `packages/cli-drawer/test/` and in `packages/core/test/` for the core changes. No test sends a real keystroke, runs real AppleScript or starts a real `kiro-cli` (R29.1). Every port (`CliFs`, `ExecPort`, `TerminalPort`, `KeystrokePort`, `FolderPort`, notify, timer, clock) is injected. The only real child process in the suite is `/bin/sh` (and `/bin/zsh -f` when present) for Property 18.

### Property tests

- Each correctness property above is implemented by **one** fast-check property test with at least 100 runs (`numRuns: 100` or more).
- Each test carries the tag comment `// Feature: phantomdeck-cli, Property <n>: <property title>`.
- Generators: lease directories with garbage and oversize files; process forests with cycles; lease sets with Tangent_Dirs that have matching, orphaned, mismatched-pid and nested parents; `messages.jsonl` record streams with arbitrary byte splits (multi-byte titles included); session lists with duplicate ids and equal times; router event sequences over a layout with one contributed drawer and one sub-page; deck writes that resolve in random order.
- Property 5 uses a whole-file reference model; Property 23 keeps a frozen copy of the pre-change `route` and `resolveView` in `packages/core/test/fixtures/legacy-router.ts` as its oracle.
- Property 17 uses a pure reference decoder for AppleScript string literals in the test folder. Property 18 uses a pure POSIX single-quote word splitter and the real `/bin/sh`.
- A bug found by a property is recorded by the owner in `docs/kiro-usage-journal.md` with the date (R29.5).

### Example and unit tests

- Layout: Kiro_CLI_Drawer and `model` sub-page positions, ids, art names and placeholders; the contribution passes core validation; no approve, deny or cancel key exists (R1.5, R2.4, R8, R19.1).
- Contribution happens before the store: the registry is frozen after `installCliDrawer`, and the plugin builds the Renderer from the frozen layout (R1.1, X9).
- Fake-port flows: live card focus, ambiguous and not-found cases, drawer close after each card press (R12); past card resume command, invalid folder, missing `kiro-cli` (R13); preferred terminal fallback and the warning (R14); folder chooser cancel and default location (R15); Compact, Voice and Tangent keep the drawer open (R25.3); model press returns to the drawer, guard failure stays (R19.8, R19.9); catalogue cache and one run per open, loading tiles, failure notification (R20.1, R20.4 to R20.6); permission errors map to the named notification and `showAlert` (R17.5).
- Ordering of the guard: the mocked port log shows focus, settle delay, fresh lease check, fresh `frontTab`, then `sendFixed` (R16.4).
- Watcher: poll interval with a fake timer while the drawer is closed (R6.9); past scan and tab list only while open (R26.2); single flight (R26.5); alert on and off calls (R23.1, R23.2, R23.4, R23.8); no store work events (R24.1).
- Tangent sessions, with a fake disk shaped like check C2 (parent and child leases with one pid, child `parentSessionId`, no child marker): the child gets no card and the parent card shows the child's `working` and `waiting` (R7.11, R7.13, R7.14); a child approval written while the drawer is closed starts the pulse within two polls (R23.11), and resolving it stops the pulse (R23.12); the parent keeps its tty and is not Ambiguous_TTY (R7.19); a Tangent key press sends to the parent tab (R7.20); a new child `turn_start` turns the Tangent flag on and a later parent `turn_start` turns it off, while records dated before the last press change nothing (R22.5); the Tangent key shows `↯ TANGENT` with a blink or a strip and stops on drawer close (R22.7 to R22.11).
- Cards: bone frame present, blink frames alternate every 5 ticks, working strip moves, idle label, past badge, name fallback, marquee only for wide names (R10).
- Hold gesture (X10): with a fake timer, a key-up at 999 ms gives one `onRelease` with `held: false` and no `onHold`; a key held to 1000 ms gives `onHold` at 1000 ms and then `onRelease` with `held: true`; a key-up after 1000 ms with a late timer gives `onHold` then `onRelease`; a view change during the hold gives neither; `cancel` drops the gesture; a key without `holdMsFor` still gets `onPress` at key-down and nothing at key-up; the phone gesture still receives its key-up.
- Hold to stop (R32): fake ports log the order cooldown check, focus, settle delay, fresh lease check, fresh `frontTab`, `guardDecision`, Fresh_Log_Read, `sendInterrupt`; a turn that ended before the Fresh_Log_Read sends nothing; a second hold within 3000 ms sends nothing; an open turn only in a Tangent_Child still sends to the parent tty; a hold on `idle`, `past` and empty slots runs the Short_Press at key-up; the Stopped_Flash frames are valid 144x144 SVG with the bone frame and the escaped `STOPPED` label, and the card returns to its state frames after 10 ticks; the drawer stays open.
- Core: `KeyAnimator` dedupe and skip-when-pending; `ContributionHost` ignores `nav` calls with an old token; existing core router, view, renderer and scheduler tests keep passing unchanged (R31.9).
- Source scans: `scanCliReferences` over `packages/core/src` (R1.3, R31.8); `scanSources` hygiene over all packages (R28.1); script constants in `mac/scripts.ts` contain no `${`; `keystroke(` and `keyCode(` appear only in `SEND_FIXED` and `SEND_INTERRUPT`, and `SEND_INTERRUPT` has exactly one `keyCode(` and no `keystroke(`; no `createServer`, `listen(` or `net.` in `packages/cli-drawer/src` (R27.1); `appleScriptLiteral` and `shellQuote` are the only quoting helpers (R27.3, R27.5); no `kiro-cli` process with `acp` or `serve` arguments (R2.3).
- Docs: the README section of R30 is checked by `npm run check:docs` where it applies, and by owner review.

### Manual and check tasks (not automatable)

These become explicit tasks. Each records the date (from `date`), the Kiro and kiro-cli versions and the result in `docs/spikes/phase2-cli-checks.md`.

| Id | Check | Open question |
|---|---|---|
| C1 | Owner live CLI turn test from `docs/spikes/phase2-cli-ide-signals.md` ("Owner test"): one prompt with a held approval and one Ctrl+C. Confirms `working`, `waiting` and the return to `idle` on the deck. | 19 |
| C2 | Done (2026-11-15, kiro-cli 3.3.0, iTerm2 3.7.7). `/tangent` in a CLI session with one prompt and one tool approval inside the tangent: the turn and approval records went only to the child `messages.jsonl`; the child has its own lease with the parent's pid; leaving the tangent wrote nothing. The design follows it in "Tangent linking", "LogTracker" and "Card state". | 20 (resolved) |
| C3 | `kiro-cli chat --resume-id` with `sess_<uuid>` and with the bare uuid on the installed kiro-cli. Sets the default `resumeIdForm`. | 13 |
| C4 | A fresh CLI session after the next Kiro or kiro-cli update still has `_meta.kiro.executionTarget`. | 11 |
| C5 | Focus by tty on real windows: iTerm2 with two windows and split panes, Terminal.app with two tabs. Also the first-run Automation and Accessibility prompts on a fresh permission state. | 5 |
| C6 | Reproduce two `kiro-cli` processes on one tty and confirm that refusing is acceptable. | 14 |
| C7 | Models hidden through `/model edit`: do they appear in `--list-models`? | 8 |
| C8 | Injected empty "Output:" and "Exit Code: 0" blocks in CLI prompts: which hook produces them. Before release. | 7 |
| C9 | Keyboard layout: `/model claude-sonnet-5.5`, `/voice` and Enter typed correctly with the owner's active input source (including a non-US layout). | none (new risk) |
| C10 | Hardware: card blink, working strip, home pulse and the Working_CLI_Key at `(2,3)` on the MK.2. | none |
| C11 | Hold to stop on the MK.2: a hold during `working` stops the turn and flashes `STOPPED`; a hold during `waiting` (one Ctrl+C at a held tool approval prompt) and what the CLI does; two quick holds never exit `kiro-cli`; a Short_Press acting at key-up still feels direct. Runs inside the step 4 deck check. | 23, 24 |

## Open questions: design disposition

| # | Question | Disposition |
|---|---|---|
| 5 | Permission UX | Decision: error path only (R17.5) plus the README section (R30.4). A first-run probe would itself trigger the prompts. Check C5 observes the first-run prompts. |
| 6 | "Approve for me" mode | Decision: README note (R30.5). The deck cannot see the mode. |
| 7 | Injected hook output | Check C8 before release. The core hook commands write nothing (core R8.6). |
| 8 | Hidden models | Check C7. No filter in the design. |
| 10 | Workspace filter | Decision: all folders by default; optional `pastSessionsFolder` setting (R5.7). |
| 11 | Past-session marker | Marker only, as required. Check C4. |
| 12 | Other terminals | Out of scope. Their cards show; a press reports "tab not found", and command keys refuse to send. |
| 13 | Resume id form | `resumeIdForm` setting, default `session-id`. Check C3. |
| 14 | Two `kiro-cli` on one tty | Refuse, as required. Check C6. |
| 15 | Art | Proposal: reuse `new_session` and `voice`; placeholders for the rest. Owner decision on finished art. |
| 16 | Voice state drift (tangent part resolved by R22.5) | Decision: accept. The Voice timeout and the clear-on-end rules bound the drift. No long press (not required). |
| 17 | Voice guard failure in REC | Keep REC (R18.4). |
| 18 | Card name source | `title` first (R10.2). One function `cardName()` holds the rule. |
| 19 | Live CLI turn | Check C1. |
| 20 | Tangent directory | Resolved by check C2 and the owner decision of 2026-11-15. A Tangent_Child gets no card and adds its state to the parent card, the Approval_Pulse and the Tangent key (R7.9 to R7.11, R7.13 to R7.20, R22, R23.10 to R23.12). |
| 21 | Open turn with no end | Decision: no timeout. A dead lease pid covers a killed process (R7.6). |
| 23 | Ctrl+C at a waiting approval | Holding a `waiting` card is allowed, as R32.2 requires. Check C11 records what one Ctrl+C does at the approval prompt. If it does not end the turn, ask the owner whether `waiting` holds should be refused; the change would stay inside `stopDecision`. |
| 24 | Hold timing | 1000 ms threshold and 3000 ms cooldown as constants in `model/stop.ts`. Check C11 judges the key-up Short_Press on the deck. |
| 22 | Tangent drift correction | Resolved by the owner on 2026-11-17, option 2 (R22.5, R22.6). Deck presses still flip the flag; a `turn_start` later than the last flag change sets it on when it is in a Tangent_Child and off when it is in the parent. `LogState.lastTurnStartAt` carries the record time and `tangentStep` applies it (Property 14). A tangent entered or left by hand without a prompt stays invisible until the next turn. |

## Deviations to record with the tasks

Each line goes into `docs/spec-deviations.md` in the task that implements it:

- Core R5.11: parent depth may be two inside a contributed drawer (X6).
- Core R1.6 and `product.md` "Screens": a conditional third live key on the Working_Screen while a contributed drawer alerts (X5).
- Core R5.10: a contributed key handler may close its drawer (X4).
- Core R24.4: no `cli` Stop handler is registered (R2.5).
- Core executable resolver: `resolveTool` for named tools with extra directories (X8).
- Core plugin wiring: Renderer built from the frozen registry layout (X9).
- Core contributed keys: hold threshold, `onHold` and `onRelease` through `ContributionHost.keyDown`, `keyUp` and `cancel`, and `SlotAction.onKeyUp` forwarding (X10). Today contributed keys receive key-down presses only.
- phantomdeck-cli R12.1: a live card press acts at key-up (Short_Press), not at key-down, because the slot keys use the hold gesture (decision 10). This is within R32.1; recorded so the change in timing is visible next to fix 4e9e174.

## Requirements coverage

| Requirement | Where |
|---|---|
| R1 | Package layout; X1 to X9; `installCliDrawer`; Properties 21, 23; scans |
| R2 | Architecture; Property 11; layout example |
| R3 | LeaseReader; Properties 1, 20 |
| R4 | ProcessResolver; Properties 2, 3 |
| R5 | SessionLocator, PastScanner; Property 4 |
| R6 | LogTracker; Property 5 |
| R7 | LogTracker, Tangent linking, card state; Properties 5, 6, 26, 27; check C1, C2 |
| R8 | Drawer pages; Property 7; layout example |
| R9 | Ordering; Property 7 |
| R10 | Card rendering; Properties 24, 25; examples |
| R11 | Time badge; Property 8 |
| R12 | Terminal adapters; Hold to stop (Short_Press at key-up); Properties 10, 29; examples |
| R13 | New Session and resume; Property 19; examples; check C3 |
| R14 | Preferred terminal; examples |
| R15 | New Session; Properties 18, 19; examples |
| R16 | Send target and guard; Properties 9, 10 |
| R17 | Fixed commands; Properties 10, 12; check C9 |
| R18 | Voice; Property 13 |
| R19 | Model drawer; Properties 15, 21 |
| R20 | Catalogue; Property 16; examples |
| R21 | Compact; examples |
| R22 | Tangent; Properties 14, 24, 28; examples |
| R23 | Approval_Pulse, X5; Properties 22, 26; examples; check C10 |
| R24 | Watcher (no work events); core origin gate (existing) |
| R25 | Router rules; Properties 21, 24 |
| R26 | Watcher loop and limits; Property 11 |
| R27 | Quoting, ids, paths, exec; Properties 11, 17 to 20; scans |
| R28 | Logging rules; Property 25 |
| R29 | Testing Strategy |
| R30 | README task; docs check |
| R31 | Core extension points X1 to X7 and X10; Properties 21 to 24, 29 |
| R32 | Hold gesture (X10), Hold to stop, Stopped_Flash, `SEND_INTERRUPT`; Properties 10, 29; examples; check C11 |
