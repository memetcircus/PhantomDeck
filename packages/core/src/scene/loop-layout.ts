/**
 * Pure mapping from a loop position to a stored frame (R13.18, R13.19, R14.15).
 * The loop has F stored frames and two holds of H positions each, so N = F + 2H positions.
 * A hold repeats the stored frame at the end of a pass; it adds no files.
 */
import { loopLength } from "./constants";

export interface HoldLayout {
  /** Stored frame count. */
  F: number;
  /** Hold positions at the end of each pass. */
  H: number;
  /** Stored indices of the last source frame of the forward pass and of the mirrored pass. */
  holdAfter: readonly [number, number];
}

/** One mood's entry in scenes.json. */
export interface SceneEntry extends HoldLayout {
  /** Loop position count: F + 2H. */
  N: number;
  holdAfter: [number, number];
}

/** The entry the build writes for S source frames, K in-betweens and H hold positions. */
export function sceneEntry(s: number, k: number, h: number): SceneEntry {
  const f = loopLength(s, k);
  return { F: f, H: h, N: f + 2 * h, holdAfter: [(s - 1) * (k + 1), (2 * s - 1) * (k + 1)] };
}

/** True if the entry is internally consistent: F + 2H = N and 0 <= a < b < F. */
export function isValidEntry(e: SceneEntry): boolean {
  const [a, b] = e.holdAfter;
  return (
    [e.F, e.H, e.N, a, b].every(Number.isInteger) &&
    e.F >= 1 &&
    e.H >= 0 &&
    e.N >= 1 &&
    e.N === e.F + 2 * e.H &&
    a >= 0 &&
    a < b &&
    b < e.F
  );
}

/** Maps a position in [0, N) to a stored frame in [0, F). */
export function storedFrame(position: number, layout: HoldLayout): number {
  const { H } = layout;
  const [a, b] = layout.holdAfter;
  if (position <= a) return position;
  if (position <= a + H) return a;
  if (position <= b + H) return position - H;
  if (position <= b + 2 * H) return b;
  return position - 2 * H;
}
