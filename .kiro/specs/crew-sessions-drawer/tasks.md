# Implementation Plan: crew-sessions-drawer

## Overview

Four steps in TypeScript, following design.md: layout and the Crew key first, then the Gateway client and the pure Crew logic, then the drawer wiring and docs, then one owner check on the deck. Every coding task ends with the touched tests and `npm run test:fast`, then one conventional commit, then a push to origin main. Never commit or push a failing state, `rules.txt`, secrets or screenshots.

## Tasks

- [x] 1. Layout and Crew key
  - Commit `assets/icons/kiro_crew.png` unedited with this task. Give `drawer(id, keys)` an optional `pinned` argument and pin Struct (`snippets.struct`, action id `struct` unchanged) at Snippets index 14 (row 2, col 4); move Term to Chat to (1,0) and add the opener `home.crew` at (2,0) with `art: "kiro_crew"`.
  - Add `"crew"` to `DRAWER_IDS` with a stub drawer like the `kiro-cli` stub, and extend the core hygiene scan to fail on `kirocrew`, `5476` or `/api/chat` under `packages/core/src`.
  - Layout tests: new positions, Struct at Snippets index 14, `check-layout` passing with `kiro_crew`, hygiene rule. Run the touched tests and `npm run test:fast`, then commit (`feat:`) and push to origin main.
  - _Requirements: 1.1, 1.2_

- [x] 2. Gateway client and pure Crew logic
  - In `packages/streamdeck-plugin/src/crew/`: `GatewayClient` minting the ticket with `kirocrew token --ttl 15m` (stdout only), exchanging it with `GET /?token=`, keeping cookies and the fixed Origin in memory only, re-minting once on 401 or 403, gating `/api/status` on version ≥ 0.12.0, and returning `offline` on connection errors, 404 or 400 (2 s timeout).
  - `crew/model.ts`: slot key validation, `visibleRows`, `crewState`, `crewAlert`, `orderCards` with the cap of 14, and `stopDecision` with the 3 s cooldown.
  - fast-check properties 1 to 5 from design.md (at least 100 runs each, tagged `Feature: crew-sessions-drawer, Property N`), and vitest units with mocked `fetch` and `ExecPort`: stdout-only mint, Origin and Cookie on every `/api/*` call, one re-mint, offline cases, and a logger spy that never sees ticket or cookie text. Run the touched tests and `npm run test:fast`, then commit (`feat:`) and push to origin main.
  - _Requirements: 1.3, 1.4, 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.5, 4.2_

- [x] 3. Crew drawer wiring and docs
  - `crew-wiring.ts` next to `cli-wiring.ts`: contribute the drawer before `freeze()`, poll `slots()` every 2.5 s and `status()` every 15 s while offline (no single-slot GET), render cards with the cli-drawer card renderer, run `kirocrew open <slot_key>` through `ExecPort` with `shell: false` on press, and send one `POST .../stop` on a hold of about 1 s with the 3 s cooldown. No approve, reject, steer or prompt path.
  - Approval blink on (2,0) on home and on the working screen through `createApprovalPulse` (narrow the `PulseWatcher` type in cli-drawer, type-only); offline opener image and offline card with presses ignored; `onShow` stops running animations first.
  - README: new key map and a short, honest Kiro Crew section (what the drawer does and does not do); `npm run check:docs` passes. Vitest units with fake timers for the poll interval, offline presses making no calls, and the hold flow. Run the touched tests and `npm run test:fast`, then commit (`feat:`) and push to origin main.
  - _Requirements: 1.3, 1.4, 2.4, 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 4.2_

- [x] 4. Owner deck check (owner only, live Crew)
  - The owner checks on the deck: the approval blink on (2,0) on home and on the working screen, Hold_Stop on a `working` or `waiting` card, that a press opens the right session (Open Question 2), and the offline state with the Gateway stopped.
  - Record the results in `docs/spikes/crew-acceptance.md` with the date from `date`; screenshots stay in `/tmp`. Run `npm run test:fast`, then commit (`docs:`) and push to origin main.
  - _Requirements: 1.3, 1.4, 3.4, 3.5, 4.2_

## Notes

- No task is optional. Task 4 is a manual owner check on hardware; the agent only writes the results file after the owner reports them.
- Post-check fixes after task 3 (ordering, New Session key, date badges, offline key and launch, Crew exclusion, vanished-log turn end) are folded into requirements.md and design.md on 2026-11-20. They add no new tasks.
- Open questions 3 (approve/reject drawer) and 4 (polling cost) stay open; 1, 2 and 5 are resolved.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2"] },
    { "id": 2, "tasks": ["3"] },
    { "id": 3, "tasks": ["4"] }
  ]
}
```
