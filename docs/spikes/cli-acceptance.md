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

## CLI step 4: Voice key and hold to stop

- Date: 2026-11-17
- Kiro IDE: 1.4.178
- kiro-cli: 3.4.0 (read on 2026-11-17 when this result was recorded)
- iTerm2: 3.7.7
- Stream Deck app: 7.6.1
- Keyboard layout: Turkish-QWERTY-PC
- Plugin commits: `9bcc04e`, `16ae9a1`, `3b4bee4`, `97201d5`, then fixes
  `bdf4e58` and `72acb3a`
- Device: Stream Deck MK.2, classic 15 keys
- Setup: the Kiro CLI drawer open during every check. This run is also
  check C9 and check C11 (`docs/spikes/phase2-cli-checks.md`).

First run finding (bug):

- (a) The original two-state Voice toggle sent `/voice` and Enter on the
  third press while the dictated text was still in the input. `/voice`
  was appended to the text, the line was submitted as a prompt, and the
  key wrongly showed `REC`.
- Owner checks: `/voice` only works on an empty input. Holding Space does
  not start recording when text is present.
- Owner decision: a three-press cycle. Press 1 shows `REC`, press 2 shows
  `SEND`, press 3 sends Enter, which submits the user's own dictated text.
  Fixed in `bdf4e58`.

Voice re-test after `bdf4e58`, owner results:

1. PASS. Press 1 started recording and the key showed `REC`.
2. PASS. Press 2 stopped recording, the text stayed in the input and the
   key showed `SEND`.
3. PASS. Press 3 submitted the prompt with no trailing `/voice`. The key
   returned to normal and the card showed `WORKING`.
4. PASS. Pressing Enter on the keyboard instead of press 3 cleared `SEND`
   within seconds.
5. PASS. No wrong characters were typed with the Turkish-QWERTY-PC layout
   (check C9).

Owner request:

- (b) Warn when no microphone is available. Added in `72acb3a`, with the
  same English text as the IDE Voice key. Not tested on the deck, because
  the Mac has a built-in microphone.

Hold to stop (check C11), owner results:

1. PASS. Holding a `WORKING` card for about 1 s showed `STOPPED` and
   stopped the turn.
2. PASS. Holding an idle card only focused the tab.
3. PASS. Two quick holds during a turn did not exit `kiro-cli`.
4. PASS. A short press still focuses the tab.
5. PASS. The `APPROVE?` label shows correctly on a waiting card (re-check
   of `f3a1bff`). Holding the waiting card behaved acceptably for the
   owner. The owner did not describe the exact effect of one Ctrl+C at the
   approval prompt, so Open Question 23 stays open.

Not covered by this run (listed in task 4.3, no owner result recorded):

- With another iTerm2 tab in front, the deck focuses the newest live
  session's tab before it types.
- With another app in front and no way to focus a CLI tab, nothing is
  typed and a notification names the reason.
- With no live session, a notification says no Kiro CLI session was found.
- `REC` resets after two minutes without a second press.
- Ending the session resets the Voice key.
- Holding a card whose turn has just ended sends nothing and shows the
  alert.
- Inside `/tangent`, holding the parent card during a tangent turn stops
  that turn.
- C9 for `/model <id>`: the Model key is not built yet (CLI step 8).

## CLI step 5: Compact key

- Date: 2026-11-17
- Kiro IDE: 1.4.215
- kiro-cli: 3.4.0
- iTerm2: 3.7.7
- Plugin commit: `51762c3`
- Device: Stream Deck MK.2, classic 15 keys
- Setup: the Kiro CLI drawer open during every check.

Owner results:

1. PASS. After a long story turn, Compact focused the `kiro-cli` tab and
   typed `/compact`. Kiro compacted at once with no confirmation and
   printed the summary (Overview, Goal, User Intent, Decisions, Technical,
   Status, Next). The drawer stayed open.
2. PASS. With another app in front, Compact first brought the `kiro-cli`
   tab to the front, then compacted.
3. PASS. With the Voice key in `SEND` (dictated text waiting), Compact
   typed nothing and showed "Send or clear the dictated text first."

Not tested (owner: not needed):

- Compact while Voice is recording (`REC`).

Not covered by this run (listed in task 5.2, no owner result recorded):

- With another app in front and no way to focus a CLI tab, nothing is
  typed and a notification names the reason.
- A separate check that Voice still works after Compact.

Observations:

- While compacting, the terminal briefly redrew parts of the earlier
  answer. This is a terminal repaint, not a deck issue.
- `/compact` writes no turn records, so the card does not need to show
  `WORKING` during compaction. This is expected (Requirement 7.10).
- The summary again mentions an empty "Output:" / "Exit Code: 0" block in
  the user message. This is the hook output tracked by check C8.

## CLI step 6: Tangent key

- Date: 2026-11-17
- Kiro IDE: 1.4.215
- kiro-cli: 3.4.0
- iTerm2: 3.7.7
- Plugin commit: `8180164` (test fix `351def2`)
- Device: Stream Deck MK.2, classic 15 keys
- Setup: the Kiro CLI drawer open during every check.

Owner results:

1. PASS. A Tangent press entered `tangent-1` (status line
   `↯ tangent-1`) and the key showed `↯ TANGENT`.
2. PASS. A long prompt inside the tangent showed the purple strip on the
   Tangent key and `WORKING` on the parent session card.
3. PASS. A held `sw_vers` approval inside the tangent made the Tangent key
   and the parent card blink. Approving cleared the blink.
4. PASS. A second press returned to the main conversation and the key
   showed the owner's tangent art (`tanjent.png`) again.
5. PASS. Entering the tangent by typing `/tangent` on the keyboard and
   sending a prompt turned the key to `↯ TANGENT` within seconds. This is
   the disk correction from new `turn_start` records (Open Question 22,
   option 2).
6. PASS. With the Voice key in `SEND` (dictated text waiting), Tangent
   typed nothing and showed the dictated-text notification.

Not covered by this run (listed in task 6.2, no owner result recorded):

- The tangent adds no card.
- The key follows the display target when another session becomes the
  Send_Target.
- A refused send leaves the key unchanged.
- Ending the session clears the key.
- The drawer stays open after a Tangent press.
- Closing the drawer leaves no late Tangent image.

## CLI step 7: Model key and Model drawer

- Date: 2026-11-17
- Kiro IDE: 1.4.215
- kiro-cli: 3.4.0
- iTerm2: 3.7.7
- Stream Deck app: 7.6.1
- Plugin commits: `d395dbc` (core sub-pages), `f4cec73` (Model drawer),
  fix `5b7ae72` (hidden models)
- Device: Stream Deck MK.2, classic 15 keys
- Full `npm test` (run when this result was recorded, at `5b7ae72`):
  passed, 174 files, 1755 tests.

Owner results:

1. PASS. The Model key opened the Model drawer sub-page and the model
   cards loaded.
2. PASS. The current model was outlined.
3. PASS. Down and Up paged across 2 pages. The end keys were dimmed and
   ignored presses.
4. PASS. Model names and rate multipliers were readable. Long names
   scroll.
5. PASS. A model card press switched the CLI model and returned to the
   Kiro CLI drawer page. Reopening the Model drawer showed the outline on
   the new model.
6. PASS. BACK returned to the Kiro CLI drawer. A second BACK went home.
7. C7 (hidden models): FAIL at first, then PASS after a fix. A model
   hidden with `/model edit` (`glm-5`) still appeared in the Model
   drawer, because `kiro-cli chat --list-models -f json` lists hidden
   models too. The hidden list is the flat key
   `chat.modelPicker.hiddenModels` in `~/.kiro/settings/cli.json`. Owner
   decision: the deck hides these models, and the current model always
   stays visible. Fixed in `5b7ae72`. Re-test PASS: `glm-5` disappeared,
   and showing it again in `/model edit` brought it back on the next
   open.

Not covered by this run (listed in task 7.3, no owner result recorded):

- Dark loading tiles ignore presses until the list arrives.
- A refused send stays in the Model drawer.
- Starting IDE work while the Model drawer is open closes it and shows
  the working screen.

## CLI step 8: approval pulse and the key at (2,3)

- Date: 2026-11-18
- Kiro IDE: 1.4.215
- kiro-cli: 3.4.0
- iTerm2: 3.7.7
- Stream Deck app: 7.6.1
- Plugin commits: `753e885` (drawer alerts and opener surface), `ad40778`
  (approval pulse), tuning `3e56328` and `c425f56`
- Device: Stream Deck MK.2, classic 15 keys
- Full `npm test` (run when this result was recorded, at `c425f56`):
  passed, 177 files, 1782 tests.

Owner results:

1. PASS. With the drawer closed, a held CLI `sw_vers` approval made the
   home Kiro CLI key pulse within seconds.
2. PASS after tuning. The first pulse (6 frames, 900 ms, peak 0.32) was
   too fast and a bit faint. 1800 ms with peak 0.5 (`3e56328`) was too
   slow. The final pulse, 8 frames × 165 ms = 1320 ms with peak 0.5
   (`c425f56`), was approved by the owner.
3. PASS. Pressing the pulsing key opened the Kiro CLI drawer, and the
   session card showed `APPROVE?`.
4. PASS. Answering in the terminal stopped the pulse and restored the
   normal art.
5. PASS. An approval inside `/tangent` also pulsed the key.
6. PASS. On the IDE Working_Screen, a pending CLI approval replaced the
   scene tile at `(2,3)` with the pulsing Kiro CLI key. Pressing it opened
   the drawer, BACK returned to the Working_Screen, and after the answer
   the scene tile returned.
7. PASS. CLI work alone never showed the Working_Screen.

## CLI step 9: past session cards and resume

- Date: 2026-11-18
- Kiro IDE: 1.4.215
- kiro-cli: 3.4.0
- iTerm2: 3.7.7
- Stream Deck app: 7.6.1
- Plugin commit: `f2eab12` (show and resume recent CLI sessions)
- Device: Stream Deck MK.2, classic 15 keys
- Owner checks C3 and C4: see `docs/spikes/phase2-cli-checks.md`.

Owner results:

1. PASS. The free slots after the live card filled with the most recently
   closed CLI sessions, newest first, dimmed, each with a time badge.
2. PASS. No IDE session and no tangent appeared among the past cards.
3. PASS. Pressing a past card opened a new iTerm2 window that resumed
   that session. The drawer stayed open.
4. PASS. The resumed session turned into a live card within seconds.
5. PASS. Voice, Compact, Tangent and Model still worked.

## CLI step 10: verification

- Date: 2026-11-18
- Kiro IDE: 1.4.215
- kiro-cli: 3.4.0
- iTerm2: 3.7.7
- Stream Deck app: 7.6.1
- Commit verified: `a4a3520`
- Task 10.2 (full verification and security review), no deck check.

Results: `npm test` passed (182 files, 1825 tests); `npm run typecheck`,
`check-layout`, `npm run check:docs`, the asset and plugin build and
`npm run pack` passed. `npm audit` reports 15 high findings from two
advisories (`zod` through `@elgato/streamdeck`, runtime; `picomatch`,
dev only), with no non-breaking fix; both are accepted and tracked. The
security review found no high or medium issue, three low and five info
findings, none fixed in this task. Details: `docs/security-review.md`.

## CLI step 10: owner end-to-end test

- Date: 2026-11-18
- Kiro IDE: 1.4.215
- kiro-cli: 3.4.0
- iTerm2: 3.7.7
- Stream Deck app: 7.6.1
- Plugin commit: `a4a3520` or later (`59eb59d` is docs only)
- Device: Stream Deck MK.2, classic 15 keys
- Task 10.3, with the C1 deck part and C10 (see
  `docs/spikes/phase2-cli-checks.md`).

Owner result: every item passed after the owner reloaded the Kiro window.

1. PASS. An IDE prompt drove the working screen, Stop released the deck,
   and Stats and Sessions worked.
2. PASS. Kiro CLI drawer: New Session opened a session.
3. PASS. Live cards showed `WORKING`, blinked `APPROVE?` during a held
   approval, and a hold to stop flashed `STOPPED`.
4. PASS. Voice went `REC`, then `SEND`, then sent the dictated text.
5. PASS. Compact worked.
6. PASS. Tangent showed `↯` while in a tangent.
7. PASS. The Model drawer worked.
8. PASS. Past sessions filled the free slots and resumed on press.
9. PASS. A pending CLI approval pulsed the home Kiro CLI key and the key
   at `(2,3)` on the IDE working screen.
10. PASS. The empty `Output:` hook block now appears once per CLI prompt,
    not twice (C8 fix `a4a3520`).

Owner follow-up: visual polish was requested (bigger session names and
status lines, model card colors per model family, and distinct
backgrounds for live cards, past cards and the pager). It is handled as a
separate fix and is not part of this check.
