# PhantomDeck: Kiro usage journal

This log feeds the Kiroween write-up. Each entry records a Kiro feature that was actually used and its concrete effect.

| Date | Kiro feature | What we did | Concrete effect |
|---|---|---|---|
| 2026-11-05 | CLI investigation | Probed the Kiro CLI with Kiro (docs/kiro-cli-probe.md) before designing the CLI spec | Found the hidden `kiro-cli acp` mode and ruled out stdout parsing, which cannot answer approvals. |
| 2026-11-06 | Steering | Set up working conventions and a usage strategy to make Kiro usage deliberate | Baseline for the write-up. |
| 2026-11-06 | Steering | Wrote owner decisions to tech.md and Kiro facts plus four do-not-repeat findings to kiro-gotchas.md | Every later session loads these rules automatically, so the Stop, Cmd+L and clipboard constraints apply before any spec work starts. |
| 2026-11-06 | Steering | Created the full steering set: product, tech, halloween-design-language, kiro-gotchas, reference-project and testing (testing.md is fileMatch on `**/*.test.ts`) | Each file is loaded into later sessions automatically. Each file was committed separately. |
| 2026-11-06 | Spec-driven development | Drafted .kiro/specs/phantomdeck-core/requirements.md (32 requirements, EARS) after reading the steering files, both reference projects and the installed Kiro keybindings | Found that Cmd+Shift+L is the same command as Cmd+L (not New Session), that Kiro 1.4.86 differs from the 1.3.0 gotchas, and that hook formats differ between .kiro/hooks and ~/.kiro/hooks. All are listed as open questions before design starts. |
| 2026-11-06 | Spec-driven development | Wrote .kiro/specs/phantomdeck-core/design.md after the requirements were approved (router state machine, layout-as-data, scene scheduler, hook server, 7 correctness property groups) | Turned the 32 requirements into 8 spikes and 5 owner decisions before any task exists. The two-field router state makes drawer parent depth at most one by construction. |
| 2026-11-06 | Spec-driven development | Wrote .kiro/specs/phantomdeck-core/tasks.md: 95 ordered leaf tasks in two phases, each with tests and requirement references, plus a dependency graph | Spikes S1 to S8 are now scheduled right before the tasks that depend on them, so no implementation task starts on an unverified assumption. |
