# Final owner deck checks

Recorded on 2026-11-30 (from `date`). The owner reported these results from the physical Stream Deck MK.2. This file closes the checks that earlier notes in the README listed as "not checked" or "no deck check recorded".

- Tester: the owner, on the deck. Screenshots and videos are not committed.
- Installed on the test Mac when this was written: Kiro IDE 1.5.49 and kiro-cli 3.6.2. Earlier acceptance files in this folder record older versions. The README says the Sessions jump relies on undocumented Kiro state, so recheck it after each Kiro update.

## Results

| Check | Result | Notes |
| --- | --- | --- |
| Voice: stop dictation | Pass | Pressing the Voice key again stops dictation. |
| Term to Chat with nothing selected | Pass | Kiro sends the terminal's output. |
| Ask Kiro with nothing selected in the editor | Pass | No line is copied or added to the basket. |
| Ask Kiro basket | Pass | The first check was blocked on 2026-11-10 ([phase1-basket.md](phase1-basket.md)). It works on the deck now. |
| Sessions key pulse while an IDE approval waits | Pass | The key breathes on the home page and on the working screen. |
| Sessions key jump to the waiting tab | Pass | Works with the editor focused and with the terminal panel focused. |
| Approval pulse look (dim to bright, no orange) | Pass | Kiro CLI, Kiro Crew and Sessions keys. Commit 14bd42e. |
| Kiro Crew turns do not open the working screen | Pass | The home page stays on during a Crew turn. Commit d0ed41d. |
| Cmd+L with the chat input already focused | Pass | No side effect. |

## Related records

- Phase 1 keys: [phase1-acceptance.md](phase1-acceptance.md).
- Phase 2 drawers: [phase2-acceptance.md](phase2-acceptance.md) and [cli-acceptance.md](cli-acceptance.md).
- Kiro Crew drawer: [crew-acceptance.md](crew-acceptance.md).
