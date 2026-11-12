# Spec deviations

| Date | Area | What changed | Why |
|---|---|---|---|
| 2026-11-12 | Voice | Dictation now activates Kiro and focuses its current chat session before sending the configured shortcut instead of targeting the frontmost app | Prevent dictated text from going to Terminal or another frontmost app |
| 2026-11-12 | Term to Chat | Post-process Kiro's Cmd+Shift+R insertion to remove its explanatory phrase before leaving the chat input unsent | Owner requested only the terminal block and contents; preserves current shortcut and changes R22.1 shortcut-only behavior |
| 2026-11-12 | Open Repo | Open Repo was removed because Kiro does not provide a reliable active-workspace signal and guessing could open the wrong repository | Owner decision |
