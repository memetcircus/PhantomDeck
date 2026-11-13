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

## Security checks (2026-11-13)

### `npm audit`

| Package | Severity | Used in | Fix |
|---|---|---|---|
| `vitest` 3.2.7, `tinypool`, `@vitest/mocker` | critical | tests only | vitest 5 (major upgrade) |
| `zod` 3.25.76, through `@elgato/streamdeck` 3.0.4 | high | plugin runtime | none yet: 3.0.4 is the newest SDK, and the fixed zod is a major version the SDK does not accept |
| `deepmerge`, through `@rollup/plugin-node-resolve` | low | build only | none that keeps the current plugin |

- `tools/deck-capture-mcp`: 0 vulnerabilities.
- The vitest and tinypool findings need attacker-controlled test input or mock registration. They do not ship in the plugin.
- The zod finding is memory exhaustion while validating oversized data. The SDK validates messages from the local Stream Deck app, so an attacker would already need local access.

### Focused review

| Surface | Result |
|---|---|
| Hook server | Binds `127.0.0.1`. Checks the `Host` header against the bound port. Rejects any `Origin` header. State routes are POST only. Body capped at 64 KiB. Does not log bodies. |
| iPhone receiver | Binds `0.0.0.0` by design (R21.5). Listens only while a transfer is awaited, closes after one upload or 60 s. Requires the 64-character random token in the path. POST only, 50 MB cap, one file, generated file names, private 0700 directory, 0600 files. Does not log the token or the URL. |
| Process launching (`mac-automation.ts`) | Uses `execFile` with argument arrays only, never a shell. Clipboard text goes through stdin. Notification and keystroke text go as `argv`, never inside script source. `ffmpeg` and `ffprobe` get only server-generated paths. |

No change was needed for Phase 1. Two known limits:

1. The receiver uses plain HTTP, so another device on the same Wi-Fi could read the token while an upload is in transit. This is accepted by design: the iPhone Shortcut cannot easily trust a self-signed certificate.
2. The token is compared with `!==`, not a constant-time comparison. A timing attack over Wi-Fi against a 64-character token is impractical. Switching to `crypto.timingSafeEqual` would close it.

### After the security fixes

After the constant-time token check (`2c0bf6f`) and the vitest 5 upgrade (`cae598c`), the owner retested on the deck: Phone Rec works and all keys work.
