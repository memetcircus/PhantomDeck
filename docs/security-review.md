# Security review: CLI drawer complete

Task 10.2 of `.kiro/specs/phantomdeck-cli/tasks.md` ("Full verification and
security review", checkpoint "CLI drawer complete").

- Date: 2026-11-18 (from `date`)
- Commit reviewed: `a4a3520` (working tree clean apart from spec metadata)
- macOS 26.6.2, Node v24.14.0, npm 11.9.0, TypeScript 5.9.3, vitest 5.1.0
- Kiro IDE 1.4.215, kiro-cli 3.4.0, iTerm2 3.7.7, Stream Deck app 7.6.1,
  `streamdeck` CLI 1.10.1
- Reviewer: Kiro agent (task runner). Nothing was fixed in this task.

## Verification commands

- `npm test`: pass. 182 test files, 1825 tests, 77 s.
- `npm run typecheck`: pass (core, cli-drawer, streamdeck-plugin).
- `npm run check-layout -w packages/streamdeck-plugin`: pass
  (`check-layout: ok`).
- `npm run check:docs`: pass (`README.md and docs/ pass`).
- `npm run build -w packages/streamdeck-plugin`: pass. The `prebuild`
  asset build (keys and scenes) ran, then rollup wrote `bin/plugin.js`.
- `npm run pack -w @phantomdeck/streamdeck-plugin`: pass. It wrote
  `dist/com.phantomdeck.deck.streamDeckPlugin` (3109 files, 32.1 MB
  unpacked, version 0.1.0.0).
- `npx vitest run` on the `source-scans`, `scripts` and `package-boundary`
  tests of cli-drawer: pass, 70 tests (also part of `npm test`).
- `npm audit`: 15 high. `npm audit --omit=dev`: 3 high. See below.

Notes:

- `streamdeck pack` rewrote `manifest.json` with expanded JSON arrays
  (whitespace only). The change was reverted with `git checkout`; the
  committed manifest is unchanged.
- Property tests: all 29 `phantomdeck-cli` properties are tagged in the
  test suite (`Feature: phantomdeck-cli, Property 1` to `29`) and pass.
- Journal check: no CLI property test found a product bug. The one
  property failure (Property 29, a test-model bug under concurrent holds,
  fixed in `351def2`) has a dated line in `docs/kiro-usage-journal.md`
  (2026-11-17). Whether the owner wrote that line cannot be checked from
  the repository (open question 1).

## npm audit

`npm audit` reports 15 packages at high severity, from two advisories.
No moderate, low or critical findings.

Advisory 1: `zod` memory exhaustion while validating oversized constrained
collections
([GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)).

- Range: `zod` <4.6.6. Installed: 3.25.76.
- Path: `@elgato/streamdeck` 3.0.4 > `@elgato/utils` 0.6.2
  (`zod` ^3.25.24) > `zod`. Runtime: yes, bundled into `bin/plugin.js`.
- Fix offered: only `npm audit fix --force`, which downgrades
  `@elgato/streamdeck` to 1.4.1 (breaking).
- Decision: accept and track upstream. `@elgato/utils` uses `zod/v4-mini`
  for its JSON-RPC and list option schemas; that input comes from the
  local Stream Deck app, not from the network. No non-breaking fix exists
  because `@elgato/utils` pins zod 3. Recheck when Elgato ships a release
  on zod 4.6.6 or later.

Advisory 2: `picomatch` ReDoS through single-branch repeated extglobs
([GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf)).

- Range: `picomatch` <=4.0.7. Installed: 4.0.7, which is also the latest
  published release.
- Path: `@rollup/plugin-*`, `@rollup/pluginutils`, `fdir`, `tinyglobby`,
  `vite`, `vite-node` and `vitest`. Runtime: no, dev and build only.
- Fix offered: only breaking downgrades through `--force`.
- Decision: accept. The globs come from the repo's own build and test
  configs, not from outside input. No patched `picomatch` exists yet.
  Recheck after a `picomatch` release.

`npm audit --omit=dev` reports only the zod chain (`zod`, `@elgato/utils`,
`@elgato/streamdeck`). No safe patch or minor bump of a direct dependency
fixes either advisory, so no upgrade is proposed. `npm audit fix --force`
was not run.

## Scope of the review

- `packages/cli-drawer/src/io/exec.ts`, `io/process-resolver.ts`,
  `io/model-catalogue.ts`, `io/session-locator.ts`, `io/lease-reader.ts`,
  `io/past-scanner.ts`, `io/settings.ts`
- `packages/cli-drawer/src/mac/scripts.ts`, `mac/osascript.ts`,
  `mac/terminal-port.ts`, `mac/keystroke-port.ts`, `mac/folder-port.ts`
- `packages/cli-drawer/src/model/commands.ts`, `model/quoting.ts`,
  `model/ids.ts`
- `packages/cli-drawer/src/drawer/cli-drawer.ts` (send pipeline),
  `drawer/hold-stop.ts`, `drawer/new-session.ts`, `drawer/past-resume.ts`
- `packages/streamdeck-plugin/src/mac-automation.ts`,
  `src/focus-wiring.ts`, the static JXA files in
  `com.phantomdeck.deck.sdPlugin/scripts/jxa/`
- `packages/core/src/hooks/server.ts`
- `packages/core/src/receiver/phone-receiver.ts`, `src/qr/receiver-url.ts`,
  `src/flows/phone-rec.ts`, `src/config/config.ts`

## Checks that passed

Process launching (cli-drawer):

- One wrapper starts every child: `io/exec.ts:85-123`. It uses `execFile`
  with `shell: false` (`:103`), requires an absolute program path without
  NUL (`:64`), string argv without NUL (`:65`), a positive `maxBuffer`
  (`:66`, no unbounded read) and closes stdin at once (`:119-121`).
- `ps`: `/bin/ps -axo pid=,ppid=,tty=,comm=`, 3000 ms timeout, 4 MiB cap,
  single flight (`io/process-resolver.ts:22-25`, `:64`;
  `mac/terminal-port.ts:72-75`, `:159`).
- `osascript`: `/usr/bin/osascript -l JavaScript -e <constant> <argv...>`,
  5000 ms timeout, 64 KiB cap (`mac/osascript.ts:14-16`, `:46`). Only the
  folder chooser runs without a timeout (`mac/folder-port.ts:22`), by design.
- `kiro-cli chat --list-models`: resolved absolute path, fixed argv, timeout
  and output cap (`io/model-catalogue.ts:59-71`).
- No shell runs anywhere except the command line typed into a new terminal
  window (`OPEN_WINDOW`, `mac/scripts.ts:25-49`). That line is built only by
  `buildNewSessionCommand` and `buildResumeCommand`
  (`model/commands.ts:37-41`, `:78-83`): the folder must be absolute, at most
  1024 characters and free of control characters, the `kiro-cli` path must be
  absolute, and every value goes through `shellQuote`
  (`model/quoting.ts:12-14`). The resume id must pass `isSessionId` or the
  lower-case uuid pattern (`model/commands.ts:64-70`). Callers also check that
  the folder exists (`drawer/new-session.ts:115`, `drawer/past-resume.ts:77`).
  Properties 18 and 19 cover this.

JXA and AppleScript:

- Every script in `mac/scripts.ts` is a fixed string array joined with
  `"\n"`. Values arrive only through `run(argv)`, and each script checks its
  argv shape first and prints `bad-argv` without touching an app. The
  source-scan tests (`packages/cli-drawer/test/source-scans.test.ts`,
  `test/scripts.test.ts`) pass.
- `appleScriptLiteral` (`model/quoting.ts:22-46`) exists and has a property
  test (Property 17), but no production code calls it. All scripts use argv.
- The plugin's JXA files (`scripts/jxa/*.js`) are static files and read
  values only from argv or stdin (for example `notify.js:2-6`,
  `keystroke.js:3-16`).

Keystroke paths:

- `sendFixed` refuses anything that is not a Fixed_Command
  (`mac/keystroke-port.ts:70`, `model/commands.ts:125-144`). `/model <id>`
  needs an id that matches `^[A-Za-z0-9._:-]{1,64}$` and is in the catalogue
  (`model/ids.ts:13`, `model/commands.ts:95-98`).
- `SEND_FIXED` re-checks inside the script: exact bundle id, `ttysNNN` tty
  and text matching `^(?:/voice|/compact|/tangent|/model <id>)?$`
  (`mac/scripts.ts:265-273`, `:302-310`). It then re-reads the frontmost app
  and front tab tty in the same osascript process and types nothing on a
  mismatch (`:276-291`, `:313-328`). Then one keystroke of the text and one
  Enter (`:292-293`, `:329-330`).
- The send pipeline runs the Send_Guard with a fresh lease read and a fresh
  front tab read before calling the port, and refuses ambiguous ttys
  (`drawer/cli-drawer.ts:206-239`).
- Hold to stop: cooldown check (`drawer/hold-stop.ts:156`), ambiguous and
  missing tty refusal, focus, Send_Guard, fresh log read, then
  `stopDecision` (`:191`). The cooldown is recorded before the send
  (`:193`), so a failing send still blocks a second Ctrl+C for 3 s.
  `SEND_INTERRUPT` repeats the in-script guard and sends exactly one
  `keyCode(8, control down)`, no text and no Enter
  (`mac/scripts.ts:347-418`).

Paths and ids:

- Session ids must match `^[A-Za-z0-9_-]{1,128}$` before they enter a path
  (`core/src/work/session-id.ts:1-5`, `cli-drawer/src/model/ids.ts:8-10`).
  The locator and past scanner join only validated names under
  `~/.kiro/sessions/<workspace>/` and use `lstat` before reading
  (`io/session-locator.ts:60-74`, `io/past-scanner.ts:78-90`). Property 20
  covers containment.

Listeners:

- cli-drawer opens no network listener: no `createServer`, `listen` or
  socket call in `packages/cli-drawer/src` (grep).
- Hook server (`core/src/hooks/server.ts`): binds `127.0.0.1` (`:7`, `:209`);
  rejects a wrong `Host` header (DNS rebinding, `:103-107`); rejects any
  `Origin` header, even empty (`:110-113`); health is GET only (`:124-131`);
  state routes are POST only (`:140-143`); 64 KiB body cap (`:6`,
  `:146-152`); session id validated (`:167-174`); the body, the prompt and
  `cwd` are never logged (`:93-94`, `:176-188`, debug only logs the route
  and session id).

iPhone receiver (LAN exception, core Requirement 21.5):

- Binds `0.0.0.0` (`phone-receiver.ts:20`, `:569`), only while Phone Rec
  waits, and closes after one upload or 60 s (`:18`, `:576`).
- The token is 32 random bytes in hex (`:238`), stored with mode 0600 via an
  atomic rename (`:233-249`), and compared in constant time
  (`:269-274`). Wrong paths get 404 before any other check (`:454-458`).
- POST only (`:459-463`), one upload at a time (`:464-473`), image or video
  types only (`:475-482`), 50 MiB cap on the header and the stream
  (`:19`, `:483-487`, `:329-335`), uploads written with `wx` and mode 0600
  (`:215-218`).
- The startup notification carries no host, port, path or token
  (`flows/phone-rec.ts:82`, `:226-233`, `phone-rec-video-paste` spec).
  The token is not logged.

Logs:

- No `info`, `warn` or `error` call in core, cli-drawer or the plugin logs a
  URL, token, prompt, `cwd` or path (grep). cli-drawer logs command names and
  fixed reasons only; Property 25 checks that session data stays at debug.

## Findings

No high or medium finding.

### F1 (low): plugin tools started by bare name

- Where: `packages/streamdeck-plugin/src/mac-automation.ts:142`, `:200`,
  `:208`.
- `osascript`, `open` and `scutil` are started by bare name, so
  `execFile` resolves them through `PATH`. The cli-drawer uses
  `/usr/bin/osascript`. Exploiting this needs write access to a `PATH`
  directory, which already means local code execution.
- Status: fixed in commit "fix: use absolute system tool paths and smaller
  output caps". `mac-automation.ts` now starts `/usr/bin/osascript`,
  `/usr/bin/open` and `/usr/sbin/scutil`. The other system tools
  (`screencapture`, `system_profiler`, `sips`) already used absolute paths;
  `ffmpeg` and `ffprobe` go through the executable resolver.

### F2 (low): one large output cap for every plugin child

- Where: `packages/streamdeck-plugin/src/mac-automation.ts:44`.
- Every plugin child gets a 256 MiB output cap. Only the pasteboard
  snapshot can need that much; the other calls print a few bytes.
- Status: fixed in the same commit. Status scripts, `open` and `scutil` get
  64 KiB; other calls default to 1 MiB. The 256 MiB cap stays only for
  `pb-snapshot.js`, `pb-restore.js` and `pb-read-text.js`, which move the
  whole pasteboard as text.

### F3 (low): stable receiver token over plain HTTP

- Where: `packages/core/src/receiver/phone-receiver.ts:20`, `:23`;
  `packages/core/src/qr/receiver-url.ts:85`, `:96`;
  `packages/core/src/config/config.ts:96-104`.
- The receiver is plain HTTP on the LAN with a persistent token in the URL
  path; Requirement 21.3 asks for a stable URL. A device on the same
  network that sniffs one upload could reuse the token in a later 60 s
  waiting window and push an image or video into the Kiro chat. A token
  set by hand in the config is accepted from 1 character
  (`TOKEN_PATTERN` is `{1,128}`).
- Proposal: owner decision. Keep it (accepted LAN exception), or add a
  token rotation option and a minimum length (for example 32 characters)
  for configured tokens.
- Status: accepted, documented in README (Phone Rec security note,
  2026-11-18). No code change.

### F4 (info): guard-to-keystroke window

- Where: `packages/cli-drawer/src/mac/scripts.ts:276-293`, `:362-379`.
- The in-script guard and the keystroke run a few milliseconds apart in
  the same osascript process. A focus change inside that window could
  still receive the keystroke. System Events offers no atomic
  check-and-type, so this window cannot be closed further.
- Proposal: none.

### F5 (info): folder chooser without timeout

- Where: `packages/cli-drawer/src/mac/folder-port.ts:22`.
- The folder chooser runs without a timeout, by design, because the user
  may take any time to choose.
- Proposal: none.

### F6 (info): folder paths in debug logs

- Where: `packages/cli-drawer/src/drawer/new-session.ts:100`, `:113`;
  `drawer/past-resume.ts:109`.
- Debug logs include folder paths, which can contain the user name. This
  is debug level only, which Requirement 28 allows.
- Proposal: none.

### F7 (info): unused AppleScript literal helper

- Where: `packages/cli-drawer/src/model/quoting.ts:22-46`.
- `appleScriptLiteral` has no production caller, because all scripts take
  argv. Property 17 still tests it.
- Proposal: none, or remove it in a later refactor.

### F8 (info): npm advisories without a non-breaking fix

- Where: dependency tree (see "npm audit").
- The runtime advisory (`zod` through `@elgato/utils`) applies to local
  Stream Deck app messages only; the other is dev tooling.
- Proposal: recheck `npm audit` after each Elgato SDK or `picomatch`
  release.

## Fixes proposed, not applied (F1 and F2 are fixed)

- F3: accepted, documented in README (2026-11-18). Token rotation and a
  minimum configured token length are not planned.

## Open questions

1. The task asks that every bug a property test found has a journal line
   written by the owner. The Property 29 line exists; its author is not
   recorded in the file.
2. Resolved (2026-11-18): F3 keeps the stable receiver token; accepted,
   documented in README.

## Security review: Crew surface and hook server

- Date: 2026-11-20 (from `date`)
- Scope: the Kiro Crew surface added since `32f2e43` (Gateway client,
  poller, Crew drawer, `kirocrew` lookup and launch) and the hook server
  rules (loopback bind, POST only, no `Origin`).
- Reviewer: Kiro agent (worker). No live Gateway call was made.

### Result

- No high or medium findings in PhantomDeck code.
- Two low findings, both fixed:
  - L1, `5859ac0`: a Gateway that kept answering 401 or 403 made every
    poll run `kirocrew token` again. The client now waits 30 s after an
    `auth` result before minting again, doubling up to 5 min, and a
    successful call resets it. The single re-mint per request stays.
  - L2, `4ebce57`: `kirocrew` was found through PATH first. The lookup now
    checks `~/.local/bin`, `/opt/homebrew/bin` and `/usr/local/bin`, then
    PATH, and refuses a file or parent directory that is group- or
    world-writable. One fixed info line is logged, with no path. The
    `kiro-cli` lookup is unchanged (the new behavior is behind options).

### Verified, no change needed

- The Crew card name reaches the SVG only through `escapeXml`: static
  names and the marquee both go through `valueLine` in
  `packages/core/src/images/gauge.ts`. `0476410` adds a test with
  `<script>&"'` on both paths.
- `HOOK_BIND_HOST` in `packages/core/src/hooks/server.ts` is `127.0.0.1`,
  and test HS-1 in `packages/core/test/hook-server.test.ts` checks the
  bound address.

### Known risk: npm audit

- `npm audit --omit=dev`: 3 high findings in one chain. `zod` below 4.6.6
  (GHSA-mrhx-c7xc-m3w5, memory exhaustion when validating oversized
  constrained collections) through `@elgato/utils` and `@elgato/streamdeck`,
  which ship in the bundle.
- `npm audit fix --force` would downgrade to `@elgato/streamdeck` 1.4.1.
  Declined.
- Assessed low in practice: zod validates messages from the local Stream
  Deck app.
- Recheck when Elgato ships an SDK update.

### Polling decision

- Polling `/api/chat/slots` every 2.5 s stays. Measured: about 50 KB and
  7 ms per request, 0.06 ms to parse. There is no lighter route, no
  ETag or 304 and no compression. The undocumented `/api/ws` push was not
  adopted.
- Spec open question 4 stays open in that sense. The spec was not edited.
