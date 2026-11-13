# Spec deviations

| Date | Area | What changed | Why |
|---|---|---|---|
| 2026-11-13 | Key availability (task 24.1) | Added an optional `inert` flag on `KeyDef`; `isKeyAvailable(key, phase)` is `availableFrom <= phase` and not `inert`. The five Sessions shortcut keys and the four Stats keys are inert, so with `SHIPPED_PHASE = 2` they render their dimmed placeholder and ignore presses. | Design defines availability by phase only, so raising the phase would make unverified shortcuts pressable (R25.4) before task 26.1 adds `verified: false`, and Stats keys pressable before task 27.4 wires them. Tasks 26.x and 27.4 remove the flag per key. |

All earlier deviations were folded into `phantomdeck-core` requirements and design on 2026-11-13 (Phase 1 checkpoint).
