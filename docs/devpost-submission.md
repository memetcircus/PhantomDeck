# PhantomDeck: Devpost write-up

A Halloween-themed Stream Deck MK.2 control panel built for Kiro, on macOS. Kiroween 2026, Costume Contest.

![PhantomDeck working screen](https://raw.githubusercontent.com/memetcircus/PhantomDeck/main/docs/media/working-screen.gif)

*While Kiro works, a ghost flees a pumpkin across the whole deck.*

## Inspiration

Kiro works for minutes at a time. While it works, your hands leave the keyboard and your eyes go hunting: is it still running, is it waiting for me, which of the five open chats is the one that needs an approval? That context-switching is where focus leaks away.

We wanted that state to live on something physical you can glance at and press, without a second app or a dashboard in yet another window. A Stream Deck MK.2 sits on the desk already, so we turned it into a haunted control panel for Kiro: Kiro IDE, Kiro CLI and Kiro Crew on 15 keys.

It is for a developer on a Mac who uses any of the three. You install it in one click, and from then on the deck shows what Kiro is doing and puts your most-used actions one press away.

## What it does

The 15 keys are a home page of drawers plus a set of one-press actions. BACK is always at the top-left of every drawer.

![PhantomDeck home page](https://raw.githubusercontent.com/memetcircus/PhantomDeck/main/docs/media/main.png)

The home page: Kiro CLI and Kiro Crew openers, drawers for Snippets, Kiro Ops, Git, Specs, Rec, Sessions and Stats, and one-press keys for Voice, Term to Chat, Go!, Ask Kiro and Screenshot. Stop sits in the corner, live while Kiro works.

**A haunted working screen.** While a Kiro IDE turn runs, the whole deck becomes a scene: a ghost flees a pumpkin across all 15 keys. The mood follows the session, from normal to worried to on fire as the context window fills up, read from Kiro's own session logs. Kiro CLI, Kiro Crew, Sessions and Stop stay live so you can keep working.

**Approval alerts that take you there.** The Kiro CLI, Kiro Crew and Sessions keys breathe when a session is waiting for a tool approval. Press Sessions and the deck jumps straight to the Kiro IDE tab that is waiting. You answer in Kiro; the deck never approves for you.

### Kiro CLI drawer

![Kiro CLI drawer](https://raw.githubusercontent.com/memetcircus/PhantomDeck/main/docs/media/kiro_cli_submenu.png)

Live cards for the `kiro-cli` sessions you run in iTerm2 or Terminal.app. Press a card to focus its tab or resume a past session, hold a working card to stop the turn. Voice, Model, Compact and Tangent type only fixed commands into the verified tab.

![Model sub-drawer](https://raw.githubusercontent.com/memetcircus/PhantomDeck/main/docs/media/kiro_cli_submenu_model.png)

The Model sub-drawer lists the models from `--list-models`, with their rate, and switches in one press.

### Kiro Crew drawer

![Kiro Crew drawer](https://raw.githubusercontent.com/memetcircus/PhantomDeck/main/docs/media/kiro_crew_submenu.png)

Your active Kiro Crew sessions, each with its date and state. Press a card to open it in the Kiro Crew app, hold to stop a running turn, or start a new session. The key breathes when a Crew session waits for approval.

### Sessions and Stats

![Sessions drawer](https://raw.githubusercontent.com/memetcircus/PhantomDeck/main/docs/media/sessions_submenu.png)

Sessions: new session, previous and next tab, close and find in chat. While a Kiro IDE approval waits, pressing Sessions jumps to that tab.

![Stats drawer](https://raw.githubusercontent.com/memetcircus/PhantomDeck/main/docs/media/stats_submenu.png)

Stats shows the context use, media count, credits and model of the current Kiro session at a glance.

### Kiro Ops

![Kiro Ops drawer](https://raw.githubusercontent.com/memetcircus/PhantomDeck/main/docs/media/kiro_ops_submenu.png)

Explain, fix a bug, refactor, write tests, optimize, review, document, simplify or criticize the open file. Each key attaches the file open in Kiro's editor and sends the prompt in one press.

### Snippets and Rec

![Snippets drawer](https://raw.githubusercontent.com/memetcircus/PhantomDeck/main/docs/media/snippets_submenu.png)

Snippets insert prompt qualifiers (Be Honest, Keep Short, No Tests, and more). Struct, set apart from them, rewrites your prompt instead of just inserting text.

![Rec drawer](https://raw.githubusercontent.com/memetcircus/PhantomDeck/main/docs/media/rec_submenu.png)

Rec records your screen or an iPhone video and pastes it into the Kiro chat as frames.

### Git and Specs

![Git drawer](https://raw.githubusercontent.com/memetcircus/PhantomDeck/main/docs/media/git_submenu.png)

Git: commit, review changes, PR description, resolve conflicts, status, diff and log, all sent as prompts.

![Specs drawer](https://raw.githubusercontent.com/memetcircus/PhantomDeck/main/docs/media/specs_submenu.png)

Specs: start a spec, understand the workspace, next task, update spec, check done, bugfix spec and generate spec.

Capture and input keys (Screenshot, Voice, Term to Chat, Ask Kiro) paste straight into the Kiro chat, and every paste restores your clipboard.

## How we built it

PhantomDeck is TypeScript in an npm workspace: a device-agnostic `core`, a Stream Deck surface, and a Kiro CLI drawer package. The deck learns what Kiro is doing by reading Kiro's own signals, not by driving it: it runs a loopback hook server for the `UserPromptSubmit` and `Stop` hooks, watches the session logs under `~/.kiro/sessions`, and for Kiro CLI reads the session leases and matches terminal tabs by tty. It types only a few fixed, verified commands and never prompt text.

### Built with Kiro

We built PhantomDeck in Kiro IDE and used Kiro across the whole process.

- **Kiro IDE, CLI and Crew as targets.** The product integrates all three. We built it in Kiro IDE, and we probed the Kiro CLI with Kiro before designing the CLI integration, which is how we found its `acp` mode and ruled out approaches that could not answer approvals.
- **Spec-driven development.** Three specs drove the work: `phantomdeck-core`, `phantomdeck-cli` and `crew-sessions-drawer`. Each ran requirements, then design, then tasks, with an approval between phases. Requirements were written in EARS; the core design turned 32 requirements into spikes and owner decisions before any task existed. For small bug fixes we used a fix-mode flow that records any deviation in `docs/spec-deviations.md` and folds it back into the spec at phase checkpoints. Spec-driven work made the hard parts (the router state machine, the scene scheduler) decidable up front, where vibe coding would have left them to discover mid-build.
- **Steering docs.** The `.kiro/steering` files encoded product and tech decisions so every session applied them automatically. One concrete win: a rule that `core` must never reference the CLI or Crew, enforced by a hygiene scan, kept the device-agnostic core clean even when later features needed new seams. Another kept Stop honest: it never claims to cancel a Kiro IDE turn, because a steering note recorded that no shortcut reliably cancels one.
- **Agent hooks.** The `UserPromptSubmit` and `Stop` hooks drive the working screen: working on submit, idle on stop. The plugin installs and updates the hook file itself on start, so one-click install needs no manual setup.
- **Property-based testing.** We used fast-check for the pure logic: drawer and router state, card ordering, the stop-gesture cooldown and the approval counting. For the Crew card order we wrote the property first so it failed on the old code, then changed the ordering to make it pass. On the Stop animation, generated interleavings exposed three real bugs before the fix: deferred scene frames could overwrite idle restoration, a mid-turn Stop still allowed later writes, and an old completion cleared a restarted run's pending state.
- **MCP.** A development-only MCP server (`tools/deck-capture-mcp`) captures the Stream Deck app window on demand. We used it to grab the home page and drawer images in this write-up for the README and the gallery. It is a build tool, not a product feature.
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
