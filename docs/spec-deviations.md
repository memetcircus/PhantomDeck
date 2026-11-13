# Spec deviations

| Date | Area | What changed | Why |
|---|---|---|---|
| 2026-11-13 | Key availability (task 24.1) | Added an optional `inert` flag on `KeyDef`; `isKeyAvailable(key, phase)` is `availableFrom <= phase` and not `inert`. The five Sessions shortcut keys and the four Stats keys are inert, so with `SHIPPED_PHASE = 2` they render their dimmed placeholder and ignore presses. | Design defines availability by phase only, so raising the phase would make unverified shortcuts pressable (R25.4) before task 26.1 adds `verified: false`, and Stats keys pressable before task 27.4 wires them. Tasks 26.x and 27.4 remove the flag per key. |
| 2026-11-13 | Open Question 17 decided (task 25.2) | The deck stays on the working screen while any tracked session from any workspace works and returns home only when none works; mood and Stats follow the most recently prompt-submitted working session (R10.4); events from every workspace count, including unseen ones, with no allowlist and no config field. The tracker keys on `session_id`, so global and workspace hook copies count once; `cwd` is optional session metadata (string, at most 1024 characters, absolute, no control characters), never logged at info level and never used to build a path. | Owner decision in chat on 2026-11-13. requirements.md still lists it as open; fold it in at the next checkpoint. |

All earlier deviations were folded into `phantomdeck-core` requirements and design on 2026-11-13 (Phase 1 checkpoint).
