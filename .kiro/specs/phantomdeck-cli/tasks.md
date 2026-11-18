# Implementation Plan: phantomdeck-cli

**Execution rule: After each task: run its tests; if they pass, make one commit with a conventional message (feat:, fix:, test:, docs:, chore:, refactor:) and push to origin main. Never force-push. Never commit a failing state.**

**Step rule: Never start a CLI step before the deck check of the previous step has passed on the physical Stream Deck MK.2.**

## Overview

This plan implements the approved `requirements.md` (commit 5f1441e, tangent session update d51b267, hold-to-stop update e8a3b7e) and `design.md` (commit c5f4eaa, tangent session update c67ca47, hold-to-stop update b6407de) of `phantomdeck-cli`. Requirement numbers in `_Requirements:_` lines are this spec's numbers. Core requirement numbers are written `core R<n>`. Design ids X1 to X10 (core extension points) and C1 to C11 (check tasks) refer to `design.md`.

Order: the plan builds the Kiro CLI drawer button by button. Each CLI step is a vertical slice for one visible deck feature: a few code tasks, then one **(manual) Deck check** on the physical Stream Deck MK.2. Step 0 holds the checks that are already done. Step 1 shows the drawer with BACK and a working New Session key. Step 2 adds live session cards. Steps 3 to 9 add card states and animation, Voice and hold to stop, Compact, Tangent, the Model drawer, the approval pulse, and past sessions. Step 10 holds the documentation, the full verification, the security review and the owner end-to-end test.

Steps 0 to 2 are done and keep their original task text and numbers. Steps 3 to 10 were condensed on 2026-11-16 (owner decision): each code task now holds the code, the example tests and the property tests for one part of a button, and the owner checks C3, C4, C7, C8, C9, C10 and the deck part of C1 run inside the deck checks that need them.

## Notes

- Step rule: never start a step before the previous step's deck check passes. Inside a step, tasks run strictly in order, one at a time.
- Condensed plan (owner decision, 2026-11-16): steps 3 to 10 have 22 leaf tasks instead of 73 (24 since the two hold-to-stop tasks 4.4 and 4.5 were added on 2026-11-16). Each code task is still exactly one commit: its tests pass before the commit, then push to origin main. A code task may be large; if it cannot pass in one commit, stop and ask the owner before splitting it.
- A task is a leaf item with a checkbox. Parent items group leaf tasks and are not run on their own.
- "Tests" lists what must pass before the commit. Unless a task says otherwise, run the task's focused test files, `npm run test:fast` and `npm run typecheck`. The full `npm test` runs only in the deck checks of steps 1, 7 and 8 (the steps that change the core Router or Renderer) and in task 10.2.
- Each step ends with a **(manual) Deck check**. The runner runs the listed tests and the plugin build, the owner reloads the plugin in the Stream Deck app and tests the listed items on the MK.2, and the runner records the result in `docs/spikes/cli-acceptance.md` under the step's heading, with the date (from `date`) and the Kiro IDE, kiro-cli, terminal and Stream Deck app versions. A failed item becomes a `fix:` commit, and the check repeats before the task is marked done.
- Owner checks folded into a deck check (C1 deck part, C3, C4, C7, C9, C10) are recorded in `docs/spikes/phase2-cli-checks.md` under their C id as well as in the deck check result. C8 is recorded in task 10.1. If a check result contradicts the code just built (for example C3 picks the other resume id form), the fix is a `fix:` commit inside that deck check. If it changes a requirement or a design decision, stop and ask the owner. Do not edit `requirements.md` or `design.md` without the owner's request.
- No test sends a real keystroke, runs real AppleScript or starts a real `kiro-cli` (Requirement 29.1). Every port (`CliFs`, `ExecPort`, `TerminalPort`, `KeystrokePort`, `FolderPort`, notify, timer, clock) is injected. The only real child process in the suite is `/bin/sh` (and `/bin/zsh -f` when present) for Property 18.
- Property tests are folded into the code task that implements the code they check. A task that "includes Property N" must add that property as one fast-check test with at least 100 runs, tagged `// Feature: phantomdeck-cli, Property <n>: <property title>`, in the same commit. They are not optional: Requirement 29.2 requires all 29 properties. Properties 1, 2, 3, 7, 17, 18, 19, 20, 23, 24, 25 and 27 are done in steps 1 and 2. A property must keep passing in every later step; where a later task extends a property's generators (19, 20, 23, 24 and 10), that task says so.
- Tasks marked **(manual)** need the owner at the Mac, in a terminal or at the Deck. The runner stops at them, asks the owner for the result, records it with the date (from `date`) and the versions in the named document, and commits only after the owner confirms.
- Every Core_Change (X1 to X10 and the core R24.4 note) adds one line to `docs/spec-deviations.md` in the task that implements it (date from `date`, what changed, why). Each one must keep current core behavior when no contributor uses it (Requirement 31.9), and `scanCliReferences` must stay clean for `packages/core/src` after each one (Requirement 31.8). Property 23 (task 1.5) must keep passing after every later core change.
- Renumbering: the done tasks of steps 0 to 2 name later tasks by their old numbers. Old to new: 3.1 to 3.5 are now 3.1; 3.6 and 3.7 are 3.2; 3.8 is 3.3; 4.1 to 4.9 and 4.14 are 4.1; 4.10 to 4.13 are 4.2; 4.8 (C9) and 4.15 are 4.3; 5.1 and 5.2 keep their numbers; 6.1 to 6.7 are 6.1; 6.8 is 6.2; 7.1 to 7.3 are 7.1; 7.4 and 7.6 to 7.13 are 7.2; 7.5 (C7) and 7.14 are 7.3; 8.1 to 8.4 are 8.1; 8.5 and 8.6 are 8.2; 8.7 is 8.3; 9.2 to 9.7 and 9.9 to 9.12 are 9.1; 9.1 (C4), 9.8 (C3) and 9.13 are 9.2; 10.1, 10.2 and 10.3 (C8) are 10.1; 10.4 and 10.5 are 10.2; 10.6 is 10.3.
- Session card presses keep the drawer open (fix 4e9e174, `docs/spec-deviations.md` 2026-11-16). Where a done task says "always `nav.close()`", the deviation applies.
- Hold to stop (owner decision 2026-11-16, Requirement 32): tasks 4.4 and 4.5 were added to step 4. They run after task 4.2 and before the Voice deck check, which keeps its number 4.3 and now runs last in step 4 (order 4.1, 4.2, 4.4, 4.5, 4.3). No other task number changed, so the references in the done tasks stay valid. From task 4.5 on, session cards act at key-up (Short_Press) and the slot keys use the core hold gesture of task 4.4.
- Add a line to `docs/kiro-usage-journal.md` only when a hook, a property test, a steering file or a Kiro CLI run produced a concrete effect. When a property test finds a bug, the owner records it there with the date (Requirement 29.5). Never journal anything that did not happen.
- Before writing code against a library API (vitest, fast-check, Stream Deck SDK), look up the current docs with Context7 (power-usage steering).
- Never stage `rules.txt`, `screenshots/`, `.agents/`, `dist/`, the core `tasks.md` or any `tasks.meta.json` unless the task is about them.

## Tasks

- [x] 0. CLI step 0: Done checks
  - [x] 0.1 Create the check document
    - Create `docs/spikes/phase2-cli-checks.md` with one section per check C1 to C10 from `design.md` ("Manual and check tasks"), each with status `pending`, the open question it answers, and the fields date, Kiro IDE version, kiro-cli version, terminal version, steps and result.
    - Tests: markdownlint on the new file reports no error; the file lists C1 to C10.
    - _Requirements: 29.1_
  - [x] 0.2 (manual) C1 part 1: live CLI turn on disk
    - Owner runs the "Owner test" of `docs/spikes/phase2-cli-ide-signals.md`: one prompt with a held tool approval, then one prompt cancelled with Ctrl+C. Record whether `turn_start` appears while the turn runs, whether `pending_interaction` (`tool_approval`) appears before the answer and `interaction_resolved` after, whether `turn_end` follows the Ctrl+C, and whether `session.json` `status` shows `in_progress`. The deck part of C1 runs in tasks 3.8 and 10.6.
    - Needed before task 3.1 (LogTracker) and 3.3 (card state). If the turn rule of Requirement 7 does not hold, stop and ask the owner.
    - Tests: owner confirms; result recorded in `docs/spikes/phase2-cli-checks.md` (C1).
    - _Requirements: 6.1, 6.3, 7.1, 7.2, 7.3, 7.7_
  - [x] 0.3 (manual) C2: tangent session directory
    - Owner runs `/tangent` in a CLI session, sends one prompt with one tool approval inside the tangent, then leaves it. Record which `messages.jsonl` (the lease Session_Dir or the new `parentSessionId` directory) receives the turn and approval records.
    - Result (C2, commit d09b487, kiro-cli 3.3.0, iTerm2 3.7.7): the tangent's turn and approval records go only to the child `messages.jsonl`; the child has its own lease with the parent's pid and `parentSessionId`; leaving the tangent writes nothing. Owner decision 2026-11-15: a Tangent_Child gets no card and adds its state to the parent card, the Approval_Pulse and the Tangent key (Open Question 20 resolved; requirements d51b267, design c67ca47).
    - Tests: owner confirms; result recorded (C2).
    - _Requirements: 7.9, 7.10, 7.11_

- [x] 1. CLI step 1: Drawer layout, BACK and New Session
  - [x] 1.1 Build the Renderer from the frozen registry layout (X9)
    - `packages/streamdeck-plugin/src/plugin.ts`: build the Renderer (and every other layout consumer) from `drawers.freeze()` instead of the static `LAYOUT`, so a contributed page is drawn as well as routed.
    - Add one line to `docs/spec-deviations.md`.
    - Tests: a plugin-level test with a test contribution shows that the contributed page is both routed and drawn; without a contribution the frozen layout equals `LAYOUT` and every existing renderer and router test passes unchanged.
    - _Requirements: 1.1, 31.9_
  - [x] 1.2 Freeze the pre-change router as a test oracle
    - Copy the current `route` and `resolveView` into `packages/core/test/fixtures/legacy-router.ts` (test-only, never imported by `src`). Add an example test that the oracle and the live code agree on a few event sequences.
    - Tests: the new test passes; `scanCliReferences` stays clean.
    - _Requirements: 31.9_
  - [x] 1.3 `custom` key kind and the `KEY` effect (X1)
    - `layout/types.ts`: `KeyKind` gains `custom`. `router/types.ts`: `Effect` gains `{ type: 'KEY', drawer, sub, keyId }` (with `sub` null until task 7.1). `route` returns it for an available `custom` key and changes no state. `validateLayout`: a `custom` key is allowed only in a contributed page.
    - Add one line to `docs/spec-deviations.md`.
    - Tests: a `custom` key in the core Layout fails validation; a press on a contributed `custom` key returns exactly one `KEY` effect; existing router tests pass unchanged.
    - _Requirements: 31.2, 31.8, 31.9_
  - [x] 1.4 `CLOSE_DRAWER` event (X4)
    - Add `CLOSE_DRAWER { drawer }`: when `drawer` matches, clear the drawer and keep `mode` (home when idle, Working_Screen when working). Otherwise no change.
    - Add one line to `docs/spec-deviations.md` (core R5.10 exception).
    - Tests: close while idle shows home; close while working shows the Working_Screen; a close for another drawer changes nothing.
    - _Requirements: 31.4, 12.4, 13.5, 25.1_
  - [x] 1.5 (property test) Unused extension points keep core behavior
    - **Property 23: Unused extension points keep core behavior**
    - **Validates: Requirements 31.9**
    - Uses the oracle of task 1.2. The later core changes (tasks 7.1, 7.3, 8.1, 8.3 and 8.4) must keep it passing.
    - Tests: the property passes with at least 100 runs over the pre-existing events on the real `LAYOUT`.
  - [x] 1.6 `KeyAnimator`
    - `packages/core/src/contrib/key-animator.ts`: one interval per distinct `intervalMs`, one tick counter per key, writes a frame only when it differs from the last frame written to that key, skips a tick while the previous writes of that interval are pending, `stopAll()` clears every interval at once. Injected timer.
    - Needed here because the Renderer order of task 1.9 calls `keyAnimator.stopAll()`. The first contributed animation plays in step 2.
    - Tests: dedupe of identical frames; skip-when-pending; `stop(keyId)` and `stopAll()`; no write after `stopAll()`.
    - _Requirements: 31.1, 10.8_
  - [x] 1.7 `DrawerContribution`, `contributeDrawer` and `ContributionHost.press` (X1, X4)
    - `DrawerRegistry.contributeDrawer(c)` with `page`, `onPress`, `imageFor` and the optional show and hide hooks; `contribution(id)`. `packages/core/src/contrib/host.ts`: `ContributionHost.press(effect)` builds a `DrawerNav` (`close`) bound to the open token of the current view, so a `nav` call from an older view is ignored. A throwing `onPress` maps to `alert` with one warning.
    - Split from former task 4.2: `subPages`, `openSub` and `closeSub` (X6) move to task 7.3.
    - Add one line to `docs/spec-deviations.md`.
    - Tests: `press` reaches the handler with the key id; `nav.close` dispatches `CLOSE_DRAWER`; a stale `nav` call is ignored; a throwing handler gives `alert`; `contribute(id, page)` still works.
    - _Requirements: 31.2, 31.4, 1.1_
  - [x] 1.8 Route `KEY` effects from `SlotAction` to the host (X1)
    - `packages/streamdeck-plugin/src/slot-action.ts`: hand a `KEY` effect to `ContributionHost.press` and show its `FlowResult` feedback as for core flows.
    - Tests: plugin test with a fake host: a `KEY` effect calls `press` once; a `RUN` effect behaves as before.
    - _Requirements: 31.2_
  - [x] 1.9 `KeySurface` and the Renderer order on a view change (X2, X7)
    - Renderer order: `keyAnimator.stopAll()`, `onHide` for the views that end, scene stop and epoch bump, draw key cells (a `custom` key through `imageFor`, then art, then placeholder; a throwing `imageFor` falls back to the placeholder), start the scene if needed, then `onShow(view, surface)` for the new view. `KeySurface.setImage` checks the epoch right before each `DeckPort.setImage` and drops writes for keys not on the shown page. A key that appears later draws `imageFor(keyId)`.
    - Add one line to `docs/spec-deviations.md`.
    - The sub-page open case of the call-order test is added in task 7.3, when sub-pages exist.
    - Tests: order of calls on drawer open, BACK, `KEYS_LOST` and `WORK_START`; no write after the view ended; with no contribution the call order equals today's order and existing renderer tests pass unchanged.
    - _Requirements: 31.1, 10.8, 25.4, 31.9_
  - [x] 1.10 Public exports and `ContributionHost` wiring
    - Export the new types and classes from `packages/core/src/index.ts`. Wire `ContributionHost` in `plugin.ts` with no contributor yet.
    - Split from former task 4.6: `setAlert` (X5) moves to task 8.4.
    - Tests: the export list test includes the new names; `scanCliReferences` stays clean; existing plugin tests pass.
    - _Requirements: 31.8_
  - [x] 1.11 Add `resolveTool` to the executable resolver (X8)
    - `packages/streamdeck-plugin/src/executable-resolver.ts`: `resolveTool(name, { extraDirs })` for any name matching `^[A-Za-z0-9._-]{1,64}$`, searching `PATH`, then the extra directories, then the Homebrew defaults, without a shell or `which`. `resolve(MediaExecutableName)` keeps its behavior.
    - Add one line to `docs/spec-deviations.md`.
    - Tests: invalid names are refused; `extraDirs` are searched after `PATH`; duplicates are removed; a non-executable file is skipped; existing Phone Rec resolver tests pass unchanged.
    - _Requirements: 27.9, 31.9_
  - [x] 1.12 Record the core R24.4 deviation
    - Add one line to `docs/spec-deviations.md`: `phantomdeck-cli` registers no `cli` Stop handler (Requirement 2.5); the core `StopHandlers` map is unchanged. No code change.
    - Tests: none (docs); markdownlint on `docs/spec-deviations.md` reports no new error.
    - _Requirements: 2.4, 2.5_
  - [x] 1.13 Create `packages/cli-drawer`
    - `package.json` (`@phantomdeck/cli-drawer`, type module, main `src/index.ts`, dependency `@phantomdeck/core`), `tsconfig.json`, `src/index.ts` with a stub `installCliDrawer` and the `CliDrawerDeps` type. Root: add the workspace and its `tsconfig` to `typecheck`; add the dependency to the plugin. The package imports only `@phantomdeck/core` and Node built-ins.
    - Tests: a smoke test in `packages/cli-drawer/test/`; a source scan that `packages/cli-drawer/src` imports no `@elgato/streamdeck` and no core internals; `scanSources` hygiene covers the new package; `npm run typecheck` and the plugin build pass.
    - _Requirements: 1.2, 28.1_
  - [x] 1.14 Ids and quoting helpers
    - `model/ids.ts` (`isSessionId` from core `isValidSessionId`, `isModelId` with `^[A-Za-z0-9._:-]{1,64}$`), `model/quoting.ts` (`shellQuote`, `appleScriptLiteral`). In the test folder: a pure reference AppleScript string-literal decoder and a pure POSIX single-quote word splitter.
    - Tests: examples with quotes, backslashes, newlines, `$`, backticks, empty strings and non-ASCII text; invalid ids are refused.
    - _Requirements: 27.3, 27.5, 27.7, 17.4_
  - [x] 1.15 (property test) AppleScript literal round trip
    - **Property 17: AppleScript literal round trip**
    - **Validates: Requirements 27.3, 27.4**
    - Tests: the property passes with at least 100 runs against the reference decoder.
  - [x] 1.16 (property test) POSIX shell quoting round trip
    - **Property 18: POSIX shell quoting round trip**
    - **Validates: Requirements 27.5, 27.6**
    - Uses the reference splitter and the real `/bin/sh` (and `/bin/zsh -f` when present) through `execFile` with an argument array.
    - Tests: the property passes with at least 100 runs.
  - [x] 1.17 Source scans
    - Tests in `packages/cli-drawer/test/`: no `createServer`, `listen(` or `net.` in `src` (R27.1); no `acp` or `serve` argument to `kiro-cli` (R2.3); `appleScriptLiteral` and `shellQuote` are the only quoting helpers (R27.3, R27.5); no Stop handler registration (R2.5); no work event dispatch (R24.1); no `/tmp` and no log file writes (R28.1); `scanCliReferences` clean for `packages/core/src` (R1.3).
    - A scan whose subject does not exist yet (for example work event dispatch before the watcher of task 2.14) passes on the tree and still fails on its planted fixture. Every later task keeps the scans green.
    - Tests: each scan passes on the tree and fails on a planted bad fixture.
    - _Requirements: 1.2, 1.3, 2.3, 2.5, 24.1, 27.1, 27.3, 27.5, 28.1_
  - [x] 1.18 Notifications and redacting log helpers
    - `drawer/notifications.ts` with the fixed texts of the design (title `Kiro CLI`, no session data). `drawer/logging.ts`: helpers that log titles, folders and Session_Ids only at debug, commands only by name, and never tokens or message text.
    - Tests: each notification text is fixed; helpers drop session data above debug.
    - _Requirements: 28.1, 28.2, 28.3, 28.4_
  - [x] 1.19 `exec` wrapper
    - `io/exec.ts`: `execFile` with an argument array, timeout, `maxBuffer`, stdin ignored, no shell.
    - Split from former task 7.6: `ProcessResolver` moves to task 2.7.
    - Tests: fake `execFile`: fixed argv passed unchanged and no shell; stdin ignored; timeout and `maxBuffer` applied.
    - _Requirements: 27.2, 26.4_
  - [x] 1.20 Static JXA scripts for new windows and the folder chooser, and osascript error mapping
    - `mac/scripts.ts`: the constants `OPEN_WINDOW` and `CHOOSE_FOLDER` for iTerm2 and Terminal.app, each reading only `argv` and printing JSON. `mac/errors.ts` maps failures through core `classifyOsaError` (Accessibility, Automation with the addressed app, cancel -128).
    - Split from former task 9.1: `LIST_TTYS` and `FOCUS_TTY` move to task 2.15; `FRONT_TAB` and `SEND_FIXED` move to task 4.1.
    - Tests: source scans: no `${` in `mac/scripts.ts`; no `keystroke(` or `keyCode(` anywhere yet (the `SEND_FIXED` exception arrives in task 4.1); no other file builds script text; error mapping examples for Accessibility, Automation and cancel.
    - _Requirements: 27.2, 27.3, 17.5_
  - [x] 1.21 `TerminalPort` (new windows) and `FolderPort`
    - `mac/terminal-port.ts` (`running` from the process table, `installed`, `openWindow`) and `mac/folder-port.ts` (`chooseFolder`), each running `/usr/bin/osascript -l JavaScript -e <constant> <args>` with a 5000 ms timeout (none for the chooser), stdin ignored, 64 KiB output cap.
    - Split from former task 9.2: `listTtys`, `focusTty` and the Automation pause move to task 2.16; `frontTab` moves to task 4.2.
    - Tests: fake `ExecPort`: exact argv per method; values only in argv; JSON output parsing.
    - _Requirements: 14.4, 15.1, 26.4, 27.2_
  - [x] 1.22 Settings and terminal choice
    - `io/settings.ts`: load `~/.config/phantomdeck/cli.json` (`preferredTerminal`, `lastFolder`); invalid fields fall back with one warning naming the field and never its value; atomic save (temp file in the same directory, mode 0600, rename) only when `lastFolder` changes. `model/terminal-choice.ts` `chooseTerminal(setting, itermInstalled)`.
    - Split from former task 8.9: `resumeIdForm` (default set by C3) and `pastSessionsFolder` move to task 9.9.
    - Tests: missing file gives defaults; each invalid field falls back alone; the warning has no value; save writes mode 0600 through a temp file; `chooseTerminal` covers `iterm2`, `terminal`, missing iTerm2 and an unknown value.
    - _Requirements: 14.1, 14.2, 14.3, 28.3_
  - [x] 1.23 New-session command
    - `model/commands.ts`: `buildNewSessionCommand`. Folders must be absolute, at most 1024 characters, without control characters.
    - Split from former task 10.3: `FixedCommand` and `buildKeystrokes` move to task 4.5; `toModelId` moves to task 7.6; `buildResumeCommand` and `toResumeId` move to task 9.10.
    - Tests: the command text for a plain folder and for folders with spaces and quotes; refused folders (relative, too long, control characters).
    - _Requirements: 15.2, 15.4, 27.5, 27.7_
  - [x] 1.24 (property test) New-window commands are built from fixed parts
    - **Property 19: New-window commands are built from fixed parts**
    - **Validates: Requirements 13.2, 15.2, 15.4, 27.7**
    - The generators cover `buildNewSessionCommand` here; task 9.10 extends them to `buildResumeCommand`.
    - Tests: the property passes with at least 100 runs using the reference POSIX splitter.
  - [x] 1.25 Drawer page and contribution
    - `drawer/layout.ts`: the Kiro_CLI_Drawer page with the ids, art names (`new_session`, `voice`) and placeholder labels of the design, all keys `availableFrom: 2`. `install.ts`: `installCliDrawer` calls `registry.contributeDrawer` synchronously and returns `{ start, stop }`; slots and cards render the empty tile and ignore presses for now.
    - Until their step, Voice, Compact, Tangent and Model draw their art or placeholder and `onPress` ignores them.
    - Split from former task 11.1: the `model` sub-page moves to task 7.4.
    - Tests: every position matches the requirement tables; the contribution passes core validation; no approve, deny or cancel key; the registry is frozen after install; `scanCliReferences` stays clean.
    - _Requirements: 1.1, 1.4, 1.5, 2.4, 8.1, 8.2, 8.3, 8.4, 8.5, 25.1_
  - [x] 1.26 Wire `installCliDrawer` into the plugin
    - `plugin.ts`: call `installCliDrawer({ registry, host, notify, resolveTool, logger, timer, now })` before the `DeckStore` exists; call `start()` after; `stop()` on shutdown. Rollup bundles the package into `bin/plugin.js`.
    - The watcher that `start()` runs arrives in task 2.14; until then `start()` and `stop()` do nothing.
    - Tests: plugin test: the contribution exists before the store and the stub is replaced; the watcher starts after the store; plugin build passes and the bundle contains no `scripts/cli-check.ts` code.
    - _Requirements: 1.1, 1.3, 2.5_
  - [x] 1.27 New Session key
    - `chooseFolder` with the default location (`lastFolder`, else `~/Projects`, else home); cancel does nothing; validate the folder, save `lastFolder`, resolve `kiro-cli` through `resolveTool` with `~/.local/bin`, build `buildNewSessionCommand`, `openWindow` in the terminal from `chooseTerminal`. Missing `kiro-cli` notifies and opens nothing. Drawer stays open.
    - Tests: fake ports: cancel gives no window and no notification; default location order; invalid folder refused; iTerm2 missing falls back to Terminal.app; the command passed to `openWindow` equals `buildNewSessionCommand`.
    - _Requirements: 13.4, 14.1, 14.2, 14.4, 15.1, 15.2, 15.3, 15.4, 15.5, 27.9_
  - [x] 1.28 (manual) Deck check: drawer layout, BACK and New Session
    - Before the check: full `npm test`, `npm run typecheck`, `check-layout` and the plugin build pass. Create `docs/spikes/cli-acceptance.md` if it does not exist. The owner reloads the plugin.
    - Owner checks on the MK.2: the home Kiro CLI key at `(2,3)` opens the Kiro_CLI_Drawer; BACK at `(0,0)` returns home; New Session at `(0,1)` shows the `new_session` art and opens the macOS folder chooser at the default location; cancel opens nothing and shows no notification; a chosen folder opens a new iTerm2 window that changes to the folder and runs `kiro-cli`; a folder whose name has a space or a quote works; with `preferredTerminal` set to `terminal` in `~/.config/phantomdeck/cli.json` the window opens in Terminal.app; the other keys show their art or placeholder and ignore presses; empty slots are dark tiles; home, the Working_Screen, mood and the other drawers are unchanged.
    - Tests: owner confirms every item; result recorded in `docs/spikes/cli-acceptance.md` under "CLI step 1" (date from `date`, versions).
    - _Requirements: 1.1, 1.5, 8.1, 8.3, 8.4, 8.5, 14.1, 14.2, 15.1, 15.2, 15.3, 25.1_

- [x] 2. CLI step 2: Live session cards
  - [x] 2.1 Lease parsing and `LeaseReader`
    - `model/lease.ts` `parseLease(name, text)` keeps only `clientName`, `pid` and `parentPid` and returns `LiveLease` only for `kiro-cli` with a positive safe integer `pid`. `io/lease-reader.ts`: `readdir` of `~/.kiro/session-leases/`, `.lease` names whose stem passes `isSessionId`, regular files only, 4096-byte cap, one read per `(name, mtimeMs, size)`, liveness by `process.kill(pid, 0)` (`ESRCH` dead, `EPERM` alive), one scan at a time. Injected `CliFs` and liveness.
    - Tests: garbage, oversize, missing `pid`, IDE leases, dead pid, symlink entries; `token`, `instanceId` and `hostId` never appear in the output; unchanged files are not re-read.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 7.6, 26.5, 27.8, 28.2_
  - [x] 2.2 (property test) Lease reading keeps exactly the live CLI leases
    - **Property 1: Lease reading keeps exactly the live CLI leases**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 7.6**
    - Tests: the property passes with at least 100 runs.
  - [x] 2.3 (manual) C6: two kiro-cli processes on one tty
    - Owner tries to reproduce two `kiro-cli` processes on one tty (for example a `kiro-cli` started from inside another session's shell tool) and confirms that refusing focus and send for an Ambiguous_TTY is acceptable.
    - Needed before task 2.4 (tty resolution).
    - Tests: owner confirms; result recorded (C6).
    - _Requirements: 4.4, 12.2, 16.6_
  - [x] 2.4 Process tree and tty resolution (pure)
    - `model/process-tree.ts`: `parsePs` (command name may contain spaces), `owningProcess` (topmost strict ancestor whose base name is `kiro-cli`, visited set, depth limit 64), `normalizeTty` (`^(?:/dev/)?(tty[A-Za-z0-9]{1,12})$`, `??` gives null), `resolveTtys` keyed by Session_Id with the ambiguous flag.
    - `resolveTtys` receives only Live_CLI_Sessions, never a Tangent_Child or an ignored Tangent_Dir: a Tangent_Child shares its parent's Lease `pid` and tty, so passing it would mark the parent Ambiguous_TTY. A Tangent_Child gets no Session_TTY and no `ps` read (R7.19). The caller (task 2.14) filters with `linkGroups` (task 2.9).
    - Tests: examples from the spike (lease pid is a child of `kiro-cli`), no `kiro-cli` ancestor, null tty, cycles, missing parents, two sessions on one tty; the input type and doc comment state Live_CLI_Sessions only.
    - _Requirements: 3.6, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 7.19_
  - [x] 2.5 (property test) Owning process and ambiguous ttys
    - **Property 2: Owning process and ambiguous ttys**
    - **Validates: Requirements 3.6, 4.1, 4.2, 4.3, 4.4, 4.6**
    - Generated inputs are Live_CLI_Sessions only (R7.19). That adding Tangent_Childs leaves the ttys and Ambiguous_TTY flags unchanged is checked by Property 27 (task 2.10).
    - Tests: the property passes with at least 100 runs over random process forests with cycles.
  - [x] 2.6 (property test) tty normalization
    - **Property 3: tty normalization**
    - **Validates: Requirements 4.5**
    - Tests: the property passes with at least 100 runs.
  - [x] 2.7 `ProcessResolver`
    - `io/process-resolver.ts`: single-flight `/bin/ps -axo pid=,ppid=,tty=,comm=` (3000 ms, 4 MiB) through the `exec` wrapper of task 1.19, cache per `(sessionId, pid)`, a `ps` read only for new pairs, unresolved pairs retried at most every 10 s, previous cache kept on failure with one warning per 10 minutes.
    - Split from former task 7.6: the `exec` wrapper is task 1.19.
    - Tests: fake `ExecPort`: fixed argv and no shell; one read for many new pids; no read when nothing is new; retry interval; failure keeps the cache.
    - _Requirements: 4.1, 26.4, 26.5, 27.2_
  - [x] 2.8 `SessionLocator` and `session.json` reader
    - `io/session-locator.ts`: find `<ws>/<sessionId>` among the directories of `~/.kiro/sessions` (not `cli`, not dot names) without computing the hash; cache found paths; retry misses on the next poll. `io/session-json.ts`: one read per `(path, mtimeMs, size)`, 64 KiB cap, extract only `title`, `lastModifiedAt`, `workspacePaths[0]`, `modelId`, `parentSessionId` (a string that passes `isValidSessionId`, else null) and the `_meta.kiro.executionTarget` marker. A missing or unreadable `session.json` gives `parentSessionId` null.
    - The reader serves the watcher's read of `session.json` for the Session_Dir of every CLI_Lease with a running pid on every poll, also while the drawer is closed (R7.16, R26.1 as extended by R7.16); the cache keeps this to one `stat` per lease per poll while the file is unchanged.
    - Tests: fake fs trees with several workspaces; oversize and malformed files; a child directory with a valid `parentSessionId` and no marker yields facts that link to its parent through `linkGroups` (task 2.9); a non-string or invalid `parentSessionId` gives null; a missing file gives null; unchanged files are not re-read.
    - _Requirements: 5.1, 5.6, 7.9, 7.11, 7.16, 26.1, 27.8_
  - [x] 2.9 Tangent linking
    - `model/groups.ts`: `LeaseFacts`, `isTangentDir(f)` (`parentSessionId !== null && !hasMarker`) and `linkGroups(leases)` returning `{ groups, ignored }` (parent Session_Id to sorted child Session_Ids). Every lease that is not a Tangent_Dir is a Live_CLI_Session with its own group. A Tangent_Dir joins P only if its `parentSessionId` equals P's Session_Id and its Lease `pid` equals P's; otherwise it is ignored (orphaned, mismatched pid, or a parent that is itself a Tangent_Dir). One debug line per ignored Session_Id, not repeated while unchanged.
    - Only Live_CLI_Sessions become cards, enter the live list of `chooseSendTarget` and `guardDecision`, and receive card presses; a Tangent_Child is read only (R7.20).
    - Tests: examples shaped like check C2 (parent and child leases with one pid); orphaned child; mismatched pid; nested tangent; marker present means not a tangent; result independent of input order.
    - _Requirements: 7.9, 7.11, 7.17, 7.19, 7.20_
  - [x] 2.10 (property test) Tangent_Child linking
    - **Property 27: Tangent_Child linking**
    - **Validates: Requirements 7.9, 7.11, 7.17, 7.19, 7.20**
    - Generators: lease sets with Tangent_Dirs that have matching, orphaned, mismatched-pid and nested parents, with and without the marker; the tty part runs `resolveTtys` (task 2.4) on the Live_CLI_Sessions with and without added Tangent_Childs.
    - Tests: the property passes with at least 100 runs.
  - [x] 2.11 (property test) Session id validation and path containment
    - **Property 20: Session id validation and path containment**
    - **Validates: Requirements 3.4, 27.7, 27.8**
    - Runs for `LeaseReader` and `SessionLocator` here; task 9.2 extends it to `PastScanner`.
    - Tests: the property passes with at least 100 runs over fake trees with symlinks and `..` names.
  - [x] 2.12 Ordering and slots
    - `model/order.ts` `orderCards` (group rank, newest first, Session_Id tie break, duplicates removed) and `fillSlots` (length 9, null padding).
    - Tests: examples with equal times, duplicates and more than nine cards.
    - _Requirements: 8.2, 8.3, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6_
  - [x] 2.13 (property test) Session ordering and slots
    - **Property 7: Session ordering and slots**
    - **Validates: Requirements 8.2, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6**
    - Tests: the property passes with at least 100 runs.
  - [x] 2.14 `CliWatcher`: discovery
    - `drawer/watcher.ts`: 2000 ms single-flight poll with the injected timer. Closed drawer: lease scan, liveness, the cached `session.json` facts of each CLI_Lease Session_Dir with a running pid (tangent facts only; no title or folder used), split into Live_CLI_Sessions and Tangent_Childs with `linkGroups`, `ps` for new Live_CLI_Session pids only (`resolveTtys` gets parents only). Open drawer: also live `session.json`, Activity_Time stats and ordering every poll, tab list every 10 s. Publishes a `CliSnapshot`. Dispatches no work event to the store.
    - Until task 3.6, every `LiveSession.state` is `idle` and the snapshot carries no `children` log states.
    - Split from former task 8.10: the `LogTracker` reads, `groupCardState` and the `waiting` flag move to task 3.6; the past scan every 10 s moves to task 9.4.
    - Tests: fake timer and ports, with a fake disk shaped like check C2: closed-drawer reads are only leases, `ps` and CLI_Lease `session.json`; the child gets no card; the parent keeps its tty and is not Ambiguous_TTY; tab list only while open; a skipped tick while a poll runs; a session ending emits `ended`; no store work events.
    - _Requirements: 2.1, 7.11, 7.19, 9.7, 24.1, 24.3, 26.1, 26.2, 26.5_
  - [x] 2.15 Static JXA scripts for tab listing and focus
    - `mac/scripts.ts`: the constants `LIST_TTYS` and `FOCUS_TTY` for iTerm2 and Terminal.app, each reading only `argv` and printing JSON.
    - Split from former task 9.1: `OPEN_WINDOW`, `CHOOSE_FOLDER` and the error mapping are task 1.20; `FRONT_TAB` and `SEND_FIXED` move to task 4.1.
    - Tests: source scans: no `${` in `mac/scripts.ts`; no `keystroke(` or `keyCode(` anywhere yet; no other file builds script text.
    - _Requirements: 27.2, 27.3, 4.5_
  - [x] 2.16 `TerminalPort` tab listing and focus
    - `mac/terminal-port.ts`: `listTtys` and `focusTty`, with the runner of task 1.21. No call to a Terminal_App that is not running. A 60 s pause of tab listing for an app after an Automation error.
    - Split from former task 9.2: `running`, `installed`, `openWindow` and `FolderPort` are task 1.21; `frontTab` moves to task 4.2.
    - Tests: fake `ExecPort`: exact argv per method; values only in argv; no call to a non-running app; JSON output parsing; the Automation pause.
    - _Requirements: 4.5, 12.1, 26.3, 27.2_
  - [x] 2.17 Development check script: terminal and folder methods
    - `scripts/cli-check.ts` (development only, not bundled): runs one `TerminalPort` or `FolderPort` method by name with explicit arguments, for the owner check C5.
    - Split from former task 9.3: the `KeystrokePort` method for C9 moves to task 4.7.
    - Tests: a unit test of the argument parser; the plugin bundle does not include it.
    - _Requirements: 12.1, 17.2_
  - [x] 2.18 (manual) C5: focus by tty on real windows
    - Owner runs `scripts/cli-check.ts` for `listTtys` and `focusTty` with iTerm2 (two windows, split panes) and Terminal.app (two tabs), and notes the first-run Automation and Accessibility prompts on a fresh permission state.
    - Needed before task 2.22 (live card press). If focus fails in one app, stop and ask the owner.
    - Tests: owner confirms; result recorded (C5).
    - _Requirements: 4.5, 12.1, 17.5_
  - [x] 2.19 Card renderer: idle cards
    - `drawer/card-renderer.ts`: card frames with the bone frame from `frame.png`, name from `cardName()` (title, else folder base name, else `CLI`), marquee with the core constants, and `idle`. Frames cached per `(name, state, offsets)`.
    - Split from former task 12.1: the `waiting` blink and the `working` strip move to task 3.7, the Voice `REC` image to task 4.12, the Tangent frames to task 6.4, the Tangent activity frames to task 6.5, model cards to task 7.12, and the time badge to task 9.7.
    - Tests: valid 144x144 SVG; bone frame layer present; marquee only for wide names; no message text in any image; label text is escaped.
    - _Requirements: 10.1, 10.2, 10.3, 10.6, 10.9_
  - [x] 2.20 Slots on the drawer surface
    - `onShow` plays one 100 ms frame function per filled slot from the watcher snapshot and draws empty slots with the empty tile; `imageFor` returns the current static frame; `onHide` stops everything before the core restores the parent Screen; refresh follows the 2000 ms poll.
    - Tests: fake surface: animations start on show and stop on hide, `KEYS_LOST` and `WORK_START`; no write after hide; empty slots ignore presses; slot order follows `fillSlots`.
    - _Requirements: 8.3, 9.7, 10.3, 10.8, 25.2, 25.4_
  - [x] 2.21 (property test) Contributed animations never outlive their view
    - **Property 24: Contributed animations never outlive their view**
    - **Validates: Requirements 10.8, 22.11, 25.4, 31.1, 31.3**
    - Tests: the property passes with at least 100 runs, with a recording deck whose writes resolve in random order.
  - [x] 2.22 Live card press
    - Depends on C5 (task 2.18). Fresh `running()`, `focusTty` in the app whose cached tab list holds the tty, then the other running app; ambiguous or missing tty and not-found notify; no keystroke; always `nav.close()`. A card stands for a Session_Group and the press always uses the parent Live_CLI_Session and its tty, never a Tangent_Child (R7.20).
    - Tests: fake ports: focus order; each failure notifies; `sendFixed` never called; the drawer closes in every case; a card whose group has a Tangent_Child focuses the parent's tty.
    - _Requirements: 7.20, 12.1, 12.2, 12.3, 12.4, 12.5, 14.4, 26.3_
  - [x] 2.23 (property test) Logs carry no session data above debug
    - **Property 25: Logs carry no session data above debug**
    - **Validates: Requirements 10.9, 28.2, 28.3, 28.4**
    - Tests: the property passes with at least 100 runs with a recording logger.
  - [x] 2.24 (manual) Deck check: live session cards
    - Before the check: `npm run test:fast`, `npm run typecheck`, `check-layout` and the plugin build pass. The owner reloads the plugin.
    - Owner checks on the MK.2, with two `kiro-cli` sessions (one in iTerm2, one in Terminal.app) and one IDE session open: the drawer shows one card per CLI session and none for the IDE session; each card has the bone frame, the session name (title, else folder name) and `idle`; a wide name scrolls; cards are newest first; unused slots are dark tiles that ignore presses; a `/tangent` inside one session adds no card; a card press focuses the right iTerm2 pane or Terminal.app tab and closes the drawer; a failed focus notifies and still closes the drawer; a session that ends loses its card within a few seconds; starting IDE work while the drawer is open closes it and shows the Working_Screen.
    - Tests: owner confirms every item; result recorded in `docs/spikes/cli-acceptance.md` under "CLI step 2" (date from `date`, versions).
    - _Requirements: 3.1, 7.11, 8.2, 8.3, 9.2, 10.1, 10.2, 10.3, 12.1, 12.3, 12.4, 12.5, 25.2_

- [x] 3. CLI step 3: Card states and animation
  - [x] 3.1 Log records, `LogTracker`, card state and `groupCardState`
    - Depends on C1 and C2 (tasks 0.2 and 0.3, both done). `model/log-records.ts` `parseLine` and `applyRecord`: a pending `tool_approval` adds, `interaction_resolved` deletes, turn records set `lastTurn`, `user_input` and other records are ignored, no other field is kept.
    - `io/log-tracker.ts`: per absolute path `{ mtimeMs, size, offset, remainder, state }`; appended bytes only, in 256 KiB chunks with a yield; 1 MiB line cap with resync; reset on shrink or on same size with a new mtime; a missing file gives the empty state. Each Tangent_Child `messages.jsonl` has its own entry, so a parent and its children never share an offset or a state (R7.9, R7.16). No file of an ignored Tangent_Dir is read (R7.17). An entry is removed when its session stops being live or a Tangent_Child leaves its group.
    - `model/card-state.ts` `cardState({ live, lastTurn, openApprovals })` with no timeout; `session.json` `status` is not an input. `groupCardState(members)` (`members[0]` is the parent): each member's own state goes through `cardState` with `live: true`; the group is `waiting` if any member is `waiting`, else `working` if any is `working`, else `idle`. An open approval in one file never combines with an open turn in another. With no children it equals `cardState` of the parent. The Waiting_Session set uses the group state (R23.10).
    - Includes Property 5 (fast-check, ≥100 runs, tag `// Feature: phantomdeck-cli, Property 5: Incremental log tracking equals the whole-file reference`; byte splits inside lines and inside multi-byte characters, interleaved files; validates 6.1 to 6.7, 7.8, 7.10, 7.16, 29.3), Property 6 (tag `Property 6: Card state rule`; validates 7.1 to 7.5, 7.7, 7.12) and Property 26 (tag `Property 26: Session_Group card state`; a parent and zero or more Tangent_Childs with random record sequences per member; validates 7.13, 7.14, 7.15, 7.18, 23.10).
    - Tests: examples for each record type; partial last line; truncate and rewrite; the regression test that reads file A, then B, then A and gets each file's own count; parent and child files keep separate states; a child leaving its group deletes its entry; the four card states; a live session with no turn records is `idle`; a child approval with a child Open_Turn makes the group `waiting`; a child Open_Turn alone makes it `working`; a parent approval with only a child Open_Turn is not `waiting`; the three properties pass.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 7.8, 7.9, 7.10, 7.12, 7.13, 7.14, 7.15, 7.16, 7.17, 7.18, 23.10, 29.3_
  - [x] 3.2 Watcher log state, `waiting` blink and `WORKING` strip frames
    - `drawer/watcher.ts`: add `LogTracker` for every Session_Group member to the poll, also while the drawer is closed. `LiveSession.state` and the `waiting` flag come from `groupCardState`; each `LiveSession` in the `CliSnapshot` carries its `children` log states; publish a `waiting` flag change event; dispatch no work event to the store.
    - `drawer/card-renderer.ts`: two-frame orange-red blink every 5 ticks for `waiting`; static `WORKING` label and a purple strip sliding 4 px per tick for `working`.
    - Tests: fake timer and ports with a fake disk shaped like check C2: closed-drawer reads are only leases, `ps`, CLI_Lease `session.json` and the `messages.jsonl` of group members; the parent card shows the child's `working` and `waiting`; an ignored Tangent_Dir gets no `messages.jsonl` read; no store work events; the blink alternates every 5 ticks; the strip wraps; no message text in any image; every existing property test stays green.
    - _Requirements: 6.9, 7.9, 7.13, 7.14, 7.16, 7.17, 10.4, 10.5, 23.10, 24.1, 26.1_
  - [x] 3.3 (manual) Deck check: card states and animation
    - Before the check: `npm run test:fast`, `npm run typecheck`, `check-layout` and the plugin build pass. The owner reloads the plugin.
    - Owner checks on the MK.2, with the drawer open (this is the deck part of C1): while a CLI turn runs, the card shows a static `WORKING` label and the sliding strip; while a tool approval waits, the card blinks orange-red; answering it returns the card to `working`; the end of the turn returns it to `idle`; Ctrl+C during a turn returns it to `idle`; cards order `waiting`, then `working`, then `idle`; inside a `/tangent`, a turn shows `WORKING` on the parent card and a held approval in the tangent makes the parent card blink, with no separate card; re-check that a card press focuses the right tab and keeps the drawer open (fix 4e9e174); closing the drawer during an animation leaves no late frame; the IDE Working_Screen, mood and Stats do not change with CLI work.
    - Tests: owner confirms every item; result recorded in `docs/spikes/cli-acceptance.md` under "CLI step 3" (date from `date`, versions) and the C1 deck part in `docs/spikes/phase2-cli-checks.md`.
    - _Requirements: 7.1, 7.2, 7.3, 7.13, 7.14, 9.1, 10.4, 10.5, 10.8, 12.1, 24.2_

- [x] 4. CLI step 4: Voice key and hold to stop
  - [x] 4.1 Front tab, send guard, fixed commands, `KeystrokePort` and the send pipeline
    - `mac/scripts.ts`: the constants `FRONT_TAB` and `SEND_FIXED` for iTerm2 and Terminal.app, each reading only `argv` and printing JSON. `mac/terminal-port.ts` `frontTab` with the runner of task 1.21; no call to a Terminal_App that is not running.
    - `model/guard.ts` `chooseSendTarget(front, live)` and `guardDecision(...)` with the failures `not-terminal`, `wrong-app`, `wrong-tab`, `lease-gone`, `ambiguous` and `no-tty`. `model/commands.ts` `FixedCommand` and `buildKeystrokes` (each command's text and a single Enter; `enter` has empty text).
    - `mac/keystroke-port.ts` `sendFixed(cmd, expect)`: the only typing method. It runs `SEND_FIXED` with the expected bundle id and tty, which re-checks the frontmost app and the front tab tty and types nothing on a mismatch; returns `sent` or a `GuardFailure` (`guard-failed:<reason>`); permission errors map through task 1.20.
    - `drawer/cli-drawer.ts` send pipeline: `frontTab`, `chooseSendTarget`, optional `focusTty` plus 150 ms settle, fresh lease scan and liveness, fresh `frontTab`, `guardDecision`, `sendFixed`; a notification for every failure and `showAlert` on permission errors. The Send_Target and the live list hold only Live_CLI_Sessions; a Tangent_Child is never a Send_Target, its parent stands in for it (R7.20).
    - `scripts/cli-check.ts`: add the `KeystrokePort` method for check C9; it refuses any text that is not a Fixed_Command and runs `SEND_FIXED` with its guard; not bundled.
    - Includes Property 9 (fast-check, ≥100 runs, tag `// Feature: phantomdeck-cli, Property 9: Send target and Send_Guard decision`; validates 16.1, 16.2, 16.3, 16.5, 16.6, 16.7) and Property 10 (tag `Property 10: Only Fixed_Commands are typed`; random press sequences with mocked ports over the send pipeline and every key that exists; validates 12.5, 16.4, 17.1, 17.2, 17.3, 18.7, 29.4). Tasks 4.2, 4.5, 5.1, 6.1, 7.2 and 9.1 add their keys to the Property 10 generators.
    - Tests: source scans: no `${` in `mac/scripts.ts`; `keystroke(` and `keyCode(` appear only in `SEND_FIXED`; no other file builds script text. Fake `ExecPort`: exact argv for `frontTab` and `sendFixed`, values only in argv, argv carries only `buildKeystrokes` text. Guard examples for each failure, the front session chosen, the newest live session with a tty chosen when the front tab is elsewhere, `none` with no live session. Mocked port log shows the exact pipeline order; each failure sends nothing and notifies; permission errors name the permission and app; with a parent and a Tangent_Child live, the send goes to the parent's tty. The `cli-check` parser test covers the new method; the bundle does not include it.
    - _Requirements: 7.20, 12.5, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 17.1, 17.2, 17.3, 17.5, 18.7, 26.3, 27.2, 27.3, 29.4_
  - [x] 4.2 Voice state machine, `REC` image and Voice key
    - `model/voice.ts` `voiceStep(state, event, now)` with the 120 000 ms reset. `drawer/card-renderer.ts`: the Voice `REC` image.
    - Wire `voiceStep` into the drawer: the first press sends `/voice` and Enter, the second press sends one Enter to the recording session; watcher polls deliver ticks and `ended`; the key shows `voice` art or the `REC` image; the drawer stays open. Separate from the core home Voice key; no macOS Dictation. Add Voice to the Property 10 generators.
    - Includes Property 13 (fast-check, ≥100 runs, tag `// Feature: phantomdeck-cli, Property 13: Voice toggle state machine`; validates 18.1 to 18.7).
    - Tests: examples for start, stop, guard failure in both states, timeout and session end; `REC` is a valid 144x144 SVG with escaped text; fake ports: `/voice` then one Enter; a failing guard keeps the state; timeout and session end reset the image; the drawer stays open; Properties 10 and 13 pass.
    - _Requirements: 8.5, 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 25.3_
  - [x] 4.4 Core hold gesture for contributed keys (X10)
    - Depends on task 4.1 only through the step order; it touches only core and plugin code. Core Change for Requirement 31.10: contributed keys get key-up today only through the phone-gesture tracker.
    - `packages/core/src/layout/drawer-registry.ts`: `DrawerContribution` gains the optional `holdMsFor(keyId)`, `onHold(keyId, nav)` and `onRelease(keyId, nav, { heldMs, held })`.
    - `packages/core/src/contrib/host.ts`: `ContributionHost` gains an injected timer and clock and `keyDown(effect, pos, feedback)`, `keyUp(pos)` and `cancel(pos)`. With no hold threshold (none declared, `undefined`, or not a positive integer up to 10 000) `keyDown` calls `press` at once and `keyUp` does nothing. With a threshold: one gesture per position bound to the store epoch; a one-shot timer calls `onHold` once while the key is down; `keyUp` before the threshold calls `onRelease` with `held: false`; a key-up at or after the threshold with a late timer calls `onHold` then `onRelease`; any epoch change or `cancel` drops the gesture with no callback; a throwing callback gives `alert` with one warning. `DrawerNav` for both callbacks is bound to the key-down epoch.
    - `packages/streamdeck-plugin/src/slot-action.ts`: `onKeyDown` hands a `KEY` effect to `contributions.keyDown(effect, pos, feedback)` with `feedback = applyFlowFeedback(deck, pos, result)`; `onKeyUp` calls `contributions.keyUp(pos)` and then the phone-gesture `release(pos)` as before; `onWillDisappear` calls `contributions.cancel(pos)`. Export the new types from `packages/core/src/index.ts`.
    - Add one line to `docs/spec-deviations.md` (date from `date`): contributed keys may declare a hold threshold and receive `onHold` and `onRelease` (X10, R31.10); without a threshold `onPress` still runs at key-down; the Router is unchanged.
    - Tests: fake timer and clock: key-up at 999 ms gives one `onRelease` with `held: false` and no `onHold`; a key held to 1000 ms gives `onHold` at 1000 ms and `onRelease` with `held: true` at key-up; a late timer with a key-up after 1000 ms gives `onHold` then `onRelease`; `WORK_START`, `KEYS_LOST`, a drawer close and `cancel` during the hold give no callback and the later key-up does nothing; a second key-down replaces the gesture; a key with no threshold gets `onPress` at key-down and nothing at key-up; a throwing `onHold` gives `alert`; `SlotAction` forwards key-up to both the host and the phone gesture; the export list test includes the new names; existing router, host, slot-action and renderer tests pass unchanged; Property 23 (task 1.5) passes; `scanCliReferences` stays clean.
    - _Requirements: 31.8, 31.9, 31.10, 32.15_
  - [x] 4.5 Hold to stop: stop flow, `SEND_INTERRUPT`, Fresh_Log_Read and the `STOPPED` flash
    - Depends on tasks 4.1 (send pipeline) and 4.4 (hold gesture).
    - `model/stop.ts`: `HOLD_MS = 1000`, `STOP_COOLDOWN_MS = 3000` and the pure `stopDecision({ cardState, guard, fresh, lastInterruptAt, now })` with the refusals `not-active`, `cooldown`, `no-open-turn`, `focus-failed` and every `GuardFailure`.
    - `mac/scripts.ts`: the static constant `SEND_INTERRUPT` for iTerm2 and Terminal.app: the same frontmost app and front tab tty re-check as `SEND_FIXED`, `guard-failed:<reason>` without typing on a mismatch, else exactly one `keyCode(8, { using: 'control down' })`, no text, no Enter. `mac/keystroke-port.ts` `sendInterrupt(expect)`; permission errors map through task 1.20. Logs name it only `interrupt`.
    - `io/log-tracker.ts` `refresh(paths)`: the poll's per-path incremental read run now, sharing the cache entry and waiting for a poll read of the same path that is already running; it reads only files the poll would read.
    - `drawer/hold-stop.ts` and `drawer/cli-drawer.ts`: `holdMsFor` returns 1000 for `cli.slot-1` to `cli.slot-9` only. The existing card press flow moves from `onPress` to `onRelease` (Short_Press at key-up; empty slots stay `ignored`; past cards follow when task 9.1 adds them). `onHold`: a card that is not live `working` or `waiting` at the threshold is not consumed, so the key-up runs the Short_Press; otherwise mark the hold consumed, then cooldown check per tty, ambiguous or missing tty, focus the card's tab with the live card focus code plus the 150 ms settle, fresh lease and liveness, fresh `frontTab`, `guardDecision` with the card's own Live_CLI_Session as the target (never the Front_Tab choice, never a Tangent_Child), Fresh_Log_Read of the parent and every Tangent_Child, set `lastInterruptAt[tty]`, then one `sendInterrupt`. On `sent`: the Stopped_Flash on that slot for 10 ticks, then the normal card frames, result `ignored`. Any refusal: no flash, `alert`; guard, ambiguous and focus refusals also notify with the existing texts; `cooldown` and `no-open-turn` do not notify. The drawer stays open. Add slot holds to the Property 10 generators.
    - `drawer/card-renderer.ts`: `stoppedFrame(phase)`: white `#ffffff` fill with a red `#c00000` `STOPPED` label and red fill with a white label, 2 ticks each, bone frame on top, label inside x 24 to 120, cached.
    - Includes Property 29 (fast-check, ≥100 runs, tag `// Feature: phantomdeck-cli, Property 29: Hold to stop sends at most one Ctrl+C, only to a verified tab with an Open_Turn`; random key-down and key-up times on the slot keys including late timers, random snapshot states, focus and guard outcomes, Fresh_Log_Read results for parents and Tangent_Childs, `sendInterrupt` results, view changes and clock values, run through the real core `ContributionHost` with a fake timer and the hold-stop flow with mocked ports; validates 31.10, 32.1, 32.2, 32.3, 32.4, 32.6, 32.7, 32.8, 32.9, 32.10, 32.11, 32.12, 32.13, 32.15).
    - Tests: `stopDecision` examples for each refusal and for `send`; source scans: `keystroke(` and `keyCode(` only in `SEND_FIXED` and `SEND_INTERRUPT`, `SEND_INTERRUPT` has exactly one `keyCode(` and no `keystroke(`, no `${`; fake `ExecPort`: exact argv for `sendInterrupt`, values only in argv; mocked port log shows the order cooldown, focus, settle, fresh lease check, fresh `frontTab`, `guardDecision`, Fresh_Log_Read, `sendInterrupt`; a turn that ended before the Fresh_Log_Read sends nothing and alerts; a second hold on the same tty within 3000 ms sends nothing and alerts; an Open_Turn only in a Tangent_Child sends to the parent tty; a hold on `idle`, past and empty slots sends nothing and runs the Short_Press at key-up; a Short_Press on a `working` card focuses and sends nothing; the flash frames are valid 144x144 SVG with the bone frame, the escaped label and no message text, and the card returns to its state frames after 10 ticks; the flash stops with no late write on drawer close; `refresh` and the poll never read one path twice at once; Properties 10, 23, 24 and 29 pass.
    - _Requirements: 2.4, 2.5, 7.20, 12.1, 12.5, 16.4, 16.5, 16.6, 16.7, 17.1, 17.2, 26.1, 28.4, 29.2, 29.4, 32.1, 32.2, 32.3, 32.4, 32.5, 32.6, 32.7, 32.8, 32.9, 32.10, 32.11, 32.12, 32.13, 32.14, 32.15_
  - [x] 4.3 (manual) Deck check: Voice key and hold to stop, with C9 keyboard layout and C11
    - Runs last in step 4, after tasks 4.4 and 4.5.
    - Before the check: `npm run test:fast`, `npm run typecheck`, `check-layout` and the plugin build pass. The owner reloads the plugin.
    - C9 first: the owner runs `scripts/cli-check.ts` to send `/model <a listed id such as claude-sonnet-5.5>`, `/voice` and Enter into a verified `kiro-cli` tab with the active input source, including one non-US layout, and records whether every character arrives as typed. If characters change, stop and ask the owner before the deck items.
    - Owner checks on the MK.2: with a `kiro-cli` tab in front, the first Voice press types `/voice` and Enter and the key shows `REC`; the second press sends one Enter, the text stays unsent and the key returns to `voice`; the drawer stays open; with another iTerm2 tab in front, the deck focuses the newest live session's tab before it types; with another app in front and no way to focus a CLI tab, nothing is typed and a notification names the reason; with no live session, a notification says no Kiro CLI session was found; `REC` resets after two minutes without a second press; ending the session resets the key.
    - C11, hold to stop on the MK.2: holding a `WORKING` card for about 1 s focuses its tab, stops the turn with one Ctrl+C, flashes `STOPPED` (white and red, about 1 s) and the card then shows `idle`; holding an `idle` card does nothing beyond the short press (it focuses the tab on release, and `kiro-cli` shows no Ctrl+C warning); holding a `WORKING` card twice quickly never exits `kiro-cli` (the second hold only shows the alert); a short press on any card still focuses its tab and keeps the drawer open, and acting on release does not feel slow; holding a card whose turn has just ended sends nothing and shows the alert; holding a waiting (`APPROVE?`) card: record what one Ctrl+C does at the tool approval prompt (Open Question 23); if it does not end the turn, ask the owner whether waiting holds should be refused; inside a `/tangent`, holding the parent card during a tangent turn stops that turn.
    - Tests: owner confirms every item; C9 recorded in `docs/spikes/phase2-cli-checks.md`, and C11 in a new C11 section there (that file has C1 to C10 from task 0.1); result recorded in `docs/spikes/cli-acceptance.md` under "CLI step 4" (date from `date`, versions).
    - _Requirements: 12.1, 16.1, 16.2, 16.3, 16.5, 16.7, 17.1, 18.1, 18.3, 18.5, 18.6, 19.8, 25.3, 32.1, 32.2, 32.7, 32.8, 32.10, 32.11, 32.12, 32.14_

- [x] 5. CLI step 5: Compact key
  - [x] 5.1 Compact key
    - `drawer/cli-drawer.ts`: the Compact key (`/compact`, no confirmation, drawer stays open) through the send pipeline of task 4.1. Add Compact to the Property 10 generators.
    - Tests: fake ports: Compact sends `/compact` and one Enter; a failing guard sends nothing and notifies; the drawer stays open; Property 10 still passes.
    - _Requirements: 21.1, 21.2, 25.3_
  - [x] 5.2 (manual) Deck check: Compact key
    - Before the check: `npm run test:fast`, `npm run typecheck`, `check-layout` and the plugin build pass. The owner reloads the plugin.
    - Owner checks on the MK.2: Compact with a `kiro-cli` tab in front compacts the session at once with no confirmation; the card stays `idle`; the drawer stays open; with another app in front and no way to focus a CLI tab, nothing is typed and a notification names the reason; Voice still works.
    - Tests: owner confirms every item; result recorded in `docs/spikes/cli-acceptance.md` under "CLI step 5" (date from `date`, versions).
    - _Requirements: 7.10, 16.5, 21.1, 21.2, 25.3_

- [x] 6. CLI step 6: Tangent key
  - [x] 6.1 Tangent state machine, Tangent key, frames and Tangent_Child activity
    - Decision (owner, 2026-11-17, Open Question 22 resolved, option 2; R22.5, R22.6 and design "Tangent toggle"): deck presses still flip the flag, and the flag is corrected from disk: a `turn_start` whose `timestamp` is later than the last flag change sets it on when it is in a Tangent_Child of the session and off when it is in the parent's own `messages.jsonl`. `LogRecord` turn records carry `at` and `LogState` gains `lastTurnStartAt` (`model/log-records.ts`); `tangentStep` takes the events `seen`, `press` (with `now`), `turnStart` and `ended`, and the watcher feeds `turnStart` from each member's `lastTurnStartAt` on every poll. This supersedes "the flag changes only on deck presses; Tangent_Child record changes change no flag" in the next bullet.
    - `model/tangent.ts` `tangentStep(flags, event)`: the flag changes only on deck presses; Tangent_Child record changes change no flag. `tangentKeyView({ flag, children })` returns `{ on, activity }`: `on` is the flag; `activity` is `blink` when any Tangent_Child of the display target has an Open_Turn and an Open_Approval, else `strip` when any has an Open_Turn, else `none`; only child files count.
    - Tangent key: `/tangent` through the send pipeline; the Send_Target and display target are always a Live_CLI_Session (last Send_Target if live, else the newest live session with a tty), never a Tangent_Child (R7.20); the flag flips only when the send passes; the drawer stays open. Play the key through `KeySurface.play('cli.tangent', ...)` while the drawer page is shown and replace the animation when the view changes; on drawer close `keyAnimator.stopAll()` runs before the parent Screen is restored and no Tangent image is set afterwards (R22.11). Add Tangent to the Property 10 generators.
    - `drawer/card-renderer.ts`: `Tangent` (off) and `↯ TANGENT` (on) frames, the ↯ mark drawn as an SVG path; the `blink` activity reuses the card blink frames of task 3.2 at 5 ticks per frame and `strip` reuses the working strip, with the label on top; `none` is static.
    - Includes Property 14 (fast-check, ≥100 runs, tag `// Feature: phantomdeck-cli, Property 14: Tangent flag state machine`; events include `seen`, presses with times, parent and Tangent_Child `turnStart` events dated before, at and after the last flag change, and session endings; checks the reference model of the new rule, and that any order or a repeat of one poll's `turnStart` batch gives the same flags; validates 22.1 to 22.5) and Property 28 (tag `Property 28: Tangent key display`; random flags and child log state lists for `tangentKeyView`; validates 22.2, 22.7, 22.8, 22.9, 22.10).
    - Tests: examples for flip, failing press, session end and a child record change that leaves the flag unchanged; `tangentKeyView` examples for blink, strip, none and `on` with each; fake ports: the press sends to the parent tab; the image follows the display target; a session end clears the flag; the animation follows a child activity change and stops on close, `KEYS_LOST` and `WORK_START` with no write after; frames are valid 144x144 SVG, the on frame has the ↯ path and no U+21AF glyph, labels are escaped, no message text; Properties 10, 14 and 28 pass.
    - _Requirements: 7.20, 8.5, 22.1, 22.2, 22.3, 22.4, 22.5, 22.7, 22.8, 22.9, 22.10, 22.11, 25.3_
  - [x] 6.2 (manual) Deck check: Tangent key
    - Before the check: `npm run test:fast`, `npm run typecheck`, `check-layout` and the plugin build pass. The owner reloads the plugin.
    - Owner checks on the MK.2: Tangent with a `kiro-cli` tab in front enters `tangent-1` and the key shows `↯ TANGENT`; a second press leaves the tangent and the key shows `Tangent`; the tangent adds no card; the key follows the display target when another session becomes the Send_Target; a refused send leaves the key unchanged; ending the session clears the key; the drawer stays open; inside a `/tangent`, a turn shows as a strip on the Tangent key and a held tool approval makes it blink; closing the drawer leaves no late Tangent image.
    - Tests: owner confirms every item; result recorded in `docs/spikes/cli-acceptance.md` under "CLI step 6" (date from `date`, versions).
    - _Requirements: 7.11, 22.1, 22.2, 22.3, 22.4, 22.7, 22.8, 22.11, 25.3_

- [x] 7. CLI step 7: Model key and Model drawer
  - [x] 7.1 Core sub-pages and host sub-page navigation (X6)
    - Core: `Layout.subPages` (empty in `LAYOUT`), `RouterState.sub`, events `SUB_OPEN` and `SUB_CLOSE`, sub-page id pattern `^[a-z][a-z0-9-]{0,31}$`. BACK in a sub-page clears only `sub`. Every rule that clears or changes `drawer` also clears `sub`, including `WORK_START`. `resolveView` draws `layout.subPages[drawer][sub]` when `sub` is set. `DrawerRegistry` validates sub-pages (15 entries, BACK at index 0, ids unique across the layout).
    - Host: `contributeDrawer(c)` accepts `subPages`; `DrawerNav` gains `openSub` and `closeSub`, bound to the same open token as `close`. Add the sub-page open case to the Renderer call-order test of task 1.9.
    - Add one line to `docs/spec-deviations.md` (core R5.11: depth two inside a contributed drawer).
    - Includes Property 21 (fast-check, ≥100 runs, tag `// Feature: phantomdeck-cli, Property 21: Router safety with sub-pages and close requests`; random event sequences on a layout with one contributed drawer and one sub-page; validates 19.10, 25.1, 25.2, 31.2, 31.4, 31.6, 31.7). Property 23 (task 1.5) must keep passing.
    - Tests: open, BACK, close, work start in a sub-page and an unknown sub-page id; the registry rejects a bad sub-page; `nav.openSub` and `closeSub` dispatch `SUB_OPEN` and `SUB_CLOSE`; a stale `openSub` is ignored; the Renderer call order on sub-page open; existing router, view and renderer tests pass unchanged; Properties 21 and 23 pass; `scanCliReferences` stays clean.
    - _Requirements: 19.1, 19.10, 25.1, 25.2, 31.1, 31.2, 31.4, 31.6, 31.7, 31.9_
  - [x] 7.2 Model drawer: commands, catalogue, paging, model cards and the Model key
    - `drawer/layout.ts`: the `model` sub-page (BACK, Up, Down and the model card slots, ids and placeholder labels of the design, all keys `availableFrom: 2`); `installCliDrawer` passes it as `subPages`.
    - `model/commands.ts` `toModelId` (pattern and catalogue membership; a valid id gives the `/model <id>` Fixed_Command). `model/paging.ts` (`modelPages`, `pageOfModel`, `pageSlots`) and `model/catalogue.ts` (`parseCatalogue`, `formatCatalogue`; invalid items skipped in order).
    - Catalogue loader: run the resolved `kiro-cli` with exactly `chat --list-models -f json` (`cwd` home, 8000 ms, 1 MiB, stdin ignored); cache 10 minutes; at most one run per Model_Drawer open; failures not cached and notified once. If C7 (task 7.3) shows that hidden models are listed, ask the owner whether a filter is needed.
    - `drawer/card-renderer.ts`: model cards with short name, rate and the current-model outline; a wide short name scrolls.
    - Model key and Model_Drawer: the Model press opens the `model` sub-page; `onShow` reads the target's `modelId` fresh and starts the load; loading cards are dark tiles that ignore presses; Up and Down page and render dimmed at the ends; a model card press sends `/model <id>` and returns to the Kiro_CLI_Drawer with `closeSub` on success, stays on guard failure; BACK returns through the Router. Add the Model key and model cards to the Property 10 generators.
    - Includes Property 12 (fast-check, ≥100 runs, tag `// Feature: phantomdeck-cli, Property 12: Model_Id acceptance`; validates 17.4), Property 15 (tag `Property 15: Model drawer paging`; validates 19.2, 19.3, 19.4, 19.6, 19.7, 19.11) and Property 16 (tag `Property 16: Model catalogue round trip`; validates 20.2, 20.3, 20.7).
    - Tests: every sub-page position matches the Requirement 19.1 table and passes core validation with BACK at index 0; refused ids (pattern, not in catalogue); empty catalogue gives one page; 12 and 13 items; a current id not in the list opens page 0; fake `ExecPort`: exact argv, cache hit within 10 minutes, one run per open, timeout, non-zero exit and bad JSON each notify and leave no cards; model cards are valid 144x144 SVG with short name, rate, outline only on the current model, marquee only for wide names, escaped labels; fake ports and host: opening page and highlight, inert loading tiles, paging and dimming, success returns with `closeSub`, guard failure stays; Properties 10, 12, 15 and 16 pass.
    - _Requirements: 1.5, 8.5, 17.1, 17.4, 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 19.9, 19.10, 19.11, 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.7, 27.2, 27.9_
  - [x] 7.3 (manual) Deck check: Model key and Model drawer, with C7 hidden models
    - Before the check: full `npm test`, `npm run typecheck`, `check-layout` and the plugin build pass. The owner reloads the plugin.
    - C7: the owner hides one model through `/model edit`, runs `kiro-cli chat --list-models -f json` and opens the Model_Drawer; record whether the hidden model is listed and shown. If it is, ask the owner whether the Model_Drawer needs a filter.
    - Owner checks on the MK.2: Model opens the Model_Drawer with BACK at `(0,0)`, Up at `(1,0)` and Down at `(2,0)`; dark loading tiles ignore presses until the list arrives; cards show short names and rates; the current model is outlined and its page opens first; Up is dimmed on the first page and Down on the last; a model card press switches the model with no picker and returns to the Kiro_CLI_Drawer; a refused send stays in the Model_Drawer; BACK returns to the Kiro_CLI_Drawer; starting IDE work while the Model_Drawer is open closes it and shows the Working_Screen.
    - Tests: owner confirms every item; C7 recorded in `docs/spikes/phase2-cli-checks.md`; result recorded in `docs/spikes/cli-acceptance.md` under "CLI step 7" (date from `date`, versions).
    - _Requirements: 19.1, 19.3, 19.4, 19.5, 19.6, 19.8, 19.9, 19.10, 20.1, 20.2, 25.2_

- [x] 8. CLI step 8: Approval pulse on the home and working-screen key at (2,3)
  - [x] 8.1 Core working-screen alerts (X5), `OpenerSurface` (X3) and `setAlert`
    - Router: `RouterState.alerts` (sorted, unique), event `ALERT { drawer, on }`. On the Working_Screen with no drawer, `resolveView` keeps an available opener whose `opens` is in `alerts` as a key cell, and `route` accepts a press on it. `WORK_END` keeps `alerts`. An open drawer stays open when its alert ends.
    - Renderer: `onOpenerShow(surface)` and `onOpenerHide()` around every view in which the opener of a contributed drawer is a visible key cell (home, and the Working_Screen while its alert is set). `OpenerSurface.stop()` redraws the opener's normal image. A press on the opener still opens the drawer.
    - Host: `ContributionHost.setAlert(drawer, on)` dispatches `ALERT` at most once per change; export it from `packages/core/src/index.ts`.
    - Add one line each to `docs/spec-deviations.md` for X5 (core R1.6 and `product.md` "Screens": a conditional third live key) and X3.
    - Includes Property 22 (fast-check, ≥100 runs, tag `// Feature: phantomdeck-cli, Property 22: Working-screen alert key`; validates 23.3, 23.5, 23.6, 23.7, 31.5). Extend Property 23 (task 1.5) so its generated layouts and events cover sub-pages, alerts and the opener with no contributor using them, and extend Property 24 (task 2.21) to sub-page views, alerting Working_Screens and opener animations.
    - Tests: alert on shows the opener at its home position on the Working_Screen; alert off returns it to a scene cell; a press opens the drawer and BACK returns to the Working_Screen; idle views are unchanged; opener hooks fire on home and on the alerting Working_Screen and not elsewhere; the opener animation stops before the next view draws; the opener press works during an animation; repeated `setAlert(true)` dispatches once; the export list test includes the new names; `scanCliReferences` stays clean; Properties 22, 23 and 24 pass.
    - _Requirements: 23.1, 23.3, 23.5, 23.6, 23.7, 23.8, 31.1, 31.3, 31.5, 31.8, 31.9_
  - [x] 8.2 Pulse frames, opener hooks and watcher alert wiring
    - Six pulse frames (orange `#ff6a00` overlay at 0, 0.12, 0.24, 0.32, 0.24, 0.12 over the opener art, 150 ms each). `onOpenerShow` plays the pulse while `waiting`; `onOpenerHide` stops it; a `waiting` change to false calls `surface.stop()` in the same poll.
    - Connect the watcher `waiting` change to `host.setAlert('kiro-cli', on)` once per change.
    - Tests: six frames with a 900 ms cycle; the pulse plays on home and on the alerting Working_Screen and stops within one poll; the opener press still opens the drawer; fake timer and log appends: an Open_Approval with an Open_Turn starts the alert within two polls and resolving it ends the alert within one poll; on the Working_Screen `(2,3)` shows the key while waiting and the scene tile after; no work event reaches the store. Tangent cases with a fake disk shaped like C2: a Tangent_Child approval with an Open_Turn, written while the drawer is closed, starts the alert and pulse within two polls; resolving it ends them within one poll once no group member still waits; an approval in an ignored Tangent_Dir starts no alert.
    - _Requirements: 7.17, 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.7, 23.8, 23.9, 23.10, 23.11, 23.12, 24.1, 24.2_
  - [x] 8.3 (manual) Deck check: approval pulse and the key at (2,3)
    - Before the check: full `npm test`, `npm run typecheck`, `check-layout` and the plugin build pass. The owner reloads the plugin.
    - Owner checks on the MK.2: with the drawer closed and the home page shown, a held CLI tool approval makes the Kiro CLI key at `(2,3)` pulse orange within a few seconds; pressing it opens the drawer; answering the approval stops the pulse within one poll; a held approval inside a `/tangent` also starts the pulse; during IDE work the Working_Screen shows the Kiro CLI key at `(2,3)` in place of the scene tile while a CLI approval is pending; pressing it opens the drawer and BACK returns to the Working_Screen; after the answer `(2,3)` shows the scene tile again; CLI work alone never shows the Working_Screen.
    - Tests: owner confirms every item; result recorded in `docs/spikes/cli-acceptance.md` under "CLI step 8" (date from `date`, versions).
    - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.7, 23.8, 23.11, 23.12, 24.2_

- [x] 9. CLI step 9: Past session cards and resume
  - [x] 9.1 Past scanner, time badge, past cards, resume settings and command, past card press
    - Owner rule: fill the empty slots with the most recently closed CLI sessions. The watcher asks for at most `9 - live cards` past sessions; with no free slot it scans nothing.
    - `model/past.ts` `classifySessionJson(text, maxBytes)`: an entry only if the text is at most 64 KiB, parses to an object, has `_meta.kiro.executionTarget` as an object and a string `lastModifiedAt` that `Date.parse` accepts; `status`, `source` and `.lock` files do not change the result; name, time and folder from `title`, `lastModifiedAt` and `workspacePaths[0]`.
    - `io/past-scanner.ts` `scan(limit, exclude)`: async; list the `sess_*` directories of `~/.kiro/sessions/*/` without the hash, names passing `isSessionId`; sort them by directory mtime (stat only); read `session.json` newest first and stop once `limit` CLI sessions are found. Skip live Session_Ids and every Tangent_Dir (no marker); per-path cache by `(path, mtimeMs, size)`; optional `pastSessionsFolder` filter. Listed sessions are ordered by `lastModifiedAt`, newest first.
    - `drawer/watcher.ts`: run the past scan only while the drawer is open, at most every 10 s, cached between scans; add Past_CLI_Sessions after the live cards.
    - This scan rule differs from design.md's PastScanner (which stats every `session.json` and lists all CLI sessions): add one line to `docs/spec-deviations.md` (date from `date`, what changed, why: owner wording, cheaper scan).
    - `model/badge.ts` `timeBadge(ageMs)`; `drawer/card-renderer.ts`: the time badge on `past` cards with the bone frame.
    - `io/settings.ts`: add `resumeIdForm` (design default `session-id` until C3 in task 9.2) and `pastSessionsFolder`; invalid fields fall back with one warning naming the field and never its value. `model/commands.ts` `buildResumeCommand` and `toResumeId` (`session-id` and `uuid` forms).
    - Past card press: validate `workspacePaths[0]` (absolute, no control characters, existing directory), resolve `kiro-cli`, build `buildResumeCommand` with `resumeIdForm`, `openWindow` in the preferred terminal; failures notify and open nothing; no keystroke; the drawer stays open (fix 4e9e174). Add past card presses to the Property 10 generators.
    - Includes Property 4 (fast-check, ≥100 runs, tag `// Feature: phantomdeck-cli, Property 4: Past-session classification`; validates 5.2, 5.3, 5.4, 5.5, 5.7, 7.11), Property 8 (tag `Property 8: Time badge`; validates 11.1 to 11.4) and Property 11 (tag `Property 11: Process and file access allow list`; closed-drawer files are lease files, the `session.json` of each CLI_Lease Session_Dir with a running pid and the `messages.jsonl` of Live_CLI_Sessions and their Tangent_Childs; generated states include Tangent_Childs and ignored Tangent_Dirs; validates 2.2, 2.3, 7.16, 26.1, 26.3, 26.4, 27.2). Extend Property 19 (task 1.24) to `buildResumeCommand` and Property 20 (task 2.11) to `PastScanner`.
    - Tests: CLI marker versus IDE session; bad `lastModifiedAt`; filter on and off; a live id and a Tangent_Dir are never listed; with N free slots at most N `session.json` files are read once enough CLI sessions are found, newest directories first; no scan with the drawer closed or within 10 s of the last one; past cards follow the live cards; badge `now` below one minute, negative and `NaN`, boundaries at 60 minutes, 24 hours and 7 days, the owner examples `2h` and `1w`; past cards are valid 144x144 SVG with the bone frame and no message text; each new invalid setting falls back alone and the warning has no value; both resume forms, refused folders and ids; fake ports: the command equals `buildResumeCommand`, a missing folder, a relative folder and a missing `kiro-cli` each notify, the drawer stays open; Properties 4, 8, 10, 11, 19 and 20 pass.
    - _Requirements: 2.2, 2.3, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 7.11, 7.16, 9.1, 9.3, 10.7, 11.1, 11.2, 11.3, 11.4, 13.1, 13.2, 13.3, 13.4, 13.5, 14.1, 14.2, 26.1, 26.2, 26.3, 26.4, 27.2, 27.5, 27.7, 27.8, 28.3_
  - [x] 9.2 (manual) Deck check: past session cards and resume, with C3 and C4
    - Before the check: `npm run test:fast`, `npm run typecheck`, `check-layout` and the plugin build pass. The owner reloads the plugin.
    - C4: the owner starts one fresh CLI session (one prompt) and checks that its `session.json` has `_meta.kiro.executionTarget` as an object and that a fresh IDE session has none. If no Kiro or kiro-cli update happened since the spike, record the check on the current versions and mark C4 for a recheck after the next update.
    - C3: the owner runs `kiro-cli chat --resume-id sess_<uuid>` and `kiro-cli chat --resume-id <uuid>` for one closed v3 CLI session from its folder and records which form resumes it. If it is not `session-id`, change the default `resumeIdForm` in a `fix:` commit before the deck items. If neither form works, stop and ask the owner.
    - Owner checks on the MK.2: with free slots, the most recently closed CLI sessions fill them after the live cards, newest first, with the bone frame and a time badge (`now`, `m`, `h`, `d` or `w`); no IDE session and no tangent appears; a past card press opens a new window in the preferred terminal that changes to the session folder and resumes the session, and the drawer stays open; a past session whose folder was removed notifies and opens nothing; with `pastSessionsFolder` set, only sessions of that folder appear; live cards, Voice, Compact, Tangent, Model and the pulse still work.
    - Tests: owner confirms every item; C3 and C4 recorded in `docs/spikes/phase2-cli-checks.md`; result recorded in `docs/spikes/cli-acceptance.md` under "CLI step 9" (date from `date`, versions).
    - _Requirements: 5.1, 5.2, 5.5, 5.7, 9.1, 9.3, 10.7, 11.1, 13.1, 13.3, 13.5_

- [x] 10. CLI step 10: Docs and final checkpoint
  - [x] 10.1 README and steering, with the C8 hook output note
    - README section for the Kiro CLI drawer: Model A (watch and focus `kiro-cli` tabs in iTerm2 and Terminal.app; approvals in the terminal); every Fixed_Command and the hold-to-stop Ctrl+C, and that the deck never types free text or sends a prompt; no CLI cancel key and no approve or deny key, and that holding a working or waiting card for about 1 s sends one Ctrl+C, never a second one within 3 s (a second Ctrl+C at an idle prompt exits `kiro-cli`); the Accessibility and Automation permissions; the alert needs an approval record and does not fire in "approve for me" mode; the Tangent key `TANGENT` state follows the deck's own presses only and can be wrong after a hand-typed `/tangent`. Add matching rules to `npm run check:docs`.
    - Steering: `product.md` (Kiro CLI drawer content, the conditional live key at `(2,3)`, spec status), `tech.md` (`packages/cli-drawer`, `cli.json`) and `kiro-gotchas.md` (results of C1 to C7 and C9 with versions). Point out to the owner that `kiro-usage-strategy.md` still says the plugin integrates the CLI over ACP. Check that the hold-to-stop steering edits listed in `requirements.md` ("Resolved steering conflicts") are in `tech.md`, `reference-project.md`, `product.md` and `kiro-gotchas.md`, and add the C11 result to `kiro-gotchas.md`.
    - C8: with the owner, find which hook writes the empty "Output:" and "Exit Code: 0" blocks into CLI prompts (global `~/.kiro/hooks/`, workspace hooks, `mxkiro-bridge`); record the result in `docs/spikes/phase2-cli-checks.md` and add a note to `kiro-gotchas.md`. Any change to PhantomDeck hooks is a separate `fix:` task approved by the owner.
    - Tests: `npm run check:docs` passes; markdownlint on `README.md` and the changed steering files reports no new error; owner approves the steering diff and confirms C8.
    - _Requirements: 22.6, 24.2, 30.1, 30.2, 30.3, 30.4, 30.5_
  - [x] 10.2 Full verification and security review
    - This is also the checkpoint "CLI drawer complete": ensure all tests pass, and ask the user if questions arise.
    - Run the full `npm test`, `npm run typecheck`, `check-layout`, the asset build, the plugin build and `npm audit`; list each `npm audit` finding with a decision. Check that every bug a property test found has a dated line in `docs/kiro-usage-journal.md`, written by the owner.
    - Focused security review of `mac/scripts.ts`, `mac/terminal-port.ts`, `mac/keystroke-port.ts`, `mac/folder-port.ts`, `io/exec.ts`, `io/process-resolver.ts`, the new-window command builders and `packages/streamdeck-plugin/src/mac-automation.ts`: argv only, no shell outside the terminal window command, no value spliced into script source, guard re-check inside `SEND_FIXED`, path containment, no listener, log redaction. Fix any finding in its own `fix:` commit with a test first.
    - Tests: all green; results and review findings recorded in `docs/spikes/cli-acceptance.md` (date from `date`).
    - _Requirements: 27.1, 27.2, 27.3, 27.5, 27.7, 27.8, 28.2, 29.1, 29.2, 29.5_
  - [x] 10.3 (manual) Deck check: owner end-to-end test on the Stream Deck MK.2, with C1 deck part and C10
    - Owner runs the checklist on the physical MK.2 and records each result in `docs/spikes/cli-acceptance.md` with versions: opener at `(2,3)` opens the drawer and BACK returns; slots order with live and past sessions; C1 deck part (`working` strip, `waiting` blink, return to `idle` after Ctrl+C); a live card focuses the right iTerm2 and Terminal.app tab and the drawer stays open; a past card resumes in a new window; New Session with a chosen folder and with cancel; Voice start and stop (text stays unsent); Compact; Tangent on and off; tangent approval (no separate card, the parent card blinks, the home pulse runs with the drawer closed, the Tangent key shows `↯ TANGENT` and blinks while the drawer is open, all stop after the answer); Model_Drawer paging, highlight and switch; hold to stop on a working card (one Ctrl+C, `STOPPED` flash, a quick second hold refused, `kiro-cli` never exits); guard refusal with another app in front; C10 home pulse and the Working_CLI_Key at `(2,3)` during IDE work, and the scene tile after the answer; IDE working screen, mood and Stats unchanged by CLI work.
    - Tests: owner confirms every item; C1 and C10 recorded in `docs/spikes/phase2-cli-checks.md`; failures become `fix:` commits before the item is marked done.
    - _Requirements: 7.11, 7.13, 8.1, 9.1, 10.4, 10.5, 12.1, 13.1, 15.2, 18.3, 19.8, 21.1, 22.1, 22.7, 23.1, 23.5, 23.8, 23.11, 23.12, 24.2, 25.1, 32.2, 32.8, 32.10_

## Task Dependency Graph

Every wave holds one task, because each task is its own commit and push and the steps run in order. The order follows the numbering, except in step 4, where tasks 4.4 and 4.5 run between 4.2 and 4.3 (hold to stop, added 2026-11-16) and the deck check 4.3 runs last. A step's tasks start only after the previous step's deck check (its last task) has passed. Steps 0 to 2 are done and listed first for completeness. Parent items complete when their sub-tasks complete.

```json
{
  "waves": [
    { "id": 0, "tasks": ["0.1"] },
    { "id": 1, "tasks": ["0.2"] },
    { "id": 2, "tasks": ["0.3"] },
    { "id": 3, "tasks": ["1.1"] },
    { "id": 4, "tasks": ["1.2"] },
    { "id": 5, "tasks": ["1.3"] },
    { "id": 6, "tasks": ["1.4"] },
    { "id": 7, "tasks": ["1.5"] },
    { "id": 8, "tasks": ["1.6"] },
    { "id": 9, "tasks": ["1.7"] },
    { "id": 10, "tasks": ["1.8"] },
    { "id": 11, "tasks": ["1.9"] },
    { "id": 12, "tasks": ["1.10"] },
    { "id": 13, "tasks": ["1.11"] },
    { "id": 14, "tasks": ["1.12"] },
    { "id": 15, "tasks": ["1.13"] },
    { "id": 16, "tasks": ["1.14"] },
    { "id": 17, "tasks": ["1.15"] },
    { "id": 18, "tasks": ["1.16"] },
    { "id": 19, "tasks": ["1.17"] },
    { "id": 20, "tasks": ["1.18"] },
    { "id": 21, "tasks": ["1.19"] },
    { "id": 22, "tasks": ["1.20"] },
    { "id": 23, "tasks": ["1.21"] },
    { "id": 24, "tasks": ["1.22"] },
    { "id": 25, "tasks": ["1.23"] },
    { "id": 26, "tasks": ["1.24"] },
    { "id": 27, "tasks": ["1.25"] },
    { "id": 28, "tasks": ["1.26"] },
    { "id": 29, "tasks": ["1.27"] },
    { "id": 30, "tasks": ["1.28"] },
    { "id": 31, "tasks": ["2.1"] },
    { "id": 32, "tasks": ["2.2"] },
    { "id": 33, "tasks": ["2.3"] },
    { "id": 34, "tasks": ["2.4"] },
    { "id": 35, "tasks": ["2.5"] },
    { "id": 36, "tasks": ["2.6"] },
    { "id": 37, "tasks": ["2.7"] },
    { "id": 38, "tasks": ["2.8"] },
    { "id": 39, "tasks": ["2.9"] },
    { "id": 40, "tasks": ["2.10"] },
    { "id": 41, "tasks": ["2.11"] },
    { "id": 42, "tasks": ["2.12"] },
    { "id": 43, "tasks": ["2.13"] },
    { "id": 44, "tasks": ["2.14"] },
    { "id": 45, "tasks": ["2.15"] },
    { "id": 46, "tasks": ["2.16"] },
    { "id": 47, "tasks": ["2.17"] },
    { "id": 48, "tasks": ["2.18"] },
    { "id": 49, "tasks": ["2.19"] },
    { "id": 50, "tasks": ["2.20"] },
    { "id": 51, "tasks": ["2.21"] },
    { "id": 52, "tasks": ["2.22"] },
    { "id": 53, "tasks": ["2.23"] },
    { "id": 54, "tasks": ["2.24"] },
    { "id": 55, "tasks": ["3.1"] },
    { "id": 56, "tasks": ["3.2"] },
    { "id": 57, "tasks": ["3.3"] },
    { "id": 58, "tasks": ["4.1"] },
    { "id": 59, "tasks": ["4.2"] },
    { "id": 60, "tasks": ["4.4"] },
    { "id": 61, "tasks": ["4.5"] },
    { "id": 62, "tasks": ["4.3"] },
    { "id": 63, "tasks": ["5.1"] },
    { "id": 64, "tasks": ["5.2"] },
    { "id": 65, "tasks": ["6.1"] },
    { "id": 66, "tasks": ["6.2"] },
    { "id": 67, "tasks": ["7.1"] },
    { "id": 68, "tasks": ["7.2"] },
    { "id": 69, "tasks": ["7.3"] },
    { "id": 70, "tasks": ["8.1"] },
    { "id": 71, "tasks": ["8.2"] },
    { "id": 72, "tasks": ["8.3"] },
    { "id": 73, "tasks": ["9.1"] },
    { "id": 74, "tasks": ["9.2"] },
    { "id": 75, "tasks": ["10.1"] },
    { "id": 76, "tasks": ["10.2"] },
    { "id": 77, "tasks": ["10.3"] }
  ]
}
```
