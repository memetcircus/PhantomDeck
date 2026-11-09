# Design Document

## Overview

This document designs `phantomdeck-core`: the device-agnostic core and the Stream Deck surface for Kiro IDE. It implements the approved `requirements.md` (requirement numbers appear as `R<n>`).

The design keeps what worked in the references (clipboard basket, health parser, per-key sprite tiles, registry of visible keys, overlay drawers, profile auto-switch) and fixes the weak spots the analysis found:

| Weak spot in the references | Design response |
|---|---|
| One hand-written singleton class per drawer, `isActive` chains in every action (musedeck) | One data-driven drawer engine. The Router is a pure reducer. Input priority is structural: every press goes through the Router first. |
| Screen state spread across flags (`active`, `beam running`, `WORKING`) that can disagree; the beam overwrites an opening drawer | One state value. The set of scene-owned positions is derived from it. A scene tick can only touch positions the current view assigns to the scene. |
| Late `setImage` from the last tick lands after restore; reference restores twice (200 ms) | View epoch checked at the moment a call is issued. No call is issued after a view change. No delayed second restore. |
| Optimistic `WORKING` on key press, no timeout (kirocan) | Work state comes only from hooks, through a pure `WorkTracker` with an inactivity timeout. |
| Health cached under one global mtime (kirocan) | Cache keyed by file path, incremental read per file. |
| Clipboard overwritten without restore; text-only restore | `ClipboardSession` snapshots every pasteboard item and type, restores in `finally`, and is guarded by a mutex. |
| Cmd+L pressed directly in flows (and, in the reference, Cmd+L assumed to attach the file) | Cmd+L and Cmd+Shift+L exist in exactly one place, the `ChatFocusStrategy` module. Flows call `focus.ensure()`. A test fails if any other module sends either shortcut. Spike S5 showed that on Kiro 1.4.86 Cmd+L adds no file chip. |
| Shell strings with interpolated text, fixed `/tmp` names | `execFile` with argument arrays, static JXA script files that read `argv`, private `mkdtemp` directories. |
| HTTP on all interfaces, GET changes state, no Origin check | Localhost-only server with Host and Origin checks, POST-only state routes. |
| Layout implicit in profile, code and per-action classes | One layout module. One generic `SlotAction` on all 15 positions. |
| Dead handlers, unused `WsServer`, `AVAILABLE_MODELS`, `PageManager` | Not carried over. Nothing is registered unless a requirement uses it. |

### Decisions that need owner approval

These go beyond or sharpen the approved requirements. Everything else follows them directly.

1. **Generic slot action.** All 15 profile positions hold the same action, `SlotAction`. What a key does comes only from the Layout and the Router (R2.5). This makes drift between profile and Layout impossible by construction. The comparison test still runs.
2. **Screenshot capture.** R19 describes watching the screenshot folder. The cheaper and more robust way is `screencapture -i <private-path>`, which writes only if the user does not cancel, needs no folder watching and no file-name filter, and leaves nothing on the Desktop. The design hides capture behind `ScreenCapturePort`. It implements the approved folder-watch behavior first and lists `screencapture -i` as a spike (Task candidate S3). If the spike works, R19.1 to R19.3 are amended.
3. **Config file.** One JSON file `~/.config/phantomdeck/config.json` holds ports, thresholds and the Dictation shortcut. The hook installer reads the same file, so ports cannot disagree (R8.7). No Property Inspector in this spec.
4. **Phone receiver token.** A persistent random token is generated on first use, stored in the config file and used as the upload path, so the iPhone Shortcut URL stays fixed while other LAN devices cannot guess it. This is not in the requirements (Open Question 12). It is cheap, and it does not affect the hook server, which stays token-free.
5. **Runtime SVG for generated images.** Placeholders and Stats gauges are SVG strings produced at runtime by pure functions. The plugin bundle then needs no native image library. `sharp` is a build-time dev dependency only.

### Resolved values (previously deferred)

| Value | Choice | Reason |
|---|---|---|
| Work inactivity timeout | 600 s, restarted by `prompt-submit` and by growth of the session's `messages.jsonl` | Kiro turns with long tool runs write nothing for minutes; short timeouts would show idle during work. |
| Stop suppression window | 5000 ms | Reference value. |
| Prompt guard timeout | 4000 ms | Hook round trip is expected well below this. Verified in the first spike. |
| Clipboard restore delay | 250 ms after the Cmd+V keystroke returns | Reference used 200 ms. |
| Scene frame interval | 66 ms, fixed (`SCENE_FRAME_INTERVAL_MS = 66`) | Matches R14.12. 15 `setImage` calls per tick, about 15 images per second. 133 ms was measured on the owner's deck without skipped frames, and the owner saw no visible stutter at 83 ms (observed, not measured). 66 ms is unmeasured; spike S2 (task 11.4) measures it. The interval does not depend on a source step or a constant K. If the deck cannot keep up, the fallback is the interval of 83 ms with `PX_PER_FRAME` = 55 (R14.14), a two-constant change plus a rebuild. The skip-when-pending rule is the safety net (R14.14). |
| Speed per image `PX_PER_FRAME` | 44 px | Constant speed: a pair with shift dx gets `k = max(1, round(abs(dx) / 44) - 1)` in-betweens, so the moving content advances about 44 px per image (`pairInBetweens`, R13.11). 44 px per 66 ms is 0.67 px/ms, the same on-screen speed as 55 px per 83 ms. The slide-in entry of each pass uses the same rule (`slideInCount`). Lives in `scene/constants.ts`. |
| Fallback in-betweens K0 | 2 | `SCENE_INBETWEEN_FRAMES_FALLBACK`. Cross-dissolve count for pairs with no usable shift and for the two fade pairs (last frame of a pass to the clean frame). The two pairs from the clean frame to the first frame of a pass do not use it; they slide in (`slideIn`). Lives in `scene/constants.ts`. |
| Pause between passes | 800 ms, H = 12 hold positions | `SCENE_PAUSE_MS = 800`. `holdFrames(800, 66) = round(12.12) = 12` (R13.18). The build computes H once, from the fixed interval, and writes it to `scenes.json`; the player never recomputes it. The hold is on the clean frame. The loop is rotated so that loop position 0 is the first clean frame: every scene starts on the plain background, rests on it, and then the first pass slides in. |
| Foreground threshold `FOREGROUND_THRESHOLD` | 48 | A pixel is foreground if the sum of its absolute R, G and B differences to the scene background color exceeds 48 (of 765). Two build steps use it: `slideIn` (bounding box of the creatures) and the foreground-priority rule of `interpolate` (R13.16, per pixel, against the background color of the frame the pixel comes from). The corrected backgrounds differ by at most 6 summed over the three channels (R13.4 tolerance of 2 per channel), so the threshold is well above background drift. A value that is too high would miss faint motion streaks: they would pop in at the entering edge in `slideIn`, and in `interpolate` they would not count as foreground and would be blended by the weight. A value that is too low would count antialiased fringe pixels as foreground and widen the union silhouette. The value is a proposal and the contact sheet shows the entry and the in-betweens for the owner to judge. Lives in `scene/constants.ts`, because two rules share it. |
| Motion search range DX_MAX | 360 px | Half the 720 px frame width (R13.15). The search tries every integer dx in -360..+360, 721 candidates. |
| Motion SAD margin | 5 percent | A shifted pair is used only if its SAD is at least 5 percent lower than the SAD at dx = 0 (R13.17). |
| Narrow blend window `HALF_WINDOW` | 1/8 | Motion-compensated in-betweens cross-fade only over the middle quarter of the pair (t from 3/8 to 5/8). A linear weight left content that exits the deck as a faded pink smear for several images, and misaligned content as a double image in more than one image per pair. The narrow window keeps content that is foreground in both frames or in neither frame opaque until the middle and limits the visible cross-fade to the middle quarter of the pair. Content that is foreground in only one frame does not depend on the window: the foreground-priority rule shows it whole (R13.16). Lives in `scripts/scenes/motion.ts`. K0 pairs keep the linear weight. |
| Boundary guard `BOUNDARY_GUARD` | 2 columns | Where a translated frame ends inside the deck, the columns next to the uncovered strip are treated as uncovered for that frame. The last covered column of a source frame is often an antialiased or darker edge pixel, and it must not show next to the strip that the other frame fills. Two columns hide a one-pixel edge with one column of margin. The guard is ignored for a pixel that it would leave uncovered by both frames (R13.16). Lives in `scripts/scenes/motion.ts`. |
| Motion estimation | Exhaustive search at full resolution: every integer dx from -DX_MAX to +DX_MAX, SAD over every 4th row (0, 4, 8, ...) and all columns of the grayscale frames, no coarse stage | An independent brute-force search on the real assets showed that the earlier 4x downscaled coarse search (then refinement within +-4 px) picked wrong minima on several pairs (see the finding in the `estimateShift` section). Exhaustive search costs about 56 million absolute differences per pair and is affordable for 28 pairs. |
| Health poll interval | 3000 ms | Reference value. |
| Hook request body cap | 64 KiB | A hook payload is a small JSON object. |
| Node.js | 24 (manifest `Nodejs.Version`) | The reference manifest uses 24, and the installed Node is v24.14.0. |
| Stream Deck SDK | `@elgato/streamdeck` `^2.1.2` | Matches `tech.md` and the reference. `npm view` shows 3.0.4 exists. Staying on 2.x until a spike shows a reason to move. |

## Architecture

```mermaid
flowchart LR
  subgraph Kiro["Kiro IDE (macOS)"]
    H1["hook: prompt submit"]
    H2["hook: agent stop"]
    SF["~/.kiro/sessions/*/sess_*/messages.jsonl, session.json"]
    CHAT["Chat input"]
  end

  subgraph Core["packages/core (no Stream Deck imports)"]
    HS["HookServer 127.0.0.1"]
    WT["WorkTracker (pure)"]
    HR["HealthReader + mood()"]
    RT["Router (pure reducer)"]
    LY["Layout (data)"]
    VW["resolveView (pure)"]
    SC["SceneLibrary + SceneScheduler"]
    AR["ActionRunner + PromptGuard"]
    FL["Flows: catalogue, basket, struct, screenshot, rec, phone, voice, stop"]
    AP["AutomationPort (interface)"]
    RX["PhoneReceiver (LAN)"]
  end

  subgraph Plugin["packages/streamdeck-plugin"]
    SA["SlotAction x15"]
    ST["DeckStore (dispatch + effects)"]
    RN["Renderer + DeckPort"]
    PM["ProfileManager"]
    MA["MacAutomation (osascript, pbcopy, sips, ffmpeg)"]
  end

  subgraph Build["build scripts"]
    BA["build-assets (sharp)"]
    GP["generate-profile + check-layout"]
    IH["install-hooks"]
  end

  H1 -- "curl POST stdin JSON" --> HS
  H2 -- "curl POST" --> HS
  HS --> WT
  WT -- "workActive, sessionId" --> ST
  SF --> HR
  WT -- "session id" --> HR
  HR -- "mood, stats" --> ST
  SA -- "keyDown, willAppear, willDisappear" --> ST
  ST --> RT
  RT --> VW
  LY --> RT
  LY --> VW
  VW --> RN
  SC --> RN
  RT -- "RunAction effect" --> AR
  AR --> FL
  FL --> AP
  MA -. "implements" .-> AP
  MA --> CHAT
  RX --> FL
  BA --> SC
  LY --> GP
  GP --> Plugin
  IH --> H1
  PM -- "switch profile on Kiro launch" --> SA
```

Dependency rule: `packages/core` never imports `@elgato/streamdeck`. The plugin imports core and supplies the platform pieces (`DeckPort`, `MacAutomation`, logger). Core code is testable in plain Node with injected clocks, ports and fakes.

### Runtime flow in one paragraph

A hook posts to the Hook Server. The `WorkTracker` turns hook events and clock ticks into `workActive`. The `DeckStore` feeds `WORK_START` or `WORK_END` to the Router. Key presses reach the store from `SlotAction`, go to the Router, and the Router returns the next state plus at most one effect. The Renderer asks `resolveView(state)` what every position shows and draws it. If any position is assigned to the scene, the `SceneScheduler` runs, otherwise it is stopped.

## Components and Interfaces

The interfaces are defined in the sections named below. All live in `packages/core` unless marked plugin.

| Component | Interface | Defined in |
|---|---|---|
| Layout and validator | `Layout`, `KeyDef`, `validateLayout` | Layout as data |
| Router | `route(state, event, layout, phase) -> [state, effect]`, `resolveView` | Navigation Router |
| WorkTracker | `WorkEvent -> WorkState`, `workActive` | State flow |
| HealthReader, mood | `parseChunk`, incremental reader, `mood(ctx, media)` | State flow |
| HookServer | routes, request pipeline | Hook server |
| SceneLibrary, SceneScheduler | `tile`, `frameCount`, tick rules | Scene library and scheduler |
| DeckPort (plugin implements) | `setImage`, `setTitle`, `showOk`, `showAlert` | Scene library and scheduler |
| AutomationPort (plugin implements) | keystrokes, pasteboard, capture, temp dirs | Flows and the Automation Layer |
| ClipboardSession, Basket | `withClipboard`, `decide` | Flows and the Automation Layer |
| ActionRunner, PromptGuard, StopHandlers | `run(action) -> FlowResult` | State flow, Flows, Error Handling |
| DrawerRegistry | `contribute`, `setAutoClose` | Navigation Router |
| SlotAction, DeckStore, ProfileManager (plugin) | key events to `DeckStore` | Plugin surface |

## Data Models

| Model | Shape | Where it lives |
|---|---|---|
| `Layout`, `KeyDef`, `Pos` | see Layout as data | `layout/types.ts` |
| `RouterState` | `{ mode: 'idle' \| 'working'; drawer: DrawerId \| null }` | `router/types.ts` |
| `WorkState` | `{ sessions: Map<id, {deadline}>; suppressUntil; lastSubmitted }` | `work/work-tracker.ts` |
| Health cache entry | per absolute path: `{ mtimeMs, size, offset, remainder, usage, media, credits }` | `health/reader.ts` |
| `scenes.json` | per mood `{ F, H, N, holdAfter: [0, b] }`: stored frames F (the sum over all pairs of 1 + k, clean frames included; the build prints the real value, see File count and size), hold count H (12), loop positions N = F + 2H, and `holdAfter`, the stored indices of the two clean frames, after which the two holds are inserted: always `0` (the first stored frame, where the loop starts) and `b` (the clean frame between the mirrored pass and the forward pass) (written by the build) | `imgs/generated/scenes/` |
| Config file | see below | `~/.config/phantomdeck/config.json` |

Config file (every field optional; defaults in `config/defaults.ts`; invalid fields fall back to defaults with a log line):

```json
{
  "httpPort": 9958,
  "wsPort": 9957,
  "receiverPort": 9959,
  "receiverToken": "<generated on first Phone Rec>",
  "dictationShortcut": "ctrl+opt+d",
  "chatFocus": "cmdL",
  "sceneFrameIntervalMs": 66,
  "workTimeoutMs": 600000,
  "thresholds": { "ctxWorried": 60, "ctxOnfire": 75, "mediaWorried": 50, "mediaOnfire": 70 }
}
```

`chatFocus` is one of `cmdL` (default), `assumeFocused` and `cmdShiftL`; any other value falls back to `cmdL` and is reported (R6.2). `wsPort` is reserved and unused in this spec (Open Question 11). `dictationShortcut` has no default in the file; an absent value means the Voice key shows the setup notification (R23.2). The example value above is illustrative.

## Package structure

```
PhantomDeck/
  package.json                      npm workspaces, scripts
  packages/
    core/
      src/
        layout/       deck-layout.ts  types.ts  validate.ts  drawers-registry.ts
        router/       router.ts  view.ts  types.ts
        work/         work-tracker.ts  session-id.ts
        health/       parser.ts  reader.ts  locator.ts  mood.ts
        hooks/        server.ts  routes.ts  guards.ts
        scene/        constants.ts  scene.ts  library.ts  scheduler.ts  loop-layout.ts
        images/       placeholder.ts  gauge.ts  text-wrap.ts
        catalogue/    prompts.ts  snippets.ts  shortcuts.ts
        automation/   port.ts  shortcut.ts  clipboard-session.ts  temp-dir.ts
        flows/        send-prompt.ts  paste-snippet.ts  basket.ts  struct.ts
                      screenshot.ts  screen-rec.ts  phone-rec.ts  voice.ts  stop.ts
        receiver/     phone-receiver.ts
        config/       config.ts  defaults.ts
        store.ts      DeckStore: wires tracker, router, effects
        index.ts
      test/           *.test.ts  (vitest + fast-check)
    streamdeck-plugin/
      com.phantomdeck.deck.sdPlugin/
        manifest.json
        imgs/generated/   keys/*.png  scenes/<mood>/frame-FF-tile-TT.png  (not committed)
        scripts/jxa/      pasteboard-snapshot.js  pasteboard-restore.js  paste-file.js
                          keystroke.js  frontmost.js  notify.js
      src/
        plugin.ts  slot-action.ts  deck-port.ts  renderer.ts  key-registry.ts
        profile-manager.ts  mac-automation.ts  logger.ts
      scripts/
        build-assets.ts  generate-profile.ts  check-layout.ts  install-hooks.ts
        scenes/motion.ts          estimateShift, pairInBetweens, warpHorizontal, coverage, interpolate (pure)
      rollup.config.mjs
  assets/               originals, never edited
  .kiro/hooks/          phantomdeck-hooks.json  (hook definitions, evidence + install source)
  docs/                 kiro-shortcut-verification.md (created by the Phase 2 tasks)
```

Names: the plugin UUID is `com.phantomdeck.deck` and the single action UUID is `com.phantomdeck.deck.slot`. These are new identifiers (the references use their own author namespace). The namespace is a naming decision, not a technical one.

## Layout as data (R1, R2, R3)

### Types

```ts
// packages/core/src/layout/types.ts
export type Row = 0 | 1 | 2;
export type Col = 0 | 1 | 2 | 3 | 4;
export type Pos = { row: Row; col: Col };
export const posIndex = (p: Pos) => p.row * 5 + p.col;          // tile index

export type DrawerId = 'snippets' | 'ops' | 'rec' | 'git' | 'sessions'
                     | 'specs' | 'stats' | 'kiro-cli';

export type KeyKind = 'action' | 'opener' | 'back' | 'stat' | 'empty';

export interface KeyDef {
  id: string;                    // unique, e.g. 'home.screenshot', 'ops.criticize'
  label: string;                 // up to two lines on the placeholder
  kind: KeyKind;
  art?: string;                  // file name in assets/icons without extension
  action?: ActionId;             // kind 'action' or 'stat'
  opens?: DrawerId;              // kind 'opener'
  excludeFromAnimation?: boolean;
  availableFrom: 1 | 2;          // phase number
}

export type Page = readonly KeyDef[];   // always length 15, index = posIndex
export interface Layout {
  home: Page;
  drawers: Record<DrawerId, Page>;
}
```

`ActionId` is a closed string union (`'screenshot' | 'voice' | 'struct' | 'go' | 'ask-kiro' | 'term-to-chat' | 'stop' | 'snippet.be-honest' | 'ops.criticize' | ...`). The catalogue maps an `ActionId` to its flow. A key whose `action` has no flow fails the layout validation, so no dead handler can exist (R32).

### Declaration

The layout is written as 15-entry arrays built with small helpers so that the file reads like the tables in R1:

```ts
const E = empty();                                         // plain dark tile
const back = key({ id: 'back', label: 'Back', kind: 'back', art: 'back', availableFrom: 1 });

export const LAYOUT = {
  home: [
    action('home.screenshot', 'Screenshot', 'screenshot', { art: 'screenshot' }),
    action('home.voice', 'Voice', 'voice'),
    opener('home.snippets', 'Snippets', 'snippets'),
    opener('home.ops', 'Kiro Ops', 'ops'),
    opener('home.sessions', 'Sessions', 'sessions', { phase: 2, excludeFromAnimation: true }),
    // row 1 ... row 2 as in R1; Stop: action('home.stop','Stop','stop',{art:'stop', excludeFromAnimation:true})
  ],
  drawers: { snippets: [back, ...], ops: [...], /* ... */ },
} as const satisfies Layout;
```

`excludeFromAnimation` is set on exactly the Sessions and Stop keys (R1.6).

### Validation (R1.7)

`validateLayout(layout, { iconsDir })` is a pure function plus one file-existence check. It returns a list of problems; the build script, the vitest suite and the plugin start-up all call it, and any problem aborts. It checks: 15 entries per page; unique ids; `back` at index 0 of every drawer and nowhere else; `opens` points to a known drawer; `art` file exists; every `action` has a flow in the catalogue; exactly two `excludeFromAnimation` keys; no `availableFrom` other than 1 or 2.

### Availability

`config.shippedPhase` (a constant in `defaults.ts`, changed by the release that ships Phase 2) defines `isAvailable(key) = key.availableFrom <= shippedPhase`. An unavailable key renders as a dark tile with its label and ignores presses (R3.6). Phase 2 raises the constant. No layout edit is needed.

### Keeping the profile in sync (R2)

With the generic slot action the profile carries no per-position information, so only the position count and device type can drift. The mechanism has three layers:

1. `generate-profile.ts` writes the profile description from the Layout: one `com.phantomdeck.deck.slot` action at each of the 15 positions, profile name `PhantomDeck`, DeviceType 0. It also writes the matching `Profiles` entry of `manifest.json`.
2. `check-layout.ts` runs `validateLayout` and then reads the **generated profile file back** and compares it with the Layout: position count, action UUID at every position, device type, profile name. It fails on any difference.
3. The vitest suite calls the same comparison (R2.2), and `npm test` runs it, so a hand edit to the profile or a Layout change that is not regenerated (R2.4) breaks the build.

**Risk and fallback (Open Question 6).** The `.streamDeckProfile` file format is not documented in the references I read. The first task is a spike: export a 15-slot profile from the Stream Deck app, inspect it, and decide between generating it and committing it. If it cannot be generated, the exported profile is committed and layer 2 and 3 still guard it (R2.3).

## Navigation Router (R4, R5)

### State

The state is two independent fields. This choice makes the parent of a drawer implicit, so depth is at most one by construction (R5.2, R5.11).

```ts
type Mode = 'idle' | 'working';
interface RouterState {
  mode: Mode;
  drawer: DrawerId | null;     // null = home page (idle) or working screen (working)
}
```

| `mode` | `drawer` | Screen |
|---|---|---|
| idle | null | home |
| idle | d | drawer(d), parent home |
| working | null | working screen |
| working | `sessions` | Sessions drawer, parent working |

In `working`, only a drawer whose opener is a Live key may be open. With the shipped Layout that is `sessions` only. The reducer enforces it by looking the opener up in the Layout, not by hard-coding the id.

### Events and effects

```ts
type RouterEvent =
  | { type: 'PRESS'; pos: Pos }
  | { type: 'WORK_START' }
  | { type: 'WORK_END' }
  | { type: 'KEYS_LOST' }                    // a key of the open drawer disappeared (R4.6)
  | { type: 'AUTO_CLOSE'; drawer: DrawerId };// auto-close condition fired (R4.9)

type Effect = { type: 'RUN'; action: ActionId } | null;

function route(s: RouterState, e: RouterEvent, layout: Layout, phase: number): [RouterState, Effect];
```

`route` has no I/O and no clock.

### Transition rules

```mermaid
stateDiagram-v2
  [*] --> Home
  Home --> Drawer: PRESS opener (available)
  Drawer --> Home: PRESS BACK (0,0)
  Drawer --> Home: KEYS_LOST or AUTO_CLOSE(d)
  Home --> Working: WORK_START
  Drawer --> Working: WORK_START
  Working --> SessionsDrawer: PRESS live opener (Phase 2)
  SessionsDrawer --> Working: PRESS BACK
  SessionsDrawer --> Working: KEYS_LOST or AUTO_CLOSE
  Working --> Home: WORK_END
  SessionsDrawer --> Home: WORK_END
  Working --> Working: PRESS Stop (effect RUN stop)
  Drawer --> Drawer: PRESS leaf action (effect RUN)
  Home --> Home: PRESS action key (effect RUN)

  state Drawer {
    [*] --> open
  }
```

Precise rules, in order of evaluation:

1. `WORK_START`: `{mode: 'working', drawer: null}` if `mode` was `idle`. If `mode` is already `working`, the state does not change (so a second hook cannot close the Sessions drawer).
2. `WORK_END`: `{mode: 'idle', drawer: null}` from any state (R5.6).
3. `KEYS_LOST`: `drawer = null`, `mode` unchanged.
4. `AUTO_CLOSE(d)`: if `drawer == d` then `drawer = null`, else no change.
5. `PRESS pos`, with `key` = the key at `pos` on the current page (home or the open drawer):
   - `key` is unavailable or `empty`: no change, no effect.
   - Drawer open and `key.kind == 'back'`: `drawer = null`.
   - `mode == 'working'` and no drawer: the press is accepted only if `key.excludeFromAnimation`. Otherwise no change, no effect (R5.7). An accepted opener opens its drawer. An accepted action returns `RUN`.
   - `mode == 'idle'` and no drawer, `key.kind == 'opener'`: open the drawer.
   - `key.kind == 'action'`: return `RUN key.action`, state unchanged. The drawer stays open (R5.10). The Stop action and prompt actions change state only through later hook events.
   - `key.kind == 'stat'`: `RUN key.action` (refresh).

Because `PRESS` is the only path from hardware to behavior, and the open drawer defines which page a press belongs to, drawer input priority (R4.4) holds without any per-action check.

### The view: what each position shows

`resolveView(state, layout, phase)` is pure and returns a 15-entry array:

```ts
type Cell = { kind: 'key'; key: KeyDef; page: 'home' | DrawerId }
          | { kind: 'scene' };
```

- Drawer open: every cell is `{kind:'key'}` from that drawer. No scene cell exists, so the scene cannot overwrite a drawer (fixes the beam race, R4.3).
- Working, no drawer: a cell is `{kind:'key'}` (home key) if the key is `excludeFromAnimation` **and** available, otherwise `{kind:'scene'}`. In Phase 1 the Sessions position is unavailable, so it shows a scene tile (R9.3).
- Idle, no drawer: all cells are home keys.

The scene is "running" exactly when the view contains at least one `scene` cell. The Renderer starts or stops the scheduler from that fact; no component sets a "running" flag by hand.

### Extension points for `phantomdeck-cli` (R4.9, R4.10, R27)

- `DrawerRegistry.contribute(id, page)` replaces the page of a drawer at start-up. It runs the same validator (BACK at index 0, 15 entries, unique ids). The `kiro-cli` stub page is the default.
- `DrawerRegistry.setAutoClose(id, predicate)` registers a predicate over a small snapshot. After every state change the store evaluates the predicates for the open drawer and dispatches `AUTO_CLOSE`. The core registers none.
- Contributions happen before the first `DeckStore` event, so the Router always sees a validated, immutable layout.

## State flow: hook-driven working, idle and health

### Hook events to the work flag

```mermaid
sequenceDiagram
  participant K as Kiro hook
  participant S as HookServer
  participant T as WorkTracker
  participant D as DeckStore
  participant R as Router
  participant V as Renderer
  participant H as HealthReader

  K->>S: POST /v1/hook/prompt-submit (stdin JSON)
  S->>S: Host, Origin, method, size, JSON, session id checks
  S->>T: SUBMIT(sessionId, now)
  T-->>D: workActive = true, healthSession = sessionId
  D->>R: WORK_START
  R-->>D: {working, null}
  D->>V: render(resolveView)
  D->>H: readNow(sessionId)
  H-->>D: health, mood
  V->>V: scene starts (mood normal until the read returns)
  K->>S: POST /v1/hook/agent-stop
  S->>T: STOP(sessionId)
  T-->>D: workActive = false
  D->>R: WORK_END
  R-->>D: {idle, null}
  D->>V: render(home), scene stops, keys restored
```

### WorkTracker (R7, R10)

A pure state holder with an injected `now`.

```ts
interface WorkState {
  sessions: Map<SessionId, { deadline: number }>;
  suppressUntil: number;          // Stop suppression window
  lastSubmitted: SessionId | null;
}
type WorkEvent =
  | { type: 'SUBMIT'; id: SessionId; now: number }
  | { type: 'STOP_HOOK'; id: SessionId; now: number }
  | { type: 'STOP_KEY'; now: number }
  | { type: 'ACTIVITY'; id: SessionId; now: number }   // messages.jsonl grew
  | { type: 'TICK'; now: number };                     // expiry sweep, every 5 s
```

Rules:

- `SUBMIT`: if `now < suppressUntil`, ignore. Otherwise set `deadline = now + inactivityTimeout` and `lastSubmitted = id`.
- `STOP_HOOK(id)`: delete `id`. An unknown id is a no-op (R7.6).
- `STOP_KEY`: clear all sessions, `suppressUntil = now + 5000` (R7.5).
- `ACTIVITY(id)`: if `id` is working, refresh its deadline.
- `TICK`: delete sessions with `deadline <= now` (R7.4, R10.6).
- `workActive = sessions.size > 0`. `healthSession` = `lastSubmitted` if still present, else the most recently refreshed remaining session (R10.4).

`DeckStore` compares `workActive` before and after each event and emits `WORK_START` or `WORK_END` only on a change. Duplicate hook deliveries (workspace copy plus global copy, R8.9) therefore only refresh a deadline.

**Missing session id.** If a hook format carries no stdin (Open Question 3), the server records the session as `'unknown'`. One anonymous session is tracked and health falls back to the newest `sess_*` file (R11.5).

### PromptGuard (R7.7, R7.8)

Owned by the `ActionRunner`, not by the Router. Flows that send a prompt are tagged `submitsPrompt`. After such a flow finishes sending, the guard arms for 4000 ms. While armed, other `submitsPrompt` flows are dropped silently. A `SUBMIT` event disarms it. If the 4000 ms pass without `SUBMIT`, it disarms and logs one warning that the hooks may not be installed. The guard changes no screen state, so there is no optimistic working.

### Health, mood and Stats (R11, R12, R26)

```mermaid
flowchart TD
  A[sessionId from WorkTracker] --> B[Locator: find sess dir]
  B --> C{file known?}
  C -- no --> U[health unknown -> normal]
  C -- yes --> D[stat: mtime, size]
  D --> E{changed since cache for this path?}
  E -- no --> F[cached health]
  E -- yes --> G[read from saved offset to end]
  G --> H[split lines, keep partial remainder]
  H --> I[update usage and media in cache entry]
  I --> J[ACTIVITY event to WorkTracker]
  F --> M[mood from usage and media]
  I --> M
  M --> N[DeckStore: scene mood]
```

- **Locator.** The hook's session id is validated by `session-id.ts` (`/^[A-Za-z0-9_-]{1,128}$/`, so no `/`, `.` or `..`). The locator reads `~/.kiro/sessions`, and for each workspace directory checks `<ws>/<id>/messages.jsonl` and `<ws>/sess_<id>/messages.jsonl`. It does not compute the workspace hash. Found paths are cached per session id. A miss is retried on the next poll at most every 3 s. Whether the hook id already contains the `sess_` prefix is verified in the first spike; the two candidates cover both.
- **Fallback.** With no session id, the locator scans `sess_*` directories and takes the newest `messages.jsonl` by mtime. With an id that is not found, health is unknown and the mood is `normal`. The reference fell back to the newest file even when an id was given, which could show another session's health.
- **Parser** (`parser.ts`) is a pure function over a chunk of text: it returns the last `contextUsage` percentage seen and the number of `user` images in the chunk, and ignores blank or malformed lines. The reader adds chunk results.
- **Incremental reader** (`reader.ts`) keeps, per absolute file path, `{mtimeMs, size, offset, remainder, usage, media}`. On a poll it stats the file. If `size < offset` the file was truncated, so it resets the entry and re-parses. Otherwise it reads only the bytes from `offset`, prepends `remainder`, parses complete lines, and keeps the last partial line in `remainder`. This bounds the work for large files (R11.6) and keeps each session's values separate (R11.4).
- **Polling.** While `workActive`, the reader polls `healthSession` every 3000 ms and reads once on `WORK_START`. While the Stats drawer is open, it polls its session too (R26.6). It never polls otherwise.
- **Mood** (`mood.ts`):

```ts
const sev = (v: number, worried: number, onfire: number): 0 | 1 | 2 =>
  v >= onfire ? 2 : v >= worried ? 1 : 0;
export const mood = (ctx: number, media: number, t = THRESHOLDS): Mood =>
  (['normal', 'worried', 'onfire'] as const)[
    Math.max(sev(ctx, t.ctxWorried, t.ctxOnfire), sev(media, t.mediaWorried, t.mediaOnfire))];
// THRESHOLDS = { ctxWorried: 60, ctxOnfire: 75, mediaWorried: 50, mediaOnfire: 70 }
```

The reference called the top level `critical`. Here it is `onfire`.

- **Stats session** (R26.9): the `healthSession` if one exists, else the last session that sent a hook event, else the newest by mtime. Credits sum `usage_summary` records (`payload.promptTurnSummaries[].usage`) with the same incremental reader, extended by one accumulator. Model reads `modelId` from the session's `session.json` once per poll when its mtime changes. Unknown values draw `--`.

## Hook server (R6, R8)

### Binding and routes

```ts
const server = http.createServer(handler);
server.listen(config.httpPort, '127.0.0.1');     // host is always explicit
```

| Method and path | Effect | Body |
|---|---|---|
| `POST /v1/hook/prompt-submit` | `SUBMIT` | hook JSON from stdin, may be empty |
| `POST /v1/hook/agent-stop` | `STOP_HOOK` | hook JSON from stdin, may be empty |
| `GET /v1/health` | none | answer: `{"status":"ok"}` only |

### Request pipeline

Each check runs in order and ends the request on failure. No check depends on a later one.

1. `Host` header must equal `127.0.0.1:<port>` or `localhost:<port>`, else 403 (rebinding, R6.6).
2. If the request has an `Origin` header, 403 (R6.5). This applies to every route and every method.
3. Unknown path: 404.
4. Method check: a state route with any method but POST gets 405 with `Allow: POST` (R6.3). GET on a state route can never reach the handler (R6.4).
5. Read the body with a 64 KiB cap, counting bytes while streaming. Over the cap: 413 and the socket is destroyed.
6. Parse JSON if the body is non-empty. Parse error: 400. Empty body is allowed.
7. Extract `session_id`. If present and it fails the pattern: 400 (R6.9). If absent: `'unknown'`.
8. Call the tracker. Answer 204 with no body.

Handler exceptions are caught at the top, logged at warn level without the body, and answered with 500. Port in use (`EADDRINUSE`): `listen` error is logged once, the server stays unstarted, and the rest of the plugin runs (R6.11).

Nothing logs a request body. The session id is logged at debug only (R29.6).

### Hook definition and install (R8)

`.kiro/hooks/phantomdeck-hooks.json` is shipped in the global v1 format observed in `~/.kiro/hooks/mxkiro-bridge.json`, with two hooks:

```json
{
  "version": "v1",
  "hooks": [
    { "name": "phantomdeck-working", "trigger": "UserPromptSubmit",
      "action": { "type": "command",
        "command": "curl -s -m 2 -X POST --data-binary @- http://127.0.0.1:__PORT__/v1/hook/prompt-submit >/dev/null 2>&1; exit 0" },
      "timeout": 5, "enabled": true },
    { "name": "phantomdeck-idle", "trigger": "Stop",
      "action": { "type": "command",
        "command": "curl -s -m 2 -X POST --data-binary @- http://127.0.0.1:__PORT__/v1/hook/agent-stop >/dev/null 2>&1; exit 0" },
      "timeout": 5, "enabled": true }
  ]
}
```

The hook forwards its raw stdin to the server, which extracts `session_id`. This reads `session_id` from stdin like the existing hook does, without needing Python (R8.5). `curl` sends no `Origin` header. The literal address avoids the `localhost` to `::1` resolution problem (R8.6).

`install-hooks.ts`:

- Reads the port from the config file, replaces `__PORT__`, and writes `~/.kiro/hooks/phantomdeck-hooks.json`.
- Touches only that file. It lists nothing else in the directory and never opens `mxkiro-bridge.json` (R8.3).
- Refuses to overwrite a file of that name whose hooks do not all start with `phantomdeck-`.
- Is idempotent (compares content before writing), supports `--dry-run` and `--uninstall` (R8.4).
- Prints each action it took.

**Open dependency (Open Question 3).** Whether the IDE reads the v1 JSON from the workspace `.kiro/hooks` and whether a `.kiro.hook` file passes stdin is unverified. Spike S1 tests both formats with a harmless local listener. The result decides whether the repo also ships a `.kiro.hook` pair (R8.8). The server already accepts both (empty body means session `unknown`).

## Scene library and scheduler (R13, R14)

### Scene function

```ts
export type Mood = 'normal' | 'worried' | 'onfire';
export interface SceneEntry { F: number; H: number; N: number; holdAfter: [number, number] }
export interface SceneLibrary {
  frameCount(m: Mood): number;                       // loop positions N, >= 1, read from scenes.json
  tile(m: Mood, row: Row, col: Col, frame: number): ImageData | undefined;
}
export const sceneFrame = (frame: number, n: number) => ((frame % n) + n) % n;

// loop-layout.ts: loop position -> stored frame index (R13.18, R13.19)
export function storedFrame(p: number, e: SceneEntry): number {
  const [a, b] = e.holdAfter, h = e.H;
  if (p <= a) return p;               // up to the first clean frame (a = 0: position 0 is the clean frame)
  if (p <= a + h) return a;           // hold 1: repeat the first clean frame
  if (p <= b + h) return p - h;       // slide-in, mirrored pass, fade to the second clean frame
  if (p <= b + 2 * h) return b;       // hold 2: repeat the second clean frame
  return p - 2 * h;                   // slide-in, forward pass, wrap-around fade to the first clean frame
}
```

`SceneLibrary` reads `imgs/generated/scenes/scenes.json`. The build writes, per mood, `{ F, H, N, holdAfter: [0, b] }`. `F` is the stored frame count, which the build computes from the variable in-between counts of the pairs (see the build pipeline), `N = F + 2H` is the loop position count the player plays, and `a` and `b` are the stored indices of the first clean frame (always 0, the start of the loop) and of the second clean frame (between the mirrored pass and the forward pass). The library derives its position to stored frame mapping only from these values with `storedFrame`, and never recomputes H from its own interval (R13.19). When loading a mood it checks `F + 2H == N`, `a == 0`, `0 < b < F` and `N >= 1`. If any check fails, it refuses that mood, logs one error, and the scheduler treats that mood's tiles as missing (R14.6). `frameCount(m)` returns N, and `sceneFrame` wraps at N (R14.1). Files are named `frame-FF-tile-TT.png` by stored index `0 .. F-1`; hold positions have no files of their own, they reuse the tile of the clean stored frame `a` or `b` (R13.18). The library does not know which frames are mirrored, blended, slid in or clean. `tile` loads a file lazily on first use as a base64 data URI into a `Map` keyed by stored index, so the 12 held ticks cost no extra read or memory (R14.7).

**Preload and memory.** The hold adds no stored files: the stored set is 15 x F tiles per mood, and the 24 hold positions per mood only raise N. The real build with the previous constants (83 ms, `PX_PER_FRAME` 55, no slide-in) produced F = 42 stored frames per mood, 630 tile files per mood, 1,890 in total, and 22 MB on disk (measured). With the new constants (`PX_PER_FRAME` 44 and the slide-in frames) expect roughly 1.25 times more frames per mood, so about 2,400 tile files and about 28 MB on disk. That factor is an estimate; the build prints the real F per mood, the tile count, the total size and the largest tile, and the design takes its numbers from that output. The disk size gives about 12 KB per tile. With 33 % for base64, the cache of all moods is then about 37 MB for the new set. That is also an estimate from disk size, not a measurement of the running plugin; spike S2 measures it. Loading everything at `WORK_START` would cost about 2,400 file reads right when the scene must start. Decision: on `WORK_START` the library preloads **the current mood only**, in loop-position order (mapped to stored frames, each stored frame once) and yielding to the event loop between frames, so the scene can start at once (`tile` also loads on demand if the tick gets ahead of the preload). After the current mood is complete, the other two moods preload in the background in the same way. Loaded tiles are kept for the life of the plugin, so each file is read once (R14.7). If a mood switch happens before its preload finishes, the missing tile is handled by R14.6 (the key keeps its current image, one log line), never a blank. If S2 shows the memory use is too high, the fallback is to drop the cache of moods not used for a while; that is not needed now.

The scene is the pure composition `tile(mood, row, col, storedFrame(sceneFrame(frame, frameCount(mood)), entry(mood)))` (R14.1).

### Scheduler

```ts
interface SchedulerDeps {
  clock: { setInterval(fn: () => void, ms: number): Handle; clearInterval(h: Handle): void };
  library: SceneLibrary;
  deck: DeckPort;
  getView(): { epoch: number; sceneCells: Pos[] };   // from the Renderer
  getMood(): Mood;
}
```

- **Start** (view gained scene cells): `frame = 0`, `setInterval(tick, intervalMs)`. `intervalMs` is `config.sceneFrameIntervalMs`, default 66 (R14.12). The pause length does not come from this field; it is the build's H (R13.19). The counter is reset on every start, so every start begins at loop position 0, whatever the mood and wherever the previous scene stopped. This covers the start at work start and the restart after the Sessions drawer closes and BACK returns to the working screen (R14.1, R14.11). A mood change does not reset the counter. Position 0 always maps to the first clean frame, so the first tick of every scene puts the plain background tile on each animated key, the scene rests on it for H more ticks, and then the first pass slides in. That tile is the intended clean frame, not a blank or cleared key.
- **Tick**:
  1. Read `{epoch, sceneCells}` from the Renderer. Remember `epoch`.
  2. If a previous tick's writes are still pending, return (skip, no queue, R14.8).
  3. For each `pos` in `sceneCells` (never a Live key, never off-grid): `img = library.tile(getMood(), pos, frame)`. A held loop position is an ordinary tick: `tile` maps it to the clean stored frame of the held pass and the same `setImage` is issued, with the same skip and epoch rules (R14.15). If `img` is missing, keep the key's current image and log once (R14.6). Else `deck.setImage(pos, img)` after checking `renderer.epoch === epoch` immediately before the call (R14.9).
  4. `frame += 1`.
- **Mood change.** The next tick calls `getMood()` and uses the new mood with `frame mod newCount`, where the new count is that mood's N. Moods have different N, so the pass and direction can jump on a switch; that is acceptable because every issued image is still a valid tile. No tick clears or blanks a key, so a switch shows a normal tile of the new mood (R14.5). The same `frame` counter continues, which keeps the ghost motion going.
- **Stop** (view lost its scene cells): `clearInterval`. The Renderer has already incremented `epoch` and drawn the new view, so any tick that is mid-loop fails its epoch check on the next `setImage` and issues nothing more (R14.9).

### Exclusion and restore rules

**The scheduler logic does not change for the alternating loop.** The tick, the skip rule, the epoch check, the mood switch and the restore rules are as before. Only the frame data (stored frames F from the variable in-between counts and the slide-in frames, loop positions N = F + 2H, loop start on the clean frame) and the fixed interval (66 ms) change. 133 ms was measured on the owner's deck without skipped frames; 66 ms is unmeasured, and spike S2 (task 11.4) measures it. If the deck cannot keep up, the skip rule (R14.8) drops ticks instead of queuing, and the fallback is the interval of 83 ms with `PX_PER_FRAME` = 55, a change of the two constants and a rebuild (R14.14). A drop during the pause is harmless, because held ticks repeat one image.

The scheduler does not know about Sessions or Stop. It receives `sceneCells` from `resolveView`, which excludes Live keys. This puts the exclusion in one place (R9.2, R14.2).

When a view changes, the Renderer applies this algorithm:

1. `epoch += 1`.
2. For every position, compute the new cell. For `key` cells, call `setImage(pos, imageFor(key))` and `setTitle(pos, '')`. For `scene` cells, do nothing yet; the scheduler draws on its next tick, and the first tick runs immediately after start.
3. If the new view has scene cells and the scheduler is stopped, start it. If it has none and the scheduler is running, stop it.

Rendering the key cells **after** the epoch bump and before any new scene tick is what removes the race between a drawer opening and a running beam.

**Keys that appear later (R4.7, R14.10).** `SlotAction.onWillAppear` registers the key with the `KeyRegistry` (with its coordinates) and calls `renderer.renderPosition(pos)`, which resolves the cell for the current state: the scene tile of the current frame if the cell is `scene`, the drawer image if a drawer is open, the home image otherwise. A key that appears in the middle of a scene therefore never shows a stale frame, and a frozen frame cannot survive a stop.

**Keys that disappear (R4.6).** `onWillDisappear` removes the key from the registry. If a drawer is open, the store dispatches `KEYS_LOST`. Page switches in the Stream Deck app make all 15 keys disappear and reappear; the drawer closes, the working state is untouched, and on return each key renders its cell for the current state.

### DeckPort

```ts
interface DeckPort {
  setImage(pos: Pos, image: string): Promise<void>;   // data URI or SVG string
  setTitle(pos: Pos, title: string): Promise<void>;
  showOk(pos: Pos): Promise<void>;
  showAlert(pos: Pos): Promise<void>;
  visiblePositions(): Pos[];
}
```

The plugin implements it over the `KeyRegistry`. Tests implement it with a recording fake. All calls go through one WebSocket to the Stream Deck app in order, so "no call issued after restore" (checked by epoch) means no late frame lands after the restore. Spike S2 confirms this on hardware while measuring the frame rate; if the app reorders calls, a per-key promise chain is added to `DeckPort` without changing callers.

## Asset build pipeline (R3, R13)

`build-assets.ts` is a Node script using `sharp` (dev dependency). Input: `assets/`. Output: `packages/streamdeck-plugin/com.phantomdeck.deck.sdPlugin/imgs/generated/` (listed in `.gitignore`, not committed). It never opens an `assets/` file for writing.

### Key icons

For each `assets/icons/<name>.png` referenced by the Layout: `resize(144, 144, { kernel: 'lanczos3' })`, write `generated/keys/<name>.png` with fixed PNG settings (compression level, no metadata). Unreferenced files are reported as warnings, so a new icon is not silently unused.

### Scenes

For each mood directory, in file-name order, the script runs the steps in this order (R13.1, R13.9 to R13.20):

```mermaid
flowchart LR
  A[S source frames ~1024x573] --> B[1 trim border artifacts]
  B --> C[2 normalize to 720x432]
  C --> D[3 correct background drift per scene]
  D --> T[background target = per-scene median]
  D --> E[4 rotated base sequence: clean, mirrored pass, clean, forward pass]
  T --> E
  E --> I[5 per pair: shift dx and k, fade, or slide-in entry]
  I --> F[6 slice every stored frame into 15 tiles 144x144]
  F --> G[7 write generated/scenes/mood/frame-FF-tile-TT.png]
  G --> H[scenes.json: F, H, N, holdAfter per mood + contact sheet preview]
```

1. **Trim.** For each edge, move inward up to 6 px while the mean luminance of that pixel line is below 24 (of 255), and cut that many pixels. The cap keeps real dark scene content from being eaten. Each frame is trimmed independently because artifact width varies by 1 to 2 px.
2. **Normalize to 720x432.** The trimmed frames are about 1.78:1 and the deck is 5:3 (1.67:1). Two modes, same output size:
   - `cover` (default): scale to height 432 and center-crop the width to 720. It loses about 6 % of the width.
   - `letterbox`: scale to width 720 and add bars filled with the frame's own sampled background color.
   The mode is a build flag, applied to all scenes (R13.3). The script writes a contact sheet of all 17 source frames in both modes so the owner can pick by eye (Open Question 5). The ghost moves left to right, so I expect cropping to clip its entry and exit, but I have not seen all frames.
3. **Background correction.** For each normalized frame, take the mean RGB of four 24x24 patches at the corners and use the median across the four as that frame's background `B_f`. The scene target is the per-channel median of `B_f` across the scene's frames. Each frame gets a per-channel offset `target - B_f` applied with `sharp.linear(1, offset)`. Using the median of four patches rejects a patch that happens to hold the pumpkin or the ghost. **Tolerance:** after correction, the per-channel difference of `B_f` between any two frames of a scene must be at most 2 of 255. The script re-measures and exits with an error above that (R13.4). Correction runs before mirroring and dissolving, so the loop inherits one background color and the junctions do not flicker. The step also keeps the scene target (the per-channel median of the `B_f` values) for step 4.
4. **Rotated base sequence with a clean frame per pass (R13.9, R13.10).** From the S corrected frames `F_0 .. F_(S-1)` the script builds the forward pass `F_0 .. F_(S-1)` and the mirrored pass `M_0 .. M_(S-1)` with `M_i = flipH(F_i)`, in the same order (`sharp.flop()`). It also creates one **synthetic clean background frame** `C`. `C` is a uniform 720x432 frame whose color is the scene target of step 3 (the per-channel median rounded to an integer), so it matches the corrected background of every frame of that scene and needs no further correction. The loop is **rotated so that it starts on a clean frame and its first pass is the mirrored one**, which moves right to left. The cyclic base sequence is `C, M_0 .. M_(S-1), C, F_0 .. F_(S-1)` with M = 2(S + 1) frames and M consecutive pairs, wrap-around included. The last source frame of a pass, which still holds faint dust or residue, is the **dust frame**; the pair (dust frame, `C`) is a fade. The stored index of the first `C` is 0 and the stored index of the second `C` is `b`.
5. **In-between counts, fades and slide-in entries (R13.10 to R13.20).** The M pairs fall into three groups:
   - **In-pass pairs** (S - 1 per pass, 2(S - 1) per mood): for one pass, the script first estimates `dx_n = estimateShift(A_n, B_n, { dxMax: DX_MAX })` for every in-pass pair of that pass, in order. A usable shift (`dx != 0` after the margin rule) is kept. A rejected pair (`estimateShift` returned 0) gets a substitute shift from `substituteShifts(shifts)`, which runs once per pass over the whole list of estimated shifts: the integer mean of the nearest earlier and the nearest later usable in-pass pair of the same pass, rounded half away from zero, or the one neighbour if only one exists. The creatures move steadily within a pass, so the neighbours' shift is a better guess than no motion. Only when a pass has no usable pair at all do the zeros stay, and those pairs get `k = K0` and a plain cross-dissolve. The script then sets `k = pairInBetweens(shift)` with the final shift, so a substituted pair gets `k = max(1, round(abs(shift) / PX_PER_FRAME) - 1)` like a measured one, and the moving content advances about `PX_PER_FRAME` = 44 px per image whatever its distance. The in-betweens are `interpolate(A, B, i, k, shift)` for `i = 1 .. k`, with the substitute shift for a rejected pair (R13.17). The build prints, per pass, the estimated shifts and the final shifts, and marks substituted pairs.
   - **Fade pairs** (called pass-end junction pairs in R13.11; the pair from the last frame of a pass to a clean frame, two per mood, the wrap-around from the last forward frame to the first `C` included): no search; `dx = 0`, `k = K0` (R13.15), a plain cross-dissolve with K0 = 2 in-betweens. The stored frame that directly precedes each clean frame is therefore a dissolve toward it.
   - **Entry pairs** (called entry junction pairs in R13.11; the pair from a clean frame to the first frame of the next pass, two per mood: `C` to `M_0` and `C` to `F_0`): no search and no cross-dissolve. The first frame of the pass slides into the deck from outside. `slideIn(frame, direction, bg, threshold)` finds the bounding box of the creatures, derives the start shift D, and returns the k in-between frames with `k = slideInCount(D)`; the direction is `fromRight` for the mirrored pass and `fromLeft` for the forward pass. See `slideIn` below. The in-betweens are plain translations of the pass's first frame, not blends with `C`, because a blend would fade the creatures in instead of moving them.
   All of this runs on full 720x432 frames in memory, before slicing. The stored loop is the base sequence with the in-betweens of each pair placed after its first frame, so the number of stored frames is `F = sum over all M pairs of (1 + k_n)`, clean frames included. F depends on the measured shifts and on the entry distances, so it is not a fixed multiple of S. The stored index of the first clean frame is `a = 0` and that of the second is `b`, the start of the entry pair of the forward pass. Nothing is written to `assets/`. The hold (step 7) does not add stored frames.
6. **Slice.** `extract({ left: col*144, top: row*144, width: 144, height: 144 })` for the 15 positions of every one of the F stored frames. Tile index is `row*5 + col` (R13.5, R13.12). The 15 tiles of a clean frame are uniform tiles of the scene target color.
7. **Write and hold layout.** The script writes `generated/scenes/<mood>/frame-FF-tile-TT.png` with `FF` the stored frame index `0 .. F-1`, and `scenes.json`. It computes `H = holdFrames(SCENE_PAUSE_MS, SCENE_FRAME_INTERVAL_MS)` once (800 / 66 = 12.12, so H = 12), takes `b` from the position of the second clean frame in the stored loop (`a` is 0), and sets `N = F + 2H`. The player plays positions `0 .. N-1`: stored frame 0 (the clean frame), then H positions that repeat stored frame 0, then stored frames `1 .. b`, then H positions that repeat stored frame `b`, then stored frames `b+1 .. F-1` (R13.18). The held frame is a clean frame, and the hold sits before the slide-in frames that follow it. The sequence is: the deck rests on the plain background, the mirrored pass slides in from the right and runs right to left, the dust fades to a clean background, the deck rests again, the forward pass slides in from the left and runs left to right, the dust fades, and the loop returns to position 0. A mood with zero source frames is a build error with a clear message (R13.2). Any S of at least 1 is accepted.

#### Motion-compensated in-betweens (`scripts/scenes/motion.ts`)

The module holds ten pure functions. Five work on raw RGBA buffers (`{ width, height, data: Uint8Array }`) and five on numbers (`pairInBetweens`, `slideInCount`, `substituteShifts`, `blendWeight`, `coverage`). It imports no `sharp` and does no I/O, so tests run it on synthetic frames. It imports `PX_PER_FRAME`, `SCENE_INBETWEEN_FRAMES_FALLBACK` (K0) and `FOREGROUND_THRESHOLD` from `scene/constants.ts`.

```ts
export const DX_MAX = 360;            // half the 720 px frame width (R13.15)
export const SAD_MARGIN_PERCENT = 5;  // use the shift only if SAD(best) is >= 5 % lower than SAD(0) (R13.17)
export const HALF_WINDOW_NUM = 1, HALF_WINDOW_DEN = 8; // HALF_WINDOW = 1/8 (R13.16)
export const BOUNDARY_GUARD = 2;      // columns next to an uncovered strip that count as uncovered (R13.16)
// FOREGROUND_THRESHOLD = 48 is imported from scene/constants.ts: summed |dR|+|dG|+|dB| to the
// background above which a pixel is foreground (used by foregroundBox and by interpolate)
export type SlideDirection = 'fromRight' | 'fromLeft';

estimateShift(a: Frame, b: Frame, o: { dxMax: number }): number
substituteShifts(shifts: number[]): number[]   // estimated shifts of one pass in order, 0 = rejected
pairInBetweens(dx: number): number    // in-between count k of one pair
warpHorizontal(frame: Frame, dx: number, backgroundColor: Rgb): Frame   // used by slideIn
coverage(width: number, shift: number, guard: number): { from: number; to: number }
blendWeight(i: number, m: number): number   // wB on the 0..256 scale, t = i / m (m = k + 1)
interpolate(a: Frame, b: Frame, i: number, k: number, dx: number,
            bgA: Rgb, bgB: Rgb): Frame
foregroundBox(frame: Frame, bg: Rgb, threshold: number): { minX: number; maxX: number } | null
slideInCount(distance: number): number   // in-between count k of one entry pair
slideIn(frame: Frame, direction: SlideDirection, bg: Rgb, threshold: number):
  { distance: number; k: number; frames: Frame[] }
```

**`estimateShift`.** Deterministic search for the integer `dx` that minimizes `SAD(warpHorizontal(a, dx), b)`:

1. Convert both frames to grayscale with the integer formula `(77 R + 150 G + 29 B) >> 8`. The grayscale frames keep the full resolution of 720x432. There is no downscaling.
2. Exhaustive search: for every integer `dx` from `-dxMax` to `+dxMax` (-360 to +360 for DX_MAX = 360, 721 candidates), compute the SAD of `a` shifted by `dx` against `b` over every 4th row (rows 0, 4, 8, ..., 108 rows) and all 720 columns. Columns that the shift leaves uncovered are filled with the corner background value of the grayscale frame, as in `warpHorizontal`. There is no coarse stage and no refinement stage, so no candidate is skipped.
3. Tie rule: lowest SAD wins; on equal SAD the smaller `|dx|` wins; on equal `|dx|` the negative value wins (R15).
4. Margin rule (unchanged): if the best `dx` is 0, or `SAD(best) * 100 > SAD(0) * (100 - SAD_MARGIN_PERCENT)` (the gain is below 5 percent), return 0. Returning 0 marks the pair as rejected. It does not lead straight to the cross-dissolve: `substituteShifts` (below) may give the pair a substitute shift first (R13.17).

SAD sums of absolute grayscale differences in a 32-bit-safe accumulator (the maximum is 255 x 108 x 720, about 19.8 million). The row sampling is part of the definition of the criterion and is fixed, so the result is deterministic. The sampled rows are compared across all columns, including the columns that a shift leaves uncovered; this keeps the criterion of R13.15 literal for the sampled rows.

**Finding that led to the exhaustive search.** The earlier version searched a 4x downscaled grayscale copy (180x108) over -90..+90 and refined by +-4 px at full resolution. An independent full-resolution brute-force search over -360..+360 with background fill (every other row, mirrored pass, measured on the real assets) disagreed with that production search on several pairs:

| Scene, pair | Production (coarse + refine) | Brute force |
|---|---|---|
| normal 4->5 | 0 (rejected) | -128, 42 percent SAD gain |
| normal 5->6 | -184 | -88, 18 percent gain |
| worried 2->3 | -251 | -234 |
| worried 4->5 | -258 | 0 (0 percent gain, no usable shift) |

The other pairs agreed within 1 to 2 px. The coarse search finds wrong minima, because a large faint object dominates the downscaled SAD while a small high-contrast object decides the true minimum. The substitute-shift rule then fixed only one of the visible double images: in the normal scene, stored frames 28 to 30 (pair 4->5) still showed a faded second pumpkin, because the substituted shift (196) was not the pumpkin's real displacement (about 128). The owner saw two jumps where the pumpkin nearly vanishes at the right and at the left of the deck. Searching exhaustively at full resolution removes the cause. These numbers were measured by the independent search; they are not production output of the new function.

**`substituteShifts(shifts)`.** Input: the estimated shifts of the in-pass pairs of one pass, in pass order, where 0 means `estimateShift` rejected the pair. Output: an array of the same length in which every rejected entry is replaced and every usable entry is unchanged.

```ts
export function substituteShifts(shifts: number[]): number[] {
  return shifts.map((s, n) => {
    if (s !== 0) return s;
    const prev = lastNonZeroBefore(shifts, n);   // nearest earlier usable shift, or undefined
    const next = firstNonZeroAfter(shifts, n);   // nearest later usable shift, or undefined
    if (prev !== undefined && next !== undefined) return roundDiv(prev + next, 2);
    return prev ?? next ?? 0;                    // one neighbour, or none: the zero stays
  });
}
```

Rules:

1. Neighbours are looked up in the **input** array, never in the output, so substituted values do not feed each other and the order of processing does not matter.
2. With two neighbours the substitute is `roundDiv(prev + next, 2)`, the integer mean rounded half away from zero (the one rounding rule of the module). With one neighbour it is that neighbour's shift.
3. If the pass has no usable pair, every entry stays 0 and the pairs use the cross-dissolve with K0 in-betweens.
4. The function is called once per pass, on that pass's in-pass pairs only. It never sees fade or entry pairs and never mixes the mirrored and the forward pass. The mirrored pass uses the shifts estimated on the mirrored frames, so its signs are already mirrored.

Examples: `[-103, -162, -207, 0, -184]` gives `[-103, -162, -207, -196, -184]` (the mean of -207 and -184 is -195.5, which rounds half away from zero to -196). `[0, 0, 0]` stays unchanged. `[0, 100, 0]` gives `[100, 100, 100]`.

**Motivating example.** With the earlier coarse search, the shifts produced for the mirrored pass of the normal scene were -103, -162, -207, 0 and -184 (reported by the owner's build run). The fourth pair was rejected by the margin rule, and with the plain cross-dissolve it showed both creatures twice at a spot where all neighbouring pairs move left by 100 to 200 px per pair. The substitute shift of -196 kept the motion going through that pair, but it was the mean of two wrong neighbours: the independent brute-force search finds -128 for that pair (42 percent SAD gain) and -88 for the last pair, so the substitute did not match the pumpkin's real displacement and a faded second pumpkin remained. The substitution stays in the design for pairs whose best shift fails the margin (for example the worried pair 4->5, where the brute-force gain is 0 percent), but after the exhaustive search it is expected to be needed far less. The examples of `substituteShifts` below are function examples, not predictions of the real assets.

**`pairInBetweens(dx)`.** Returns the number k of in-between frames of one pair, so that the moving content advances at a constant speed per image:

```ts
export const pairInBetweens = (dx: number): number =>
  dx === 0 ? SCENE_INBETWEEN_FRAMES_FALLBACK                      // K0 = 2: no usable shift
           : Math.max(1, roundDiv(Math.abs(dx), PX_PER_FRAME) - 1);
```

With `m = k + 1` images per pair step, each image moves `abs(dx) / m` px. For `abs(dx)` of at least 66 px, `m = round(abs(dx) / 44)` and the step is between 33 and 55 px (0.75x to 1.25x of 44). For `abs(dx)` from 44 to 65 px, `k` is clamped to 1 and the step is `abs(dx) / 2`, 22 to 32.5 px (0.5x to 0.75x). Below 44 px the step is smaller still, and the pair is a short move, not a speed target. Fade pairs use K0 directly and entry pairs use `slideInCount`; neither calls this function. `roundDiv` is the integer rounding defined below, so no floating point enters.

**`warpHorizontal(frame, dx, bg)`.** Translates every row by `dx` columns (positive to the right). Columns that no source pixel covers are filled with `bg`, the frame's own background color `B_f` from step 3. `slideIn` uses it for the entry frames. `interpolate` does not call it (see below). `dx = 0` returns a copy. `|dx| >= width` returns an all-`bg` frame.

**`coverage(width, shift, guard)`.** Pure helper that returns the covered output columns of a frame of `width` columns translated by `shift` (positive to the right), as the half-open range `{ from, to }` (columns `from` to `to - 1`; an empty range has `from == to`). The guard applies only on the side where an uncovered strip lies inside the deck:

| shift | uncovered strip | result |
|---|---|---|
| 0 | none | `{ from: 0, to: width }`; no guard, because no strip exists |
| greater than 0 | columns `0 .. shift - 1` (left) | `{ from: min(shift + guard, width), to: width }` |
| less than 0 | columns `width + shift .. width - 1` (right) | `{ from: 0, to: max(width + shift - guard, 0) }` |

With `guard = 0` the result is the plain geometric coverage of the translation (the source columns that land inside the deck). With `guard = BOUNDARY_GUARD` the columns next to the strip count as uncovered, so an antialiased or dark edge pixel of the source frame never shows. Integers only; no state.

**`interpolate(a, b, i, k, dx, bgA, bgB)`.** With `m = k + 1`:

1. If `dx == 0`, the translations are both 0 and the result is the plain linear cross-dissolve with weight `i / m` for B. This is the K0 fallback of R13.17 and the pass-end fade; it does not use `blendWeight`, because those pairs have no motion to preserve. The blend is `out = floor((a x (m - i) + b x i + floor(m / 2)) / m)` per channel, unchanged. This is the case LP-6 checks.
2. Otherwise the shifts are `sA = roundDiv(dx * i, m)` for `a` and `sB = -roundDiv(dx * (m - i), m)` for `b`. The two translations place the moving content at the same interpolated position, `i / m` of the way from its place in `a` to its place in `b`. `interpolate` does not call `warpHorizontal` and fills nothing with a background color. It composites each output pixel by coverage (R13.16). With `W = 720`, `covA = coverage(W, sA, BOUNDARY_GUARD)` and `covB = coverage(W, sB, BOUNDARY_GUARD)`, the output pixel at column `x` takes its source pixel from column `x - sA` of `a` and column `x - sB` of `b`, and the rule per column is:
   - **Both cover** (`x` is inside `covA` and inside `covB`): apply the foreground-priority rule and, where it does not decide, the narrow-window weight (step 3).
   - **Only one covers:** copy that frame's source pixel unchanged. There is no blend and no background fill. A creature that leaves the deck therefore ends at the deck edge and not at a cut of a source frame.
   - **Neither covers:** recompute the two ranges with `guard = 0` for this column and apply the two rules above. This is the guard exception of R13.16: the guard never leaves a pixel uncovered by both frames.
   - **Still neither covers** (only possible when `|dx| >= W`): use the scene background color, `bgA` if `wB < 128` and `bgB` otherwise. The corrected backgrounds of one scene agree within the R13.4 tolerance. With `|dx| <= DX_MAX = 360` this case, and the guard exception before it, never occur, because one translation covers what the other leaves open (`sA - sB` is at most `|dx| + 1`, far below `W - 2 x BOUNDARY_GUARD`). The rule keeps the function total and deterministic for any input.

   For `dx > 0` the frame `a` is pushed right and leaves a strip at the left, so the leftmost columns of the output (up to `sA + BOUNDARY_GUARD`) come from `b` alone. The frame `b` is pushed left and leaves a strip at the right, so the rightmost columns (from `W + sB - BOUNDARY_GUARD`) come from `a` alone. For `dx < 0` the two sides swap.
3. In the columns that both frames cover, decide each pixel in two stages. The two source pixels are `a'` and `b'` of step 2, and `bgA` and `bgB` are the background colors of the frames they come from (the arguments of `interpolate`).
   - **Stage 1, foreground priority (R13.16).** `a'` is foreground if `abs(a'R - bgAR) + abs(a'G - bgAG) + abs(a'B - bgAB) > FOREGROUND_THRESHOLD` (48, strictly greater), and `b'` likewise against `bgB`. This is the same test that `foregroundBox` uses. If exactly one of the two is foreground, the output pixel is that source pixel, unchanged, whatever `wB` is.
   - **Stage 2, narrow-window weight.** If both or neither are foreground, blend with `wB = blendWeight(i, m)`, `wA = 256 - wB`, and per channel `out = (wA x a' + wB x b' + 128) >> 8`. Integers only.

   The alpha channel stays 255. Stage 1 is what keeps a creature that exists in only one of the two frames whole. Without it, the creature of `a` (the leaving ghost, absent from `b`) was shown in the columns only `a` covers, and in the columns both cover it was blended against the background of `b`, so it faded or vanished at the seam where the coverage of `b` starts. On the deck this was a white slab with a straight vertical edge inside the deck. With stage 1 the creature of `a` stays at full opacity across the seam, because the background pixel of `b` is not foreground, and it is cut only by the deck edge. The same holds for a creature that exists only in `b` (entering). In the columns that only one frame covers, the content of that frame shows at full opacity whatever `wB` is, and it is cut only by the deck edge. Content that is foreground in both frames but misaligned is the accepted cost: stage 1 shows the union of the two sprites for the pixels where only one of them is foreground (see "Known limit of the foreground priority"). Stage 2 decides only pixels where both pixels are foreground (overlap of two sprites, cross-fade between their colors) or neither is (background, shadow, faint streaks), so `wB` never cuts a creature that only one frame contains. The `dx == 0` branch (step 1) does not use stage 1.

   Summary of the per-column rule:

   | Column case | Source | Rule |
   |---|---|---|
   | Both cover (with guard) | `a'`, `b'` | stage 1: exactly one foreground gives that pixel; otherwise stage 2: `blendWeight` blend |
   | Only `covA` covers | `a'` | copy unchanged |
   | Only `covB` covers | `b'` | copy unchanged |
   | Neither covers with guard, one covers without guard | recompute with `guard = 0` | the row above that matches (guard exception) |
   | Neither covers, even without guard (`abs(dx) >= W`) | `bgA` if `wB < 128`, else `bgB` | background fill |

**`blendWeight(i, m)`.** Returns `wB` on the 0..256 scale for in-between `i` of a pair with `m = k + 1` steps, with `t = i / m` and `HALF_WINDOW = 1/8`. The rule is `wB = clamp(round(256 x (t - 3/8) / (1/4)), 0, 256)`. In integers, with `roundDiv` as defined below:

```ts
export const blendWeight = (i: number, m: number): number =>
  Math.min(256, Math.max(0, roundDiv(1024 * i - 384 * m, m)));
```

Properties: `wB = 0` for `t <= 3/8`, `wB = 256` for `t >= 5/8`, `wB = 128` at `t = 1/2`, `wB` is non-decreasing in `i`, and `blendWeight(i, m) + blendWeight(m - i, m) = 256` for every `m` below 1024 (half-integer ties need a denominator of 2048 in `i / m`). `wA + wB = 256` by construction. LP-16 checks them. Exact values for small `m` (the in-betweens `i = 1 .. m - 1`):

| m | wB for i = 1 .. m - 1 |
|---|---|
| 2 | 128 |
| 3 | 0, 256 |
| 4 | 0, 128, 256 |
| 5 | 0, 26, 230, 256 |
| 6 | 0, 0, 128, 256, 256 |
| 7 | 0, 0, 55, 201, 256, 256 |

The window is a quarter of the pair, so a partial blend (`0 < wB < 256`) lasts one image when `m` is 2, 3, 4 or 6 and two images when `m` is 5 or 7. The weight applies only to pixels that the foreground-priority rule does not decide (foreground in both frames or in neither). R13.16 states no image count per pair, so the earlier open point about "at most one image per pair" is closed.

`roundDiv(n, d)` is a symmetric integer rounding of `n / d` (half away from zero): `sign(n) x floor((2|n| + d) / (2d))`. It is the one rounding rule for both the shifts and the weights (R13.16), so the output is deterministic on every machine.

**`foregroundBox(frame, bg, threshold)`.** A pixel is foreground if `abs(R - bgR) + abs(G - bgG) + abs(B - bgB) > threshold` (strictly greater), with `threshold = FOREGROUND_THRESHOLD = 48` and `bg` the scene background color of step 3. It returns the smallest and largest column that contains a foreground pixel, or `null` if there is none. It reads each pixel once and uses integers only.

**`slideInCount(distance)`.** The in-between count of an entry pair, by the same constant-speed rule as `pairInBetweens`: `max(1, roundDiv(distance, PX_PER_FRAME) - 1)`. Each image then moves `distance / (k + 1)` px. R13.20 names this count `m` and the step `D / (m + 1)`; the design uses `k` for the in-between count of every pair.

**`slideIn(frame, direction, bg, threshold)`.** `frame` is the first frame of a pass (`M_0` or `F_0`), `W` its width (720). It computes the start shift D from the foreground box:

- `fromRight` (mirrored pass): `D = W - minX`, so a frame shifted right by D has its leftmost foreground pixel at column W, just outside the deck.
- `fromLeft` (forward pass): `D = maxX + 1`, so a frame shifted left by D has its rightmost foreground pixel at column -1, just outside the deck.
- D is clamped to `[1, W]`. If `foregroundBox` returns `null` (no pixel above the threshold), D = W, the longest safe entry.

With `k = slideInCount(D)` and `m = k + 1`, in-between i (1 to k) is `warpHorizontal(frame, s * roundDiv(D * (m - i), m), bg)` with `s = +1` for `fromRight` and `s = -1` for `fromLeft`. The columns the shift leaves uncovered are filled with `bg`. There is no blend with the clean frame. The implied position at offset D (nothing of the creatures inside the deck) is represented by the clean frame that precedes the entry, and it is not stored again. The displacement between consecutive images, from the clean frame through the k in-betweens to the frame itself, is `D / m`, which is close to `PX_PER_FRAME`. The first stored image after the clean frame therefore shows the creatures only inside the entering band, the last `D / m` columns (plus 1 px of rounding) at the entering edge. The function returns `{ distance: D, k, frames }`. The build prints D and k for each pass.

**Build time.** Only the in-pass pairs of a mood are searched: 2(S - 1) pairs (10, 8 and 10 pairs, 28 in total). Junction pairs need no search. The k in-between frames of a pair reuse the pair's `dx`, and no per-in-between search runs. A searched pair costs about 721 candidates x 108 sampled rows x 720 columns, roughly 56 million absolute differences, so all 28 searches together are about 1.6 billion simple operations (an estimate), a few seconds in Node in typed-array loops. The build prints the measured time of the shift search. The number of blended frames is the total in-between count, which depends on the measured shifts and is larger than before because each pair now gets as many in-betweens as its shift needs. The whole scene stage is expected to stay in the order of seconds to a few tens of seconds (an estimate; the build prints its measured time and the in-between count per mood). It runs only when assets or constants change.

**Known limit.** The pumpkin and the ghost move at somewhat different speeds across the frames, so one `dx` per pair aligns only one of them, in practice the one that covers more pixels or contrasts more with the background. The other object is then offset in both translated frames. With the foreground-priority rule it is shown as the union of its two offset sprites, both at full opacity (see "Known limit of the foreground priority"), not as a faint second image. The margin rule rejects a shift that does not clearly help. A rejected pair is not left to the cross-dissolve when the pass has usable neighbours: it gets a substitute shift from `substituteShifts`.

**Known limit of the foreground priority.** A sprite that is present in both frames but misaligned (the case above, where one `dx` fits only one of the two creatures) is foreground at different columns in the translated `a` and the translated `b`. In the columns where exactly one of them is foreground, stage 1 takes that pixel, so the silhouette is the union of the two sprites. It is wider than one sprite by the misalignment, up to `abs(offset)` px. Where both are foreground (the overlap), the narrow-window weight still decides. This is accepted: the rule is local and cheap, it needs no segmentation of the creatures, and it removes the cut of a one-frame creature at the seam, which was the visible defect. A well-aligned sprite (offset 0 to 1 px) is unchanged within 1 px of fringe.

Alternatives considered and rejected:

| Alternative | Why rejected |
|---|---|
| Per-creature layered motion (segment each creature, move each layer by its own shift) | Needs segmentation and one shift per creature per pair; much more code and more failure modes than the defect justifies. It would also remove the union limit, so it stays the next step if the owner still sees it. |
| Hard A/B switch (take `a'` or `b'` by a threshold on `t`) | The creature pops in or out at the switch image. |
| Linear blend over the whole both-covered range | A creature present in one frame fades and ghosts against the other frame's background, and its edge at the seam shows as a partial-opacity vertical edge. |

**Open risk of the substitute shift.** The substitute assumes the shift changes smoothly along a pass. If the estimates alternate between the two creatures (for example the ghost's shift on one pair, the pumpkin's on the next), the mean of two neighbours can match neither creature and the substituted pair may look worse than the cross-dissolve. The shifts measured with the exhaustive search do not alternate in sign and vary smoothly: normal mirrored -103, -162, -207, -128, -185; worried -139, -251, -106, -258; onfire -117, -81, -145, -167, -259. No in-pass pair is rejected on the real assets, so `substituteShifts` changes nothing on the shipped assets. The risk therefore applies only to future assets, and it is not proven for them. The contact sheet marks substituted pairs so the owner can judge them by eye; if a pair looks wrong, the fallback is to leave that pass to the cross-dissolve (all zeros) by a build flag, which is a small change inside `substituteShifts`' caller. A per-object shift (segmenting the two characters) would remove the limit; it is not in scope. The contact sheet preview of step 7 includes the in-between frames so the owner can judge the result by eye.

**Where the scene constants live.** One module, `packages/core/src/scene/constants.ts`, exports `SCENE_FRAME_INTERVAL_MS = 66`, `SCENE_PAUSE_MS = 800`, `PX_PER_FRAME = 44`, `SCENE_INBETWEEN_FRAMES_FALLBACK = 2` (K0) and `FOREGROUND_THRESHOLD = 48`, and the pure helper `holdFrames(pauseMs, intervalMs) = Math.round(pauseMs / intervalMs)`. The source step (250 ms), the constant K, `storedFrameCount(s, k)` and `frameIntervalMs(step, k)` are gone: the interval is a plain constant, and the stored frame count is a result of the build, not a formula of S. The build calls `holdFrames(SCENE_PAUSE_MS, SCENE_FRAME_INTERVAL_MS)`, which gives H = round(12.12) = 12. The build script and the player's config default (`defaults.ts`, `sceneFrameIntervalMs`) both import the module. `FOREGROUND_THRESHOLD` lives here and not in `motion.ts` because two rules share it (`slideIn` and the foreground-priority rule of `interpolate`), and a test can import the one value for the boundary check (LP-12, LP-18). The motion constants `DX_MAX` and `SAD_MARGIN_PERCENT` stay in `scripts/scenes/motion.ts`, because only the shift search uses them. No other file contains the numbers 66, 800, 44, 48 or K0. A test asserts that the default interval equals `SCENE_FRAME_INTERVAL_MS`, i.e. 66 (R14.12). Changing `PX_PER_FRAME`, K0 or `FOREGROUND_THRESHOLD` needs a rebuild of the assets. Changing the interval or the pause moves H, so it needs a rebuild too, and the config field `sceneFrameIntervalMs` only changes the timer, never the tiles. The player never calls `holdFrames`; it reads H from `scenes.json` (R13.19).

**`scene/loop-layout.ts`.** Holds `storedFrame(p, entry)` (see the scene library) and the build-side `buildLoopLayout(counts, hold)`, which takes the in-between count of each of the M = 2S + 2 pairs in rotated loop order and returns `{ F, H, N, holdAfter: [0, b], pairStart }`, where `pairStart[n]` is the stored index of the first frame of pair n. The pair order is: 0 entry of the mirrored pass (`C` to `M_0`), 1 to S - 1 in-pass pairs of the mirrored pass, S fade (`M_(S-1)` to `C`), S + 1 entry of the forward pass (`C` to `F_0`), S + 2 to 2S in-pass pairs of the forward pass, 2S + 1 fade with wrap-around (`F_(S-1)` to `C`). It is pure and shared by the build and the tests: `F = sum over n of (1 + k_n)`, `a = pairStart[0] = 0`, `b = pairStart[S + 1]`. The player only uses `storedFrame`, so the build and the player cannot disagree on the layout.

**`scenes.json` shape (R13.19).** One entry per mood, written by the build. The numbers below are illustrative only, they are not build output:

```json
{
  "normal":  { "F": 52, "H": 12, "N": 76, "holdAfter": [0, 26] },
  "worried": { "F": 44, "H": 12, "N": 68, "holdAfter": [0, 22] },
  "onfire":  { "F": 52, "H": 12, "N": 76, "holdAfter": [0, 26] }
}
```

`F` is the stored frame count, `H` the hold length, `N = F + 2H` the loop positions, and `holdAfter` the stored indices `[a, b]` of the first and the second clean frame, after which the two holds are inserted. `a` is always 0, because the loop is rotated to start on a clean frame; the first entry exists so the file is self-describing and the library can check it. The player derives its position to stored frame mapping only from these values and refuses a mood where `F + 2H != N` or `a != 0` (see `storedFrame` in the scene library). The player never needs S, the in-between counts, the interval or the pause length. The file says nothing about the mirror, the shift, the dissolve or the slide-in settings, so it cannot disagree with the tiles. The previous shape had `holdAfter` pointing at the clean frame at the end of each pass, with `a > 0`; the first entry now means position 0, so the library's reader is changed with it.

**File count and size.** Per mood the build writes F x 15 tiles, so the total is `15 x (F_normal + F_worried + F_onfire)`. The real build with the previous constants (83 ms, `PX_PER_FRAME` 55, no slide-in) produced F = 42 stored frames per mood, so 630 tile files per mood, 1,890 in total and 22 MB on disk (measured). With `PX_PER_FRAME` 44 the moving pairs get more in-betweens, and each pass gets slide-in frames, so expect roughly 1.25 times more frames, about 2,400 tile files and about 28 MB on disk. That is an estimate; it will be measured by the build output. The hold adds no files: the 24 hold positions per mood reuse the clean stored frames (R13.18). Each tile is a 144x144 PNG; the clean frame's tiles are uniform and compress to a few hundred bytes. The build prints, per mood, S, the in-between count of every pair, the entry distance D and count k of each pass, F, H, N and `b`, and at the end the real tile count, the total size and the largest tile; the design takes its numbers from that output. The folder is generated and not committed (R13.7), so the repository does not grow. A build takes slightly longer, since more frames are shifted, blended and sliced, but it runs only when assets or constants change.

**Determinism (R13.6, R13.13).** The mirror is an exact pixel flip. The shift search is exhaustive over a fixed integer range with a fixed tie rule, the warp and the coverage compositing are integer column copies, and the blend is integer arithmetic with one rounding rule (round half up on the exact weighted sum, computed in a raw RGBA buffer, not through a lossy intermediate). No floating point enters the motion path. Order is fixed: sorted source files, then the loop order above. PNG settings stay fixed. The determinism test builds twice into temporary folders and compares bytes, now including mirrored, in-between, slide-in and clean-frame tiles. The clean frame is a flat fill of the integer scene target, so it is exact.

## Placeholder and gauge image generation (R3.3, R26)

Both are pure functions returning an SVG string, so they run in the plugin without a native image library and in tests without Stream Deck.

```ts
placeholderSvg(label: string): string   // 144x144 dark purple tile, label centered
emptyTileSvg(): string                  // plain dark tile, no label
gaugeSvg(title: string, value: string, fraction?: number): string
```

- **Style.** Dark-purple rounded tile (`#1b1030` to `#2a1650` vertical gradient), a thin neon-violet inner frame, label in bold sans-serif, light lavender fill with a dark outline for contrast. Same language as `halloween-design-language.md`.
- **Text wrap** (`text-wrap.ts`, pure): split on spaces into at most two lines, choosing the split that minimizes the longer line. If a single word is too long, shrink the font size in steps (28, 24, 20, 17, 14 px) until the estimated width fits 124 px. Width is estimated as `0.58 * fontSize * charCount`. If it still does not fit at 14 px, truncate with an ellipsis. Labels in the Layout are short, so truncation does not occur for them.
- **Gauge.** Title in small caps at the top, the value large in the middle, and optionally a bottom bar filled to `fraction`. The bar color follows the mood thresholds: lavender below worried, orange at worried, red at onfire. For Context % the fraction is the percentage. Media count uses `count / 100`.
- **Font risk.** SVG text relies on fonts available to the Stream Deck app. Spike S2 renders each placeholder on hardware. If text renders badly, the fallback is to rasterize the same SVG at build time with `sharp` into `generated/keys/` and load PNGs. The pure wrap function and the call sites do not change.

The renderer's `imageFor(key)` returns the art data URI if `key.art` is set (loaded once and cached), the gauge SVG for `stat` keys, `emptyTileSvg()` for `empty` keys, and `placeholderSvg(label)` otherwise. Unavailable keys use `placeholderSvg(label)` at reduced contrast.

## Flows and the Automation Layer (R15 to R24, R29)

### AutomationPort

```ts
interface AutomationPort {
  pressShortcut(s: Shortcut): Promise<void>;
  activateKiro(): Promise<'ok' | 'not-running'>;
  isKiroFrontmost(): Promise<boolean>;                // bundle id dev.kiro.desktop
  pasteboard: {
    snapshot(): Promise<PasteboardSnapshot>;          // all items, all types
    restore(s: PasteboardSnapshot): Promise<void>;
    writeText(text: string): Promise<void>;           // via stdin, never in a script
    readText(): Promise<string>;
    writeFileRefs(paths: string[]): Promise<void>;    // NSURL file references
  };
  notify(title: string, message: string): Promise<void>;
  captureRegion(): Promise<string | 'cancelled'>;     // ScreenCapturePort
  captureFrame(destPath: string): Promise<void>;
  toJpeg(src: string, dest: string, maxWidth: number, quality: number): Promise<void>;
  extractFrames(video: string, destDir: string): Promise<string[]>;
  tempDir(): Promise<TempDir>;                        // mkdtemp, 0700, auto-removal
  delay(ms: number): Promise<void>;
}
```

`MacAutomation` implements it with `execFile` and argument arrays only: `osascript -l JavaScript <script.js> <args...>` where each script is a static file in `scripts/jxa/` that reads `argv`, `pbcopy`/`pbpaste` through stdin and stdout, `sips`, `screencapture` and `ffmpeg`. No user, clipboard or path text is ever placed in a script or a shell string (R16.5, R29.2). `Shortcut` is `{ key: string; modifiers: ('cmd'|'shift'|'opt'|'ctrl')[] }` with named keys (arrows, return) sent by key code and characters sent as `keystroke`. A pure `parseShortcut`/`formatShortcut` pair handles the Dictation shortcut from the config file.

### ClipboardSession (R16)

```ts
async function withClipboard<T>(ap: AutomationPort, fn: () => Promise<T>): Promise<T> {
  return mutex.run(async () => {                         // one flow at a time (R16.3)
    const snap = await ap.pasteboard.snapshot();         // all items and types (R16.1, R16.2)
    try { return await fn(); }
    finally { await ap.pasteboard.restore(snap); }       // success, failure, cancel
  });
}
```

If the mutex is held, `withClipboard` rejects at once with `BusyError`, and the `ActionRunner` maps it to `showAlert`. The snapshot reads every pasteboard item and each type's data (base64 over stdout) so images and files survive (R16.2). Spike S4 confirms restore of an image and of a file reference.

### Chat focus (R16.7, R16.8, Open Question 2)

Spike S5 (Kiro 1.4.86, kiro-agent 1.1.718, `docs/spikes/S5-chat-focus.md`) found that Cmd+L focuses the chat input of the current session and adds no file chip, and that Cmd+Shift+L is the same command with `newSession: true`, so each press opens a new session.

`ChatFocusStrategy` has three implementations, chosen by the config field `chatFocus`:

| Value | Keystroke through the Automation Layer | Use |
|---|---|---|
| `cmdL` (default) | activate Kiro, then Cmd+L | focuses the chat input of the current session, no side effect on context |
| `assumeFocused` | activate Kiro, nothing else | the user keeps the chat input focused by hand |
| `cmdShiftL` | activate Kiro, then Cmd+Shift+L | opens a new session on every press; kept as a choice, never the default |

Rules:

- Flows call `focus.ensure()` and never name a shortcut. The strategy module is the only code that sends Cmd+L or Cmd+Shift+L (R15.6, R16.7).
- `ensure()` takes the strategy as a constructor argument, so tests inject a fake Automation Layer and assert the exact keystroke list for each value.
- `fileContext: true` on the Kiro Ops catalogue entries only records that the prompt text refers to the open file. It does not change any keystroke (R15.3, R15.6). The Ops prompt texts say "this file" in words.
- The config validator (`config.ts`, `defaults.ts`) accepts exactly `cmdL`, `assumeFocused` and `cmdShiftL`, with `cmdL` as the default. The current code accepts only `assumeFocused` and `cmdShiftL` with `assumeFocused` as default, so it needs a change (see tasks).
- Untested, so the default is provisional: Cmd+L while the chat input already has focus, Cmd+L with the chat panel closed or no open session, and any Kiro version other than 1.4.86. If a later test shows Cmd+L misbehaves in one of these cases, set the default back to `assumeFocused` and update R16.7.

### Flow table

| Flow | Steps | Focus step | Clipboard |
|---|---|---|---|
| Snippet | activate Kiro, `focus.ensure()`, `writeText(' ' + text)`, Cmd+V | yes | session |
| Ops prompt | activate Kiro, `focus.ensure()`, `writeText`, Cmd+V, Return | yes | session |
| Git, Specs, Go! | activate Kiro, `focus.ensure()`, `writeText`, Cmd+V, Return | yes | session |
| Ask Kiro | see Basket (flush calls `focus.ensure()` before the paste) | yes | session |
| Struct | frontmost check, `focus.ensure()`, Cmd+A, Cmd+C, read, build instruction, Cmd+V, Return | yes | session |
| Screenshot | capture, `toJpeg(1920, 80)`, `writeFileRefs`, `focus.ensure()`, Cmd+V | yes | session |
| Screen Rec | dialog, N captures, `toJpeg(1280, 70)`, per frame `writeFileRefs`, `focus.ensure()` and Cmd+V | yes | session |
| Phone Rec | receive, photo or `extractFrames`, `writeFileRefs`, `focus.ensure()`, Cmd+V | yes | session |
| Term to Chat | Cmd+Shift+R (no focus step, R22.3) | no | none |
| Voice | send configured shortcut | no | none |
| Stop | tracker `STOP_KEY` | no | none |

`submitsPrompt` is true for Ops, Git, Specs, Go! and Struct, so the PromptGuard applies to them. A unit test scans the source and fails if a keystroke `'l'` with `cmd`, with or without `shift`, appears anywhere except the `ChatFocusStrategy` module (R15.6).

### Basket (R17)

The decision is a pure function, and the I/O shell around it is thin.

```ts
type Outcome = { kind: 'added'; count: number } | { kind: 'flushed'; count: number }
             | { kind: 'empty' } | { kind: 'not-foreground' } | { kind: 'busy' }
             | { kind: 'error'; message: string };

function decide(copied: string, items: readonly string[], kiroFront: boolean):
  { action: 'add'; item: string } | { action: 'empty' }
  | { action: 'not-foreground' } | { action: 'flush'; text: string; count: number };
```

`decide` rules: `copied.trim() !== ''` gives `add` (selection present). Else with no items it gives `empty`. Else with Kiro not frontmost it gives `not-foreground`. Else `flush` with the items joined by a blank line.

The shell (`press()`):

1. If busy, return `busy`. Otherwise set busy.
2. `withClipboard`: `writeText('')`, `pressShortcut(cmd+c)`, `delay(150)`, `copied = readText()`.
3. Only compute `kiroFront` when needed (empty selection with items).
4. Apply `decide`. `add`: push the trimmed text. `flush`: take the snapshot of items, `focus.ensure()`, `writeText(text)`, `pressShortcut(cmd+v)`, `delay(250)`. If any step throws, put the items back at the front in their original order and rethrow as `error`.
5. The clipboard is restored by `withClipboard`'s `finally`, exactly once per press.
6. Notifications and key feedback follow R17.2 to R17.6 from the outcome.

```mermaid
stateDiagram-v2
  [*] --> Ready
  Ready --> Busy: press
  Busy --> Ready: added (items + 1)
  Busy --> Ready: empty / not-foreground (items unchanged)
  Busy --> Ready: flushed (items = [])
  Busy --> Ready: error (items restored in order)
  Busy --> Busy: press (rejected, busy)
```

Basket text lives in memory only. Logs carry counts and lengths (R17.8); the reference logged a 60-character preview, which is dropped.

### Stop (R24)

`ActionRunner` receives `RUN stop`. If idle: `showAlert` only. If working: `tracker.STOP_KEY`, which releases the deck through `WORK_END`. A `StopHandlers` map has keys `ide` and `cli`. The core registers `ide` (the tracker call above, no keystroke). `phantomdeck-cli` registers `cli`. The core selects the handler by the source of the current work, always `ide` in this spec.

### Phone receiver (R21)

- Binds `0.0.0.0` on `config.receiverPort` (default 9959, to avoid the reference's 9849 which sits next to the MX range) only after Phone Rec is pressed, closes on first valid upload or after 60 s. A second start while listening is ignored.
- POST only on `/upload/<token>`; anything else is 404. Method other than POST on that path: 405. Content types `multipart/form-data`, `image/*`, `video/*` only, else 415. `busboy` parses multipart with a 50 MB `fileSize` limit; raw bodies are streamed to disk with the same limit.
- The upload goes into a private temp directory under a generated name, never the client's file name.
- Video: `extractFrames` runs `ffmpeg -vf fps=1,scale=1280:-2` (plus `transpose=1` for portrait, detected with `ffprobe`), keeps 8 frames spread evenly including the first and last, JPEG quality `-q:v 4`. A missing `ffmpeg` raises a notification that names it.
- The notification shows host name and LAN addresses (from `os.networkInterfaces()`), IPv4 non-internal only.

### Screen Rec (R20)

The dialog (`osascript` `display dialog` with buttons Cancel, Long, Quick, run through a static script) returns the choice. Quick: 5 frames at 500 ms. Long: 10 frames at 800 ms. Frames are captured first and converted after, as in the reference, so the interval stays accurate. Missing Screen Recording permission shows up as an empty or failed capture; the flow checks that each file exists and is not empty, and raises the permission notification.

## Error Handling

### Classification

```ts
type FlowResult = { status: 'ok' } | { status: 'alert'; notify?: string } | { status: 'ignored' };
```

Flows return a `FlowResult` or throw a typed error. `ActionRunner.run()` is the only caller; it catches everything, so no key action can cause an unhandled rejection (R29.7). `SlotAction.onKeyDown` shows `showOk` for `ok` and `showAlert` for `alert`; `ignored` shows nothing.

| Error | Source | Handling |
|---|---|---|
| `BusyError` | clipboard mutex, basket busy | `ignored` with `showAlert`; no state change |
| `KiroNotRunning` | `activateKiro` | notification `Open Kiro first`; no keystroke; `alert` |
| `NotFrontmost` | Ask Kiro flush, Struct | notification `Switch to Kiro first`; `alert` |
| `PermissionError` | osascript error codes for Accessibility (`1002`, `-25211`), Automation (`-1743`), empty screen capture | notification naming the permission and the System Settings pane; `alert` |
| `ToolMissing` | `ffmpeg`, `ffprobe` | notification naming the tool; `alert` |
| `PasteFailed` | any step after the snapshot | clipboard restored by `finally`; basket items restored; `alert` |
| `Cancelled` | screenshot Esc, Screen Rec Cancel | `ignored`; nothing left on disk |
| `HookBadRequest` | hook server | 4xx; no state change; log at warn without body |
| `PortInUse` | hook or receiver listen | log once; plugin keeps running; receiver key shows `alert` |
| `HealthReadError` | file removed or unreadable | keep last cached values for that path; log at debug |
| `SceneTileMissing` | scene library | keep current image; log once per tile |
| `ProfileSwitchError` | `switchToProfile` | warn and continue (R28.3) |
| `ConfigInvalid` | config file | log which field; use the default for it; never fail start-up |

A permission error is distinguished from a generic failure by the exit code and stderr text of `osascript`, matched in one function (`classifyOsaError`) with unit tests on recorded sample strings. Unknown failures log the command name and exit code only, never the arguments, because arguments can contain prompt text (R29.6).

### Temporary files

`tempDir()` creates `os.tmpdir()/phantomdeck-<random>` with mode 0700 using `mkdtemp`. Flows own the directory with `try/finally` removal. Screenshots and recorded frames are removed 30 s after the last paste, and a start-up sweep removes `phantomdeck-*` directories older than one hour (R19.6, R20.6, R29.3). The 30 s delay is long enough for Kiro to read the attachment; the reference used 30 s for frames and 5 s for photos.

### Logging

One `Logger` interface passed into core; the plugin supplies `streamDeck.logger`. No `console` override, no files (R29.5). Info level carries event names and counts. Prompt text, clipboard text, file contents and secrets never appear at info. Session ids appear at debug.

## Plugin surface

### SlotAction

One `SingletonAction` registered for `com.phantomdeck.deck.slot`.

```ts
onWillAppear(ev)    { registry.add(ev.action.id, coords(ev), ev.action); store.keyAppeared(pos); }
onWillDisappear(ev) { registry.remove(ev.action.id); store.keyLost(pos); }
onKeyDown(ev)       { return store.press(pos).then(r => feedback(ev.action, r)); }
```

Coordinates come from `ev.payload.coordinates`; events without coordinates (multi-action) are ignored, as in the reference.

### DeckStore

Owns `RouterState`, `WorkState`, the current mood and the epoch. It is in `packages/core`, so it runs in tests with fakes. Its public methods are `press(pos)`, `hookEvent(e)`, `keyAppeared(pos)`, `keyLost(pos)`, `tick(now)`, and it emits `view` changes to the Renderer. After each state change it evaluates registered auto-close predicates and the work-flag change.

### ProfileManager (R28)

As in the reference: `onApplicationDidLaunch` calls `switchToProfile(device.id, 'PhantomDeck')` for every connected device of type 0. The manifest lists `dev.kiro.desktop` under `ApplicationsToMonitor.mac` and no Windows entry. Errors are logged and ignored.

### Manifest

`SDKVersion 2`, `Nodejs.Version "24"`, OS mac 13 or later only, `CodePath bin/plugin.js`, one action (`slot`, Keypad controller, no title), one profile entry (`PhantomDeck`, DeviceType 0). Generated parts come from `generate-profile.ts`.

## Correctness Properties

Each property is a universal statement checked with fast-check over generated inputs. The IDs refer to the tables in Testing Strategy.

### Property 1: Router safety
For any event sequence, the Router ends in one valid screen, BACK returns to the parent, work start overrides any drawer, work end lands on home, and only Live keys act while working (RT-1 to RT-10).

**Validates: Requirements 4, 5, 9**

### Property 2: Work state follows hooks
The deck is working if and only if at least one session has an unexpired deadline; duplicate, repeated and out-of-order hooks never corrupt it (WT-1 to WT-5).

**Validates: Requirements 7, 10**

### Property 3: Basket conservation
No snippet is lost or duplicated, order is kept, and the user's clipboard is restored exactly once per press (BK-1 to BK-5).

**Validates: Requirements 16, 17**

### Property 4: Scene scheduling
The frame index wraps for any frame count of at least 1, each animated key gets exactly one tile per tick, excluded keys get none, no image is issued after a stop or into an open drawer, and a mood switch never blanks a key (SC-1 to SC-10).

**Validates: Requirements 4.3, 4.7, 14.1, 14.2, 14.5, 14.8, 14.9, 14.10, 14.15**

### Property 5: Mood and health
The mood is monotonic and equals the worse of its two axes; incremental reading equals a full parse; one file's cache never leaks into another's (MD-1, MD-2, HL-1 to HL-4).

**Validates: Requirements 11, 12**

### Property 6: Layout and image invariants
The real layout is valid, broken layouts are rejected, the profile matches, labels wrap to at most two lines, slicing is lossless, the alternating loop has the right stored length, mirrors back and dissolves identically, motion-compensated in-betweens match the linear cross-dissolve at dx = 0, place a moved block at the interpolated position, use a narrow, symmetric, monotonic blend window, keep a creature that exists in only one of the two frames whole in every in-between (foreground priority), blend only the pixels that the priority does not decide, and cut a leaving block only at the deck edge, the speed per image stays near `PX_PER_FRAME`, the clean frame is uniform and equals the corrected background, holds repeat the clean frame and add positions but no files, the loop starts on the clean frame with the mirrored pass first, each pass slides in from off the deck at about `PX_PER_FRAME` per image, and shortcut parsing round-trips (LY-1 to LY-3, TX-1, SL-1, LP-1 to LP-18, SH-1).

**Validates: Requirements 1, 2, 3, 13, 14.12, 14.15, 23**

### Property 7: Hook server isolation
The server listens on 127.0.0.1 only, non-POST state requests, requests with an Origin header and bad Host headers never change state, and arbitrary bodies never crash it (HS-1 to HS-6).

**Validates: Requirements 6**

## Testing Strategy

### Tooling

vitest `5.1.0` and fast-check `4.10.2` (current `npm view` results), run with `vitest run`, no watch mode. No test sends a keystroke, writes the real pasteboard or opens a real network port outside `127.0.0.1` with port 0. Clocks and timers are injected. `AutomationPort`, `DeckPort`, `SceneLibrary` and the file system (for the health reader) have in-memory fakes in `packages/core/test/fakes/`. Test files match `**/*.test.ts` so the `testing.md` steering file loads when they are edited.

### Properties checked with fast-check

**Router** (`router.test.ts`). Arbitrary: a sequence of 0 to 60 events: `PRESS` at any of the 15 positions, `WORK_START`, `WORK_END`, `KEYS_LOST`, `AUTO_CLOSE(any drawer)`.

| ID | Property |
|---|---|
| RT-1 | For any sequence, the state satisfies the invariant: `mode` is valid; `drawer` is null or a known drawer; in `working` the open drawer's opener is a Live key. |
| RT-2 | From any state with a drawer open, `PRESS (0,0)` sets `drawer` to null and leaves `mode` unchanged (BACK returns to the parent). |
| RT-3 | `WORK_START` from any state with `mode == idle` yields `{working, null}`: working overrides any open drawer. |
| RT-4 | In `working` with no drawer, a `PRESS` at a non-Live position leaves the state unchanged and returns no effect. |
| RT-5 | `WORK_END` from any state yields `{idle, null}`. |
| RT-6 | Round trip: from home, open any available drawer, `WORK_START`, open Sessions, BACK, `WORK_END` ends in exactly `{idle, null}` and never has a drawer open while `mode` changed without cause (no lost or duplicated state). |
| RT-7 | `WORK_START` while already `working` does not change the state (the Sessions drawer stays open). |
| RT-8 | `resolveView`: a cell is `scene` if and only if `mode == working`, no drawer is open, and the key at that position is not an available `excludeFromAnimation` key. A drawer view never has a `scene` cell. |
| RT-9 | `PRESS` on an `empty` or unavailable key never changes the state and returns no effect. |
| RT-10 | Determinism: replaying the same sequence gives the same final state (the reducer is pure). |

**Work tracker** (`work-tracker.test.ts`). Arbitrary: events with non-decreasing time.

| ID | Property |
|---|---|
| WT-1 | `workActive` equals "at least one session has a deadline in the future". |
| WT-2 | `STOP_HOOK` for an unknown id changes nothing. Repeating any `SUBMIT` only moves its deadline. |
| WT-3 | After `STOP_KEY`, a `SUBMIT` within the window is ignored, and one after the window is accepted. |
| WT-4 | A session with no event for the timeout is removed by `TICK`; `ACTIVITY` or `SUBMIT` moves the deadline later. |
| WT-5 | With `SUBMIT(A)`, `SUBMIT(B)`, `STOP_HOOK(A)` the deck is still working; after `STOP_HOOK(B)` it is not (R10.3). |

**Basket** (`basket.test.ts`). Model-based: the model is a list plus the clipboard content; commands are `select(text)`, `noSelection`, `kiroFront(bool)`, `failNextPaste`.

| ID | Property |
|---|---|
| BK-1 | Conservation: after any sequence, `added == flushed + remaining`; no item is lost or duplicated. |
| BK-2 | Order: flushed text lists items in the order they were added, and a failed flush leaves them in the original order. |
| BK-3 | The user's clipboard after every press equals the clipboard before it, whatever the outcome. `restore` is called exactly once per press. |
| BK-4 | A second press during an in-flight press returns `busy` and changes neither items nor clipboard. |
| BK-5 | `decide` is total and exclusive: for any input exactly one of the four actions results, and `flush` only when `kiroFront` is true and items exist. |

**Scene scheduler** (`scheduler.test.ts`) with a fake deck that records every `setImage` with the epoch at issue time, a fake library with `n` frames per mood (`n` from 1 to 12), and a manual clock.

| ID | Property |
|---|---|
| SC-1 | Wrap: `tile(m, r, c, f) == tile(m, r, c, f + n)` and the index is always in `[0, n)`, for any `n >= 1` and any `f`, including negative values. |
| SC-2 | Exactly one image per tick for each scene cell and none for Live keys or off-grid positions, for any set of excluded cells. |
| SC-3 | Restore: after any run of ticks, mood changes and a stop, once the view is re-rendered, every visible key's last image equals its Resting image for the current state. |
| SC-4 | No image is issued after the stop: every recorded call has an epoch equal to the epoch current at that moment. |
| SC-5 | Mood switch: across any interleaving of ticks and mood changes, every issued image is a tile of some mood (never blank, empty or a placeholder). |
| SC-6 | Skip rule: when writes are pending, a tick issues nothing and does not advance the queue. |
| SC-7 | Drawer open during a scene: after the open, no scene image is issued to any position (the beam race). |
| SC-9 | Junctions and holds: for any S from 1 to 8, any per-pair in-between counts k from 1 to 6 and K0, and H from 0 to 12, using the real loop builder on synthetic frames whose every tile holds content and the `scenes.json` entry it writes, every loop position from 0 to N-1 (N = F + 2H), including the clean-to-first-frame slide-in entries, the dust-to-clean fades, the wrap-around from N-1 to 0 and every held position, maps through `storedFrame` to an existing stored tile in `[0, F)` that is not blank, and `sceneFrame` over any run of ticks never leaves `[0, N)`. **Blank** means a missing tile, an empty buffer or a fully transparent image. A uniform tile of the scene target color is not blank when and only when its stored index is a clean frame index (`0` or `b`); a uniform tile at any other index is a failure, because the intended pause (and the start of the loop) is the only place the deck may show the plain background. |
| SC-10 | Hold ticks and start: during held positions the scheduler issues the same stored tile (the clean frame's tile) on every animated position each tick, with the same epoch and skip rules as other ticks, and a mood switch during a hold issues a tile of the new mood (R14.15). A scheduler that is started, whether fresh, after a stop at any frame, or on the restart after the Sessions drawer closes, issues loop position 0 (the clean frame's tile) on its first tick (R13.9, R14.1). |
| SC-8 | Late appearance: a key that appears during or after a scene shows the scene tile (scene running) or the Resting image (scene stopped). |

**Mood and health** (`mood.test.ts`, `health.test.ts`).

| ID | Property |
|---|---|
| MD-1 | Monotonic: raising `ctx` or `media` never lowers the mood. |
| MD-2 | The mood equals the more severe of the two axes, and the boundaries 60, 75, 50 and 70 are exact. |
| HL-1 | Appending blank, malformed or partial lines to a chunk does not change the parsed result; the last `contextUsage` wins; media is the sum of `images` lengths. |
| HL-2 | Incremental equals full: for any file content and any split into chunks (including splits inside a line), the incremental reader's result equals the full parse. |
| HL-3 | Isolation: reading A, then B, then A returns each file's own values (the global-mtime bug), for any number of files and any read order. |
| HL-4 | `isValidSessionId` accepts only ids that contain no `/`, `\`, `.` sequence or NUL, and never an id that changes the joined path outside the sessions directory. |

**Layout and images** (`layout.test.ts`, `images.test.ts`).

| ID | Property |
|---|---|
| LY-1 | The real Layout passes `validateLayout`. |
| LY-2 | Broken layouts (generated by deleting, duplicating or moving a key, or removing BACK) always fail validation with the offending id. |
| LY-3 | The generated profile matches the Layout (R2.2). |
| TX-1 | `wrapLabel(label)` returns at most two lines and an estimated width at or below 124 px for any label of 1 to 24 printable characters. |
| SL-1 | Slice then stitch equals the original image for random images whose size is a multiple of the tile size. |
| LP-1 | Mirror twice: `flipH(flipH(f))` equals `f` for random images (R13.14). |
| LP-2 | Dissolve identity: the cross-dissolve of two identical images equals that image, for any weight `i / (k + 1)`; and `estimateShift(f, f)` is 0, so `interpolate` of a frame with itself is that frame (R13.14, R13.17). |
| LP-3 | Stored loop: for any S >= 1 and any shifts, the built stored loop has `F = sum over all M = 2(S + 1) pairs of (1 + k_n)` frames, clean frames included, with `k_n = pairInBetweens(dx_n)` for in-pass pairs with a usable shift, `k_n = slideInCount(D)` for the two entry pairs, and `k_n = K0` for the in-pass pairs of a pass that has no usable shift at all (after `substituteShifts`) and for the two fade pairs; a substituted pair uses `pairInBetweens(substitute shift)`; the base sequence is the clean frame, the flipped input in order, the clean frame, the input in order; in-between frame i of an in-pass or fade pair uses the translations and weight of `interpolate` (the foreground-priority rule and then the narrow-window `blendWeight` for pairs with a shift, the linear `i / (k + 1)` for K0 and fade pairs), and in-between frame i of an entry pair is the plain translation of `slideIn` (R13.9 to R13.12, R13.16). |
| LP-4 | Determinism: building the same synthetic input twice, including the shift search and the warp, gives byte-identical frames and an identical `scenes.json` (R13.6, R13.13, R13.15). |
| LP-5 | Interval and hold: the config default `sceneFrameIntervalMs` equals `SCENE_FRAME_INTERVAL_MS`, i.e. 66, and `holdFrames(SCENE_PAUSE_MS, SCENE_FRAME_INTERVAL_MS)` equals 12 (R14.12, R13.18). |
| LP-6 | Zero shift: for any two synthetic frames and any k >= 1, `interpolate(a, b, i, k, 0)` equals the plain linear cross-dissolve of the pair with weight `i / (k + 1)` (not the narrow-window weight), for every i from 1 to k. Also, a pair whose best shift gains less than the 5 percent margin over dx = 0 gets `estimateShift` = 0, and when `substituteShifts` leaves it 0 (the pass has no usable pair), `pairInBetweens(0)` = K0 and the pair is the plain cross-dissolve. Substitute case: a pair that `substituteShifts` replaced by a non-zero shift is interpolated with that shift and the narrow-window weight, not with the cross-dissolve, and its k equals `pairInBetweens(substitute)` (R13.14, R13.16, R13.17). |
| LP-7 | Known shift: for a synthetic pair where a block of random size and color on a flat background is moved by a random known shift `s` with `|s| <= DX_MAX` and `s != 0` (block kept inside the frame), `estimateShift` returns `s` (within the 4 px coarse grid plus refinement, so exactly), and in `interpolate(a, b, i, k, s)` with `k = pairInBetweens(s)` the block appears at `x0 + round(s x i / (k + 1))` within 1 px, for every i from 1 to k. For a block that is present in both frames this holds with the narrow-window weight: the block is placed by the translations, the weight only decides which translated frame dominates where both pixels are foreground, and the test locates the block by the position of the pixels that carry its color in the translated frame that has `wB < 256`, or in both. Leaving block: for a synthetic pair with a block present in `A` and absent in `B`, for `k` = 1 to 3 and both directions, every in-between shows the block at its source color (full opacity) and at its full width, minus only the columns clipped by the deck edge, at the position of the translated `A`. This includes the columns that both translated frames cover: the block has no vertical cut inside the deck, wherever the seam of the coverage of `B` lies, because its pixels are foreground in `A` only (foreground priority, LP-18). The block is gone only in `B` itself, the stored frame after the pair. The same holds for a block present in `B` and absent in `A` (entering). Substitute case: for a synthetic pass of at least three frames with a block moving at a known constant shift `s` per pair, where the estimate of one inner pair is forced to 0 (a rejected pair), `substituteShifts` returns `s` for that pair, and the in-betweens of that pair put the block at the interpolated position within 1 px, as for a measured pair (R13.14, R13.15, R13.16, R13.17). |
| LP-8 | Hold: for any S >= 1, any in-between counts and H >= 0, the number of stored tile files is `F x 15` whatever H is, `N = F + 2H`, `holdAfter = [0, b]` with `0` and `b` the stored indices of the two clean frames, `storedFrame` maps the H positions after `0` to the clean frame `0` and the H positions after `b + H` to the clean frame `b`, maps all other positions monotonically onto the other stored frames, and the library refuses an entry where `F + 2H != N` or where `a != 0`. For the shipped constants H = `holdFrames(800, 66)` = 12 (R13.18, R13.19). |
| LP-9 | Constant speed: for any synthetic pair with a block moved by a known shift `s` with `|s| >= PX_PER_FRAME` and `|s| <= DX_MAX`, the distance the block moves between each two consecutive images of the pair (first frame, k in-betweens, second frame) is within 0.5x to 1.5x of `PX_PER_FRAME` (44 px), allowing 1 px of rounding. For `|s| >= 66` the bound is 0.75x to 1.25x (R13.10, R13.16). |
| LP-10 | Clean frame: for any scene and any S, the clean frame is uniform (every pixel of all 15 tiles has one value) and equals the scene's corrected background target in every channel; the fade from the dust frame to it has exactly K0 in-betweens, each a cross-dissolve of the pair; the entry pairs have no cross-dissolve and no clean-frame blend: every entry in-between is a pure translation of the first frame of the pass (R13.9, R13.10, R13.17). |
| LP-11 | Loop start: for any S >= 1, any in-between counts and H >= 0, stored frame 0 is the uniform clean frame, `holdAfter[0]` is 0, `storedFrame(0)` is 0, and loop position 0 of the built `scenes.json` entry maps to the clean tile at every one of the 15 positions. The first pass after the first hold is the mirrored one: the stored frame that follows the entry in-betweens is `flipH` of the first normalized frame (R13.9, R14.1). |
| LP-12 | Entry is off-deck: for any synthetic frame with a foreground block of random size, color and position, in both directions, `slideIn` returns D within `[1, W]`; the frame translated by the start shift D has no foreground pixel inside the deck (the implied position the clean frame stands for); and the first stored image after the first hold has foreground pixels only in the entering band, the last `ceil(D / (k + 1)) + 1` columns at the entering edge. The clean frame and every held position contain no foreground pixel. A frame with no pixel above the threshold gives D = W. A pixel whose summed difference to the background is exactly 48 is not foreground, and one at 49 is (R13.9 to R13.20). |
| LP-13 | Entry speed: for any synthetic frame with a foreground block and any direction with D from `slideIn`, the displacement of the block between each two consecutive images of the entry (the off-deck start, the k in-betweens, the frame itself) equals `D / (k + 1)` within 1 px of rounding. When D >= `PX_PER_FRAME` it is within 0.5x to 1.5x of `PX_PER_FRAME` (44 px), and when D >= 66 within 0.75x to 1.25x. The positions move monotonically toward the final position. Translating the entry frame by the full shift D (and back) reproduces the original in every column the shift did not uncover, and the last entry image differs from the first source image by one step `D / (k + 1)` (R13.10, R13.14, R13.16, R13.20). |
| LP-14 | `substituteShifts`. Examples: `[-103, -162, -207, 0, -184]` gives `[-103, -162, -207, -196, -184]`; `[0, 0, 0]` is unchanged; `[0, 100, 0]` gives `[100, 100, 100]`; a rejected pair at the start or end takes its single neighbour's shift. Property: for any array of integers in `[-DX_MAX, DX_MAX]` with any number of zeros, (a) every non-zero input entry is unchanged, (b) the output has the same length, (c) the output contains no zero if the input contains at least one non-zero, and is all zeros otherwise, (d) every substituted value lies between the nearest earlier and nearest later usable input shifts (inclusive), or equals the single neighbour, (e) calling it twice on the same input gives the same output (determinism), and (f) it is idempotent: applying it to its own output changes nothing (R13.17). |
| LP-15 | `estimateShift` is exhaustive. (a) Property: for random synthetic frame pairs with two blocks of random size and color that move by different known shifts, `estimateShift` returns the global SAD minimum found by an independent brute-force implementation inside the test (every integer dx in `[-DX_MAX, DX_MAX]`, the same row sampling of every 4th row, the same corner-background fill, the same tie rule and margin rule). (b) Regression from the failure mode: a pair with a large faint object and a small high-contrast object, built so that the 4x downscaled coarse search misses the true minimum; the test asserts the exhaustive result equals the brute-force minimum and differs from what a coarse-then-refine reference implementation in the test returns. (c) Real-asset regression (skipped when `assets/` frames are absent): the mirrored estimates of the normal scene are within 2 px of `[-104, -162, -206, -128, -88]`, those of the worried scene within 2 px of `[-139, -234, -106]` followed by a pair with no usable shift (result 0), and those of the onfire scene within 2 px of `[-118, -80, -146, -168, -260]`. These expected values were measured by the independent brute-force search (every other row) and are expected to change slightly with the 4th-row sampling of the production function; the tolerance of 2 px covers that, and the values are re-measured if the trim, normalization or background correction changes (R13.15). |
| LP-16 | Narrow-window weight. For any `m` from 2 to 64 and `i` from 0 to `m`, with `t = i / m`: (a) `blendWeight(i, m)` is an integer in 0..256; (b) it is 0 for `t <= 3/8` and 256 for `t >= 5/8`; (c) it is 128 for `t = 1/2`; (d) it is non-decreasing in `i`; (e) symmetry: `blendWeight(i, m) + blendWeight(m - i, m) = 256`; (f) `wA + wB = 256` for the weights used by `interpolate`, so a pair of identical frames blends to that frame; (g) the exact values of the table in the `blendWeight` section for `m` from 2 to 7 (example test). `interpolate` with `dx != 0` uses `blendWeight` where both translated frames cover the pixel and the foreground-priority rule does not decide it (LP-18), and `interpolate` with `dx == 0` does not use it (R13.14, R13.16). |
| LP-17 | Coverage-aware compositing (R13.14, R13.16). (a) `coverage(W, shift, guard)` examples: `coverage(720, 0, 2)` is `{ 0, 720 }`; `coverage(720, 5, 2)` is `{ 7, 720 }`; `coverage(720, -5, 2)` is `{ 0, 713 }`; `coverage(720, 5, 0)` is `{ 5, 720 }`; `coverage(720, -5, 0)` is `{ 0, 715 }`; `coverage(720, 719, 2)` and `coverage(720, -719, 2)` are empty (`from == to`). Property: for random `W` from 1 to 1024, `shift` from `-W - 5` to `W + 5` and `guard` from 0 to 4, `0 <= from <= to <= W`; `to == W` for a positive shift and `from == 0` for a negative shift; the length is `max(0, W - abs(shift) - guard)` for a non-zero shift and `W` for a zero shift; the range for `guard` contains no column outside the range for `guard = 0`; mirror symmetry `coverage(W, -s, g) == { W - to, W - from }` of `coverage(W, s, g)`. (b) Cut only at the deck edge: for a synthetic pair on a flat background, a block of random height, width `w` and color that is fully inside `A` near the right edge and, in `B`, moved right by a known `dx` so that `B` holds only the part inside its own frame, and for `k` = 1, 2 and 3 (`interpolate(a, b, i, k, dx)` for every `i` from 1 to `k`), the rightmost column that carries the block color is `W - 1` or the block is fully inside the deck (exactly `w` consecutive columns carry its color). The same for a block leaving at the left with a negative `dx` and the leftmost column `0`. No in-between shows the guard columns or a background-colored strip where the block was cut. In the columns that both frames cover, foreground priority (LP-18) is what keeps the block whole; LP-17(b) checks the visible result and LP-18 checks the per-pixel rule. (c) Blocks inside both frames are unchanged: for a block that stays inside both frames the checks of LP-7 hold as before (position within 1 px, narrow-window weight), including `k` = 1 to 3. (d) Symmetry: flipping `a` and `b` horizontally and negating `dx` gives the horizontally flipped result, `interpolate(flipH(a), flipH(b), i, k, -dx) == flipH(interpolate(a, b, i, k, dx))`, byte for byte, because `roundDiv` rounds symmetrically. (e) Determinism: two calls with the same input return byte-identical frames (LP-4). |
| LP-18 | Foreground priority (R13.14, R13.16). Let `fg(p, bg)` be `abs(pR - bgR) + abs(pG - bgG) + abs(pB - bgB) > FOREGROUND_THRESHOLD`, with the imported constant (48). (a) Property: for random synthetic frames `a` and `b` with random pixel colors and random backgrounds `bgA` and `bgB`, any `dx` with `0 < abs(dx) <= DX_MAX`, `k` = 1 to 3 and every `i` from 1 to `k`, and for every output column that both translated frames cover (with `BOUNDARY_GUARD`), the output pixel equals the source pixel `a'` when `fg(a', bgA)` and not `fg(b', bgB)`, equals `b'` when `fg(b', bgB)` and not `fg(a', bgA)`, and equals the `blendWeight` blend of the two when both or neither are foreground; this holds for any `wB`, including `wB` = 0 and 256. (b) Threshold boundary: a pixel whose summed difference to its background is exactly 48 is not foreground and one at 49 is, in both frames, and the test imports `FOREGROUND_THRESHOLD` instead of repeating 48. (c) Seam: for a synthetic pair with a block of random size and color present in `A` only, placed so that it straddles the first column of the range that `B` covers (the seam between the columns only `A` covers and the columns both cover), and likewise mirrored for a block in `B` only, every in-between has the block at full width with no vertical edge at the seam; the visible width equals the block width minus the columns clipped by the deck edge. (d) Misaligned sprite: for a block of width `w` present in both frames at an offset `d` after translation, the silhouette in an in-between where the blend does not apply (non-overlap pixels) is the union of the two blocks, with width `w + abs(d)` within 1 px, and for `d` in 0 to 1 it equals one block within 1 px of fringe. (e) Not applied at `dx == 0`: `interpolate(a, b, i, k, 0)` is still the plain linear cross-dissolve (LP-6), also for frames with foreground pixels in only one frame. (f) Symmetry and determinism: flipping `a` and `b` horizontally and negating `dx` gives the horizontally flipped result byte for byte, and two calls with the same input return identical frames (LP-4). |
| SH-1 | `parseShortcut(formatShortcut(s)) == s` for any valid shortcut. |

**Hook server** (`hook-server.test.ts`) starts the real server on port 0.

| ID | Property |
|---|---|
| HS-1 | `server.address().address == '127.0.0.1'`. |
| HS-2 | For any method except POST on a state route: 405 and no tracker event. |
| HS-3 | For any request that carries an `Origin` header (any value, including empty), any route: 403 and no tracker event. |
| HS-4 | For any `Host` header other than the two allowed values: 403. |
| HS-5 | For arbitrary byte bodies, up to and above the cap: the response is 2xx or 4xx, never a crash, and a following `GET /v1/health` still answers 200. |
| HS-6 | A `session_id` that fails the pattern gives 400 and no event. |

### Example-based tests

Layout content (the exact tables of R1), `classifyOsaError` on recorded strings, focus-strategy keystroke tests for each `chatFocus` value and the Cmd+L scan (R15.6, R16.7), no `console` or `/tmp` use in source, the scenario of R9.9 (Git drawer, Review Changes, `SUBMIT`, only Stop live), hook install dry run on a temporary home, deterministic asset build, mock-based flows for every key including cancellation paths, and the Stop honesty check (no keystroke is sent when Stop is pressed).

### Manual and spike checks (not automatable)

| ID | Check | Feeds |
|---|---|---|
| S1 | Which hook formats the IDE reads from `~/.kiro/hooks` and `.kiro/hooks`, whether stdin carries `session_id`, and whether the id equals the `sess_` directory name | R8, R11, Open Question 3 |
| S2 | Frame rate of 15 `setImage` calls per tick, call ordering, SVG font rendering on hardware | R14, placeholder fallback |
| S3 | `screencapture -i <path>` as capture method | R19 amendment |
| S4 | Pasteboard snapshot and restore of an image and a file reference | R16.2 |
| S5 | Does Cmd+L or Cmd+Shift+L focus the chat without attaching the file. Done: Cmd+L focuses with no chip, Cmd+Shift+L opens a new session | Open Question 2, R16.7 |
| S6 | Do file-reference attachments add to `images` in `user` records | Open Question 15 |
| S7 | Profile file format: generate or commit | R2.3 |
| S8 | Each Phase 2 shortcut (Cmd+Opt+Left, Cmd+Opt+Right, Cmd+W, Cmd+F, Cmd+T) and Term to Chat (Cmd+Shift+R) on the installed Kiro, recorded with the version in `docs/kiro-shortcut-verification.md` | R22, R25 |

### Kiro features used in testing

The router and scheduler properties are the places where a property test is likely to find a bug a unit test would miss. Any such find goes into `docs/kiro-usage-journal.md` with the date and a note on what a unit test would have missed (R30.10). Hooks planned for the task phase: run `vitest run` and `check-layout` after task completion, and validate the manifest on save.

## Requirements coverage

| Requirement | Design section |
|---|---|
| R1, R2, R3 | Layout as data; Asset build pipeline; Placeholder and gauge image generation |
| R4, R5 | Navigation Router; Scene library and scheduler (restore, later keys) |
| R6, R8 | Hook server |
| R7, R10 | WorkTracker; PromptGuard |
| R9 | Router view; Scene scheduler exclusion rules |
| R11, R12, R26 | Health, mood and Stats |
| R13.1 to R13.8 | Asset build pipeline (steps 1 to 7) |
| R13.9 to R13.14 | Asset build pipeline (steps 4 to 6: rotated base sequence starting on the clean frame, clean frame per pass, variable in-between counts, slide-in entry, `scene/constants.ts`, `scene/loop-layout.ts`, `scenes.json`, determinism); tests LP-1 to LP-4, LP-6 to LP-13, LP-17, LP-18 |
| R13.15 to R13.17 | Motion-compensated in-betweens (`scripts/scenes/motion.ts`: `estimateShift`, `substituteShifts`, `pairInBetweens`, `warpHorizontal`, `blendWeight` (narrow window, HALF_WINDOW = 1/8, R13.16), `coverage` (covered column range with BOUNDARY_GUARD = 2, R13.16), `interpolate` (coverage-aware compositing and foreground priority, R13.14, R13.16), `foregroundBox`, `slideInCount`, `slideIn`, DX_MAX, SAD margin, foreground threshold (`scene/constants.ts`), known limit, known limit of the foreground priority, open risk of the substitute shift, build time); build pipeline step 5 (in-pass pairs: estimate, substitute, then k and interpolate); tests LP-4, LP-6, LP-7, LP-9, LP-12, LP-13, LP-14, LP-15, LP-16, LP-17, LP-18 |
| R13.18 to R13.20 | Asset build pipeline (step 7 hold layout on the clean frame, loop starting at position 0, constants module, `scenes.json` shape); Scene library (`storedFrame`, validation F + 2H = N and a = 0); tests LP-8, LP-10, LP-11, SC-9 |
| R14.1 to R14.11 | Scene library and scheduler |
| R14.12 to R14.14 | Resolved values (fixed interval 66 ms, fallback 83 ms with `PX_PER_FRAME` 55); Scene library (preload, N); Scheduler (unchanged logic, start at position 0); tests LP-5, SC-9 |
| R14.15 | Scheduler (held ticks are ordinary ticks, start at position 0); Scene library (`storedFrame`); tests SC-9, SC-10 |
| R15 to R24 | Flows and the Automation Layer |
| R25 | Layout (Phase 2 availability); Testing S8; Open Question 2 strategy |
| R27 | Extension points for `phantomdeck-cli`; Layout |
| R28 | ProfileManager |
| R29 | Error handling; Logging |
| R30 | Testing strategy |
| R31, R32 | Package structure (no dead code); documentation is a task item |

## Open points carried into tasks

- Spikes S1 to S8 run first or alongside the first tasks that depend on them.
- `requirements.md` amendments are needed only if S3 succeeds (R19) or the owner rejects a decision in "Decisions that need owner approval".
- `product.md` still says Sessions is a read-only listing, and `kiro-gotchas.md` is verified on 1.3.0 while 1.4.86 is installed. Both steering files need an update after approval.
