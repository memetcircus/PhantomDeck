# Phase 2 checks: phantomdeck-cli

Created: 2026-11-14.

This file records the manual checks C1 to C10 from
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

- Status: pending
- Open question: 19
- Check: run the owner test from `docs/spikes/phase2-cli-ide-signals.md`
  ("Owner test"). Send one prompt with a held approval and press Ctrl+C
  once. Confirm `working`, `waiting` and the return to `idle` on the deck.
- Date:
- Kiro IDE version:
- kiro-cli version:
- Terminal version:
- Steps:
- Result:

## C2: tangent directory

- Status: pending
- Open question: 20
- Check: run `/tangent` in a CLI session, then one prompt and one tool
  approval inside the tangent. Record which `messages.jsonl` receives the
  turn and approval records.
- Date:
- Kiro IDE version:
- kiro-cli version:
- Terminal version:
- Steps:
- Result:

## C3: resume id form

- Status: pending
- Open question: 13
- Check: run `kiro-cli chat --resume-id` with `sess_<uuid>` and with the
  bare uuid on the installed kiro-cli. The result sets the default
  `resumeIdForm`.
- Date:
- Kiro IDE version:
- kiro-cli version:
- Terminal version:
- Steps:
- Result:

## C4: past-session marker after an update

- Status: pending
- Open question: 11
- Check: after the next Kiro or kiro-cli update, confirm that a fresh CLI
  session still has `_meta.kiro.executionTarget`.
- Date:
- Kiro IDE version:
- kiro-cli version:
- Terminal version:
- Steps:
- Result:

## C5: focus by tty and first-run permissions

- Status: pending
- Open question: 5
- Check: focus by tty on real windows: iTerm2 with two windows and split
  panes, and Terminal.app with two tabs. Also record the first-run
  Automation and Accessibility prompts on a fresh permission state.
- Date:
- Kiro IDE version:
- kiro-cli version:
- Terminal version:
- Steps:
- Result:

## C6: two kiro-cli processes on one tty

- Status: pending
- Open question: 14
- Check: reproduce two `kiro-cli` processes on one tty and confirm that
  refusing is acceptable.
- Date:
- Kiro IDE version:
- kiro-cli version:
- Terminal version:
- Steps:
- Result:

## C7: hidden models

- Status: pending
- Open question: 8
- Check: hide models through `/model edit`. Record whether they still
  appear in `kiro-cli chat --list-models -f json`.
- Date:
- Kiro IDE version:
- kiro-cli version:
- Terminal version:
- Steps:
- Result:

## C8: injected hook output

- Status: pending
- Open question: 7
- Check: find which hook produces the injected empty "Output:" and
  "Exit Code: 0" blocks in CLI prompts. Run before release.
- Date:
- Kiro IDE version:
- kiro-cli version:
- Terminal version:
- Steps:
- Result:

## C9: keyboard layout

- Status: pending
- Open question: none (new risk)
- Check: confirm that `/model claude-sonnet-5.5`, `/voice` and Enter are
  typed correctly with the owner's active input source, including a
  non-US layout.
- Date:
- Kiro IDE version:
- kiro-cli version:
- Terminal version:
- Steps:
- Result:

## C10: hardware

- Status: pending
- Open question: none
- Check: on the MK.2, confirm the card blink, the working strip, the home
  pulse and the Working_CLI_Key at `(2,3)`.
- Date:
- Kiro IDE version:
- kiro-cli version:
- Terminal version:
- Steps:
- Result:
