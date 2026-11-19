PhantomDeck is judged partly on how thoroughly it uses Kiro. While building it, actively use and favor these Kiro features, and after each meaningful use append one dated line to docs/kiro-usage-journal.md (what was used and the concrete effect). Never fabricate usage; only journal what actually happened.

- Spec-driven development: two specs (phantomdeck-core, phantomdeck-cli), each requirements -> design -> tasks with my approval between phases. Prefer spec tasks over ad-hoc edits.

- Steering docs: keep steering current; note which steering file prevented a mistake.

- Agent hooks: use hooks for working/idle state, manifest validation, icon checks, and running tests after tasks; record what each hook automated.

- Property-based testing: use fast-check for pure logic (drawer navigation state machine, animation scheduler); record any bug a property found that a unit test would have missed.

- Kiro CLI: PhantomDeck itself integrates the Kiro CLI through Model A: it watches and focuses the user's own `kiro-cli` sessions in iTerm2 or Terminal.app and runs no ACP session. Also, when a development task suits the CLI better than the IDE (bulk runs, repo-wide search), use it and record how it differed from the IDE.

- Custom agents and Kiro powers: use them only if they earn their place during the build (for example a design-language reviewer agent for icons). If used, journal them.

Out of scope on purpose: Windows. Do not add it. Kiro Crew is in scope only as the Crew sessions drawer (owner decision 2026-11-19, spec crew-sessions-drawer).

MCP is allowed only as a development tool that helps Kiro build PhantomDeck (it must not become a product feature). Custom agents and powers are used only if they earn their place.
