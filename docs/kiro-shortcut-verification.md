# Kiro shortcut verification

This document records manual shortcut checks for PhantomDeck tasks.

## S8a: Term to Chat

- **Spec task:** `phantomdeck-core` 17.2
- **Requirement:** 22.2
- **Date:** 2026-11-11
- **Method:** Owner-confirmed manual check in the installed Kiro IDE.

| Kiro version | Shortcut | Command | Observed behavior | Result |
| --- | --- | --- | --- | --- |
| 1.4.154 | Cmd+Shift+R | `kiroAgent.sendTerminalToChat` | Worked by inserting the terminal text into the Kiro chat input. It did not send the prompt automatically. | Verified |

The shortcut is suitable for the Term to Chat flow, subject to the separate implementation task.
