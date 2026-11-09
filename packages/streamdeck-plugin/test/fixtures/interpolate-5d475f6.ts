/**
 * FROZEN COPY. Do not edit.
 * `interpolate` and the helpers it needs, exactly as they were at commit 5d475f6
 * (packages/streamdeck-plugin/scripts/scenes/motion.ts). LP-21(e) compares the current
 * `interpolate` with `softSeam` false (or omitted) against this copy, byte for byte (R13.23, R13.26).
 */
import { FOREGROUND_THRESHOLD } from "@phantomdeck/core";
export interface Frame {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel, row-major. */
  data: Uint8Array;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Symmetric integer rounding of n / d, half away from zero. d must be positive. */
export function roundDiv(n: number, d: number): number {
  const q = Math.floor((2 * Math.abs(n) + d) / (2 * d));
  return n < 0 ? -q : q;

}

/** Half width of the cross-fade window as a fraction of a pair: HALF_WINDOW = 1/8 (R13.16). One place only. */
export const HALF_WINDOW_NUM = 1;
export const HALF_WINDOW_DEN = 8;

/**
 * Weight of the later frame B on the 0..256 scale for in-between i of a pair with m = k + 1 steps (t = i / m).
 * 0 for t <= 1/2 - HALF_WINDOW, 256 for t >= 1/2 + HALF_WINDOW, linear in between.
 * Equals clamp(round(256 * (t - (1/2 - HALF_WINDOW)) / (2 * HALF_WINDOW)), 0, 256); for 1/8 this is
 * clamp(roundDiv(1024 * i - 384 * m, m), 0, 256). Integer math only.
 */
export function blendWeight(i: number, m: number): number {
  const n = HALF_WINDOW_NUM;
  const d = HALF_WINDOW_DEN;
  return Math.min(256, Math.max(0, roundDiv(64 * (2 * d * i - (d - 2 * n) * m), n * m)));
}

/**
 * Columns next to an uncovered strip that count as uncovered (R13.16). The last covered column of a source frame is
 * often an antialiased or dark edge pixel and must not show next to the strip that the other frame fills. One place only.
 */
export const BOUNDARY_GUARD = 2;

/**
 * Output columns covered by a frame of `width` columns translated by `shift` (positive = right), as the half-open
 * range [from, to). An empty range has from == to. The guard applies only on the side where an uncovered strip lies
 * inside the deck. With guard 0 this is the plain geometric coverage. Integers only.
 */
export function coverage(width: number, shift: number, guard: number): { from: number; to: number } {
  if (shift === 0) return { from: 0, to: width };
  if (shift > 0) return { from: Math.min(shift + guard, width), to: width };
  return { from: 0, to: Math.max(width + shift - guard, 0) };
}

/** What one output column shows: the background, frame A alone, frame B alone, or the blend of both. */
const SRC_BG = 0;
const SRC_A = 1;
const SRC_B = 2;
const SRC_BOTH = 3;

interface Segment {
  from: number;
  to: number;
  source: number;
}

/**
 * Splits the columns 0 .. width-1 into runs with one source each (R13.16). A column covered by both translated
 * frames blends; covered by one shows that frame; covered by none is recomputed without the guard, and if it is still
 * covered by none it gets the background.
 */
function columnSegments(width: number, sA: number, sB: number): Segment[] {
  const guarded = [coverage(width, sA, BOUNDARY_GUARD), coverage(width, sB, BOUNDARY_GUARD)] as const;
  const plain = [coverage(width, sA, 0), coverage(width, sB, 0)] as const;
  const within = (r: { from: number; to: number }, x: number): boolean => x >= r.from && x < r.to;
  const segments: Segment[] = [];
  for (let x = 0; x < width; x++) {
    let inA = within(guarded[0], x);
    let inB = within(guarded[1], x);
    if (!inA && !inB) {
      inA = within(plain[0], x);
      inB = within(plain[1], x);
    }
    const source = inA ? (inB ? SRC_BOTH : SRC_A) : inB ? SRC_B : SRC_BG;
    const last = segments[segments.length - 1];
    if (last !== undefined && last.source === source) last.to = x + 1;
    else segments.push({ from: x, to: x + 1, source });
  }
  return segments;
}

/**
 * In-between frame i of k between `a` and `b`. With dx = 0 this is the plain linear cross-dissolve.
 * Otherwise `a` is translated by sA = round(dx * i / m) and `b` by sB = -round(dx * (m - i) / m), m = k + 1, and each
 * output pixel is composited by coverage (R13.16) without any background fill of the translated frames:
 * both cover -> foreground priority first (a pixel that is foreground in exactly one frame, against that frame's own
 * background, is taken unchanged), otherwise the narrow-window weight blendWeight(i, m); one covers -> that frame's pixel unchanged;
 * none covers -> the scene background (bgA if the weight of b is below 128, else bgB). Alpha is 255.
 */
export function interpolate(
  a: Frame,
  b: Frame,
  i: number,
  k: number,
  dx: number,
  bgA: Rgb,
  bgB: Rgb,
): Frame {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error("interpolate needs two frames of the same size");
  }
  const m = k + 1;
  const { width, height } = a;
  const out = new Uint8Array(a.data.length);
  if (dx === 0) {
    const half = Math.floor(m / 2);
    for (let p = 0; p < out.length; p += 4) {
      for (let c = 0; c < 3; c++) out[p + c] = Math.floor((a.data[p + c]! * (m - i) + b.data[p + c]! * i + half) / m);
      out[p + 3] = 255;
    }
    return { width, height, data: out };
  }
  const sA = roundDiv(dx * i, m);
  const sB = -roundDiv(dx * (m - i), m);
  const weightB = blendWeight(i, m);
  const weightA = 256 - weightB;
  const bg = weightB < 128 ? bgA : bgB;
  const bgR = Math.round(bg.r);
  const bgG = Math.round(bg.g);
  const bgBl = Math.round(bg.b);
  // Each frame's own background color, for the foreground test of the both-covered columns.
  // Not rounded, so the test is the one foregroundBox applies.
  const { r: aR, g: aG, b: aB } = bgA;
  const { r: bR, g: bG, b: bB } = bgB;
  const segments = columnSegments(width, sA, sB);
  const ad = a.data;
  const bd = b.data;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (const seg of segments) {
      if (seg.source === SRC_A) {
        for (let x = seg.from; x < seg.to; x++) {
          const o = row + x * 4;
          const s = row + (x - sA) * 4;
          out[o] = ad[s]!;
          out[o + 1] = ad[s + 1]!;
          out[o + 2] = ad[s + 2]!;
          out[o + 3] = 255;
        }
      } else if (seg.source === SRC_B) {
        for (let x = seg.from; x < seg.to; x++) {
          const o = row + x * 4;
          const s = row + (x - sB) * 4;
          out[o] = bd[s]!;
          out[o + 1] = bd[s + 1]!;
          out[o + 2] = bd[s + 2]!;
          out[o + 3] = 255;
        }
      } else if (seg.source === SRC_BOTH) {
        for (let x = seg.from; x < seg.to; x++) {
          const o = row + x * 4;
          const sa = row + (x - sA) * 4;
          const sb = row + (x - sB) * 4;
          // Stage 1, foreground priority: a pixel that is foreground in exactly one frame is taken unchanged.
          const fgA =
            Math.abs(ad[sa]! - aR) + Math.abs(ad[sa + 1]! - aG) + Math.abs(ad[sa + 2]! - aB) > FOREGROUND_THRESHOLD;
          const fgB =
            Math.abs(bd[sb]! - bR) + Math.abs(bd[sb + 1]! - bG) + Math.abs(bd[sb + 2]! - bB) > FOREGROUND_THRESHOLD;
          if (fgA !== fgB) {
            const src = fgA ? ad : bd;
            const s = fgA ? sa : sb;
            out[o] = src[s]!;
            out[o + 1] = src[s + 1]!;
            out[o + 2] = src[s + 2]!;
          } else {
            // Stage 2, narrow-window weight (foreground in both frames or in neither).
            out[o] = (weightA * ad[sa]! + weightB * bd[sb]! + 128) >> 8;
            out[o + 1] = (weightA * ad[sa + 1]! + weightB * bd[sb + 1]! + 128) >> 8;
            out[o + 2] = (weightA * ad[sa + 2]! + weightB * bd[sb + 2]! + 128) >> 8;
          }
          out[o + 3] = 255;
        }
      } else {
        for (let x = seg.from; x < seg.to; x++) {
          const o = row + x * 4;
          out[o] = bgR;
          out[o + 1] = bgG;
          out[o + 2] = bgBl;
          out[o + 3] = 255;
        }
      }
    }
  }
  return { width, height, data: out };
}
