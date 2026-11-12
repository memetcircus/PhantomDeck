/*
 * Attribution: adapted from kirocan-streamdeck (Apache-2.0, Copyright 2026 Mehmet Akif Acar).
 * Source: packages/core/src/session-health.ts, parseSessionJsonl. Modified for PhantomDeck. See NOTICE.
 */
/**
 * Pure parser for `messages.jsonl` chunks (R11.1, R11.2).
 * Lines have the form {"payload": ...}. Blank, malformed and partial lines are skipped.
 * This module never logs and never returns file contents.
 */

export interface ChunkHealth {
  /** Last contextUsage percentage in the chunk, or null if none was seen. */
  usage: number | null;
  /** Sum of `images` lengths over `user` records. */
  media: number;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function parseChunk(chunk: string): ChunkHealth {
  let usage: number | null = null;
  let media = 0;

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
    }
  }

  return { usage, media };
}
