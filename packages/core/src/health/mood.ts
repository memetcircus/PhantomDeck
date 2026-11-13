import { DEFAULT_THRESHOLDS, type Thresholds } from "../config/defaults";
import type { Mood } from "../store";

/** Severity step of one axis: 0 below `worried`, 1 from `worried`, 2 from `onfire`. Shared with the Stats gauge. */
export function severity(v: number, worried: number, onfire: number): 0 | 1 | 2 {
  return v >= onfire ? 2 : v >= worried ? 1 : 0;
}
const sev = severity;

/**
 * Pure mood selection (R12.1 to R12.5). The mood is the more severe of the
 * context result and the media result. Unknown context (null or NaN) counts
 * as `normal` for that axis. No media blocking (R12.8).
 */
export function mood(
  ctx: number | null,
  media: number,
  thresholds: Readonly<Thresholds> = DEFAULT_THRESHOLDS,
): Mood {
  const c = ctx === null || Number.isNaN(ctx) ? 0 : sev(ctx, thresholds.ctxWorried, thresholds.ctxOnfire);
  const m = Number.isNaN(media) ? 0 : sev(media, thresholds.mediaWorried, thresholds.mediaOnfire);
  const s = Math.max(c, m);
  return s === 2 ? "onfire" : s === 1 ? "worried" : "normal";
}

/** Mood from a SessionHealth-like value. Anything else (null, malformed) gives `normal`. */
export function moodFromHealth(
  health: unknown,
  thresholds: Readonly<Thresholds> = DEFAULT_THRESHOLDS,
): Mood {
  if (typeof health !== "object" || health === null) return "normal";
  const h = health as { usage?: unknown; media?: unknown };
  const usage = typeof h.usage === "number" ? h.usage : null;
  const media = typeof h.media === "number" ? h.media : 0;
  return mood(usage, media, thresholds);
}
