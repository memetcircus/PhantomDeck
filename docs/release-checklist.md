# Release checklist

Recorded on 2026-11-13. These are open release items the owner deferred.

- [x] Install `dist/com.phantomdeck.deck.streamDeckPlugin` by double-clicking it. Confirm the plugin and the PhantomDeck profile install and the keys work. Passed 2026-11-21 (owner): clean install of 0.1.0.0, profile and hook installed, working screen and drawers worked. See [docs/spikes/release-install-check.md](spikes/release-install-check.md).
- [x] Decide the release version. Decided 2026-11-21: release 0.1.0 (tag `v0.1.0`), manifest `0.1.0.0`.
- [ ] Decide whether to add `@elgato/cli` (1.10.4 at time of writing) as a pinned devDependency. Today `npm run pack -w @phantomdeck/streamdeck-plugin` needs the global `streamdeck` CLI.
- [ ] Recheck the Sessions drawer keys on the deck from an unfocused file editor after commit 086a94f (Cmd+L focus step). Order: Close Session, Previous Tab, Next Tab, Find in Chat, New Session (no file chip). Only Next Tab was checked by hand with Cmd+L.
- [ ] Check what Cmd+L does when no chat session is open (untested).
- [ ] Check the `session.json` `modelId` shape with Auto selected in the model menu (untested, see `docs/spikes/phase2-stats-sources.md`).
- [ ] Known limit to document in task 29.1: Stats follows the most recently active session. A new session opened inside Kiro and tab switches show the old session until the next prompt. Only the deck New Session key blanks the Stats keys. (resolved by 5fb62de, deck-checked 2026-11-14)
- [ ] Before the repo goes public, run `npm audit` and the security review from the power-usage steering (hook server, iPhone receiver, process launching in `mac-automation.ts`).
- [ ] Upload the packaged file to the GitHub Releases page (owner does this).
- [ ] Recheck `sessionPanels.focused` in the workspace `state.vscdb` after each Kiro update (`docs/spikes/phase2-session-tab-signal.md`). Stats fall back to the older rule if it breaks.
