/**
 * Scene build step 4b: horizontal motion-compensated in-between frames (R13.14 to R13.17).
 * Pure functions over raw RGBA buffers. No sharp, no I/O, integer math only, so the output
 * is deterministic on every machine.
 */

import { FAINT_FLOOR, FOREGROUND_THRESHOLD, PX_PER_FRAME, SCENE_INBETWEEN_FRAMES_FALLBACK } from "@phantomdeck/core";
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

/** Search range of the shift in pixels: half the 720 px frame width (R13.15). */
export const DX_MAX = 360;

/** A shift is used only if its SAD is at least this many percent lower than the SAD at dx = 0 (R13.17). */
export const SAD_MARGIN_PERCENT = 5;

/** The SAD is taken over every ROW_STEP-th row (rows 0, 4, 8, ...). */
export const ROW_STEP = 4;

/** Symmetric integer rounding of n / d, half away from zero. d must be positive. */
export function roundDiv(n: number, d: number): number {
  const q = Math.floor((2 * Math.abs(n) + d) / (2 * d));
  return n < 0 ? -q : q;
}

/**
 * In-between count k of one pair, so the moving content advances about PX_PER_FRAME px per image.
 * No usable shift (dx = 0) gives K0. Otherwise max(1, round(|dx| / PX_PER_FRAME) - 1), round half up.
 */
export function pairInBetweens(dx: number): number {
  if (dx === 0) return SCENE_INBETWEEN_FRAMES_FALLBACK;
  return Math.max(1, roundDiv(Math.abs(dx), PX_PER_FRAME) - 1);
}

/**
 * Substitute shifts for the rejected (0) in-pass pairs of one pass (R13.17). Neighbours are read from the input:
 * the mean of the nearest earlier and nearest later usable shift (rounded half away from zero), or the one neighbour
 * that exists. A pass without a usable entry stays all zero.
 */
export function substituteShifts(shifts: number[]): number[] {
  return shifts.map((s, n) => {
    if (s !== 0) return s;
    let prev: number | undefined;
    for (let j = n - 1; j >= 0 && prev === undefined; j--) if (shifts[j] !== 0) prev = shifts[j];
    let next: number | undefined;
    for (let j = n + 1; j < shifts.length && next === undefined; j++) if (shifts[j] !== 0) next = shifts[j];
    if (prev !== undefined && next !== undefined) return roundDiv(prev + next, 2);
    return prev ?? next ?? 0;
  });
}

interface Gray {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Integer luminance used by the shift search. */
export function grayValue(r: number, g: number, b: number): number {
  return (77 * r + 150 * g + 29 * b) >> 8;
}
function toGray(frame: Frame): Gray {
  const { width, height, data } = frame;
  const out = new Uint8Array(width * height);
  for (let p = 0, q = 0; p < out.length; p++, q += 4) {
    out[p] = grayValue(data[q]!, data[q + 1]!, data[q + 2]!);
  }
  return { width, height, data: out };
}

/** Border background value: the mean of the two middle values of the four corner pixels. */
function cornerBackground(g: Gray): number {
  const { width: w, height: h, data } = g;
  const c = [data[0]!, data[w - 1]!, data[(h - 1) * w]!, data[h * w - 1]!].sort((p, q) => p - q);
  return (c[1]! + c[2]!) >> 1;
}

/**
 * SAD of `a` translated by `d` (uncovered columns filled with `bg`) against `b`, over every ROW_STEP-th row.
 * `bgCost` holds, per sampled row, the prefix sums of |bg - b[x]|, so the uncovered columns cost two lookups.
 */
function sad(a: Uint8Array, b: Uint8Array, w: number, h: number, d: number, bgCost: Int32Array): number {
  const lo = d > 0 ? d : 0;
  const hi = d < 0 ? w + d : w;
  let total = 0;
  for (let y = 0, r = 0; y < h; y += ROW_STEP, r++) {
    const row = y * w;
    const pre = r * (w + 1);
    total += bgCost[pre + lo]! + (bgCost[pre + w]! - bgCost[pre + hi]!);
    const off = row - d;
    for (let x = lo; x < hi; x++) {
      const diff = a[off + x]! - b[row + x]!;
      total += diff < 0 ? -diff : diff;
    }
  }
  return total;
}

interface Best {
  d: number;
  cost: number;
}

/** Lowest cost wins; on a tie the smaller |d|; on equal |d| the negative one (R15). */
function better(cost: number, d: number, best: Best | undefined): boolean {
  if (best === undefined || cost < best.cost) return true;
  if (cost > best.cost) return false;
  const ad = Math.abs(d);
  const ab = Math.abs(best.d);
  return ad < ab || (ad === ab && d < best.d);
}

/** Result of the shift search with the two costs the alignment report needs (R13.25 diagnostic). */
export interface ShiftEstimate {
  /** The shift `estimateShift` returns: 0 when the best shift is 0 or gains less than SAD_MARGIN_PERCENT. */
  dx: number;
  /** SAD at dx = 0. */
  sad0: number;
  /** SAD of the best shift found, before the margin rule (equals `sad0` when the best shift is 0). */
  sadBest: number;
}

/**
 * Horizontal shift dx (positive = content moves right from `a` to `b`) that minimizes
 * SAD(warp(a, dx), b) over -dxMax .. +dxMax. Returns 0 when the best shift is 0 or when
 * it gains less than SAD_MARGIN_PERCENT over dx = 0. Columns a shift leaves uncovered are filled with
 * `o.background` (a grey value), by default the corner background of `a`. The default is wrong when a creature
 * touches a corner of `a` (the real normal scene does), so the build passes the known scene background.
 * Also returns the SAD at dx = 0 and the SAD of the best shift, for the alignment report.
 */
export function estimateShiftDetailed(a: Frame, b: Frame, o: { dxMax: number; background?: number }): ShiftEstimate {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error("estimateShift needs two frames of the same size");
  }
  const dxMax = Math.min(Math.floor(o.dxMax), a.width - 1);
  if (dxMax < 1) return { dx: 0, sad0: 0, sadBest: 0 };
  const ga = toGray(a);
  const gb = toGray(b);
  const { width: w, height: h } = ga;
  const bg = o.background ?? cornerBackground(ga);
  const rows = Math.ceil(h / ROW_STEP);
  const bgCost = new Int32Array(rows * (w + 1));
  for (let y = 0, r = 0; y < h; y += ROW_STEP, r++) {
    let acc = 0;
    for (let x = 0; x < w; x++) {
      const diff = bg - gb.data[y * w + x]!;
      acc += diff < 0 ? -diff : diff;
      bgCost[r * (w + 1) + x + 1] = acc;
    }
  }
  const zeroCost = sad(ga.data, gb.data, w, h, 0, bgCost);
  let best: Best = { d: 0, cost: zeroCost };
  for (let d = -dxMax; d <= dxMax; d++) {
    if (d === 0) continue;
    const cost = sad(ga.data, gb.data, w, h, d, bgCost);
    if (better(cost, d, best)) best = { d, cost };
  }
  if (best.d === 0) return { dx: 0, sad0: zeroCost, sadBest: zeroCost };
  if (best.cost * 100 > zeroCost * (100 - SAD_MARGIN_PERCENT)) return { dx: 0, sad0: zeroCost, sadBest: best.cost };
  return { dx: best.d, sad0: zeroCost, sadBest: best.cost };
}

/** Horizontal shift of one pair (see `estimateShiftDetailed`). 0 means no usable shift. */
export function estimateShift(a: Frame, b: Frame, o: { dxMax: number; background?: number }): number {
  return estimateShiftDetailed(a, b, o).dx;
}

/** Translates every row by dx columns (positive = right). Uncovered columns get `bg`. */
export function warpHorizontal(frame: Frame, dx: number, bg: Rgb): Frame {
  const { width, height, data } = frame;
  const out = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = x - dx;
      const o = (y * width + x) * 4;
      if (sx >= 0 && sx < width) {
        const s = (y * width + sx) * 4;
        out[o] = data[s]!;
        out[o + 1] = data[s + 1]!;
        out[o + 2] = data[s + 2]!;
        out[o + 3] = data[s + 3]!;
      } else {
        out[o] = Math.round(bg.r);
        out[o + 1] = Math.round(bg.g);
        out[o + 2] = Math.round(bg.b);
        out[o + 3] = 255;
      }
    }
  }
  return { width, height, data: out };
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
export const SRC_BG = 0;
export const SRC_A = 1;
export const SRC_B = 2;
export const SRC_BOTH = 3;

export interface Segment {
  from: number;
  to: number;
  source: number;
}

/**
 * Splits the columns 0 .. width-1 into runs with one source each (R13.16). A column covered by both translated
 * frames blends; covered by one shows that frame; covered by none is recomputed without the guard, and if it is still
 * covered by none it gets the background.
 */
export function columnSegments(width: number, sA: number, sB: number): Segment[] {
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
 * With `softSeam` true (R13.26), stage 1b follows the foreground priority in the both-covered columns: when neither pixel
 * is clear (distance above FOREGROUND_THRESHOLD) and exactly one is farther from its own background than FAINT_FLOOR,
 * that pixel is taken unchanged for any weight. With `softSeam` false (the default) the stage is never entered.
 */
export function interpolate(
  a: Frame,
  b: Frame,
  i: number,
  k: number,
  dx: number,
  bgA: Rgb,
  bgB: Rgb,
  softSeam = false,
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
          const distA = Math.abs(ad[sa]! - aR) + Math.abs(ad[sa + 1]! - aG) + Math.abs(ad[sa + 2]! - aB);
          const distB = Math.abs(bd[sb]! - bR) + Math.abs(bd[sb + 1]! - bG) + Math.abs(bd[sb + 2]! - bB);
          // Stage 1, foreground priority: a pixel that is foreground in exactly one frame is taken unchanged.
          const fgA = distA > FOREGROUND_THRESHOLD;
          const fgB = distB > FOREGROUND_THRESHOLD;
          // Stage 1b, soft seam (R13.26): neither is clear and exactly one is farther than FAINT_FLOOR.
          const faintA = softSeam && !fgA && !fgB && distA > FAINT_FLOOR;
          const faintB = softSeam && !fgA && !fgB && distB > FAINT_FLOOR;
          if (fgA !== fgB || faintA !== faintB) {
            const takeA = fgA || faintA;
            const src = takeA ? ad : bd;
            const s = takeA ? sa : sb;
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

export type SlideDirection = "fromRight" | "fromLeft";

/** Smallest and largest column that holds a foreground pixel, or undefined if there is none. Integer math only. */
export function foregroundBox(frame: Frame, bg: Rgb, threshold: number): { minX: number; maxX: number } | undefined {
  const { width, height, data } = frame;
  let minX = width;
  let maxX = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const d = Math.abs(data[o]! - bg.r) + Math.abs(data[o + 1]! - bg.g) + Math.abs(data[o + 2]! - bg.b);
      if (d > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
  }
  return maxX < 0 ? undefined : { minX, maxX };
}

/**
 * Entry distance D of a pass: how far the first frame of the pass must move so that nothing of it is inside the deck.
 * Mirrored pass (fromRight): W - minX. Forward pass (fromLeft): maxX + 1. Clamped to [1, W]; no foreground gives W.
 */
export function entryDistance(frame: Frame, direction: SlideDirection, bg: Rgb): number {
  const box = foregroundBox(frame, bg, FOREGROUND_THRESHOLD);
  if (box === undefined) return frame.width;
  const d = direction === "fromRight" ? frame.width - box.minX : box.maxX + 1;
  return Math.min(frame.width, Math.max(1, d));
}

/** In-between count m of an entry pair: the same constant-speed rule as pairInBetweens, max(1, round(D / PX_PER_FRAME) - 1). */
export function slideInCount(distance: number): number {
  return Math.max(1, roundDiv(distance, PX_PER_FRAME) - 1);
}

/**
 * The m in-between frames of an entry pair. In-between i (1..m) is `frame` translated away from the deck by
 * round(D * (m + 1 - i) / (m + 1)): to the right for the mirrored pass (fromRight), to the left for the forward pass.
 * Uncovered columns get `bg`. No blend, so the creatures move in instead of fading in.
 */
export function slideIn(frame: Frame, direction: SlideDirection, bg: Rgb, m: number): Frame[] {
  const d = entryDistance(frame, direction, bg);
  const sign = direction === "fromRight" ? 1 : -1;
  const out: Frame[] = [];
  for (let i = 1; i <= m; i++) out.push(warpHorizontal(frame, sign * roundDiv(d * (m + 1 - i), m + 1), bg));
  return out;
}
