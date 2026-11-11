---
inclusion: always
---

Fix mode. When I report a bug or a hardware finding in a normal (vibe) chat, fix it directly. Do not create or open a bugfix spec. Do not edit requirements.md, design.md or tasks.md unless I explicitly ask. Make the smallest change, run the touched module's tests and npm run test:fast, then commit as fix: and push. Do not run the full suite; it is only for the phase checkpoints (tasks 23 and 29), before the repository goes public, and after changes to the scene build pipeline. Write a failing test first only for logic bugs, not for visual or hardware bugs; I verify those on the deck. If a fix contradicts the spec, add one line to docs/spec-deviations.md (date from `date`, what changed, why) instead of editing the spec. At the phase checkpoints I will ask you to fold the deviations into the spec in one pass.
