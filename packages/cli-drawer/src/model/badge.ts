/**
 * Time badge of a past session card (R11, design "Time badge"). Pure.
 *
 * `ageMs` below one minute, negative or not a number gives `now`. Otherwise
 * the age floored to the largest unit the thresholds allow: `m` below 60
 * minutes, `h` below 24 hours, `d` below 7 days, `w` from 7 days on
 * (R11.1 to R11.3). With the unit order `now < m < h < d < w` and floored
 * numbers, a larger age never shows a shorter badge (R11.4).
 */
export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;

/** Badge text of `now`. */
export const BADGE_NOW = "now";

export function timeBadge(ageMs: number): string {
  if (!(ageMs >= MINUTE_MS)) return BADGE_NOW;
  if (ageMs < HOUR_MS) return `${Math.floor(ageMs / MINUTE_MS)}m`;
  if (ageMs < DAY_MS) return `${Math.floor(ageMs / HOUR_MS)}h`;
  if (ageMs < WEEK_MS) return `${Math.floor(ageMs / DAY_MS)}d`;
  // Real ages come from two finite clocks; an infinite age cannot print as a number.
  return Number.isFinite(ageMs) ? `${Math.floor(ageMs / WEEK_MS)}w` : "9999w";
}
