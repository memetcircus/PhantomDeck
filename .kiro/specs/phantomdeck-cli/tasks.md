# Implementation Plan: phantomdeck-cli

**Execution rule: After each task: run its tests; if they pass, make one commit with a conventional message (feat:, fix:, test:, docs:, chore:, refactor:) and push to origin main. Never force-push. Never commit a failing state.**

## Overview

This plan implements the approved `requirements.md` (commit 5f1441e, tangent session update d51b267) and `design.md` (commit c5f4eaa, tangent session update c67ca47) of `phantomdeck-cli`. Requirement numbers in `_Requirements:_` lines are this spec's numbers. Core requirement numbers are written `core R<n>`. Design ids X1 to X9 (core extension points) and C1 to C10 (check tasks) refer to `design.md`.

Order: owner checks that the code depends on, then the two early core fixes (Renderer from the frozen registry, `resolveTool`), then the generic core extension points of Requirement 31, then the `packages/cli-drawer` package from pure model to I/O, terminal adapters, send guard, keys, cards, approval pulse and plugin wiring. The plan ends with documentation, a full verification, a security review and an owner end-to-end test on the physical Stream Deck MK.2.

## Notes

- A task is a leaf item with a checkbox. Parent items group leaf tasks and are not run on their own. Tasks run strictly one at a time, so each task is one commit.
- "Tests" lists what must pass before the commit. Unless a task says otherwise, run the task's focused test files, `npm run test:fast` and `npm run typecheck`. The full `npm test` runs only at the checkpoints (tasks 5, 15 and 17).
- No test sends a real keystroke, runs real AppleScript or starts a real `kiro-cli` (Requirement 29.1). Every port (`CliFs`, `ExecPort`, `TerminalPort`, `KeystrokePort`, `FolderPort`, notify, timer, clock) is injected. The only real child process in the suite is `/bin/sh` (and `/bin/zsh -f` when present) for Property 18.
- Tasks marked **(property test)** implement one correctness property of `design.md` as one fast-check test with at least 100 runs, tagged `// Feature: phantomdeck-cli, Property <n>: <property title>`. All 28 properties have a task. They are not optional: Requirement 29.2 requires them.
- Tasks marked **(manual)** need the owner at the Mac, in a terminal or at the Deck. The runner stops at them, asks the owner for the result, records it with the date (from `date`), the Kiro IDE, kiro-cli and terminal versions in the named document, and commits only after the owner confirms. Check results C1 to C9 go in `docs/spikes/phase2-cli-checks.md`. The end-to-end result and C10 go in `docs/spikes/cli-acceptance.md`.
- If a check task changes a requirement or a design decision, stop and ask the owner before continuing. Do not edit `requirements.md` or `design.md` without the owner's request.
- Every Core_Change (X1 to X9 and the core R24.4 note) adds one line to `docs/spec-deviations.md` in the task that implements it (date from `date`, what changed, why). Each one must keep current core behavior when no contributor uses it (Requirement 31.9), and `scanCliReferences` must stay clean for `packages/core/src` after each one (Requirement 31.8).
- Add a line to `docs/kiro-usage-journal.md` only when a hook, a property test, a steering file or a Kiro CLI run produced a concrete effect. When a property test finds a bug, the owner records it there with the date (Requirement 29.5). Never journal anything that did not happen.
- Before writing code against a library API (vitest, fast-check, Stream Deck SDK), look up the current docs with Context7 (power-usage steering).
- Never stage `rules.txt`, `screenshots/`, `.agents/`, `dist/`, the core `tasks.md` or any `tasks.meta.json` unless the task is about them.

## Tasks

- [ ] 1. Owner checks the code depends on
  - [x] 1.1 Create the check document
    - Create `docs/spikes/phase2-cli-checks.md` with one section per check C1 to C10 from `design.md` ("Manual and check tasks"), each with status `pending`, the open question it answers, and the fields date, Kiro IDE version, kiro-cli version, terminal version, steps and result.
    - Tests: markdownlint on the new file reports no error; the file lists C1 to C10.
    - _Requirements: 29.1_
  - [x] 1.2 (manual) C1 part 1: live CLI turn on disk
    - Owner runs the "Owner test" of `docs/spikes/phase2-cli-ide-signals.md`: one prompt with a held tool approval, then one prompt cancelled with Ctrl+C. Record whether `turn_start` appears while the turn runs, whether `pending_interaction` (`tool_approval`) appears before the answer and `interaction_resolved` after, whether `turn_end` follows the Ctrl+C, and whether `session.json` `status` shows `in_progress`. The deck part of C1 runs in task 17.4.
    - Needed before task 8.1 (LogTracker) and 8.3 (card state). If the turn rule of Requirement 7 does not hold, stop and ask the owner.
    - Tests: owner confirms; result recorded in `docs/spikes/phase2-cli-checks.md` (C1).
    - _Requirements: 6.1, 6.3, 7.1, 7.2, 7.3, 7.7_
  - [x] 1.3 (manual) C2: tangent session directory
    - Owner runs `/tangent` in a CLI session, sends one prompt with one tool approval inside the tangent, then leaves it. Record which `messages.jsonl` (the lease Session_Dir or the new `parentSessionId` directory) receives the turn and approval records.
    - Result (C2, commit d09b487, kiro-cli 3.3.0, iTerm2 3.7.7): the tangent's turn and approval records go only to the child `messages.jsonl`; the child has its own lease with the parent's pid and `parentSessionId`; leaving the tangent writes nothing. Owner decision 2026-11-15: a Tangent_Child gets no card and adds its state to the parent card, the Approval_Pulse and the Tangent key (Open Question 20 resolved; requirements d51b267, design c67ca47).
    - Tests: owner confirms; result recorded (C2).
    - _Requirements: 7.9, 7.10, 7.11_
  - [ ] 1.4 (manual) C3: resume id form
    - Owner runs `kiro-cli chat --resume-id sess_<uuid>` and `kiro-cli chat --resume-id <uuid>` for one closed v3 CLI session on the installed kiro-cli, from the session folder. Record which form resumes the session.
    - Sets the default `resumeIdForm` used by tasks 8.9 and 10.3. If neither form works, stop and ask the owner.
    - Tests: owner confirms; result recorded (C3) with the chosen default.
    - _Requirements: 13.1_
  - [ ] 1.5 (manual) C4: past-session marker
    - Owner starts one fresh CLI session (with one prompt) and checks that its `session.json` has `_meta.kiro.executionTarget` as an object, and that a fresh IDE session has none. If no Kiro or kiro-cli update happened since the spike, record the check on the current versions and mark C4 for a recheck after the next update.
    - Needed before task 7.8 (PastScanner).
    - Tests: owner confirms; result recorded (C4).
    - _Requirements: 5.2, 5.5_
  - [ ] 1.6 (manual) C6: two kiro-cli processes on one tty
    - Owner tries to reproduce two `kiro-cli` processes on one tty (for example a `kiro-cli` started from inside another session's shell tool) and confirms that refusing focus and send for an Ambiguous_TTY is acceptable.
    - Needed before task 7.3 (tty resolution).
    - Tests: owner confirms; result recorded (C6).
    - _Requirements: 4.4, 12.2, 16.6_
  - [ ] 1.7 (manual) C7: hidden models
    - Owner hides one model through `/model edit` and runs `kiro-cli chat --list-models -f json`. Record whether the hidden model is listed.
    - Needed before task 11.11 (catalogue). If hidden models are listed, ask the owner whether the Model_Drawer needs a filter.
    - Tests: owner confirms; result recorded (C7).
    - _Requirements: 20.1, 20.2_

- [ ] 2. Early core fixes
  - [ ] 2.1 Build the Renderer from the frozen registry layout (X9)
    - `packages/streamdeck-plugin/src/plugin.ts`: build the Renderer (and every other layout consumer) from `drawers.freeze()` instead of the static `LAYOUT`, so a contributed page is drawn as well as routed.
    - Add one line to `docs/spec-deviations.md`.
    - Tests: a plugin-level test with a test contribution shows that the contributed page is both routed and drawn; without a contribution the frozen layout equals `LAYOUT` and every existing renderer and router test passes unchanged.
    - _Requirements: 1.1, 31.9_
  - [ ] 2.2 Add `resolveTool` to the executable resolver (X8)
    - `packages/streamdeck-plugin/src/executable-resolver.ts`: `resolveTool(name, { extraDirs })` for any name matching `^[A-Za-z0-9._-]{1,64}$`, searching `PATH`, then the extra directories, then the Homebrew defaults, without a shell or `which`. `resolve(MediaExecutableName)` keeps its behavior.
    - Add one line to `docs/spec-deviations.md`.
    - Tests: invalid names are refused; `extraDirs` are searched after `PATH`; duplicates are removed; a non-executable file is skipped; existing Phone Rec resolver tests pass unchanged.
    - _Requirements: 27.9, 31.9_
  - [ ] 2.3 Record the core R24.4 deviation
    - Add one line to `docs/spec-deviations.md`: `phantomdeck-cli` registers no `cli` Stop handler (Requirement 2.5); the core `StopHandlers` map is unchanged. No code change.
    - Tests: none (docs); markdownlint on `docs/spec-deviations.md` reports no new error.
    - _Requirements: 2.4, 2.5_

- [ ] 3. Router extension points
  - [ ] 3.1 Freeze the pre-change router as a test oracle
    - Copy the current `route` and `resolveView` into `packages/core/test/fixtures/legacy-router.ts` (test-only, never imported by `src`). Add an example test that the oracle and the live code agree on a few event sequences.
    - Tests: the new test passes; `scanCliReferences` stays clean.
    - _Requirements: 31.9_
  - [ ] 3.2 `custom` key kind and the `KEY` effect (X1)
    - `layout/types.ts`: `KeyKind` gains `custom`. `router/types.ts`: `Effect` gains `{ type: 'KEY', drawer, sub, keyId }` (with `sub` null until task 3.4). `route` returns it for an available `custom` key and changes no state. `validateLayout`: a `custom` key is allowed only in a contributed page.
    - Add one line to `docs/spec-deviations.md`.
    - Tests: a `custom` key in the core Layout fails validation; a press on a contributed `custom` key returns exactly one `KEY` effect; existing router tests pass unchanged.
    - _Requirements: 31.2, 31.8, 31.9_
  - [ ] 3.3 `CLOSE_DRAWER` event (X4)
    - Add `CLOSE_DRAWER { drawer }`: when `drawer` matches, clear the drawer and keep `mode` (home when idle, Working_Screen when working). Otherwise no change.
    - Add one line to `docs/spec-deviations.md` (core R5.10 exception).
    - Tests: close while idle shows home; close while working shows the Working_Screen; a close for another drawer changes nothing.
    - _Requirements: 31.4, 12.4, 13.5, 25.1_
  - [ ] 3.4 Sub-pages (X6)
    - `Layout.subPages` (empty in `LAYOUT`), `RouterState.sub`, events `SUB_OPEN` and `SUB_CLOSE`, sub-page id pattern `^[a-z][a-z0-9-]{0,31}$`. BACK in a sub-page clears only `sub`. Every rule that clears or changes `drawer` also clears `sub`, including `WORK_START`. `resolveView` draws `layout.subPages[drawer][sub]` when `sub` is set. `DrawerRegistry` validates sub-pages (15 entries, BACK at index 0, ids unique across the whole layout).
    - Add one line to `docs/spec-deviations.md` (core R5.11: depth two inside a contributed drawer).
    - Tests: example tests for open, BACK, close, work start in a sub-page and an unknown sub-page id; registry rejects a bad sub-page; existing router and view tests pass unchanged.
    - _Requirements: 31.6, 31.7, 19.1, 19.10, 25.2_
  - [ ] 3.5 Drawer alerts on the Working_Screen (X5)
    - `RouterState.alerts` (sorted, unique), event `ALERT { drawer, on }`. On the Working_Screen with no drawer, `resolveView` keeps an available opener whose `opens` is in `alerts` as a key cell, and `route` accepts a press on it. `WORK_END` keeps `alerts`. An open drawer stays open when its alert ends.
    - Add one line to `docs/spec-deviations.md` (core R1.6 and `product.md` "Screens": a conditional third live key).
    - Tests: alert on shows the opener at its home position on the Working_Screen; alert off returns it to a scene cell; a press opens the drawer and BACK returns to the Working_Screen; idle views are unchanged.
    - _Requirements: 31.5, 23.5, 23.6, 23.7, 23.8_
  - [ ] 3.6 (property test) Router safety with sub-pages and close requests
    - **Property 21: Router safety with sub-pages and close requests**
    - **Validates: Requirements 19.10, 25.1, 25.2, 31.2, 31.4, 31.6, 31.7**
    - Tests: the property passes with at least 100 runs over random event sequences on a layout with one contributed drawer and one sub-page.
  - [ ] 3.7 (property test) Working-screen alert key
    - **Property 22: Working-screen alert key**
    - **Validates: Requirements 23.3, 23.5, 23.6, 23.7, 31.5**
    - Tests: the property passes with at least 100 runs.
  - [ ] 3.8 (property test) Unused extension points keep core behavior
    - **Property 23: Unused extension points keep core behavior**
    - **Validates: Requirements 31.9**
    - Uses the oracle of task 3.1.
    - Tests: the property passes with at least 100 runs over the pre-existing events on the real `LAYOUT`.

- [ ] 4. Contribution host and key animation
  - [ ] 4.1 `KeyAnimator`
    - `packages/core/src/contrib/key-animator.ts`: one interval per distinct `intervalMs`, one tick counter per key, writes a frame only when it differs from the last frame written to that key, skips a tick while the previous writes of that interval are pending, `stopAll()` clears every interval at once. Injected timer.
    - Tests: dedupe of identical frames; skip-when-pending; `stop(keyId)` and `stopAll()`; no write after `stopAll()`.
    - _Requirements: 31.1, 10.8_
  - [ ] 4.2 `DrawerContribution`, `contributeDrawer` and `ContributionHost.press` (X1, X4, X6)
    - `DrawerRegistry.contributeDrawer(c)` with `page`, `subPages`, `onPress`, `imageFor` and the optional show and hide hooks; `contribution(id)`. `packages/core/src/contrib/host.ts`: `ContributionHost.press(effect)` builds a `DrawerNav` (`close`, `openSub`, `closeSub`) bound to the open token of the current view, so a `nav` call from an older view is ignored. A throwing `onPress` maps to `alert` with one warning.
    - Add one line to `docs/spec-deviations.md`.
    - Tests: `press` reaches the handler with the key id; `nav.close` dispatches `CLOSE_DRAWER`; `nav.openSub` and `closeSub` dispatch `SUB_OPEN` and `SUB_CLOSE`; a stale `nav` call is ignored; a throwing handler gives `alert`; `contribute(id, page)` still works.
    - _Requirements: 31.2, 31.4, 31.6, 1.1_
  - [ ] 4.3 Route `KEY` effects from `SlotAction` to the host (X1)
    - `packages/streamdeck-plugin/src/slot-action.ts`: hand a `KEY` effect to `ContributionHost.press` and show its `FlowResult` feedback as for core flows.
    - Tests: plugin test with a fake host: a `KEY` effect calls `press` once; a `RUN` effect behaves as before.
    - _Requirements: 31.2_
  - [ ] 4.4 `KeySurface` and the Renderer order on a view change (X2, X7)
    - Renderer order: `keyAnimator.stopAll()`, `onHide` for the views that end, scene stop and epoch bump, draw key cells (a `custom` key through `imageFor`, then art, then placeholder; a throwing `imageFor` falls back to the placeholder), start the scene if needed, then `onShow(view, surface)` for the new view. `KeySurface.setImage` checks the epoch right before each `DeckPort.setImage` and drops writes for keys not on the shown page. A key that appears later draws `imageFor(keyId)`.
    - Add one line to `docs/spec-deviations.md`.
    - Tests: order of calls on drawer open, sub-page open, BACK, `KEYS_LOST` and `WORK_START`; no write after the view ended; with no contribution the call order equals today's order and existing renderer tests pass unchanged.
    - _Requirements: 31.1, 10.8, 25.4, 31.9_
  - [ ] 4.5 `OpenerSurface` (X3)
    - `onOpenerShow(surface)` and `onOpenerHide()` around every view in which the opener of a contributed drawer is a visible key cell (home page, and the Working_Screen while its alert is set). `OpenerSurface.stop()` redraws the opener's normal image. A press on the opener still opens the drawer.
    - Add one line to `docs/spec-deviations.md`.
    - Tests: opener hooks fire on home and on the alerting Working_Screen and not in other views; animation stops before the next view draws; the opener press opens the drawer while an animation runs.
    - _Requirements: 31.3, 23.1, 23.3_
  - [ ] 4.6 `ContributionHost.setAlert` and public exports (X5)
    - `setAlert(drawer, on)` dispatches `ALERT` to the store at most once per change. Export the new types and classes from `packages/core/src/index.ts`. Wire `ContributionHost` in `plugin.ts` with no contributor yet.
    - Tests: repeated `setAlert(true)` dispatches once; the export list test includes the new names; `scanCliReferences` stays clean; existing plugin tests pass.
    - _Requirements: 31.5, 31.8_
  - [ ] 4.7 (property test) Contributed animations never outlive their view
    - **Property 24: Contributed animations never outlive their view**
    - **Validates: Requirements 10.8, 22.11, 25.4, 31.1, 31.3**
    - Tests: the property passes with at least 100 runs, with a recording deck whose writes resolve in random order.

- [ ] 5. Checkpoint: core extension points
  - Ensure all tests pass (full `npm test`, `npm run typecheck`, `check-layout`, plugin build), ask the user if questions arise.

- [ ] 6. `cli-drawer` package skeleton and quoting
  - [ ] 6.1 Create `packages/cli-drawer`
    - `package.json` (`@phantomdeck/cli-drawer`, type module, main `src/index.ts`, dependency `@phantomdeck/core`), `tsconfig.json`, `src/index.ts` with a stub `installCliDrawer` and the `CliDrawerDeps` type. Root: add the workspace and its `tsconfig` to `typecheck`; add the dependency to the plugin. The package imports only `@phantomdeck/core` and Node built-ins.
    - Tests: a smoke test in `packages/cli-drawer/test/`; a source scan that `packages/cli-drawer/src` imports no `@elgato/streamdeck` and no core internals; `scanSources` hygiene covers the new package; `npm run typecheck` and the plugin build pass.
    - _Requirements: 1.2, 28.1_
  - [ ] 6.2 Ids and quoting helpers
    - `model/ids.ts` (`isSessionId` from core `isValidSessionId`, `isModelId` with `^[A-Za-z0-9._:-]{1,64}$`), `model/quoting.ts` (`shellQuote`, `appleScriptLiteral`). In the test folder: a pure reference AppleScript string-literal decoder and a pure POSIX single-quote word splitter.
    - Tests: examples with quotes, backslashes, newlines, `$`, backticks, empty strings and non-ASCII text; invalid ids are refused.
    - _Requirements: 27.3, 27.5, 27.7, 17.4_
  - [ ] 6.3 (property test) AppleScript literal round trip
    - **Property 17: AppleScript literal round trip**
    - **Validates: Requirements 27.3, 27.4**
    - Tests: the property passes with at least 100 runs against the reference decoder.
  - [ ] 6.4 (property test) POSIX shell quoting round trip
    - **Property 18: POSIX shell quoting round trip**
    - **Validates: Requirements 27.5, 27.6**
    - Uses the reference splitter and the real `/bin/sh` (and `/bin/zsh -f` when present) through `execFile` with an argument array.
    - Tests: the property passes with at least 100 runs.

- [ ] 7. Session discovery
  - [ ] 7.1 Lease parsing and `LeaseReader`
    - `model/lease.ts` `parseLease(name, text)` keeps only `clientName`, `pid` and `parentPid` and returns `LiveLease` only for `kiro-cli` with a positive safe integer `pid`. `io/lease-reader.ts`: `readdir` of `~/.kiro/session-leases/`, `.lease` names whose stem passes `isSessionId`, regular files only, 4096-byte cap, one read per `(name, mtimeMs, size)`, liveness by `process.kill(pid, 0)` (`ESRCH` dead, `EPERM` alive), one scan at a time. Injected `CliFs` and liveness.
    - Tests: garbage, oversize, missing `pid`, IDE leases, dead pid, symlink entries; `token`, `instanceId` and `hostId` never appear in the output; unchanged files are not re-read.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 7.6, 26.5, 27.8, 28.2_
  - [ ] 7.2 (property test) Lease reading keeps exactly the live CLI leases
    - **Property 1: Lease reading keeps exactly the live CLI leases**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 7.6**
    - Tests: the property passes with at least 100 runs.
  - [ ] 7.3 Process tree and tty resolution (pure)
    - `model/process-tree.ts`: `parsePs` (command name may contain spaces), `owningProcess` (topmost strict ancestor whose base name is `kiro-cli`, visited set, depth limit 64), `normalizeTty` (`^(?:/dev/)?(tty[A-Za-z0-9]{1,12})$`, `??` gives null), `resolveTtys` keyed by Session_Id with the ambiguous flag.
    - `resolveTtys` receives only Live_CLI_Sessions, never a Tangent_Child or an ignored Tangent_Dir: a Tangent_Child shares its parent's Lease `pid` and tty, so passing it would mark the parent Ambiguous_TTY. A Tangent_Child gets no Session_TTY and no `ps` read (R7.19). The caller (task 8.10) filters with `linkGroups` (task 7.11).
    - Tests: examples from the spike (lease pid is a child of `kiro-cli`), no `kiro-cli` ancestor, null tty, cycles, missing parents, two sessions on one tty; the input type and doc comment state Live_CLI_Sessions only.
    - _Requirements: 3.6, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 7.19_
  - [ ] 7.4 (property test) Owning process and ambiguous ttys
    - **Property 2: Owning process and ambiguous ttys**
    - **Validates: Requirements 3.6, 4.1, 4.2, 4.3, 4.4, 4.6**
    - Generated inputs are Live_CLI_Sessions only (R7.19). That adding Tangent_Childs leaves the ttys and Ambiguous_TTY flags unchanged is checked by Property 27 (task 7.12).
    - Tests: the property passes with at least 100 runs over random process forests with cycles.
  - [ ] 7.5 (property test) tty normalization
    - **Property 3: tty normalization**
    - **Validates: Requirements 4.5**
    - Tests: the property passes with at least 100 runs.
  - [ ] 7.6 `exec` wrapper and `ProcessResolver`
    - `io/exec.ts`: `execFile` with an argument array, timeout, `maxBuffer`, stdin ignored, no shell. `io/process-resolver.ts`: single-flight `/bin/ps -axo pid=,ppid=,tty=,comm=` (3000 ms, 4 MiB), cache per `(sessionId, pid)`, a `ps` read only for new pairs, unresolved pairs retried at most every 10 s, previous cache kept on failure with one warning per 10 minutes.
    - Tests: fake `ExecPort`: fixed argv and no shell; one read for many new pids; no read when nothing is new; retry interval; failure keeps the cache.
    - _Requirements: 4.1, 26.4, 26.5, 27.2_
  - [ ] 7.7 `SessionLocator` and `session.json` reader
    - `io/session-locator.ts`: find `<ws>/<sessionId>` among the directories of `~/.kiro/sessions` (not `cli`, not dot names) without computing the hash; cache found paths; retry misses on the next poll. `io/session-json.ts`: one read per `(path, mtimeMs, size)`, 64 KiB cap, extract only `title`, `lastModifiedAt`, `workspacePaths[0]`, `modelId`, `parentSessionId` (a string that passes `isValidSessionId`, else null) and the `_meta.kiro.executionTarget` marker. A missing or unreadable `session.json` gives `parentSessionId` null.
    - The reader serves the watcher's read of `session.json` for the Session_Dir of every CLI_Lease with a running pid on every poll, also while the drawer is closed (R7.16, R26.1 as extended by R7.16); the cache keeps this to one `stat` per lease per poll while the file is unchanged.
    - Tests: fake fs trees with several workspaces; oversize and malformed files; a child directory with a valid `parentSessionId` and no marker yields facts that link to its parent through `linkGroups` (task 7.11); a non-string or invalid `parentSessionId` gives null; a missing file gives null; unchanged files are not re-read.
    - _Requirements: 5.1, 5.6, 7.9, 7.11, 7.16, 26.1, 27.8_
  - [ ] 7.8 Past-session classification and `PastScanner`
    - Depends on C4 (task 1.5). `model/past.ts` `classifySessionJson(text, maxBytes)`; `io/past-scanner.ts`: async glob of `sess_*` directories without the hash, `isSessionId` names, per-path cache, optional folder filter parameter (`pastSessionsFolder`), live Session_Ids excluded.
    - Tests: CLI marker versus IDE session; `status`, `source` and `.lock` files do not change the result; bad `lastModifiedAt`; filter on and off; a live id is not listed as past.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 7.11_
  - [ ] 7.9 (property test) Past-session classification
    - **Property 4: Past-session classification**
    - **Validates: Requirements 5.2, 5.3, 5.4, 5.5, 5.7, 7.11**
    - Tests: the property passes with at least 100 runs.
  - [ ] 7.10 (property test) Session id validation and path containment
    - **Property 20: Session id validation and path containment**
    - **Validates: Requirements 3.4, 27.7, 27.8**
    - Tests: the property passes with at least 100 runs over fake trees with symlinks and `..` names, for `LeaseReader`, `SessionLocator` and `PastScanner`.
  - [ ] 7.11 Tangent linking
    - `model/groups.ts`: `LeaseFacts`, `isTangentDir(f)` (`parentSessionId !== null && !hasMarker`) and `linkGroups(leases)` returning `{ groups, ignored }` (parent Session_Id to sorted child Session_Ids). Every lease that is not a Tangent_Dir is a Live_CLI_Session with its own group. A Tangent_Dir joins P only if its `parentSessionId` equals P's Session_Id and its Lease `pid` equals P's; otherwise it is ignored (orphaned, mismatched pid, or a parent that is itself a Tangent_Dir). One debug line per ignored Session_Id, not repeated while unchanged.
    - Only Live_CLI_Sessions become cards, enter the live list of `chooseSendTarget` and `guardDecision`, and receive card presses; a Tangent_Child is read only (R7.20).
    - Tests: examples shaped like check C2 (parent and child leases with one pid); orphaned child; mismatched pid; nested tangent; marker present means not a tangent; result independent of input order.
    - _Requirements: 7.9, 7.11, 7.17, 7.19, 7.20_
  - [ ] 7.12 (property test) Tangent_Child linking
    - **Property 27: Tangent_Child linking**
    - **Validates: Requirements 7.9, 7.11, 7.17, 7.19, 7.20**
    - Generators: lease sets with Tangent_Dirs that have matching, orphaned, mismatched-pid and nested parents, with and without the marker; the tty part runs `resolveTtys` (task 7.3) on the Live_CLI_Sessions with and without added Tangent_Childs.
    - Tests: the property passes with at least 100 runs.

- [ ] 8. Session state and settings
  - [ ] 8.1 Log records and `LogTracker`
    - Depends on C1 and C2 (tasks 1.2 and 1.3, both done). `model/log-records.ts` `parseLine` and `applyRecord` (pending `tool_approval` adds, `interaction_resolved` deletes, turn records set `lastTurn`, `user_input` and other records ignored, no other field kept). `io/log-tracker.ts`: per absolute path `{ mtimeMs, size, offset, remainder, state }`, appended bytes only in 256 KiB chunks with a yield, 1 MiB line cap with resync, reset on shrink or same size with a new mtime, missing file gives the empty state, entries removed when a session stops being live.
    - The tracker also tracks the `messages.jsonl` of each Tangent_Child, each with its own entry keyed by its absolute path, so a parent and its children never share an offset or a state (R7.9, R7.16). It reads no file of an ignored Tangent_Dir (R7.17). An entry is removed when a Tangent_Child leaves its group (lease ended or pid no longer matching).
    - Tests: examples for each record type; partial last line; truncate and rewrite; the regression test that reads file A, then B, then A and gets each file's own count; a parent file and a child file tracked side by side keep separate states; a child leaving its group deletes its entry.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 7.5, 7.8, 7.9, 7.16, 7.17, 29.3_
  - [ ] 8.2 (property test) Incremental log tracking equals the whole-file reference
    - **Property 5: Incremental log tracking equals the whole-file reference**
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 7.8, 7.10, 7.16, 29.3**
    - Tests: the property passes with at least 100 runs, with byte splits inside lines and inside multi-byte characters and interleaved files.
  - [ ] 8.3 Card state
    - `model/card-state.ts` `cardState({ live, lastTurn, openApprovals })`. `session.json` `status` is not an input. No timeout.
    - `groupCardState(members)` (`members[0]` is the parent): each member's own log state goes through `cardState` with `live: true`; the group is `waiting` if any member is `waiting`, else `working` if any member is `working`, else `idle`. An open approval in one file never combines with an open turn in another. With no children it equals `cardState` of the parent. The Waiting_Session set uses the group state (R23.10).
    - Tests: the four states from the rule examples; a live session with no turn records is `idle`; a child approval with a child Open_Turn makes the group `waiting`; a child Open_Turn alone makes it `working`; a parent approval with only a child Open_Turn is not `waiting`; no children equals `cardState`.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 7.10, 7.13, 7.14, 7.15, 7.18, 23.10_
  - [ ] 8.4 (property test) Card state rule
    - **Property 6: Card state rule**
    - **Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 7.12**
    - Tests: the property passes with at least 100 runs.
  - [ ] 8.5 Ordering and slots
    - `model/order.ts` `orderCards` (group rank, newest first, Session_Id tie break, duplicates removed) and `fillSlots` (length 9, null padding).
    - Tests: examples with equal times, duplicates and more than nine cards.
    - _Requirements: 8.2, 8.3, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6_
  - [ ] 8.6 (property test) Session ordering and slots
    - **Property 7: Session ordering and slots**
    - **Validates: Requirements 8.2, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6**
    - Tests: the property passes with at least 100 runs.
  - [ ] 8.7 Time badge
    - `model/badge.ts` `timeBadge(ageMs)`.
    - Tests: `now` below one minute, negative and `NaN`; boundaries at 60 minutes, 24 hours and 7 days; the owner examples `2h` and `1w`.
    - _Requirements: 11.1, 11.2, 11.3_
  - [ ] 8.8 (property test) Time badge
    - **Property 8: Time badge**
    - **Validates: Requirements 11.1, 11.2, 11.3, 11.4**
    - Tests: the property passes with at least 100 runs.
  - [ ] 8.9 Settings and terminal choice
    - `io/settings.ts`: load `~/.config/phantomdeck/cli.json` (`preferredTerminal`, `resumeIdForm` with the default set by C3, `pastSessionsFolder`, `lastFolder`); invalid fields fall back with one warning naming the field and never its value; atomic save (temp file in the same directory, mode 0600, rename) only when `lastFolder` changes. `model/terminal-choice.ts` `chooseTerminal(setting, itermInstalled)`.
    - Tests: missing file gives defaults; each invalid field falls back alone; the warning has no value; save writes mode 0600 through a temp file; `chooseTerminal` covers `iterm2`, `terminal`, missing iTerm2 and an unknown value.
    - _Requirements: 14.1, 14.2, 14.3, 5.7, 13.1, 28.3_
  - [ ] 8.10 `CliWatcher`
    - `drawer/watcher.ts`: 2000 ms single-flight poll with the injected timer. Closed drawer: lease scan, liveness, the cached `session.json` facts of each CLI_Lease Session_Dir with a running pid (tangent facts only; no title or folder used), split into Live_CLI_Sessions and Tangent_Childs with `linkGroups`, `ps` for new Live_CLI_Session pids only (`resolveTtys` gets parents only), `LogTracker` for every Session_Group member. Open drawer: also live `session.json`, Activity_Time stats and ordering every poll, past scan and tab list every 10 s. `LiveSession.state` and the `waiting` flag come from `groupCardState`. Publishes a `CliSnapshot` (each `LiveSession` carries its `children` log states) and a `waiting` flag change event. Dispatches no work event to the store.
    - Tests: fake timer and ports, with a fake disk shaped like check C2: closed-drawer reads are only leases, `ps`, CLI_Lease `session.json` and the `messages.jsonl` of group members; the child gets no card and the parent card shows the child's `working` and `waiting`; the parent keeps its tty and is not Ambiguous_TTY; an ignored Tangent_Dir gets no `messages.jsonl` read; past scan and tab list only while open; a skipped tick while a poll runs; a session ending emits `ended`; no store work events.
    - _Requirements: 2.1, 6.9, 7.9, 7.11, 7.13, 7.14, 7.16, 7.17, 7.19, 9.7, 23.10, 24.1, 24.3, 26.1, 26.2, 26.5_
  - [ ] 8.11 (property test) Session_Group card state
    - **Property 26: Session_Group card state**
    - **Validates: Requirements 7.13, 7.14, 7.15, 7.18, 23.10**
    - Tests: the property passes with at least 100 runs over groups of a parent and zero or more Tangent_Childs with random record sequences per member.

- [ ] 9. Terminal adapters
  - [ ] 9.1 Static JXA scripts and osascript error mapping
    - `mac/scripts.ts`: the constants `LIST_TTYS`, `FOCUS_TTY`, `FRONT_TAB`, `SEND_FIXED`, `OPEN_WINDOW` and `CHOOSE_FOLDER` for iTerm2 and Terminal.app, each reading only `argv` and printing JSON. `mac/errors.ts` maps failures through core `classifyOsaError` (Accessibility, Automation with the addressed app, cancel -128).
    - Tests: source scans: no `${` in `mac/scripts.ts`; `keystroke(` and `keyCode(` appear only in `SEND_FIXED`; no other file builds script text; error mapping examples for Accessibility, Automation and cancel.
    - _Requirements: 27.2, 27.3, 17.1, 17.5_
  - [ ] 9.2 `TerminalPort` and `FolderPort`
    - `mac/terminal-port.ts` (`running` from the process table, `installed`, `listTtys`, `focusTty`, `frontTab`, `openWindow`) and `mac/folder-port.ts` (`chooseFolder`), each running `/usr/bin/osascript -l JavaScript -e <constant> <args>` with a 5000 ms timeout (none for the chooser), stdin ignored, 64 KiB output cap. No call to a Terminal_App that is not running. A 60 s pause of tab listing for an app after an Automation error.
    - Tests: fake `ExecPort`: exact argv per method; values only in argv; no call to a non-running app; JSON output parsing; the Automation pause.
    - _Requirements: 4.5, 12.1, 14.4, 15.1, 26.3, 26.4, 27.2_
  - [ ] 9.3 Development check script
    - `scripts/cli-check.ts` (development only, not bundled): runs one `TerminalPort`, `KeystrokePort` or `FolderPort` method by name with explicit arguments, for the owner checks C5 and C9. It types only a `FixedCommand` and runs `SEND_FIXED` with its built-in guard.
    - Tests: a unit test of the argument parser; the script refuses any text that is not a Fixed_Command; the plugin bundle does not include it.
    - _Requirements: 17.1, 17.2_
  - [ ] 9.4 (manual) C5: focus by tty on real windows
    - Owner runs `scripts/cli-check.ts` for `listTtys` and `focusTty` with iTerm2 (two windows, split panes) and Terminal.app (two tabs), and notes the first-run Automation and Accessibility prompts on a fresh permission state.
    - Needed before task 12.3 (live card press). If focus fails in one app, stop and ask the owner.
    - Tests: owner confirms; result recorded (C5).
    - _Requirements: 4.5, 12.1, 17.5_

- [ ] 10. Send guard and fixed commands
  - [ ] 10.1 Send target and guard decision
    - `model/guard.ts` `chooseSendTarget(front, live)` and `guardDecision(...)` with the failures `not-terminal`, `wrong-app`, `wrong-tab`, `lease-gone`, `ambiguous` and `no-tty`.
    - Tests: examples for each failure; front session chosen; newest live session with a tty chosen when the front tab is elsewhere; `none` with no live session.
    - _Requirements: 16.1, 16.2, 16.3, 16.5, 16.6, 16.7_
  - [ ] 10.2 (property test) Send target and Send_Guard decision
    - **Property 9: Send target and Send_Guard decision**
    - **Validates: Requirements 16.1, 16.2, 16.3, 16.5, 16.6, 16.7**
    - Tests: the property passes with at least 100 runs.
  - [ ] 10.3 Fixed commands and new-window commands
    - Depends on C3 (task 1.4). `model/commands.ts`: `FixedCommand`, `toModelId` (pattern and catalogue membership), `buildKeystrokes`, `buildNewSessionCommand`, `buildResumeCommand`, `toResumeId` (`session-id` and `uuid` forms). Folders must be absolute, at most 1024 characters, without control characters.
    - Tests: each command's text and single Enter; `enter` has empty text; refused folders and ids; both resume forms.
    - _Requirements: 13.1, 13.2, 15.2, 15.4, 17.1, 17.3, 17.4, 27.5, 27.7_
  - [ ] 10.4 (property test) Model_Id acceptance
    - **Property 12: Model_Id acceptance**
    - **Validates: Requirements 17.4**
    - Tests: the property passes with at least 100 runs.
  - [ ] 10.5 (property test) New-window commands are built from fixed parts
    - **Property 19: New-window commands are built from fixed parts**
    - **Validates: Requirements 13.2, 15.2, 15.4, 27.7**
    - Tests: the property passes with at least 100 runs using the reference POSIX splitter.
  - [ ] 10.6 `KeystrokePort`
    - `mac/keystroke-port.ts` `sendFixed(cmd, expect)`: the only typing method. Runs `SEND_FIXED` with the expected bundle id and tty, which re-checks frontmost app and front tab tty and types nothing on a mismatch. Returns `sent` or a `GuardFailure`; permission errors map through task 9.1.
    - Tests: fake `ExecPort`: argv carries only the command text from `buildKeystrokes`; `guard-failed:<reason>` maps to the failure; permission error mapping.
    - _Requirements: 16.4, 17.1, 17.2, 17.3, 17.5_
  - [ ] 10.7 (manual) C9: keyboard layout
    - Owner runs `scripts/cli-check.ts` to send `/model <a listed id such as claude-sonnet-5.5>`, `/voice` and Enter into a verified `kiro-cli` tab with the active input source, including one non-US layout. Record whether every character arrives as typed.
    - Needed before task 11.3 (command keys). If characters change, stop and ask the owner.
    - Tests: owner confirms; result recorded (C9).
    - _Requirements: 17.1, 18.1, 19.8_

- [ ] 11. Drawer and command keys
  - [ ] 11.1 Drawer pages and contribution
    - `drawer/layout.ts`: the Kiro_CLI_Drawer page and the `model` sub-page with the ids, art names (`new_session`, `voice`) and placeholder labels of the design, all keys `availableFrom: 2`. `install.ts`: `installCliDrawer` calls `registry.contributeDrawer` synchronously and returns `{ start, stop }`; slots and cards render the empty tile and ignore presses for now.
    - Tests: every position matches the requirement tables; the contribution passes core validation; no approve, deny or cancel key; the registry is frozen after install; `scanCliReferences` stays clean.
    - _Requirements: 1.1, 1.4, 1.5, 2.4, 8.1, 8.2, 8.3, 8.4, 8.5, 19.1, 25.1_
  - [ ] 11.2 Notifications and redacting log helpers
    - `drawer/notifications.ts` with the fixed texts of the design (title `Kiro CLI`, no session data). `drawer/logging.ts`: helpers that log titles, folders and Session_Ids only at debug, commands only by name, and never tokens or message text.
    - Tests: each notification text is fixed; helpers drop session data above debug.
    - _Requirements: 28.1, 28.2, 28.3, 28.4_
  - [ ] 11.3 Send pipeline and the Compact key
    - `drawer/cli-drawer.ts`: the command press sequence (`frontTab`, `chooseSendTarget`, optional `focusTty` plus 150 ms settle, fresh lease scan and liveness, fresh `frontTab`, `guardDecision`, `sendFixed`), the notifications for every failure, `showAlert` on permission errors, and the Compact key (`/compact`, no confirmation, drawer stays open). The Send_Target and the live list passed to `chooseSendTarget` and `guardDecision` hold only Live_CLI_Sessions; a Tangent_Child is never a Send_Target, its parent stands in for it (R7.20).
    - Tests: mocked port log shows the exact order; each failure sends nothing and notifies; permission errors notify with the named permission and app; Compact keeps the drawer open; with a parent and a Tangent_Child live, the send goes to the parent's tty.
    - _Requirements: 7.20, 16.2, 16.3, 16.4, 16.5, 17.5, 21.1, 21.2, 25.3_
  - [ ] 11.4 Voice state machine
    - `model/voice.ts` `voiceStep(state, event, now)` with the 120 000 ms reset.
    - Tests: examples for start, stop, guard failure in both states, timeout and session end.
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7_
  - [ ] 11.5 (property test) Voice toggle state machine
    - **Property 13: Voice toggle state machine**
    - **Validates: Requirements 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7**
    - Tests: the property passes with at least 100 runs.
  - [ ] 11.6 Voice key
    - Wire `voiceStep` into the drawer: the second press targets the recording session, watcher polls deliver ticks and `ended`, the key shows `voice` art or the `REC` placeholder. Separate from the core home Voice key; no macOS Dictation.
    - Tests: fake ports: `/voice` then one Enter; failing guard keeps the state; timeout and session end reset the image; drawer stays open.
    - _Requirements: 18.1, 18.3, 18.5, 18.6, 18.8, 25.3_
  - [ ] 11.7 Tangent state machine
    - Before starting this task, ask the owner Open Question 22 (keep the press-only flag, or let a new `turn_start` in a Tangent_Child set the flag and a new `turn_start` in the parent clear it). Current decision: press-only flag (R22.5, owner decision 2026-11-15). If the owner changes it, stop: the change needs a requirements and design update first.
    - `model/tangent.ts` `tangentStep(flags, event)`. The flag changes only on deck presses; Tangent_Child record changes change no flag (R22.5).
    - Tests: examples for flip, failing press, session end, and a Tangent_Child record change that leaves the flag unchanged.
    - _Requirements: 22.1, 22.3, 22.4, 22.5_
  - [ ] 11.8 (property test) Tangent flag state machine
    - **Property 14: Tangent flag state machine**
    - **Validates: Requirements 22.1, 22.2, 22.3, 22.4, 22.5**
    - Event sequences include Tangent_Child record changes as well as presses and session endings.
    - Tests: the property passes with at least 100 runs.
  - [ ] 11.9 Tangent key
    - Wire `tangentStep`: `/tangent` through the send pipeline; the Send_Target and display target are always a Live_CLI_Session, never a Tangent_Child (R7.20); the key state is for the display target (last Send_Target if live, else the newest live session with a tty); drawer stays open.
    - `model/tangent.ts` `tangentKeyView({ flag, children })` returns `{ on, activity }`: `on` is the flag; `activity` is `blink` when any Tangent_Child of the display target has an Open_Turn and an Open_Approval, else `strip` when any has an Open_Turn, else `none`. Only child files count, and `on` and `activity` are independent (R22.7 to R22.10).
    - Play the key through `KeySurface.play('cli.tangent', ...)` while the Kiro_CLI_Drawer page is shown and replace the animation on each snapshot that changes the view; the ↯ mark is an SVG path, not a text glyph. On drawer close the Renderer's `keyAnimator.stopAll()` runs before the parent Screen is restored and no Tangent key image is set afterwards (R22.11). Until task 12.1 adds the final frames, the frame function draws the placeholder label with the view state.
    - Tests: fake ports: flag flips on pass only; the press sends to the parent tab, never to a Tangent_Child; image follows the display target; a session end clears the flag; `tangentKeyView` examples for blink, strip, none and `on` with each; animation starts on show and stops on close, `KEYS_LOST` and `WORK_START` with no write after.
    - _Requirements: 7.20, 22.1, 22.2, 22.3, 22.4, 22.5, 22.7, 22.8, 22.9, 22.10, 22.11, 25.3_
  - [ ] 11.10 New Session key
    - `chooseFolder` with the default location (`lastFolder`, else `~/Projects`, else home); cancel does nothing; validate the folder, save `lastFolder`, resolve `kiro-cli` through `resolveTool` with `~/.local/bin`, build `buildNewSessionCommand`, `openWindow` in the terminal from `chooseTerminal`. Missing `kiro-cli` notifies and opens nothing. Drawer stays open.
    - Tests: fake ports: cancel gives no window and no notification; default location order; invalid folder refused; iTerm2 missing falls back to Terminal.app; the command passed to `openWindow` equals `buildNewSessionCommand`.
    - _Requirements: 13.4, 14.1, 14.2, 14.4, 15.1, 15.2, 15.3, 15.4, 15.5, 27.9_
  - [ ] 11.11 Model paging and catalogue parsing
    - Depends on C7 (task 1.7). `model/paging.ts` (`modelPages`, `pageOfModel`, `pageSlots`) and `model/catalogue.ts` (`parseCatalogue`, `formatCatalogue`).
    - Tests: empty catalogue gives one page; 12 and 13 items; invalid items skipped in order; a current id not in the list opens page 0.
    - _Requirements: 19.2, 19.3, 19.6, 19.7, 19.11, 20.2, 20.3_
  - [ ] 11.12 (property test) Model drawer paging
    - **Property 15: Model drawer paging**
    - **Validates: Requirements 19.2, 19.3, 19.4, 19.6, 19.7, 19.11**
    - Tests: the property passes with at least 100 runs.
  - [ ] 11.13 (property test) Model catalogue round trip
    - **Property 16: Model catalogue round trip**
    - **Validates: Requirements 20.2, 20.3, 20.7**
    - Tests: the property passes with at least 100 runs.
  - [ ] 11.14 Model catalogue loader
    - Run the resolved `kiro-cli` with exactly `chat --list-models -f json` (`cwd` home, 8000 ms, 1 MiB, stdin ignored); cache 10 minutes; at most one run per Model_Drawer open; failures not cached and notified once.
    - Tests: fake `ExecPort`: exact argv; cache hit within 10 minutes; one run per open; timeout, non-zero exit and bad JSON each notify and leave no cards.
    - _Requirements: 20.1, 20.4, 20.5, 27.2, 27.9_
  - [ ] 11.15 Model key and Model_Drawer
    - Model press opens the `model` sub-page; `onShow` reads the target's `modelId` fresh and starts the load; loading cards are dark tiles that ignore presses; Up and Down page and render dimmed at the ends; model card press sends `/model <id>` and returns to the Kiro_CLI_Drawer on success, stays on guard failure; BACK returns through the Router.
    - Tests: fake ports and host: opening page and highlight; loading tiles inert; paging and dimming; success returns with `closeSub`; guard failure stays.
    - _Requirements: 19.1, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 19.9, 19.10, 20.6_
  - [ ] 11.16 (property test) Tangent key display
    - **Property 28: Tangent key display**
    - **Validates: Requirements 22.2, 22.7, 22.8, 22.9, 22.10**
    - Tests: the property passes with at least 100 runs over random flags and random child log state lists for `tangentKeyView`.

- [ ] 12. Session cards and animation
  - [ ] 12.1 Card renderer
    - `drawer/card-renderer.ts`: card frames with the bone frame from `frame.png`, name from `cardName()` (title, else folder base name, else `CLI`), marquee with the core constants, two-frame orange-red blink every 5 ticks for `waiting`, static `WORKING` and the sliding strip for `working`, `idle`, the time badge for `past`; model cards with short name, rate and the current-model outline; Voice `REC` image. Tangent key frames: `Tangent` in the off state and `↯ TANGENT` in the on state, the ↯ mark drawn as an SVG path; the `blink` activity reuses the two card blink frames at 5 ticks per frame and the `strip` activity reuses the card working strip, with the label on top; `none` is static. Replace the placeholder frame function of task 11.9 with these frames. Frames cached per `(name, state, offsets)`.
    - Tests: valid 144x144 SVG; bone frame layer present; blink alternates every 5 ticks; strip moves 4 px per tick and wraps; marquee only for wide names; no message text in any image; label text is escaped; the Tangent on frame contains the ↯ path and no U+21AF glyph; Tangent `on` with blink and with strip both draw the label.
    - _Requirements: 8.5, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.9, 11.1, 19.5, 22.2, 22.7, 22.8, 22.10_
  - [ ] 12.2 Slots on the drawer surface
    - `onShow` plays one 100 ms frame function per filled slot from the watcher snapshot and draws empty slots with the empty tile; `imageFor` returns the current static frame; `onHide` stops everything before the core restores the parent Screen; refresh follows the 2000 ms poll.
    - Tests: fake surface: animations start on show and stop on hide, `KEYS_LOST` and `WORK_START`; no write after hide; empty slots ignore presses; slot order follows `fillSlots`.
    - _Requirements: 8.3, 9.7, 10.3, 10.8, 25.2, 25.4_
  - [ ] 12.3 Live card press
    - Depends on C5 (task 9.4). Fresh `running()`, `focusTty` in the app whose cached tab list holds the tty, then the other running app; ambiguous or missing tty and not-found notify; no keystroke; always `nav.close()`. A card stands for a Session_Group and the press always uses the parent Live_CLI_Session and its tty, never a Tangent_Child (R7.20).
    - Tests: fake ports: focus order; each failure notifies; `sendFixed` never called; the drawer closes in every case; a card whose group has a Tangent_Child focuses the parent's tty.
    - _Requirements: 7.20, 12.1, 12.2, 12.3, 12.4, 12.5, 14.4, 26.3_
  - [ ] 12.4 Past card press
    - Validate `workspacePaths[0]` (absolute, no control characters, existing directory), resolve `kiro-cli`, build `buildResumeCommand` with `resumeIdForm`, `openWindow` in the preferred terminal; failures notify and open nothing; always `nav.close()`.
    - Tests: fake ports: command equals `buildResumeCommand`; missing folder, relative folder and missing `kiro-cli` each notify; no keystroke; the drawer closes in every case.
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 14.1, 14.2_

- [ ] 13. Approval pulse and the working-screen key at (2,3)
  - [ ] 13.1 Pulse frames and opener hooks
    - Six pulse frames (orange `#ff6a00` overlay at 0, 0.12, 0.24, 0.32, 0.24, 0.12 over the opener art, 150 ms each). `onOpenerShow` plays the pulse while `waiting`; `onOpenerHide` stops it; a `waiting` change to false calls `surface.stop()` in the same poll.
    - Tests: six frames, cycle 900 ms; pulse plays on home and on the alerting Working_Screen; stops within one poll; the opener press still opens the drawer; the pulse plays when the only Waiting_Session is waiting through a Tangent_Child approval, and stops in the same poll once that approval resolves.
    - _Requirements: 23.1, 23.2, 23.3, 23.9, 23.10, 23.12_
  - [ ] 13.2 Watcher alert wiring
    - Connect the watcher `waiting` change to `host.setAlert('kiro-cli', on)` once per change.
    - Tests: fake timer and log appends: an Open_Approval in a live session with an Open_Turn starts the alert within two polls; resolving it ends the alert within one poll; on the Working_Screen `(2,3)` shows the key while waiting and the scene tile after; no work event reaches the store. Tangent cases with a fake disk shaped like check C2: an Open_Approval appended to a Tangent_Child `messages.jsonl` with an Open_Turn, while the drawer is closed, starts the alert within two polls; resolving it ends the alert within one poll once no member of any Session_Group still has an Open_Approval with an Open_Turn; an approval in an ignored Tangent_Dir starts no alert.
    - _Requirements: 7.17, 23.4, 23.5, 23.6, 23.7, 23.8, 23.10, 23.11, 23.12, 24.1, 24.2_

- [ ] 14. Plugin wiring and cross-cutting checks
  - [ ] 14.1 Wire `installCliDrawer` into the plugin
    - `plugin.ts`: call `installCliDrawer({ registry, host, notify, resolveTool, logger, timer, now })` before the `DeckStore` exists; call `start()` after; `stop()` on shutdown. Rollup bundles the package into `bin/plugin.js`.
    - Tests: plugin test: the contribution exists before the store and the stub is replaced; the watcher starts after the store; plugin build passes and the bundle contains no `scripts/cli-check.ts` code.
    - _Requirements: 1.1, 1.3, 2.5_
  - [ ] 14.2 (property test) Only Fixed_Commands are typed
    - **Property 10: Only Fixed_Commands are typed**
    - **Validates: Requirements 12.5, 16.4, 17.1, 17.2, 17.3, 18.7, 29.4**
    - Tests: the property passes with at least 100 runs over random press sequences with mocked ports.
  - [ ] 14.3 (property test) Process and file access allow list
    - **Property 11: Process and file access allow list**
    - **Validates: Requirements 2.2, 2.3, 7.16, 26.1, 26.3, 26.4, 27.2**
    - Closed-drawer file allow list: lease files, the `session.json` of each CLI_Lease Session_Dir with a running pid, and the `messages.jsonl` files of Live_CLI_Sessions and their Tangent_Childs. Generated states include Tangent_Childs and ignored Tangent_Dirs.
    - Tests: the property passes with at least 100 runs.
  - [ ] 14.4 (property test) Logs carry no session data above debug
    - **Property 25: Logs carry no session data above debug**
    - **Validates: Requirements 10.9, 28.2, 28.3, 28.4**
    - Tests: the property passes with at least 100 runs with a recording logger.
  - [ ] 14.5 Source scans
    - Tests in `packages/cli-drawer/test/`: no `createServer`, `listen(` or `net.` in `src` (R27.1); no `acp` or `serve` argument to `kiro-cli` (R2.3); `appleScriptLiteral` and `shellQuote` are the only quoting helpers (R27.3, R27.5); no Stop handler registration (R2.5); no work event dispatch (R24.1); no `/tmp` and no log file writes (R28.1); `scanCliReferences` clean for `packages/core/src` (R1.3).
    - Tests: each scan passes on the tree and fails on a planted bad fixture.
    - _Requirements: 1.2, 1.3, 2.3, 2.5, 24.1, 27.1, 27.3, 27.5, 28.1_

- [ ] 15. Checkpoint: CLI drawer complete
  - Ensure all tests pass (full `npm test`, `npm run typecheck`, `check-layout`, plugin build), ask the user if questions arise.

- [ ] 16. Documentation and steering
  - [ ] 16.1 README section for the Kiro CLI drawer
    - Describe Model A (watch and focus `kiro-cli` tabs in iTerm2 and Terminal.app; approvals in the terminal), list every Fixed_Command and state that the deck never types free text or sends a prompt, state that there is no CLI cancel and no approve or deny key, describe the Accessibility and Automation permissions, and state that the alert needs an approval record and does not fire in "approve for me" mode. State that the Tangent key `TANGENT` state follows the deck's own Tangent presses only and can be wrong after the user types `/tangent` by hand. Add matching rules to `npm run check:docs`.
    - Tests: `npm run check:docs` passes; markdownlint on `README.md` reports no new error.
    - _Requirements: 22.6, 30.1, 30.2, 30.3, 30.4, 30.5_
  - [ ] 16.2 Steering update
    - Update `product.md` (Kiro CLI drawer content, the conditional live key at `(2,3)`, spec status), `tech.md` (`packages/cli-drawer`, `cli.json`) and `kiro-gotchas.md` (results of C1 to C7 and C9 with versions). Point out to the owner that `kiro-usage-strategy.md` still says the plugin integrates the CLI over ACP.
    - Tests: none (docs); markdownlint on the changed steering files; owner approves the diff.
    - _Requirements: 30.1_

- [ ] 17. Final checkpoint and owner acceptance
  - [ ] 17.1 Full verification
    - Run the full `npm test`, `npm run typecheck`, `check-layout`, the asset build, the plugin build and `npm audit`. Record the results in `docs/spikes/cli-acceptance.md` (date from `date`).
    - Check that every bug a property test found during this plan has a dated line in `docs/kiro-usage-journal.md`, written by the owner.
    - Tests: all green; `npm audit` findings listed with a decision for each.
    - _Requirements: 29.1, 29.2, 29.5_
  - [ ] 17.2 Security review of the AppleScript and process code
    - Focused review of `mac/scripts.ts`, `mac/terminal-port.ts`, `mac/keystroke-port.ts`, `mac/folder-port.ts`, `io/exec.ts`, `io/process-resolver.ts`, the new-window command builders and `packages/streamdeck-plugin/src/mac-automation.ts`: argv only, no shell outside the terminal window command, no value spliced into script source, guard re-check inside `SEND_FIXED`, path containment, no listener, log redaction. Record findings in `docs/spikes/cli-acceptance.md`; fix any finding in its own `fix:` commit first.
    - Tests: review recorded; any fix has a test and passes `npm run test:fast`.
    - _Requirements: 27.1, 27.2, 27.3, 27.5, 27.7, 27.8, 28.2_
  - [ ] 17.3 (manual) C8: injected hook output in CLI prompts
    - Owner and runner find which hook writes the empty "Output:" and "Exit Code: 0" blocks into CLI prompts (global `~/.kiro/hooks/`, workspace hooks, `mxkiro-bridge`). Record the result; any change to PhantomDeck hooks is a separate `fix:` task approved by the owner.
    - Tests: owner confirms; result recorded (C8).
    - _Requirements: 24.2_
  - [ ] 17.4 (manual) Owner end-to-end test on the Stream Deck MK.2
    - Owner runs the checklist on the physical MK.2 and records each result in `docs/spikes/cli-acceptance.md` with versions: opener at `(2,3)` opens the drawer and BACK returns; slots order with live and past sessions; C1 deck part (`working` strip, `waiting` blink, return to `idle` after Ctrl+C); live card focuses the right iTerm2 and Terminal.app tab and closes the drawer; past card resumes in a new window; New Session with a chosen folder and with cancel; Voice start and stop (text stays unsent); Compact; Tangent on and off; tangent approval (a tool approval held inside a `/tangent`: no separate card for the tangent, the parent card blinks, the home pulse runs with the drawer closed, the Tangent key shows `↯ TANGENT` and blinks while the drawer is open, all stop after the approval is answered); Model_Drawer paging, highlight and switch; guard refusal with another app in front; C10 home pulse and the Working_CLI_Key at `(2,3)` during IDE work, and the scene tile after the approval is answered; IDE working screen, mood and Stats unchanged by CLI work.
    - Tests: owner confirms every item; failures become `fix:` tasks before the item is marked done.
    - _Requirements: 7.11, 7.13, 8.1, 9.1, 10.4, 10.5, 12.1, 13.1, 15.2, 18.3, 19.8, 21.1, 22.1, 22.7, 23.1, 23.5, 23.8, 23.11, 23.12, 24.2, 25.1_

## Task Dependency Graph

Every wave holds one task, because each task is its own commit and push. Order follows the numbering, except that a task appended later to a parent runs right after the task it depends on: 8.11 after 8.4 and 11.16 after 11.9. Parent items complete when their sub-tasks complete. Checkpoints 5 and 15 run between waves and are not listed.

```json
{
 "waves": [
  {
   "id": 0,
   "tasks": [
    "1.1"
   ]
  },
  {
   "id": 1,
   "tasks": [
    "1.2"
   ]
  },
  {
   "id": 2,
   "tasks": [
    "1.3"
   ]
  },
  {
   "id": 3,
   "tasks": [
    "1.4"
   ]
  },
  {
   "id": 4,
   "tasks": [
    "1.5"
   ]
  },
  {
   "id": 5,
   "tasks": [
    "1.6"
   ]
  },
  {
   "id": 6,
   "tasks": [
    "1.7"
   ]
  },
  {
   "id": 7,
   "tasks": [
    "2.1"
   ]
  },
  {
   "id": 8,
   "tasks": [
    "2.2"
   ]
  },
  {
   "id": 9,
   "tasks": [
    "2.3"
   ]
  },
  {
   "id": 10,
   "tasks": [
    "3.1"
   ]
  },
  {
   "id": 11,
   "tasks": [
    "3.2"
   ]
  },
  {
   "id": 12,
   "tasks": [
    "3.3"
   ]
  },
  {
   "id": 13,
   "tasks": [
    "3.4"
   ]
  },
  {
   "id": 14,
   "tasks": [
    "3.5"
   ]
  },
  {
   "id": 15,
   "tasks": [
    "3.6"
   ]
  },
  {
   "id": 16,
   "tasks": [
    "3.7"
   ]
  },
  {
   "id": 17,
   "tasks": [
    "3.8"
   ]
  },
  {
   "id": 18,
   "tasks": [
    "4.1"
   ]
  },
  {
   "id": 19,
   "tasks": [
    "4.2"
   ]
  },
  {
   "id": 20,
   "tasks": [
    "4.3"
   ]
  },
  {
   "id": 21,
   "tasks": [
    "4.4"
   ]
  },
  {
   "id": 22,
   "tasks": [
    "4.5"
   ]
  },
  {
   "id": 23,
   "tasks": [
    "4.6"
   ]
  },
  {
   "id": 24,
   "tasks": [
    "4.7"
   ]
  },
  {
   "id": 25,
   "tasks": [
    "6.1"
   ]
  },
  {
   "id": 26,
   "tasks": [
    "6.2"
   ]
  },
  {
   "id": 27,
   "tasks": [
    "6.3"
   ]
  },
  {
   "id": 28,
   "tasks": [
    "6.4"
   ]
  },
  {
   "id": 29,
   "tasks": [
    "7.1"
   ]
  },
  {
   "id": 30,
   "tasks": [
    "7.2"
   ]
  },
  {
   "id": 31,
   "tasks": [
    "7.3"
   ]
  },
  {
   "id": 32,
   "tasks": [
    "7.4"
   ]
  },
  {
   "id": 33,
   "tasks": [
    "7.5"
   ]
  },
  {
   "id": 34,
   "tasks": [
    "7.6"
   ]
  },
  {
   "id": 35,
   "tasks": [
    "7.7"
   ]
  },
  {
   "id": 36,
   "tasks": [
    "7.8"
   ]
  },
  {
   "id": 37,
   "tasks": [
    "7.9"
   ]
  },
  {
   "id": 38,
   "tasks": [
    "7.10"
   ]
  },
  {
   "id": 39,
   "tasks": [
    "7.11"
   ]
  },
  {
   "id": 40,
   "tasks": [
    "7.12"
   ]
  },
  {
   "id": 41,
   "tasks": [
    "8.1"
   ]
  },
  {
   "id": 42,
   "tasks": [
    "8.2"
   ]
  },
  {
   "id": 43,
   "tasks": [
    "8.3"
   ]
  },
  {
   "id": 44,
   "tasks": [
    "8.4"
   ]
  },
  {
   "id": 45,
   "tasks": [
    "8.11"
   ]
  },
  {
   "id": 46,
   "tasks": [
    "8.5"
   ]
  },
  {
   "id": 47,
   "tasks": [
    "8.6"
   ]
  },
  {
   "id": 48,
   "tasks": [
    "8.7"
   ]
  },
  {
   "id": 49,
   "tasks": [
    "8.8"
   ]
  },
  {
   "id": 50,
   "tasks": [
    "8.9"
   ]
  },
  {
   "id": 51,
   "tasks": [
    "8.10"
   ]
  },
  {
   "id": 52,
   "tasks": [
    "9.1"
   ]
  },
  {
   "id": 53,
   "tasks": [
    "9.2"
   ]
  },
  {
   "id": 54,
   "tasks": [
    "9.3"
   ]
  },
  {
   "id": 55,
   "tasks": [
    "9.4"
   ]
  },
  {
   "id": 56,
   "tasks": [
    "10.1"
   ]
  },
  {
   "id": 57,
   "tasks": [
    "10.2"
   ]
  },
  {
   "id": 58,
   "tasks": [
    "10.3"
   ]
  },
  {
   "id": 59,
   "tasks": [
    "10.4"
   ]
  },
  {
   "id": 60,
   "tasks": [
    "10.5"
   ]
  },
  {
   "id": 61,
   "tasks": [
    "10.6"
   ]
  },
  {
   "id": 62,
   "tasks": [
    "10.7"
   ]
  },
  {
   "id": 63,
   "tasks": [
    "11.1"
   ]
  },
  {
   "id": 64,
   "tasks": [
    "11.2"
   ]
  },
  {
   "id": 65,
   "tasks": [
    "11.3"
   ]
  },
  {
   "id": 66,
   "tasks": [
    "11.4"
   ]
  },
  {
   "id": 67,
   "tasks": [
    "11.5"
   ]
  },
  {
   "id": 68,
   "tasks": [
    "11.6"
   ]
  },
  {
   "id": 69,
   "tasks": [
    "11.7"
   ]
  },
  {
   "id": 70,
   "tasks": [
    "11.8"
   ]
  },
  {
   "id": 71,
   "tasks": [
    "11.9"
   ]
  },
  {
   "id": 72,
   "tasks": [
    "11.16"
   ]
  },
  {
   "id": 73,
   "tasks": [
    "11.10"
   ]
  },
  {
   "id": 74,
   "tasks": [
    "11.11"
   ]
  },
  {
   "id": 75,
   "tasks": [
    "11.12"
   ]
  },
  {
   "id": 76,
   "tasks": [
    "11.13"
   ]
  },
  {
   "id": 77,
   "tasks": [
    "11.14"
   ]
  },
  {
   "id": 78,
   "tasks": [
    "11.15"
   ]
  },
  {
   "id": 79,
   "tasks": [
    "12.1"
   ]
  },
  {
   "id": 80,
   "tasks": [
    "12.2"
   ]
  },
  {
   "id": 81,
   "tasks": [
    "12.3"
   ]
  },
  {
   "id": 82,
   "tasks": [
    "12.4"
   ]
  },
  {
   "id": 83,
   "tasks": [
    "13.1"
   ]
  },
  {
   "id": 84,
   "tasks": [
    "13.2"
   ]
  },
  {
   "id": 85,
   "tasks": [
    "14.1"
   ]
  },
  {
   "id": 86,
   "tasks": [
    "14.2"
   ]
  },
  {
   "id": 87,
   "tasks": [
    "14.3"
   ]
  },
  {
   "id": 88,
   "tasks": [
    "14.4"
   ]
  },
  {
   "id": 89,
   "tasks": [
    "14.5"
   ]
  },
  {
   "id": 90,
   "tasks": [
    "16.1"
   ]
  },
  {
   "id": 91,
   "tasks": [
    "16.2"
   ]
  },
  {
   "id": 92,
   "tasks": [
    "17.1"
   ]
  },
  {
   "id": 93,
   "tasks": [
    "17.2"
   ]
  },
  {
   "id": 94,
   "tasks": [
    "17.3"
   ]
  },
  {
   "id": 95,
   "tasks": [
    "17.4"
   ]
  }
 ]
}
```
