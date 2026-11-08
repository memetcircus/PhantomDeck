/**
 * Pure mapping from a loop position to a stored frame (R13.18, R13.19, R14.15).
 * The loop has F stored frames and two holds of H positions each, so N = F + 2H positions.
 * A hold repeats the stored frame at the end of a pass; it adds no files.
 */

export interface HoldLayout {
  /** Stored frame count. */
  F: number;
  /** Hold positions at the end of each pass. */
  H: number;
  /** Stored indices of the first clean frame (always 0, the scene start) and of the second clean frame (after the mirrored pass). */
  holdAfter: readonly [number, number];
}

/** One mood's entry in scenes.json. */
export interface SceneEntry extends HoldLayout {
  /** Loop position count: F + 2H. */
  N: number;
  holdAfter: [number, number];
}

/** Layout of the stored loop built from the in-between count of each pair. */
export interface LoopLayout extends SceneEntry {
  /** Stored index of the first frame of each pair, in loop order. */
  pairStart: number[];
}
/**
 * Layout of a loop of `counts.length` = M = 2S + 2 pairs (S source frames per pass plus one clean frame per pass).
 * Base sequence: clean, S mirrored frames, clean, S forward frames (cyclic). Pairs: 0 clean -> mirrored 1 (entry),
 * 1..S-1 mirrored in-pass, S mirrored last -> clean 2 (fade), S+1 clean 2 -> forward 1 (entry), S+2..2S forward
 * in-pass, 2S + 1 forward last -> clean 1 (fade, wrap-around).
 * `counts[n]` is the in-between count k of pair n. Each pair stores 1 + k frames, so F is their sum.
 * `holdAfter` holds the stored indices of the two clean frames: [0, first frame of pair S + 1].
 */
export function buildLoopLayout(counts: readonly number[], hold: number): LoopLayout {
  const m = counts.length;
  if (m < 4 || m % 2 !== 0) throw new Error(`A loop needs an even number of pairs of 4 or more, got ${m}`);
  for (const k of counts) {
    if (!Number.isInteger(k) || k < 0) throw new Error(`In-between count must be an integer of 0 or more, got ${k}`);
  }
  const pairStart: number[] = [];
  let f = 0;
  for (const k of counts) {
    pairStart.push(f);
    f += 1 + k;
  }
  const s = m / 2 - 1;
  return { F: f, H: hold, N: f + 2 * hold, holdAfter: [0, pairStart[s + 1]!], pairStart };
}

/** True if the entry is internally consistent: F + 2H = N, a = 0 (the scene opens on the clean frame) and 0 < b < F. */
export function isValidEntry(e: SceneEntry): boolean {
  const [a, b] = e.holdAfter;
  return (
    [e.F, e.H, e.N, a, b].every(Number.isInteger) &&
    e.F >= 1 &&
    e.H >= 0 &&
    e.N >= 1 &&
    e.N === e.F + 2 * e.H &&
    a === 0 &&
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
