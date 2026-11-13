/*
 * Attribution: adapted from kirocan-streamdeck (Apache-2.0, Copyright 2026 Mehmet Akif Acar).
 * Source: packages/core/src/session-health.ts, parseSessionJsonl. Modified for PhantomDeck. See NOTICE.
 */
/**
 * Pure parser for `messages.jsonl` chunks (R11.1, R11.2, R26.3) and `session.json` (R26.4).
 * Lines have the form {"payload": ...}. Blank, malformed and partial lines are skipped.
 * This module never logs and never returns file contents.
 *
 * Shapes checked in spike 27.3 (Kiro 1.4.178, `docs/spikes/phase2-stats-sources.md`).
 * Credits are the sum of `payload.promptTurnSummaries[].usage` over `usage_summary`
 * records, counting only items whose `unit` is `"credit"` (owner decision). Items with
 * any other or no unit and non-numeric usage values are ignored. With no `usage_summary`
 * record the credits stay unknown (null), never 0.
 */

export interface ChunkHealth {
  /** Last contextUsage percentage in the chunk, or null if none was seen. */
  usage: number | null;
  /** Sum of `images` lengths over `user` records. */
  media: number;
  /**
   * Running credits total: `creditsBase` plus every numeric usage in the chunk, added
   * one by one in file order. Null while no `usage_summary` record has been seen.
   */
  credits: number | null;
}

/** The only `promptTurnSummaries[].unit` that counts as credits. */
export const CREDIT_UNIT = "credit";
function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Parses one chunk of complete lines. `creditsBase` is the running total from earlier
 * chunks; values are added one at a time so incremental and full parses agree exactly.
 */
export function parseChunk(chunk: string, creditsBase: number | null = null): ChunkHealth {
  let usage: number | null = null;
  let media = 0;
  let credits = creditsBase;

  for (const raw of chunk.split("\n")) {
    const line = raw.trim();
    if (line === "") continue;

    let rec: unknown;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObject(rec) || !isObject(rec.payload)) continue;
    const payload = rec.payload;

    if (payload.key === "contextUsage" && isObject(payload.value)) {
      const pct = payload.value.usagePercentage;
      if (typeof pct === "number" && Number.isFinite(pct)) usage = pct;
    } else if (payload.type === "user" && Array.isArray(payload.images)) {
      media += payload.images.length;
    } else if (payload.type === "usage_summary" && Array.isArray(payload.promptTurnSummaries)) {
      if (credits === null) credits = 0;
      for (const turn of payload.promptTurnSummaries) {
        if (!isObject(turn) || turn.unit !== CREDIT_UNIT) continue;
        const u = turn.usage;
        if (typeof u === "number" && Number.isFinite(u)) credits += u;
      }
    }
  }

  return { usage, media, credits };
}

/** `modelId` from a `session.json` text, or null when missing, empty, non-string or malformed. */
export function parseModelId(text: string): string | null {
  let rec: unknown;
  try {
    rec = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(rec)) return null;
  const id = rec.modelId;
  if (typeof id !== "string") return null;
  const trimmed = id.trim();
  return trimmed === "" ? null : trimmed;
}

function nonEmptyString(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  return trimmed === "" ? null : trimmed;
}
/**
 * Model label from a `session.json` text (owner decision, spike 27.3):
 * `contextSnapshotModelDisplay.display` when it is a non-empty string, else the
 * top-level `modelId`, else null (drawn as `--`).
 */
export function parseModelLabel(text: string): string | null {
  let rec: unknown;
  try {
    rec = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(rec)) return null;
  const snapshot = rec.contextSnapshotModelDisplay;
  const display = isObject(snapshot) ? nonEmptyString(snapshot.display) : null;
  return display ?? nonEmptyString(rec.modelId);
}
