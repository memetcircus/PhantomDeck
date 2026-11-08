/**
 * Scene build step 4b: horizontal motion-compensated in-between frames (R13.14 to R13.17).
 * Pure functions over raw RGBA buffers. No sharp, no I/O, integer math only, so the output
 * is deterministic on every machine.
 */

import { PX_PER_FRAME, SCENE_INBETWEEN_FRAMES_FALLBACK } from "@phantomdeck/core";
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
const ROW_STEP = 4;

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

/**
 * Horizontal shift dx (positive = content moves right from `a` to `b`) that minimizes
 * SAD(warp(a, dx), b) over -dxMax .. +dxMax. Returns 0 when the best shift is 0 or when
 * it gains less than SAD_MARGIN_PERCENT over dx = 0. Columns a shift leaves uncovered are filled with
 * `o.background` (a grey value), by default the corner background of `a`. The default is wrong when a creature
 * touches a corner of `a` (the real normal scene does), so the build passes the known scene background.
 */
export function estimateShift(a: Frame, b: Frame, o: { dxMax: number; background?: number }): number {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error("estimateShift needs two frames of the same size");
  }
  const dxMax = Math.min(Math.floor(o.dxMax), a.width - 1);
  if (dxMax < 1) return 0;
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
  if (best.d === 0) return 0;
  if (best.cost * 100 > zeroCost * (100 - SAD_MARGIN_PERCENT)) return 0;
  return best.d;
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
 * In-between frame i of k between `a` and `b`. With dx = 0 this is the plain linear cross-dissolve.
 * Otherwise `a` moves by round(dx * i / m) and `b` by -round(dx * (m - i) / m), m = k + 1,
 * and the two are blended with the narrow-window weight blendWeight(i, m) on `b`. Alpha is 255.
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
  const wa = dx === 0 ? a : warpHorizontal(a, roundDiv(dx * i, m), bgA);
  const wb = dx === 0 ? b : warpHorizontal(b, -roundDiv(dx * (m - i), m), bgB);
  const out = new Uint8Array(a.data.length);
  const half = Math.floor(m / 2);
  const weightB = blendWeight(i, m);
  const weightA = 256 - weightB;
  for (let p = 0; p < out.length; p += 4) {
    for (let c = 0; c < 3; c++) {
      out[p + c] =
        dx === 0
          ? Math.floor((wa.data[p + c]! * (m - i) + wb.data[p + c]! * i + half) / m)
          : (weightA * wa.data[p + c]! + weightB * wb.data[p + c]! + 128) >> 8;
    }
    out[p + 3] = 255;
  }
  return { width: a.width, height: a.height, data: out };
}

/** A pixel is foreground if its summed |dR|+|dG|+|dB| to the scene background is above this (of 765). One place only. */
export const FOREGROUND_THRESHOLD = 48;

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
