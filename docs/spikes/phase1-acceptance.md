# Phase 1 acceptance (task 23.1)

- Date: 2026-11-13
- Kiro IDE: 1.4.178
- Code at: `9e930ea` (`main`)
- Device: Stream Deck MK.2, classic 15 keys

## Automated checks

| Check | Command | Result |
|---|---|---|
| Full test suite | `npm test` | Pass: 91 files, 808 tests |
| Typecheck | `npm run typecheck` | Pass |
| Layout and profile | `npm run check-layout -w packages/streamdeck-plugin` | Pass |
| Asset build and plugin build | `npm run build` (the prebuild step regenerates key and scene assets) | Pass, committed bundle unchanged |

## Owner checks on the deck

| Item | Result |
|---|---|
| Every Phase 1 key | Pass. The owner tested each key on the deck. |
| Profile switch when Kiro launches | Pass. The deck switches to the PhantomDeck profile by itself. |
| Working screen moods: normal, worried, onfire | Pass |
| Stop during work returns the deck to home | Pass |
| Hook uninstall (`npm run install-hooks -w packages/streamdeck-plugin -- --uninstall`) | Pass. It printed `remove ~/.kiro/hooks/phantomdeck-hooks.json`. The working screen no longer appeared. |
| Hook install | Pass. It printed `write ... (port 9958)`. The ghost scene appeared during work and the deck returned home afterwards. |
| Hook install again | Pass. It printed `unchanged: ... already up to date (port 9958)`. |

## Observation

During the uninstall step the Stream Deck app restarted, and the Screenshot key did not respond once right after the restart. Screenshot does not use the hooks. With the hooks installed again, the owner pressed Screenshot and the image reached the Kiro chat. The cause of the restart and the single failure was not found. It is treated as a one-off during plugin start-up.

## Not covered here

- Folding `docs/spec-deviations.md` into the spec. The owner runs this as a separate pass at the checkpoint.
- The Aikido security scan. It runs only when the owner asks, after the owner approves the list of files to send.
