# Spec deviations

| Date | Area | What changed | Why |
|---|---|---|---|
| 2026-11-12 | Voice | Dictation now activates Kiro and focuses its current chat session before sending the configured shortcut instead of targeting the frontmost app | Prevent dictated text from going to Terminal or another frontmost app |
| 2026-11-12 | Term to Chat | Post-process Kiro's Cmd+Shift+R insertion to remove its explanatory phrase before leaving the chat input unsent | Owner requested only the terminal block and contents; preserves current shortcut and changes R22.1 shortcut-only behavior |
| 2026-11-12 | Open Repo | The hook server forwards the hook payload `cwd` (absolute paths only) to its callbacks, and the plugin keeps the latest one in memory as the current repository for Open Repo | Task 14.8 names a `RepositoryRootPort` but no source for the live path; the hook payload is the only workspace signal. Never logged. |
