# Phase 2 checks: phantomdeck-cli

Created: 2026-11-14.

This file records the manual checks C1 to C11 from
`.kiro/specs/phantomdeck-cli/design.md`, section "Manual and check tasks".
The open question numbers refer to the phantomdeck-cli `requirements.md`.

Rules for each entry:

- Get the date by running `date`.
- Read the Kiro IDE version with
  `defaults read /Applications/Kiro.app/Contents/Info CFBundleShortVersionString`.
- Read the kiro-cli version with `kiro-cli --version`.
- Read the iTerm2 version with
  `defaults read /Applications/iTerm.app/Contents/Info CFBundleShortVersionString`.
  Name Terminal.app instead when the check uses it.
- Change the status from `pending` only after the check ran.

## C1: live CLI turn

- Status: done. Part 1 on 2026-11-15. The deck part passed on 2026-11-16
  (task 3.3, see "Deck part" below).
- Open question: 19
- Check: run the owner test from `docs/spikes/phase2-cli-ide-signals.md`
  ("Owner test"). Send one prompt with a held approval and press Ctrl+C
  once. Confirm `working`, `waiting` and the return to `idle` on the deck.
- Date: 2026-11-15 (Sun Nov 15 2026, +03)
- Kiro IDE version: 1.4.178
- kiro-cli version: 3.3.0 (V3 engine)
- Terminal version: iTerm2 3.7.7
- Steps:
  1. The user-level `permissions.yaml` has `policies: [approve-for-me]`.
     The owner switched to "Ask for approval" with `/permissions`. Kiro
     said the change was not fully applied because the user
     `permissions.yaml` also holds the policy. The approval prompt still
     appeared.
  2. Prompt 1 asked Kiro to run `sw_vers`. The approval prompt appeared at
     about 17:16 with the options "Allow once", "Deny once", "Create allow
     rule to approve future similar actions" and "Create deny rule to
     block future similar actions". The owner chose "Allow once" at about
     17:17.
  3. Prompt 2 asked for a long story. The owner pressed Ctrl+C after about
     2 s.
  4. Record types and times were read from the live CLI session's
     `messages.jsonl`. Its `session.json` had the
     `_meta.kiro.executionTarget` marker.
- Records on disk:

  | Time | Records |
  | --- | --- |
  | 17:12, 17:14 | `user`, `turn_start`, `tool_call`, `tool_result` |
  | 17:12, 17:14 | `turn_end` (`end_turn`), no approval record |
  | 17:16:41 | `user`, `turn_start` |
  | 17:16:42 | `pending_interaction` (`tool_approval`) |
  | 17:17:23 | `interaction_resolved` (outcome `selected`) |
  | 17:17:23 | `tool_call`, `tool_result` |
  | 17:17:25 | `turn_end` (`stopReason` `end_turn`) |
  | 17:18:21 | `user`, `turn_start` |
  | 17:18:30 | `turn_end` (`stopReason` `cancelled`) after Ctrl+C |

- Result:
  - The turn rule of Requirement 7 holds for a live CLI turn. `turn_start`
    is written at prompt time. The approval record appears about 1 s after
    `turn_start` and before the answer. `interaction_resolved` follows the
    answer. Ctrl+C closes the turn with `turn_end` `stopReason`
    `cancelled`.
  - With the approve-for-me policy most commands run with no approval
    record (the 17:12 and 17:14 turns). The approval alert fires only when
    Kiro asks. The README must say so (task 16).
  - The CLI approval offers persistent "Create allow rule" and "Create
    deny rule" choices. The deck never answers approvals (Model A).
  - `session.json` `status` read `idle` after the turns. `in_progress`
    during a turn was not sampled, because no logger ran during the turn.
    It stays unconfirmed and counts as supporting evidence only
    (Requirement 7).
- Deck part (task 3.3):
  - Date: 2026-11-16 (Mon Nov 16 2026, +03)
  - Kiro IDE version: 1.4.178
  - kiro-cli version: 3.3.0
  - Terminal version: iTerm2 3.7.7
  - Plugin commit: `d5f90ef`, then label fix `f3a1bff`
  - Result: PASS. With the drawer open, the card showed `WORKING` during a
    turn, blinked orange-red during a held `sw_vers` approval, went back
    to working after the answer and to idle at the end of the turn.
    Ctrl+C during a turn returned the card to idle. Details are in
    `docs/spikes/cli-acceptance.md`, section "CLI step 3: card states and
    animation".
- Deck part, end-to-end (task 10.3):
  - Date: 2026-11-18
  - Kiro IDE version: 1.4.215
  - kiro-cli version: 3.4.0
  - Terminal version: iTerm2 3.7.7
  - Plugin commit: `a4a3520` or later
  - Result: PASS. Live cards showed `WORKING`, blinked `APPROVE?` during a
    held approval, and a hold to stop flashed `STOPPED` and stopped the
    turn. Details are in `docs/spikes/cli-acceptance.md`, section "CLI
    step 10: owner end-to-end test".

## C2: tangent directory

- Status: done
- Open question: 20
- Check: run `/tangent` in a CLI session, then one prompt and one tool
  approval inside the tangent. Record which `messages.jsonl` receives the
  turn and approval records.
- Date: 2026-11-15 (Sun Nov 15 2026, +03)
- Kiro IDE version: 1.4.178
- kiro-cli version: 3.3.0 (V3 engine)
- Terminal version: iTerm2 3.7.7
- Steps (owner, in an iTerm2 `kiro-cli` session):
  1. 17:47: typed `/tangent`. The CLI entered `tangent-1`.
  2. 17:47: asked Kiro to run `sw_vers`. The approval prompt appeared.
  3. 17:48: approved.
  4. 17:48: typed `/tangent` and returned to the main conversation.
  5. Record types, times and labels were read from disk. The sessions are
     redacted here as MAIN (the session the tangent started from) and
     TANGENT.
- Session layout:
  - TANGENT is a new `sess_*` directory with its own lease (`clientName`
    `kiro-cli`).
  - The TANGENT lease has the same pid as the MAIN lease. One `kiro-cli`
    process owns both.
  - TANGENT `session.json` has `parentSessionId` pointing to MAIN.
  - TANGENT `session.json` has no `_meta.kiro.executionTarget` marker.
- Records on disk (TANGENT `messages.jsonl`):

  | Time | Records |
  | --- | --- |
  | 17:47:41 | `user`, `turn_start` |
  | 17:47:43 | `pending_interaction` (`tool_approval`), `assistant` |
  | 17:48:07 | `interaction_resolved`, `tool_call`, `tool_result` |
  | 17:48:09 | `assistant` (2 records), `turn_end` (`end_turn`) |

- MAIN received no records during the tangent. Its files last changed at
  17:18:30.
- Returning with `/tangent` at 17:48 wrote nothing to either session. Both
  files were unchanged afterwards, and the TANGENT lease stayed alive.
- Result:
  - The tangent writes its turns and approvals to its child directory, not
    to MAIN. A deck that watched only MAIN would miss them.
  - Whether the user is in a tangent or back in main cannot be read from
    disk. Leaving the tangent leaves no record and the lease stays alive.
  - This contradicts Requirement 7.9 to 7.11 as written. Per task 1.3 the
    owner was asked (Open Question 20).
- Owner decision:
  - A tangent gets no session card of its own. The parent card is found
    through `parentSessionId` and cross-checked by the same lease pid. It
    shows the combined state: it blinks if MAIN or any of its tangents
    waits for approval, and it shows WORKING if any of them has an open
    turn.
  - The home Kiro CLI key pulse also counts tangent approvals.
  - The Tangent key `(2,1)` shows the tangent. Its "↯ on" state is tracked
    from the deck's own presses. It can drift when the user types
    `/tangent` by hand, and the next press corrects it. The README notes
    this.
  - The Tangent key also shows the tangent's activity (working strip and
    approval blink), read from the child directory of the target session.

## C3: resume id form

- Status: done
- Open question: 13
- Check: run `kiro-cli chat --resume-id` with `sess_<uuid>` and with the
  bare uuid on the installed kiro-cli. The result sets the default
  `resumeIdForm`.
- Date: 2026-11-18
- Kiro IDE version: 1.4.215
- kiro-cli version: 3.4.0
- Terminal version: iTerm2 3.7.7
- Steps (owner, in iTerm2, from the session's working folder, on one
  closed v3 CLI session):
  1. Ran `kiro-cli chat --resume-id sess_<uuid>`. The old conversation
     resumed.
  2. Ran `kiro-cli chat --resume-id <uuid>` with the bare uuid. The old
     conversation resumed as well.
- Result:
  - Both forms work on kiro-cli 3.4.0.
  - The default `resumeIdForm: session-id` (`sess_<uuid>`) stays. No code
    change.

## C4: past-session marker after an update

- Status: done. Recheck after the next Kiro or kiro-cli update.
- Open question: 11
- Check: after the next Kiro or kiro-cli update, confirm that a fresh CLI
  session still has `_meta.kiro.executionTarget`.
- Date: 2026-11-18
- Kiro IDE version: 1.4.215
- kiro-cli version: 3.4.0
- Terminal version: iTerm2 3.7.7
- Steps (owner, during the CLI step 9 deck check, plugin `f2eab12`):
  1. Opened the Kiro CLI drawer and looked at the past session cards.
- Result:
  - The past-session scanner keeps only `session.json` files that carry
    `_meta.kiro.executionTarget`. On these versions it listed recent closed
    CLI sessions on the deck, including the session used for C3 (the
    cupofcoffee session).
  - No IDE session and no tangent appeared among the past cards.
  - The owner did not separately open a fresh IDE session to inspect its
    `session.json`. That IDE files lack the marker is inferred from the
    deck result only.
  - Recheck after the next Kiro or kiro-cli update.

## C5: focus by tty and first-run permissions

- Status: done (focus by tty). The first-run prompts were not observed;
  see the result.
- Open question: 5
- Check: focus by tty on real windows: iTerm2 with two windows and split
  panes, and Terminal.app with two tabs. Also record the first-run
  Automation and Accessibility prompts on a fresh permission state.
- Date: 2026-11-16 (Mon Nov 16 2026, +03)
- Kiro IDE version: 1.4.178
- kiro-cli version: 3.3.0
- Terminal version: iTerm2 3.7.7 and Terminal.app 2.15
- Method: `npm run cli-check -- listTtys <app>` and
  `npm run cli-check -- focusTty <app> <tty>` (`scripts/cli-check.ts`,
  commit 540cd0c). The script calls the real TerminalPort JXA scripts from
  tasks 2.15 and 2.16.
- Steps (owner):
  1. iTerm2: window A split into two panes (Cmd+D), plus window B
     (Cmd+N).
  2. Terminal.app: one window with two tabs, plus one older window.
  3. Each pane and tab showed its `tty`.
  4. Another app was frontmost before each focus test.
- Results:

  | Call | Output | Owner check |
  | --- | --- | --- |
  | `listTtys iterm2` | 3 ttys: `ttys009`, `ttys000`, `ttys006` | n/a |
  | `listTtys terminal` | 3 ttys: `ttys011`, `ttys002`, `ttys010` | n/a |
  | `focusTty iterm2 ttys006` | `focused` | pane in front |
  | `focusTty iterm2 ttys009` | `focused` | pane in front |
  | `focusTty iterm2 ttys000` | `focused` | pane in front |
  | `focusTty terminal ttys010` | `focused` | tab in front |
  | `focusTty terminal ttys011` | `focused` | tab in front |

  Each call returned within a few seconds. The iTerm2 calls cover a
  background window and both halves of a split pane. The Terminal.app
  calls cover another tab and another window.
- Result:
  - Focus by tty works on real windows in iTerm2 3.7.7 and Terminal.app
    2.15 for split panes, background windows and tabs.
  - No macOS permission prompt appeared. The host already had Automation
    permission for these apps from earlier tests. First-run prompts on a
    fresh permission state were NOT observed. That needs
    `tccutil reset AppleEvents`, which was not run.
  - A prompt names the launching app, here the dev script's host, not the
    Stream Deck plugin. The deck-side prompt is checked in the step 2 deck
    check.
  - The live card press (task 2.22) can proceed.

## C6: two kiro-cli processes on one tty

- Status: done
- Open question: 14
- Check: reproduce two `kiro-cli` processes on one tty and confirm that
  refusing is acceptable.
- Date: 2026-11-16 (Mon Nov 16 2026, +03)
- Kiro IDE version: 1.4.178
- kiro-cli version: 3.3.0
- Terminal version: iTerm2 3.7.7 (installed). The one observed case was
  in Terminal.app.
- Steps:
  1. No new reproduction was run. The owner was not asked to reproduce
     the case.
  2. The case was seen once, in the 2026-11-14 lease spike: two
     `kiro-cli` processes with one parent on Terminal.app `ttys002`.
     It could not be reproduced later. See
     `docs/spikes/phase2-cli-ide-signals.md`, "Q1 follow-up 2".
  3. Why two processes shared that tty is still unknown. This entry
     does not guess.
- Result:
  - Owner decision (2026-11-16): when two live CLI leases resolve to one
    tty (Ambiguous_TTY), the deck still shows both session cards. It
    refuses focus and refuses every send to that tty, including
    `/voice`, `/model`, `/compact`, `/tangent` and Enter.
  - The owner confirmed that this refusal is acceptable.
  - No requirement or design change is needed. Requirements 4.4, 12.2
    and 16.6 already state this rule.

## C7: hidden models

- Status: done
- Open question: 8
- Check: hide models through `/model edit`. Record whether they still
  appear in `kiro-cli chat --list-models -f json`.
- Date: 2026-11-17 (Tue Nov 17 2026, +03)
- Kiro IDE version: 1.4.215
- kiro-cli version: 3.4.0
- Terminal version: iTerm2 3.7.7
- Steps:
  1. The owner hid `glm-5` through `/model edit`.
  2. `kiro-cli chat --list-models -f json` still listed `glm-5`.
  3. The Model drawer (plugin commit `f4cec73`) showed `glm-5`.
- Result:
  - `--list-models` ignores the user's hidden models. The hidden list
    is the flat key `chat.modelPicker.hiddenModels` in
    `~/.kiro/settings/cli.json`.
  - Owner decision (2026-11-17): the deck hides these models in the
    Model drawer. The current model always stays visible.
  - Fixed in `5b7ae72`. Re-test PASS: `glm-5` disappeared, and showing
    it again in `/model edit` brought it back on the next open.
  - Recorded with the CLI step 7 deck check in
    `docs/spikes/cli-acceptance.md`.

## C8: injected hook output

- Status: done (read-only analysis; the owner confirms the result)
- Open question: 7
- Check: find which hook produces the injected empty "Output:" and
  "Exit Code: 0" blocks in CLI prompts. Run before release.
- Date: 2026-11-18
- Kiro IDE version: 1.4.215
- kiro-cli version: 3.4.0
- Terminal version: iTerm2 3.7.7
- Steps (agent, read-only; no hook was run or changed, and no command
  text with personal paths is copied here):
  1. Listed the hook files with their names, triggers and action types.

     | File | Hook | Trigger | Action |
     | --- | --- | --- | --- |
     | repo `.kiro/hooks/phantomdeck-hooks.json` | `phantomdeck-working` | `UserPromptSubmit` | command |
     | repo `.kiro/hooks/phantomdeck-hooks.json` | `phantomdeck-idle` | `Stop` | command |
     | repo `.kiro/hooks/phantomdeck-dev.json` | `phantomdeck-validate-manifest`, `phantomdeck-check-icons` | `PostFileSave` | command |
     | repo `.kiro/hooks/phantomdeck-dev.json` | `phantomdeck-run-tests` | `PostTaskExec` | command |
     | `~/.kiro/hooks/phantomdeck-hooks.json` | `phantomdeck-working`, `phantomdeck-idle` | `UserPromptSubmit`, `Stop` | command, enabled |
     | `~/.kiro/hooks/mxkiro-bridge.json` | `notify-bridge-working`, `notify-bridge-idle` | `UserPromptSubmit`, `Stop` | command, `enabled: false` |

  2. Checked whether the `UserPromptSubmit` commands print anything. The
     PhantomDeck command sends stdout and stderr to `/dev/null` and ends
     with `exit 0`, so it prints nothing. The `notify-bridge-working`
     command also sends stdout to `/dev/null`, and it is disabled.
  3. Read the record types (no prompt text) of the recent v3 sessions in
     `~/.kiro/sessions/`. Each hook run is logged as a
     `ContextualHookInvoked` record with the hook `name` and
     `hookActionType` `runCommand`. The empty block is an `agent_note`
     record whose whole content is `Output:`, two empty lines and
     `Exit Code: 0` (22 characters). In the newest CLI session the order
     is `user`, `turn_start`, `ContextualHookInvoked`
     (`phantomdeck-working`), `steering_inclusion`, `agent_note` (the
     block), `assistant`.
  4. Counted both per session. In every recent CLI session (marked with
     `_meta.kiro.executionTarget`) the number of empty blocks equals the
     number of `UserPromptSubmit` command hook runs. One session that also
     ran another workspace's `UserPromptSubmit` command hook six times
     had 12 blocks for 12 runs. IDE sessions in the same store show the
     same pattern in almost every session; a few have extra blocks that
     were not traced.
  5. The `notify-bridge-*` hooks appear in older sessions (last seen
     2026-11-14) and not in the recent ones, which matches
     `enabled: false`.
- Result:
  - The block comes from Kiro itself, not from what a hook prints. For
    each `UserPromptSubmit` command hook, Kiro (seen on kiro-cli 3.4.0,
    and in IDE sessions of the same store, IDE version per session not
    read) adds the command's output and exit code to the model
    context as an `agent_note`, even when the output is empty. With only
    PhantomDeck's global hook enabled, that hook (`phantomdeck-working`)
    causes the one block per prompt.
  - In this repository the workspace copy of `phantomdeck-hooks.json`
    also runs. Its `__PORT__` placeholder makes its request fail quietly,
    but it can add a second block per prompt.
  - PhantomDeck's hook already prints nothing, so "print nothing" is not
    a fix. No hook was changed.
- Proposed fixes (owner decision, each one a separate `fix:` task):
  1. Accept the block and document it. It costs about 22 characters of
     context per prompt and changes no behavior.
  2. Keep `UserPromptSubmit` only where it is needed. CLI work never
     drives the working screen, so the CLI does not need the prompt
     hook. Whether a v1 hook can be limited to the IDE is unknown and
     needs a check.
  3. Report it to Kiro: an empty command output should add nothing to
     the context.
  4. Disable the workspace copy in this repository, or rely on the
     global copy only, to avoid the second block. This changes the dev
     setup and needs a check that IDE working and idle still reach the
     hook server.

## C9: keyboard layout

- Status: done
- Open question: none (new risk)
- Check: confirm that `/model claude-sonnet-5.5`, `/voice` and Enter are
  typed correctly with the owner's active input source, including a
  non-US layout.
- Date: 2026-11-17
- Kiro IDE version: 1.4.178
- kiro-cli version: 3.4.0
- Terminal version: iTerm2 3.7.7
- Steps: during the CLI step 4 deck check
  (`docs/spikes/cli-acceptance.md`), the owner used the Voice key on the
  MK.2 with the Turkish-QWERTY-PC input source active. The deck typed
  `/voice` and Enter into a verified `kiro-cli` tab.
- Result: no wrong characters were typed. `/voice` and Enter arrived as
  sent. `/model <id>` was not part of this run, because the Model key is
  not built yet (CLI step 8).

## C10: hardware

- Status: done
- Open question: none
- Check: on the MK.2, confirm the card blink, the working strip, the home
  pulse and the Working_CLI_Key at `(2,3)`.
- Date: 2026-11-18 (Wed Nov 18 2026, +03)
- Kiro IDE version: 1.4.215
- kiro-cli version: 3.4.0
- Terminal version: iTerm2 3.7.7
- Steps: during the CLI step 10 end-to-end test (task 10.3, plugin commit
  `a4a3520` or later, Stream Deck app 7.6.1), after reloading the Kiro
  window, the owner ran CLI turns with a held approval while the Kiro CLI
  drawer was open, while it was closed, and during IDE work.
- Result: PASS. The card showed `WORKING` during a turn and blinked
  `APPROVE?` during the held approval. With the drawer closed, the home
  Kiro CLI key pulsed. During IDE work, the Working_CLI_Key pulsed at
  `(2,3)` on the working screen. Details are in
  `docs/spikes/cli-acceptance.md`, section "CLI step 10: owner end-to-end
  test".

## C11: hold to stop

- Status: done (Open Question 23 detail still open)
- Open questions: 23, 24
- Check: on the MK.2, a hold during `working` stops the turn and flashes
  `STOPPED`; record what one Ctrl+C does at a held tool approval prompt
  (`waiting`); two quick holds never exit `kiro-cli`; a short press acting
  at key-up still feels direct.
- Date: 2026-11-17
- Kiro IDE version: 1.4.178
- kiro-cli version: 3.4.0
- Terminal version: iTerm2 3.7.7
- Steps: during the CLI step 4 deck check
  (`docs/spikes/cli-acceptance.md`), the owner held and pressed session
  cards in the Kiro CLI drawer (plugin commits `3b4bee4` and `97201d5`).
- Result:
  - PASS. Holding a `WORKING` card for about 1 s showed `STOPPED` and
    stopped the turn.
  - PASS. Holding an idle card only focused the tab.
  - PASS. Two quick holds during a turn did not exit `kiro-cli`.
  - PASS. A short press still focuses the tab.
  - The `APPROVE?` label shows correctly on a waiting card, and holding it
    behaved acceptably for the owner. The owner did not describe the exact
    effect of one Ctrl+C at the approval prompt (reject the tool, cancel
    the turn, or only the exit warning). Open Question 23 stays open.
