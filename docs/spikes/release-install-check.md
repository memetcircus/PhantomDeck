# Release install check (2026-11-21)

Owner clean-install test of `dist/com.phantomdeck.deck.streamDeckPlugin` (version 0.1.0.0). Result: passed.

## Steps and facts

- Before the test: the dev symlink was removed and the old hook file was moved away. The old PhantomDeck profile stayed in the Stream Deck app after the plugin was removed, and the owner deleted it by hand.
- Double-clicking the file showed the Stream Deck prompt: "The plugin "PhantomDeck" contains a/some preconfigured profile(s). Would you like to install the profile to your devices?" "Install Profile(s)" installed it.
- The installed plugin is a real folder (not a symlink) and its manifest Version is 0.1.0.0.
- `~/.kiro/hooks/phantomdeck-hooks.json` was recreated by the plugin on start (mtime 15:21:13, the install time).
- A Kiro IDE prompt opened the working screen, and the deck returned home when the turn ended.
- The Kiro CLI, Kiro Crew and Snippets drawers worked.
- macOS asked for no Automation or Accessibility permission, including on Screenshot.

## Caveat

The permissions were probably already granted on this Mac from earlier use. A first install on a fresh Mac may still ask.
