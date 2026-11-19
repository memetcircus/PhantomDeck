# Design Document: crew-sessions-drawer

## Overview

The Crew_Drawer is a contributed drawer like the Kiro CLI drawer. It polls the Kiro Crew Gateway (`http://localhost:5476`, Crew 0.12.2) for `GET /api/chat/slots`, shows up to 14 Crew_Cards drawn with the CLI card renderer, opens a session with `kirocrew open <slot_key>` and stops a turn with `POST /api/chat/slots/<slot_key>/stop`. It never approves, rejects, steers or prompts. Sources: `.agents/tasks/crew-bots-spike/report.md`, Grid `tech.md` (Gateway section) and `GridGatewayClient.cs` (read only).

## Architecture

### Package placement (owner decision 2026-11-19)

- Code lives in `packages/streamdeck-plugin/src/crew/`, wired in a new `crew-wiring.ts` next to `cli-wiring.ts`. It registers through `DrawerRegistry.contributeDrawer` before `freeze()`. It imports `buildCardFrames`, `cardName`, `createApprovalPulse`, `HOLD_MS`, `STOP_COOLDOWN_MS`, `inCooldown` and `ExecPort` from `@phantomdeck/cli-drawer`, which the plugin already depends on. No new package.
- `packages/core/src` gets only layout data: `"crew"` in `DRAWER_IDS` and a stub drawer like the `kiro-cli` stub. Core holds no Gateway, `kirocrew` or Crew code. The core hygiene scan gains a rule that fails on `kirocrew`, `5476` or `/api/chat` under `packages/core/src`.
- `createApprovalPulse` takes `Pick<CliWatcher, ...>`. The `PulseWatcher` type is narrowed to `{ snapshot(): { waiting: boolean }; subscribe(...) }` so the Crew poller fits. This is a type-only change in cli-drawer.

### Layout (Requirement 1.1, 1.2)

- Home row 1, col 0: `action("home.term-to-chat", ...)`. Row 2, col 0: `opener("home.crew", "Kiro Crew", "crew", { art: "kiro_crew", phase: 2 })`.
- Struct leaves home. The `drawer(id, keys)` helper gains an optional `pinned: Readonly<Record<number, KeyDef>>` argument. Snippets passes `{ 14: action("snippets.struct", "Struct", "struct", { art: "struct" }) }`. The six snippet keys stay at indices 1 to 6, empties fill 7 to 13, and Struct sits at row 2, col 4, apart from them. The action id `struct` and its flow are unchanged.
- The icon pipeline (`build-assets.ts`) already collects every `key.art`, so `kiro_crew` is downscaled from `assets/icons/kiro_crew.png` (472 px) to 144 px in the generated folder. The original is never written.
- Crew_Drawer page: BACK at index 0, cards `crew.slot-1` to `crew.slot-14` at indices 1 to 14.

## Data Models

`SlotRow` keeps only the fields the deck reads from a `/api/chat/slots` row; `messages` and `last_message` are dropped at parse time. A row without a string `key` or the three booleans is skipped.

```ts
interface SlotRow { key: string; title?: string; mode?: string; running: boolean; needs_input: boolean; pending_approval: boolean; last_activity_ts?: number }
interface CrewSnapshot { online: boolean; cards: readonly { slotKey: string; name: string; state: "waiting" | "working" | "idle" }[]; waiting: boolean }
```

## Components and Interfaces

```ts
type GatewayResult<T> = { ok: true; value: T } | { ok: false; reason: "offline" | "auth" | "version" | "bad-response" };
interface GatewayClient {                     // mocked in tests
  status(): Promise<GatewayResult<{ version: string }>>;
  slots(): Promise<GatewayResult<readonly SlotRow[]>>;
  stop(slotKey: string): Promise<GatewayResult<void>>;
}
interface CrewCommands { open(slotKey: string): Promise<boolean> }   // over ExecPort
```

- **GatewayClient (Requirement 2).** Mints a ticket with `ExecPort(kirocrewPath, ["token", "--ttl", "15m"])`, reads stdout only (stderr carries config warnings) and takes the `token` query value of the printed URL. Exchanges it with `GET /?token=<ticket>`, `Origin: http://localhost:5476`, `redirect: "manual"`, and keeps the `name=value` pairs from `headers.getSetCookie()` in a private in-memory map. Every `/api/*` call sends `Cookie` and the same `Origin`. Ticket and cookies never reach a log, a file or an error message. On 401 or 403 it clears the cookies, mints and exchanges once, and retries the call once. A second failure returns `auth`. A connection error, 404 or 400 returns `offline`. Base URL and Origin are one constant, so they cannot drift. Requests use Node `fetch` with a 2 s timeout.
- **Version gate (1.4).** `status()` runs once at start and after every `offline`. `version` must parse as `x.y.z` and be ≥ 0.12.0, else `version`. Any failure state is Offline.
- **CrewCommands (3.4).** `kirocrew` is found with the existing executable resolver (absolute path). `open` runs `ExecPort(path, ["open", slotKey])` with `shell: false` (the `exec.ts` wrapper) and reads stdout only. Every slot key must match `^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$` (the `build_deep_link` rule in Crew) before it reaches `open` or a URL. The URL path also uses `encodeURIComponent`.
- **CrewPoller.** Polls `slots()` every 2.5 s while the plugin runs and the Gateway is online. It also polls with the drawer closed, like the CLI watcher, so approval alerts work on home and on the working screen (Requirement 2.4, owner decision 2026-11-19). While offline it retries `status()` every 15 s. It never calls the single-slot GET. Each `CrewSnapshot` is built from the pure functions below, and subscribers get `waitingChanged`, the same shape the CLI watcher emits.
- **CrewDrawer contribution.** `onShow` calls `surface.stop()` first (no scene or ghost frame may overwrite the drawer, as in the CLI drawer), then draws or plays each card's frames. `onHide` stops all keys. `holdMsFor` returns `HOLD_MS` (1000) for slot keys. `onPress` of BACK closes the drawer. The core returns to home or to the working screen.
- **Approval pulse (1.3).** `createApprovalPulse({ watcher: poller, frames: kiro_crew pulse frames, alert: on => host.setAlert("crew", on) })`. On home it plays on the opener at (2,0). On the working screen the core's `ALERT` rule makes (2,0) live while `waiting`, exactly like the CLI opener. The scene tile returns when the alert ends.
- **Offline rendering (1.4).** While offline, `onOpenerShow` plays a one-frame image: the Crew art under `PAST_DIM` with the status line `offline`. The drawer shows one `offline` card in slot 1, and every card press and hold returns `ignored` with no Gateway call and no `kirocrew` run.

## Pure functions (`crew/model.ts`)

- `visibleRows(rows)` drops rows whose `mode === "member"` (Bot threads). Sleeping rows are not dropped yet: no field is known (Open Question 1). The function has one `isSleeping(row)` hook that returns false.
- `crewState(row)`: `pending_approval` → `waiting` (CLI blink), else `running` → `working`, else `needs_input` → `waiting`, else `idle`. `past` never occurs.
- `orderCards(rows)`: approval first, then running, then `last_activity_ts` descending, then `key` ascending as a stable tie-break. Fallback: a row whose `last_activity_ts` is missing or null ranks after rows that have it and is ordered by `key` ascending. Then take 14. Crew 0.12.2 emits `last_activity_ts` in its list-row projection (`kiro_crew/dashboard/slot_projection.py`, line 578); its live value was not observed (Open Question 5).
- `crewAlert(rows)` is true when any row of `visibleRows` has `pending_approval`.
- Card spec: `{ name: cardName(row.title, null) with fallback "Crew", state: crewState(row) }`.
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

For any list of rows, `orderCards` returns `min(14, n)` distinct input rows, sorted by (approval, running, `last_activity_ts` desc with missing or null last, key). The result does not depend on the input order, and no dropped row ranks above a kept row.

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

1. Which Slot_Row field marks a session as sleeping (the spike found none; the 0.12.2 list-row projection has no sleeping field, so the app probably derives it client-side). 2. Whether `kirocrew open` opens the right session (unverified). 3. A later approve/reject drawer (out of scope). 4. Polling cost of the 51 KB list every 2.5 s versus WebSocket slot frames. 5. `last_activity_ts`: field confirmed in the 0.12.2 source (`slot_projection.py`, line 578), live value unverified.
