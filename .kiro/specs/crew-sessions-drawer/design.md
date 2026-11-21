# Design Document: crew-sessions-drawer

## Overview

The Crew_Drawer is a contributed drawer like the Kiro CLI drawer. It polls the Kiro Crew Gateway (`http://localhost:5476`, Crew 0.12.2) for `GET /api/chat/slots`, shows up to 13 Crew_Cards drawn with the CLI card renderer, opens a session with `kirocrew open <slot_key>`, starts one with the New Session key and stops a turn with `POST /api/chat/slots/<slot_key>/stop`. It never approves, rejects, steers or sends messages. Sources: `docs/spikes/crew-bots-spike.md`, and the Gateway notes and client of the author's sibling Kiro Crew project (read only).

## Architecture

### Package placement (owner decision 2026-11-19)

- Code lives in `packages/streamdeck-plugin/src/crew/`, wired in a new `crew-wiring.ts` next to `cli-wiring.ts`. It registers through `DrawerRegistry.contributeDrawer` before `freeze()`. It imports `buildCardFrames`, `cardName`, `createApprovalPulse`, `HOLD_MS`, `STOP_COOLDOWN_MS`, `inCooldown` and `ExecPort` from `@phantomdeck/cli-drawer`, which the plugin already depends on. No new package.
- `packages/core/src` gets only layout data: `"crew"` in `DRAWER_IDS` and a stub drawer like the `kiro-cli` stub. Core holds no Gateway, `kirocrew` or Crew code. The core hygiene scan gains a rule that fails on `kirocrew`, `5476` or `/api/chat` under `packages/core/src`.
- `createApprovalPulse` takes `Pick<CliWatcher, ...>`. The `PulseWatcher` type is narrowed to `{ snapshot(): { waiting: boolean }; subscribe(...) }` so the Crew poller fits. This is a type-only change in cli-drawer.

### Layout (Requirement 1.1, 1.2)

- Home row 1, col 0: `action("home.term-to-chat", ...)`. Row 2, col 0: `opener("home.crew", "Kiro Crew", "crew", { art: "kiro_crew", phase: 2 })`.
- Struct leaves home. The `drawer(id, keys)` helper gains an optional `pinned: Readonly<Record<number, KeyDef>>` argument. Snippets passes `{ 14: action("snippets.struct", "Struct", "struct", { art: "struct" }) }`. The six snippet keys stay at indices 1 to 6, empties fill 7 to 13, and Struct sits at row 2, col 4, apart from them. The action id `struct` and its flow are unchanged.
- The icon pipeline (`build-assets.ts`) already collects every `key.art`, so `kiro_crew` is downscaled from `assets/icons/kiro_crew.png` (472 px) to 144 px in the generated folder. The original is never written.
- Crew_Drawer page: BACK at index 0, `crew.new-session` (art `new_session`) at index 1, cards `crew.slot-1` to `crew.slot-13` at indices 2 to 14.

## Data Models

`SlotRow` keeps only the fields the deck reads from a `/api/chat/slots` row; `last_message` and message text are dropped at parse time; only a message count is kept. Parsing derives `activityMs` (Activity_Time: `last_turn_ts`, else `last_ts`, else `created`). A row without a string `key` or the three booleans is skipped.

```ts
interface SlotRow { key: string; title?: string; mode?: string; running: boolean; needs_input: boolean; pending_approval: boolean; last_turn_ts?: string; last_ts?: string; created?: string; pinned?: boolean; messages?: number }
interface CrewSnapshot { online: boolean; cards: readonly { slotKey: string; name: string; state: "waiting" | "working" | "idle"; activityMs?: number }[]; waiting: boolean }
```

## Components and Interfaces

```ts
type GatewayResult<T> = { ok: true; value: T } | { ok: false; reason: "offline" | "auth" | "version" | "bad-response" };
interface GatewayClient {                     // mocked in tests
  status(): Promise<GatewayResult<{ version: string }>>;
  slots(): Promise<GatewayResult<readonly SlotRow[]>>;
  createSlot(name: string): Promise<GatewayResult<{ key: string }>>;   // POST /api/chat/slots {"name"} only
  stop(slotKey: string): Promise<GatewayResult<void>>;
}
interface CrewCommands { open(slotKey: string): Promise<boolean> }   // over ExecPort
```

- **GatewayClient (Requirement 2).** Mints a ticket with `ExecPort(kirocrewPath, ["token", "--ttl", "15m"])`, reads stdout only (stderr carries config warnings) and takes the `token` query value of the printed URL. Exchanges it with `GET /?token=<ticket>`, `Origin: http://localhost:5476`, `redirect: "manual"`, and keeps the `name=value` pairs from `headers.getSetCookie()` in a private in-memory map. Every `/api/*` call sends `Cookie` and the same `Origin`. Ticket and cookies never reach a log, a file or an error message. On 401 or 403 it clears the cookies, mints and exchanges once, and retries the call once. A second failure returns `auth`. A connection error, 404 or 400 returns `offline`. Base URL and Origin are one constant, so they cannot drift. Requests use Node `fetch` with a 2 s timeout.
- **Version gate (1.4).** `status()` runs once at start and after every `offline`. `version` must parse as `x.y.z` and be ≥ 0.12.0, else `version`. Any failure state is Offline.
- **CrewCommands (3.4).** `kirocrew` is found with the existing executable resolver (absolute path). `open` runs `ExecPort(path, ["open", slotKey])` with `shell: false` (the `exec.ts` wrapper) and reads stdout only. Every slot key must match `^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$` (the `build_deep_link` rule in Crew) before it reaches `open` or a URL. The URL path also uses `encodeURIComponent`.
- **CrewPoller.** Polls `slots()` every 2.5 s while the plugin runs and the Gateway is online. It also polls with the drawer closed, like the CLI watcher, so approval alerts work on home and on the working screen (Requirement 2.4, owner decision 2026-11-19). While offline it retries `status()` every 15 s, or every 2 s for 30 s after a launch (`boost()`). It never calls the single-slot GET. Each `CrewSnapshot` is built from the pure functions below, and subscribers get `waitingChanged`, the same shape the CLI watcher emits.
- **Launch (1.5).** `crew/launch.ts` is the contribution's generic `onOpenerPress()` (core hook; `handled` keeps the drawer closed). Offline, it runs `/usr/bin/open -b com.amazon.kiro.crew` through `ExecPort` (argv, no shell) at most once per 5 s and calls `poller.boost()`. Online, it returns `default`.
- **New Session (3.6).** `crew/new-session.ts`: online only, 3 s debounce; reads a fresh `slots()`, reuses `findEmptySession` (title `New Session…` or `...`, `messageCount` 0, not running, not orchestrating, no approval, not a Bot thread), else `createSlot(newSessionName(now))`; validates the key, then `open`. Failures log fixed texts only.
- **Crew exclusion (Requirement 5).** `packages/streamdeck-plugin/src/crew-exclusion.ts` holds `isCrewSession(sessionJson)` (`agentMode` starts `kirocrew`, or a `_meta.kiro.customAgents` id does) and a lookup by hook `session_id`. Core takes them as injected predicates (`isExcluded` in the origin gate, `isExcludedSession` in the turn watcher, and Stats), with no Crew term in core. The turn watcher counts a reported turn whose `messages.jsonl` vanished as ended, and the plugin logs one info line per work start and stop.
- **CrewDrawer contribution.** `onShow` calls `surface.stop()` first (no scene or ghost frame may overwrite the drawer, as in the CLI drawer), then draws or plays each card's frames. `onHide` stops all keys. `holdMsFor` returns `HOLD_MS` (1000) for slot keys. `onPress` of BACK closes the drawer. The core returns to home or to the working screen.
- **Approval pulse (1.3).** `createApprovalPulse({ watcher: poller, frames: kiro_crew pulse frames, alert: on => host.setAlert("crew", on) })`. On home it plays on the opener at (2,0). The plugin raises the `crew` alert once at start and never lowers it, so (2,0) is always live on the working screen, like the CLI opener; the pulse only animates the image.
- **Offline rendering (1.4).** While offline, `onOpenerShow` plays a one-frame image: the Crew art under a 0.7 dim layer with no label. The drawer shows one `offline` card in slot 1, and every card press and hold returns `ignored` with no Gateway call and no `kirocrew` run.

## Pure functions (`crew/model.ts`)

- `visibleRows(rows)` drops rows whose `mode === "member"` (Bot threads). Sleeping is not mirrored: the Gateway has no field, and the app derives it client-side (7-day window plus unread and open exemptions) from storage the deck cannot read.
- `crewState(row)`: `pending_approval` → `waiting` (CLI blink), else `running` → `working`, else `needs_input` → `waiting`, else `idle`. `past` never occurs.
- `orderCards(rows)`: all approval rows, then all running rows (a row that is both counts as approval), then the `CREW_RECENT_LIMIT` (6) newest other rows, pinned first within that group. Each group sorts by `activityMs` descending, a missing time last, then `key` ascending. Then take 13 (`CREW_CARD_COUNT`). `needs_input` alone gets no group.
- `crewAlert(rows)` is true when any row of `visibleRows` has `pending_approval`.
- Card spec: `{ name: cardName(row.title, null) with fallback "Crew", state: crewState(row) }`, plus `dateBadge(activityMs)` (`Nov 7`, local time, 16 px line at y 40) and `bg` from `dayColorIndexes`: distinct local days among the cards, newest first, mapped in order onto the 6-colour dark `DAY_PALETTE` (no orange or red). The name is centred below the badge. The CLI card renderer treats both fields as optional, so CLI cards are unchanged.
- `findEmptySession(rows)` and `newSessionName(ms)` (`phantomdeck-yyMMdd-HHmmss`, local time) serve the New Session key.
- `stopDecision(state, lastStopAt, now)` returns `send` only for `working` or `waiting` and `!inCooldown(lastStopAt, now)`. The flow records `lastStopAt[slotKey] = now` before the POST, so overlapping holds send at most one POST per 3 s per slot. A hold on an `idle` card is not consumed and acts as a press.

## Error Handling

- Every Gateway or exec failure degrades to Offline or to `alert` feedback on the key. Nothing throws into the router.
- Logs go through the Stream Deck logger (`createCliLog` pattern). Info lines name the event only (`crew offline (version)`, `crew stop sent`, `crew open failed`). Slot keys and titles appear only at debug. Ticket, cookies and `kirocrew` stdout are never logged at any level. Offline (connection error, 404, 400, old version) is logged once per transition, never per poll, and shows no error alert.

## Correctness Properties

### Property 1: Row filter

For any list of slot rows, `visibleRows` returns exactly the rows whose `mode` is not `member`, in input order.

**Validates: Requirements 3.1, 1.3**

### Property 2: State mapping

For any slot row, `crewState` equals the first match of the table pending_approval → waiting, running → working, needs_input → waiting, else idle. `crewAlert(rows)` is true exactly when some visible row maps to `waiting` through `pending_approval`.

**Validates: Requirements 3.2, 1.3**

### Property 3: Ordering and cap

For any list of rows, `orderCards` returns `at most 13` distinct input rows, sorted as approval rows, running rows, then only the 6 newest other rows (pinned first, missing time last, ties by key). The result does not depend on the input order, and at most 13 rows are returned.

**Validates: Requirements 3.3**

### Property 4: Stop cooldown

For any sequence of (slot, card state, time) holds, the flow sends a POST only for `working` or `waiting` cards, and any two POSTs for the same slot are at least 3000 ms apart.

**Validates: Requirements 3.5**

### Property 5: Version gate and slot key validation

For any version string, the gate passes exactly when it parses as `x.y.z` ≥ 0.12.0. For any string, `open` and `stop` reach exec or fetch only when it matches the slot key pattern.

**Validates: Requirements 1.4, 3.4**

## Testing Strategy

- fast-check, at least 100 runs per property, tagged `Feature: crew-sessions-drawer, Property N`.
- vitest units against a mocked `fetch` and `ExecPort`: ticket mint reads stdout only; the Origin and Cookie headers are sent on every `/api/*` call; one re-mint on 401 and on 403; 404 and 400 go Offline; offline presses make no calls; a logger spy never sees ticket or cookie text; fake timers check the 2.5 s poll and that no single-slot GET occurs.
- Layout test: the new positions, Struct at snippets index 14, and `check-layout` passing with `kiro_crew`. A hygiene scan checks that core has no Crew references and that crew code has no approve route.
- `npm run check:docs` guards the README key map and the Kiro Crew section.
- The owner checks once on the deck: blink on home and on the working screen, Hold_Stop, the opened session and the offline state. Screenshots stay in `/tmp`.

## Open Questions
1. Resolved: sleeping has no Gateway field; it is client-side and not mirrored. 2. Resolved: `kirocrew open <slot_key>` opens that slot (verified on the deck). 3. A later approve/reject drawer (out of scope). 4. Polling cost of the 51 KB list every 2.5 s versus WebSocket slot frames. 5. Resolved: `last_activity_ts` is replaced by Activity_Time (`last_turn_ts || last_ts || created`).
