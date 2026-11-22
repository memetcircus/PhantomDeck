# PhantomDeck: Devpost write-up

A Halloween-themed Stream Deck MK.2 control panel built for Kiro, on macOS. Kiroween 2026, Costume Contest.

> [Working-states GIF: upload `docs/media/working-screen.gif` here]
>
> [Gallery images are added through Devpost's image uploader. The captions are listed under "What it does". Upload each image in Devpost, then paste its caption below it.]

## Inspiration

Kiro works for minutes at a time. While it works, your hands leave the keyboard and your eyes go hunting: is it still running, is it waiting for me, which of the five open chats is the one that needs an approval? That context-switching is where focus leaks away.

We wanted that state to live on something physical you can glance at and press, without a second app or a dashboard in yet another window. A Stream Deck MK.2 sits on the desk already, so we turned it into a haunted control panel for Kiro: Kiro IDE, Kiro CLI and Kiro Crew on 15 keys.

It is for a developer on a Mac who uses any of the three. You install it in one click, and from then on the deck shows what Kiro is doing and puts your most-used actions one press away.

## What it does

PhantomDeck turns the 15 keys into a home page of drawers plus a set of one-press actions.

- **A haunted working screen.** While a Kiro IDE turn runs, the whole deck becomes a scene: a ghost flees a pumpkin across all 15 keys. The mood follows the session, from normal to worried to on fire as the context window fills up, read from Kiro's own session logs.
- **Approval alerts that take you there.** The Kiro CLI, Kiro Crew and Sessions keys breathe when a session is waiting for a tool approval. Press Sessions and the deck jumps straight to the Kiro IDE tab that is waiting. You answer in Kiro; the deck never approves for you.
- **Kiro CLI drawer.** Live cards for the `kiro-cli` sessions you run in iTerm2 or Terminal.app. Press to focus a tab or resume a past session, hold a working card to stop the turn, and switch models in a sub-drawer.
- **Kiro Crew drawer.** Your active Kiro Crew sessions, each with its date, state and approval blink. Press to open a session in the Kiro Crew app, hold to stop a running turn, or start a new session.
- **Drawers for everyday work.** Snippets and Struct, Kiro Ops, Git, Specs, Rec, Sessions and Stats, each behind one home key, with BACK always at the top-left.
- **Capture and input.** Screenshot, screen and iPhone recording, voice dictation and an Ask Kiro basket, all pasted straight into the Kiro chat with your clipboard restored.

**Images and captions** (upload each image in Devpost, paste the caption under it):

- `docs/media/main.png` — Home page: Kiro CLI and Kiro Crew, drawers for prompts, Git, specs, rec, sessions and stats, plus one-press voice and screenshots.
- `g04-kiro-cli.png` — Kiro CLI and Model drawers: focus, resume or stop a session, and switch models in one press.
- `g05-kiro-crew.png` — Kiro Crew: open, stop or start a Crew session. The key breathes on approval.
- `g06-sessions-stats.png` — Sessions and Stats: switch Kiro IDE chats, jump to the one waiting for approval, and see context, media, credits and model.
- `g07-kiro-ops.png` — Kiro Ops: explain, fix, refactor, test, review or document the open file in one press. Kiro gets the file and the prompt.
- `g08-snippets-rec.png` — Snippets and Rec: one-press prompt qualifiers, Struct to rewrite your prompt, and screen or iPhone recordings pasted into the chat.
- `g09-git-specs.png` — Git and Specs: one-press prompts for commit, review, PR description and conflicts, plus start, update, check and generate a spec.
- `g02-working.png` — While Kiro works, a ghost flees a pumpkin across the whole deck. Kiro CLI, Kiro Crew, Sessions and Stop stay live for you to use.
- `g03-onfire.png` — The ghost's mood tracks your Kiro session: normal when context is low, worried as it fills, on fire near the limit.

## How we built it

PhantomDeck is TypeScript in an npm workspace: a device-agnostic `core`, a Stream Deck surface, and a Kiro CLI drawer package. The deck learns what Kiro is doing by reading Kiro's own signals, not by driving it: it runs a loopback hook server for the `UserPromptSubmit` and `Stop` hooks, watches the session logs under `~/.kiro/sessions`, and for Kiro CLI reads the session leases and matches terminal tabs by tty. It types only a few fixed, verified commands and never prompt text.

### Built with Kiro

We built PhantomDeck in Kiro IDE and used Kiro across the whole process.

- **Kiro IDE, CLI and Crew as targets.** The product integrates all three. We built it in the IDE, and we probed the Kiro CLI with Kiro before designing the CLI integration, which is how we found its `acp` mode and ruled out approaches that could not answer approvals.
- **Spec-driven development.** Three specs drove the work: `phantomdeck-core`, `phantomdeck-cli` and `crew-sessions-drawer`. Each ran requirements, then design, then tasks, with an approval between phases. Requirements were written in EARS; the core design turned 32 requirements into spikes and owner decisions before any task existed. For small bug fixes we used a fix-mode flow that records any deviation in `docs/spec-deviations.md` and folds it back into the spec at phase checkpoints. Spec-driven work made the hard parts (the router state machine, the scene scheduler) decidable up front, where vibe coding would have left them to discover mid-build.
- **Steering docs.** The `.kiro/steering` files encoded product and tech decisions so every session applied them automatically. One concrete win: a rule that `core` must never reference the CLI or Crew, enforced by a hygiene scan, kept the device-agnostic core clean even when later features (the opener-press hook, the Crew session exclusion) needed new seams. Another kept Stop honest: it never claims to cancel a Kiro IDE turn, because a steering note recorded that no shortcut reliably cancels one.
- **Agent hooks.** The `UserPromptSubmit` and `Stop` hooks drive the working screen: working on submit, idle on stop. The plugin installs and updates the hook file itself on start, so one-click install needs no manual setup.
- **Property-based testing.** We used fast-check for the pure logic: drawer and router state, card ordering, the stop-gesture cooldown and the approval counting. For the Crew card order we wrote the property first so it failed on the old code, then changed the ordering to make it pass. On the Stop animation, generated interleavings exposed three real bugs before the fix: deferred scene frames could overwrite idle restoration, a mid-turn Stop still allowed later writes, and an old completion cleared a restarted run's pending state.
- **MCP.** A development-only MCP server (`tools/deck-capture-mcp`) captures the Stream Deck app window on demand. We used it to grab the home page and drawer images for the README and the gallery. It is a build tool, not a product feature.
- **Kiro powers.** Context7 gave us the current fast-check and MCP SDK APIs before we wrote against them, so those modules worked the first run. Markdownlint kept the README and docs clean.

The last full test run we recorded, for the Phase 2 acceptance on 2026-11-18, passed 1825 tests across 182 files.

## Challenges we ran into

- **Watching without driving.** Kiro gives no single "what are you doing" API, so the deck stitches together hooks, session-log reads and process leases. Spec sessions send no submit hook, so a turn watcher reads `turn_start`/`turn_end` as a fallback.
- **A stuck working screen.** Kiro Crew runs a short helper session per turn and deletes its log about 40 ms after writing `turn_end`, before any 2-second poll can read it, so the deck stayed on the working screen. We fixed it by ending a tracked turn when its log vanishes, and then excluded Kiro Crew turns from the IDE working screen entirely.
- **Driving the CLI safely.** Typing into a terminal is risky, so the deck sends only fixed slash commands and a single Ctrl+C, and only after verifying the frontmost app and the tab's tty match a live `kiro-cli` lease.
- **No reliable way to open a specific IDE chat.** Kiro exposes no command to focus a session by id, so the Sessions jump reads the open-tab order from the workspace state and steps Next/Previous Tab, checking after each press that it landed on the right tab.

## Accomplishments that we're proud of

- Three Kiro apps on one deck, with a consistent, polished Halloween look rather than a proof of concept.
- A working screen that reads real session health and turns it into a full-deck scene.
- Approval alerts that do not just blink but take you to the exact session that is waiting.
- One-click install: the plugin ships its own 15-key profile and sets up the Kiro hook on first start, with no extra app or background service.
- A clean, device-agnostic core, kept free of surface-specific code by a steering rule and a hygiene scan.

## What we learned

- Reading an agent's own logs and hooks is more robust than trying to control it. The deck stays useful even when Kiro changes, because it never pretends to do what it cannot.
- Writing a property test first, so it fails, is the fastest way to pin down an ordering or state rule before touching the code.
- Steering rules pay off most late in a project: the constraints we wrote on day one are what kept the core clean once the feature set grew.
- Physical feedback changes how it feels to wait on an agent. A glance at the deck replaces a window hunt.

## What's next for PhantomDeck

- Make the repository public at the contest deadline.
- Finish the Stream Deck Marketplace review and publish there.
- Complete the remaining on-hardware checks, including the Sessions approval pulse and the jump on the deck.
- Explore richer, lighter session updates for Kiro Crew if the Gateway adds them.

---

[Demo video: add the YouTube link]
