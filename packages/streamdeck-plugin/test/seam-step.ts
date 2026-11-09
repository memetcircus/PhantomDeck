/**
 * Seam step measure of R13.26, shared by LP-21 (synthetic pairs) and RA-5 (real frames). Not a test file.
 * A boundary is the place where a both-covered segment meets a segment covered by one translated frame X,
 * as `columnSegments` of `interpolate` reports it (after the BOUNDARY_GUARD).
 * c1 is the both-covered column next to the boundary, c2 the one-frame column. Row sums, integers only.
 */
import { SEAM_STEP_FACTOR, SEAM_STEP_FLOOR } from "../scripts/scenes/limits";
import { columnSegments, SRC_A, SRC_B, SRC_BOTH } from "../scripts/scenes/motion";
import type { Frame } from "../scripts/scenes/motion";

export interface SeamMeasure {
  /** Both-covered column and one-frame column next to the boundary. */
  c1: number;
  c2: number;
  /** The frame that covers the one-frame segment. */
  source: "A" | "B";
  /** Sum over all rows of the summed RGB difference between the output columns c1 and c2. */
  sumSeam: number;
  /** The same for the covering source frame at the columns c1 - sX and c2 - sX. */
  sumRef: number;
  /** SEAM_STEP_FACTOR x max(sumRef, SEAM_STEP_FLOOR x H). */
  limit: number;
  rows: number;
}

const rgbStep = (f: Frame, x1: number, x2: number, y: number): number => {
  const p = (y * f.width + x1) * 4;
  const q = (y * f.width + x2) * 4;
  return Math.abs(f.data[p]! - f.data[q]!) + Math.abs(f.data[p + 1]! - f.data[q + 1]!) + Math.abs(f.data[p + 2]! - f.data[q + 2]!);
};

/** Every both-covered / one-frame boundary of an in-between frame `out` made from `a` and `b` with the translations sA and sB. */
export function seamMeasures(out: Frame, a: Frame, b: Frame, sA: number, sB: number): SeamMeasure[] {
  const segments = columnSegments(out.width, sA, sB);
  const result: SeamMeasure[] = [];
  for (let n = 0; n + 1 < segments.length; n++) {
    const left = segments[n]!;
    const right = segments[n + 1]!;
    const oneFrame = (s: number): boolean => s === SRC_A || s === SRC_B;
    let c1: number;
    let c2: number;
    let source: number;
    if (left.source === SRC_BOTH && oneFrame(right.source)) {
      c1 = left.to - 1;
      c2 = right.from;
      source = right.source;
    } else if (right.source === SRC_BOTH && oneFrame(left.source)) {
      c1 = right.from;
      c2 = left.to - 1;
      source = left.source;
    } else continue;
    const src = source === SRC_A ? a : b;
    const sX = source === SRC_A ? sA : sB;
    let sumSeam = 0;
    let sumRef = 0;
    for (let y = 0; y < out.height; y++) {
      sumSeam += rgbStep(out, c1, c2, y);
      sumRef += rgbStep(src, c1 - sX, c2 - sX, y);
    }
    result.push({
      c1,
      c2,
      source: source === SRC_A ? "A" : "B",
      sumSeam,
      sumRef,
      limit: SEAM_STEP_FACTOR * Math.max(sumRef, SEAM_STEP_FLOOR * out.height),
      rows: out.height,
    });
  }
  return result;
}
