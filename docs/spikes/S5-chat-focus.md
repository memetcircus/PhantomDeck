# S5: Chat focus without attaching the file

Date: 2026-11-06
Kiro IDE version: 1.4.86 (macOS). kiro-agent extension version: 1.1.718.
Spec task: phantomdeck-core 1.6. Requirements 16.7, 16.8. Design "Chat focus". Open Question 2.

## Method

Manual test by the owner in Kiro IDE with a text file open in the editor and the editor focused. The owner pressed each shortcut once and looked at the chat input for focus and for a file chip.

## Results

| Shortcut | Observed behavior | File chip |
| --- | --- | --- |
| Cmd+L | Focuses the chat input of the current session. Focus jumps from the editor straight into the input. | None |
| Cmd+Shift+L | Opens a **new chat session**. | None in the new session |

Findings:

1. On Kiro 1.4.86 (kiro-agent 1.1.718), Cmd+L does **not** attach the active editor file. The assumption in `kiro-gotchas.md` ("Cmd+L attaches the active editor file as context") was verified on 1.3.0 and did not reproduce.
2. Cmd+Shift+L is not a file-free focus helper. It creates a new session, which is a visible side effect.

## Conflict with the requirements text (open)

Requirement 25 (shortcut table) and Open Question 2 state that Cmd+Shift+L is declared in Kiro's `package.json` as `kiroAgent.focusChatInput`, the same command id as Cmd+L. The owner observed a new session instead. Not explained. Possible causes are a different binding or `when` clause in kiro-agent 1.1.718, or a keybinding override on the test machine. The cause was not investigated.

## Answers to the spec questions

### Is a separate file-free focus strategy still needed?

No, for the observed version. Cmd+L is itself a file-free "focus the chat input in the current session" with no side effect on context, so every prompt key can use it, including Kiro Ops. The `cmdShiftL` strategy is harmful: every press would open a new session. It should not ship.

Two things stay untested, so Cmd+L as a universal focus step is a provisional choice:
- Pressing Cmd+L while the chat input already has focus (it could toggle or do nothing).
- Pressing Cmd+L when the chat panel is closed or Kiro has no open session.

### How does Kiro Ops attach the active file now?

**Unknown. Open question.** Requirement 15.3 and the Kiro Ops drawer assume that Cmd+L attaches the file ("file-context prompts with Cmd+L"). On 1.4.86 it does not, so a Kiro Ops prompt sent after Cmd+L carries no file context unless the prompt text names the file. The test did not cover:
- whether a selection in the editor is attached by Cmd+L,
- whether other file types or a file opened in a different way behave differently,
- whether another Kiro command or a `#`-style context mention attaches the active file,
- whether the file name or path can be put into the prompt text instead.

The owner or a later spike must decide how Kiro Ops provides file context before Kiro Ops flows are implemented.

## Decision: default `chatFocus` strategy for Kiro 1.4.86

Default: **`cmdL`** (activate Kiro, press Cmd+L, then paste). Reason: it is the only observed shortcut that focuses the chat input of the current session with no file chip and no new session.

Not chosen: `assumeFocused` (current config default; it forces the user to focus the chat by hand) and `cmdShiftL` (opens a new session).

## Consequences for the spec (need owner approval before any change)

These documents currently disagree with the result. They are not edited here, because spec changes belong to a spec session with approval.

- Config: `chatFocus` accepts only `assumeFocused` and `cmdShiftL`. A `cmdL` value is needed, and `cmdShiftL` should be removed (`packages/core/src/config`, design.md "Data Models").
- Requirements 15.3, 15.6, 16.7, 16.8, 25 (shortcut table) and Open Question 2: Cmd+L is currently restricted to Kiro Ops because it was believed to attach the file.
- Design "Chat focus" and the design's test that fails when a non-Ops flow uses Cmd+L.
- `tech.md` still says "Use Cmd+L only for file-oriented prompts". It remains the conservative policy until the spec changes.
- Version caveat: the test covers 1.4.86 only. Behavior on other Kiro versions is unknown.
