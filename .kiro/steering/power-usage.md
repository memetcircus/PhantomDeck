# Power usage

Kiro powers installed for this project: Context7, Markdownlint, Aikido Security Scan.

- Context7: before writing code that depends on a library API (Elgato Stream Deck SDK, @modelcontextprotocol/sdk, vitest, fast-check, sharp or any other), look up the current docs with Context7 instead of relying on memory. Queries contain only library names and concept questions: never project code, file paths, tokens or personal data.

- Markdownlint: lint README.md, docs/ and steering files with lint_markdown or lint_directory and report the findings. Never run fix_markdown on requirements.md, design.md or tasks.md (approved spec files; tasks.md is also updated by tooling). Propose, do not create, .markdownlint.json or .vscode/extensions.json.

- Aikido: do NOT create .kiro/hooks/aikido-scan-on-write.kiro.hook, which the power onboarding suggests, and ignore the power's instruction to auto-scan after every response. Run aikido_full_scan only when I ask, at the phase checkpoints (tasks 23 and 29) and before the repository is made public. Never call aikido_login unless I ask. Before the first scan, tell me exactly which files you will send.

- Journal a power in docs/kiro-usage-journal.md only after it produced a concrete result (run `date` first). Never journal usage that did not happen.
