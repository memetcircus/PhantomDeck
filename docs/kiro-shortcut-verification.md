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

## Sessions drawer shortcuts

- **Spec tasks:** `phantomdeck-core` 26.1 (this table), 26.2 to 26.6 (manual checks)
- **Requirements:** 25.2, 25.3, 25.4
- **Source of the candidates:** bindings declared in the kiro-agent extension `package.json` (1.1.873, bundled with Kiro IDE 1.4.154). A declared binding is not a tested one.
- **Catalogue:** `packages/core/src/catalogue/shortcuts.ts`. An entry is `verified: true` only when its row below records a result; the others are `verified: false`. Until a row below records a result and the Kiro version, its key renders its placeholder and ignores presses.

Shared condition for New Session, Previous Tab, Next Tab and Close Session: `kiroAgent.chatFocus && !kiroAgent.attachedSessionWindow`. Find in Chat declares `kiroAgent.chatFocus`.

| Key | Candidate shortcut | Command | Status | Kiro version tested | Date | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| New Session | Cmd+T | `kiroAgent.newSession` | verified (chat focused) | Kiro 1.4.178 (VS Code base 1.131.0) | 2026-11-13 | Owner pressed it by hand with the chat input focused: it opened a new session with no file chip, so the active editor file is not attached (R25.5). The owner chose Cmd+T over the alternative Cmd+Shift+L (`kiroAgent.focusChatInput` with `newSession: true`), which opened a new session with no file chip on Kiro 1.4.86 (spike S5) and was not re-tested on 1.4.178. The not-focused case was not reported. The key activates Kiro and sends only Cmd+T; it sends no focus shortcut (task 26.5). |
| Previous Tab | Cmd+Opt+Left | `kiroAgent.chat.previousSessionTab` | verified (chat focused) | Kiro 1.4.178 (VS Code base 1.131.0) | 2026-11-13 | Owner pressed it by hand with the chat input focused: it switched to the previous session tab. The not-focused case was not reported. The key activates Kiro and sends only Cmd+Opt+Left; it sends no focus shortcut (task 26.2). |
| Next Tab | Cmd+Opt+Right | `kiroAgent.chat.nextSessionTab` | verified (chat focused) | Kiro 1.4.178 (VS Code base 1.131.0) | 2026-11-13 | Owner pressed it by hand with the chat input focused: it works. The not-focused case was not reported. The key activates Kiro and sends only Cmd+Opt+Right; it sends no focus shortcut (task 26.3). |
| Close Session | Cmd+W | `kiroAgent.chat.closeSessionTab` | verified (chat focused) | Kiro 1.4.178 (VS Code base 1.131.0) | 2026-11-13 | Owner pressed it by hand with the chat input focused: it closed the session tab. The not-focused case was not reported; outside chat focus, Cmd+W may close an editor tab or a window. Open Question 9: the owner chose a single press with no double-press confirmation. The key activates Kiro and sends only Cmd+W, once; it sends no focus shortcut (task 26.6). |
| Find in Chat | Cmd+F | `kiroAgent.chat.openSearch` | verified (chat focused) | Kiro 1.4.178 (VS Code base 1.131.0) | 2026-11-13 | Owner pressed it by hand with the chat input focused: it opened search in the chat. The not-focused case was not reported. The key activates Kiro and sends only Cmd+F; it sends no focus shortcut (task 26.4). |

2026-11-13: The owner confirmed all five Sessions keys work on the physical deck (Stream Deck MK.2) with Kiro 1.4.178.
2026-11-13: Owner check on Kiro 1.4.178 (VS Code base 1.131.0) with a file tab focused: Cmd+L then Cmd+Opt+Right switched the SESSION tab, and Cmd+L added no file chip. Only Next Tab was checked with the Cmd+L step; the other four keys use the same ChatFocusStrategy step but were not rechecked from an unfocused editor.
