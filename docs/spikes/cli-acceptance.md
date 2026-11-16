# Kiro CLI deck checks

One section per CLI step deck check from
`.kiro/specs/phantomdeck-cli/tasks.md`. Each section records the owner's
results on the Stream Deck MK.2 (classic 15 keys).

## CLI step 1: drawer layout, BACK and New Session

- Date: 2026-11-16
- Kiro IDE: 1.4.178
- kiro-cli: 3.3.0
- iTerm2: 3.7.7
- Plugin commit: `9d6e14f`
- Device: Stream Deck MK.2, classic 15 keys
- Before the check: the full `npm test` passed (132 files, 1259 tests).

Owner results:

1. PASS. The home Kiro CLI opener opens the drawer: BACK at (0,0),
   New Session at (0,1), Voice, Model, Compact and Tangent placeholders,
   and nine dark empty slots.
2. PASS. The Model, Compact and Tangent placeholder labels are visible.
3. PASS. New Session opens the folder chooser. Cancel does nothing.
   A chosen folder opens a new iTerm2 window running `kiro-cli` in that
   folder, and the drawer stays open. The next press starts the chooser
   at the last folder.
4. PASS. A second New Session press while the chooser is open does
   nothing.
5. PASS. BACK returns home.
6. PASS. Home, the working screen and the other drawers are unchanged.

## CLI step 2: live session cards

- Date: 2026-11-16
- Kiro IDE: 1.4.178
- kiro-cli: 3.3.0
- iTerm2: 3.7.7
- Plugin commit: `b68b629`, then fix `4e9e174`
- Device: Stream Deck MK.2, classic 15 keys
- Setup: two `kiro-cli` sessions, both opened with the deck's New Session
  key (iTerm2).

Owner results:

1. PASS. Both sessions appeared as cards with the bone frame, the session
   name and `idle`.
2. PASS. Long names scroll inside the frame.
3. PASS. Compact, Model and Tangent show the owner's art.
4. PASS. Pressing a card brought its iTerm2 tab to the front.
5. PASS. The other card brought the other tab to the front.
6. PASS. A session closed with `/quit` disappeared from the drawer within
   seconds.
7. PASS. No macOS permission prompt appeared. The permission was already
   granted.

Findings:

- (a) After a card press the drawer closed and the deck went home. The
  owner wants the drawer to stay open. Fixed in `4e9e174`, which replaces
  R12.4 and R13.5 (recorded in `docs/spec-deviations.md`). Re-check on the
  deck in the next deck check (CLI step 7).
- (b) A card showed `idle` while its session was working. This is
  expected in this step: card states (WORKING, approval blink) belong to
  CLI step 7. The owner moved step 7 before step 3.

Not covered by this run (listed in task 2.24, no owner result recorded):

- A session in Terminal.app, and an open IDE session that must get no
  card.
- Newest-first card order.
- Unused slots as dark tiles that ignore presses.
- `/tangent` inside a session adds no card.
- A failed focus notifies.
- Starting IDE work while the drawer is open closes it and shows the
  working screen.

## CLI step 3: card states and animation

- Date: 2026-11-16
- Kiro IDE: 1.4.178
- kiro-cli: 3.3.0
- iTerm2: 3.7.7
- Plugin commit: `d5f90ef`, then label fix `f3a1bff`
- Device: Stream Deck MK.2, classic 15 keys
- Setup: the Kiro CLI drawer open during every check. This run is also
  the deck part of check C1 (`docs/spikes/phase2-cli-checks.md`).

Owner results:

1. PASS. A long CLI turn showed `WORKING` with the sliding purple strip.
   The card went back to idle after the answer.
2. PASS. A held `sw_vers` tool approval made the card blink orange-red.
   After the approval the card showed working, then idle.
3. PASS. Ctrl+C during a turn returned the card to idle.
4. PASS. Inside `/tangent`, a held approval made the parent card blink.
   No separate tangent card appeared.
5. PASS. A card press focused the tab and the drawer stayed open
   (re-check of `4e9e174`).
6. PASS. BACK during an animation left no late frame on home.
7. PASS. The IDE working screen, the ghost and Stats did not react to CLI
   work.

Findings:

- (a) The owner wants a label on the waiting card. Decided label:
  `APPROVE?`. Fixed in `f3a1bff`. Check it on the deck in the next deck
  check.

Not covered by this run (listed in task 3.3, no owner result recorded):

- Card order `waiting`, then `working`, then `idle`.
- `WORKING` on the parent card for a turn inside `/tangent`.

Follow-ups (owner decisions, need a spec change made separately):

- Holding a working or waiting card for about 1 s stops the turn with one
  Ctrl+C. A short press still focuses the tab.
- The card shows a short "STOPPED" flash when the turn stops.
- Owner check: in an idle `kiro-cli`, one Ctrl+C only shows the warning
  "press Ctrl+C or Ctrl+D again to exit", and a second Ctrl+C exits. The
  deck must therefore send only one Ctrl+C per hold.
