# Phase 2: Stats sources (credits and model)

Date: 2026-11-13  
Spec task: phantomdeck-core 27.3 (spike, manual)  
Requirements: 26.3, 26.4  
Kiro IDE: 1.4.178 (VS Code base 1.131.0)  
kiro-agent extension: 1.1.939 (from the bundled `kiro.kiro-agent/package.json`)

## What the owner did

1. Opened a new chat session in Kiro IDE in the PhantomDeck workspace.
2. Used the **Explain** prompt on a file and let the answer finish.

## How the session was inspected

- Globbed `~/.kiro/sessions/*/sess_*` and sorted by mtime. The hash folder was not computed.
- Only two sessions in the store were created in the last hour. One was empty (no `messages.jsonl`). The other, `sess_<redacted>`, was a `vibe` session with one user turn, one finished turn (`status: idle`) and no tool calls. It was about 2 minutes old when the parser ran.
- Its user message is 17 characters long, the same length as the catalogue's Explain prompt (`ops.explain`). The text itself was not read.
- Only structure was printed: record types, key names, value types, and the numbers of the usage, credits and `contextUsage` fields. No prompt text, answer text, file contents, paths or ids were copied.
- For comparison, the same fields were read from a longer `spec` session in the same store (10 `usage_summary` records).

## Findings

### `messages.jsonl`

- Every record has the top-level keys `id`, `payload` and `timestamp`. There is no top-level `type`. The record type is `payload.type`.
- `payload.type` values in the Explain session: `agent_note`, `user`, `turn_start`, `ContextualHookInvoked`, `steering_inclusion`, `assistant`, `session_metadata`, `usage_summary`, `session_event`, `turn_end`, `session_start`. The longer spec session also has `tool_call`, `tool_result`, `pending_interaction`, `interaction_resolved`, `sub_agent_start` and `sub_agent_complete`.

### Credits (`usage_summary`)

- `usage_summary` records exist in IDE sessions: one per finished turn (1 in the Explain session, 10 in the spec session).
- Payload keys: `type`, `turnId`, `executionId`, `status` (`success`), `elapsedTime` (number, 4850 for the Explain turn; milliseconds, because the turn's `turn_start` and `turn_end` timestamps are 4.85 s apart), `requestIds` (array), `promptTurnSummaries` (array).
- Each `promptTurnSummaries[]` item has exactly three keys:

  | Key | Type | Value seen |
  | --- | --- | --- |
  | `usage` | number (float) | 0.4187 for the Explain turn |
  | `unit` | string | `credit` |
  | `unitPlural` | string | `credits` |

- The path the 27.2 parser assumes, `payload.type === "usage_summary"` and `payload.promptTurnSummaries[].usage`, matches.
- Per-turn magnitudes in the spec session ranged from 0.39 to 51.31 credits. The larger values are turns that ran sub-agents.
- Files under `sub-executions/` held no `usage_summary` or `session_metadata` records. The parent `messages.jsonl` appears to be the only credits source. Whether a parent turn's `usage` includes its sub-agents' cost is not proven, but the large values on sub-agent turns suggest it does.
- Comparison with `docs/kiro-cli-probe.md`: the CLI v3 probe saw `promptTurnSummaries[].usage` at about 0.1 to 0.18 credit per turn, and v2 `metadata.meteringUsage[]` carried `unit: "credit"`. The IDE uses the same field and states the unit explicitly. The IDE turn cost more (0.42 for one short Explain turn on `claude-opus-5.5`). The two runs used different prompts and possibly different models, so the numbers are not directly comparable.

### Model (`session.json`)

- `session.json` has a top-level `modelId`, type string. Value seen: `claude-opus-5.5` (also in the empty, never-prompted session, so it is set at session creation).
- `session.json` also has `contextSnapshotModelDisplay`, an object with `modelId` (string) and `display` (string, a human-readable name: `Claude Opus 5.5`). It is present in sessions that have finished a turn and is `null` in the empty session.
- `auto` was not observed. How `modelId` looks when the owner picks Auto in the model menu is untested.

### Context usage

- `session_metadata` records with `key: "contextUsage"` and `value.usagePercentage` (number) are present, as the health parser expects. Value seen: 3.19 % in the Explain session, 11.29 % last value in the spec session.
- `images` on the Explain `user` record was an empty array. Media count is 0.

## Parser result

A throwaway script in `/tmp` (not committed) ran `parseChunk` on the whole `messages.jsonl` and `parseModelId` on `session.json` from `packages/core/src/health/parser.ts` (commit de06f60):

| Session | `usage` (context %) | `media` | `credits` | `model` |
| --- | --- | --- | --- | --- |
| Explain session | 3.19 | 0 | 0.4187 | `claude-opus-5.5` |
| Spec session (comparison) | 11.29 | 0 | 94.85 | `claude-opus-5.5` |

The spec-session credits equal the hand sum of its 10 `usage` values. No parser assumption differed from the observed data. No parser code was changed.

## Conclusion

- **Credits:** the source exists in IDE sessions, and the unit is **credits**. The record states it as `unit: "credit"` and `unitPlural: "credits"`.
- **Model:** the source exists as the top-level string `modelId`. A display name exists in `contextSnapshotModelDisplay.display`.
- **Context %:** unchanged and working.

## Side observation (not part of 27.3)

The Explain `user` record had an empty `documents` array, and the turn made no tool calls. This spike did not check whether the answer saw the open file. It belongs with the open question in `kiro-gotchas.md` about how Kiro Ops gets file context on 1.4.86 and later.

## Open questions for the owner

1. **Credits unit check:** the parser sums `usage` and ignores `unit`. Should it count only items whose `unit` is `credit` and show `--` (or skip the item) for any other unit, in case Kiro adds a different unit later?
2. **Credits format:** the values are fractional (0.42) and can reach double digits in one turn (51.31). How should the key draw them, for example two decimals below 10 and a whole number at 10 or more?
3. **Credits when missing:** when a session has no `usage_summary` yet (a new session before its first finished turn), should the key draw `--` (current parser: credits unknown) or `0`?
4. **Model label:** `claude-opus-5.5` is long for a 144 px key. Should the Model key draw `contextSnapshotModelDisplay.display` when present and fall back to `modelId`, or a shortened `modelId`? Either needs a small spec change to Requirement 26.4, which names only `modelId`.
5. **Model when missing:** a missing or empty `modelId` draws `--` (Requirement 26.5). Is that enough, or should the key also show `--` while the session has never been prompted?
6. **Auto model:** should someone check how `modelId` looks when Auto is selected in the model menu before task 27.4?

## Owner decisions

Recorded on 2026-11-13. The owner confirmed the findings above. Task 27.4 implements these decisions. This spike changed no code.

1. **Credits format:** two decimals below 10 (for example `0.42`), a whole number from 10 up (for example `51`).
2. **Credits when missing:** before the first finished turn (no `usage_summary` record), the Credits key shows `--`, not `0`.
3. **Model label:** the Model key shows `session.json` `contextSnapshotModelDisplay.display` (for example `Claude Opus 5.5`). It falls back to the top-level `modelId` when `display` is missing or `null`, and shows `--` when both are missing. Requirement 26.4 names only `modelId`, so this is recorded in `docs/spec-deviations.md`.
4. **Credits unit:** count only `promptTurnSummaries[]` items whose `unit` is `credit`. Ignore items with any other unit.

Still open: the `modelId` shape with Auto selected in the model menu is untested. The owner may check it later. It is listed in `docs/release-checklist.md`.
