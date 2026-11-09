/**
 * Scene build step 3b: scale a background-corrected frame down, anchor it at the bottom and fade the picture
 * edges that lie inside the deck (R13.21 to R13.25).
 *
 * The functions on `Frame` are pure: raw RGBA in, raw RGBA out, integer arithmetic only, no `sharp`, no I/O.
 * The resampling is an exact-area average (box filter), so the result is bit-exact on every machine and can be
 * computed by hand. Only `scaleSceneFrame` touches PNG buffers, through the existing `toFrame` and `fromFrame`
 * helpers. At a scale of 1.0 nothing is decoded, resampled or encoded.
 */
import { measureBackground } from "./background";
import { frameChannels, fromFrame, toFrame } from "./loop";
import { GROUP_FOREGROUND_THRESHOLD, scenePerMille } from "./limits";
import { roundDiv } from "./motion";
import type { Frame, Rgb } from "./motion";

export interface SceneGeometry {
  /** Scale as an integer per-mille, 1..1000. */
  permille: number;
  frameWidth: number;
  frameHeight: number;
  /** Picture size w', h'. */
  width: number;
  height: number;
  /** Columns left of the picture. */
  left: number;
  /** Columns right of the picture. An odd leftover column goes here. */
  rightMargin: number;
  /** Rows above the picture. The picture touches the bottom edge. */
  top: number;
}

/**
 * Picture size, centering and bottom anchor for scale `scale` on a frameWidth x frameHeight canvas.
 * Throws unless 0 < scale <= 1 and scale has at most three decimals. Scale 1 gives the identity geometry.
 */
export function sceneGeometry(scale: number, frameWidth = 720, frameHeight = 432): SceneGeometry {
  const p = scenePerMille(scale);
  const width = roundDiv(frameWidth * p, 1000);
  const height = roundDiv(frameHeight * p, 1000);
  const left = Math.floor((frameWidth - width) / 2);
  return {
    permille: p,
    frameWidth,
    frameHeight,
    width,
    height,
    left,
    rightMargin: frameWidth - width - left,
    top: frameHeight - height,
  };
}

/** True when the geometry leaves the frame as it is (no margins, picture as large as the frame). */
function isIdentity(geo: SceneGeometry): boolean {
  return geo.width === geo.frameWidth && geo.height === geo.frameHeight && geo.left === 0 && geo.rightMargin === 0 && geo.top === 0;
}

/**
 * Integer overlap of source pixel `i` and output pixel `j` when `srcSize` source pixels are mapped onto `outSize`
 * output pixels. Both live on the same integer axis: source pixel i covers [i * outSize, (i + 1) * outSize) and
 * output pixel j covers [j * srcSize, (j + 1) * srcSize). For every j the weights over all i sum to srcSize.
 */
export function overlapWeight(srcSize: number, outSize: number, i: number, j: number): number {
  return Math.max(0, Math.min((i + 1) * outSize, (j + 1) * srcSize) - Math.max(i * outSize, j * srcSize));
}

interface AxisWeights {
  /** First source index with a non-zero weight, per output index. */
  first: number[];
  /** Non-zero weights from `first`, per output index. */
  weights: number[][];
}

function axisWeights(srcSize: number, outSize: number): AxisWeights {
  const first: number[] = [];
  const weights: number[][] = [];
  for (let j = 0; j < outSize; j++) {
    // Source pixels that can overlap output pixel j lie in [floor(j S / O), ceil((j + 1) S / O)).
    const lo = Math.floor((j * srcSize) / outSize);
    const hi = Math.min(srcSize, Math.ceil(((j + 1) * srcSize) / outSize));
    const w: number[] = [];
    for (let i = lo; i < hi; i++) w.push(overlapWeight(srcSize, outSize, i, j));
    first.push(lo);
    weights.push(w);
  }
  return { first, weights };
}

/**
 * Exact-area average of `frame` onto outWidth x outHeight. Per channel:
 *   total = sum over y, i of wy(y, r) * wx(i, j) * src(y, i)   (two passes, no rounding in between)
 *   out   = floor((total + floor(W * H / 2)) / (W * H))        (round half up, once)
 * Alpha is 255. An output side of 0 gives an empty frame.
 */
export function resampleArea(frame: Frame, outWidth: number, outHeight: number): Frame {
  const { width: W, height: H, data } = frame;
  if (!Number.isInteger(outWidth) || !Number.isInteger(outHeight) || outWidth < 0 || outHeight < 0) {
    throw new Error(`resampleArea needs a non-negative integer output size, got ${String(outWidth)} x ${String(outHeight)}`);
  }
  const out = new Uint8Array(outWidth * outHeight * 4);
  if (outWidth === 0 || outHeight === 0) return { width: outWidth, height: outHeight, data: out };
  if (W === 0 || H === 0) throw new Error("resampleArea needs a non-empty source frame");
  const ax = axisWeights(W, outWidth);
  const ay = axisWeights(H, outHeight);
  // Horizontal pass: per source row and output column, the weighted sum (weights add up to W).
  const rows = new Float64Array(H * outWidth * 3);
  for (let y = 0; y < H; y++) {
    for (let j = 0; j < outWidth; j++) {
      const w = ax.weights[j]!;
      const i0 = ax.first[j]!;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = 0; k < w.length; k++) {
        const p = (y * W + i0 + k) * 4;
        const wk = w[k]!;
        r += wk * data[p]!;
        g += wk * data[p + 1]!;
        b += wk * data[p + 2]!;
      }
      const o = (y * outWidth + j) * 3;
      rows[o] = r;
      rows[o + 1] = g;
      rows[o + 2] = b;
    }
  }
  const area = W * H;
  const half = Math.floor(area / 2);
  for (let r = 0; r < outHeight; r++) {
    const w = ay.weights[r]!;
    const y0 = ay.first[r]!;
    for (let j = 0; j < outWidth; j++) {
      let tr = 0;
      let tg = 0;
      let tb = 0;
      for (let k = 0; k < w.length; k++) {
        const o = ((y0 + k) * outWidth + j) * 3;
        const wk = w[k]!;
        tr += wk * rows[o]!;
        tg += wk * rows[o + 1]!;
        tb += wk * rows[o + 2]!;
      }
      const p = (r * outWidth + j) * 4;
      out[p] = Math.floor((tr + half) / area);
      out[p + 1] = Math.floor((tg + half) / area);
      out[p + 2] = Math.floor((tb + half) / area);
      out[p + 3] = 255;
    }
  }
  return { width: outWidth, height: outHeight, data: out };
}

function roundHalfUpChannel(v: number): number {
  return Math.min(255, Math.max(0, Math.floor(v + 0.5)));
}

/** The margin color: each channel of the measured background rounded half up. */
export function marginFill(measured: Rgb): Rgb {
  return { r: roundHalfUpChannel(measured.r), g: roundHalfUpChannel(measured.g), b: roundHalfUpChannel(measured.b) };
}

/**
 * Resample `frame` to the picture size of `geo`, paste it at (left, top) on a canvas of the frame size and
 * fill all margins with `fill`. The identity geometry returns `frame` itself, unchanged (R13.23).
 */
export function scaleFrame(frame: Frame, geo: SceneGeometry, fill: Rgb): Frame {
  if (frame.width !== geo.frameWidth || frame.height !== geo.frameHeight) {
    throw new Error(
      `scaleFrame: frame is ${frame.width} x ${frame.height} but the geometry is for ${geo.frameWidth} x ${geo.frameHeight}`,
    );
  }
  if (isIdentity(geo)) return frame;
  const picture = resampleArea(frame, geo.width, geo.height);
  const { frameWidth, frameHeight } = geo;
  const out = new Uint8Array(frameWidth * frameHeight * 4);
  for (let p = 0; p < out.length; p += 4) {
    out[p] = fill.r;
    out[p + 1] = fill.g;
    out[p + 2] = fill.b;
    out[p + 3] = 255;
  }
  for (let y = 0; y < picture.height; y++) {
    const src = y * picture.width * 4;
    const dst = ((geo.top + y) * frameWidth + geo.left) * 4;
    out.set(picture.data.subarray(src, src + picture.width * 4), dst);
  }
  return { width: frameWidth, height: frameHeight, data: out };
}

/**
 * Weight of the picture content at `e` columns from the nearest fading edge, on the 0..256 scale:
 * `min(256, roundDiv(256 e, band))`. 0 at the outermost picture column, 256 from `e = band` on, non-decreasing.
 * With band 40: e = 0, 1, 5, 10, 20, 30, 39, 40 give 0, 6, 32, 64, 128, 192, 250, 256.
 */
export function edgeFadeWeight(e: number, band: number): number {
  if (!Number.isInteger(band) || band < 1) throw new Error(`edge band must be a positive integer, got ${String(band)}`);
  if (!Number.isInteger(e) || e < 0) throw new Error(`edge distance must be a non-negative integer, got ${String(e)}`);
  return Math.min(256, roundDiv(256 * e, band));
}

/**
 * Fade the picture into `fill` over `band` columns at every picture edge that lies inside the deck (R13.25):
 * the left edge when `geo.left >= 1`, the right edge when `geo.rightMargin >= 1`. For a picture column with
 * distance `e` to the nearest such edge (0 = outermost picture column) and weight `wq = edgeFadeWeight(e, band)`,
 * each channel becomes `(wq * src + (256 - wq) * fill + 128) >> 8`. Margins, columns at `e >= band` and alpha
 * are unchanged. Without an edge inside the deck (identity geometry) the input frame itself is returned.
 * Throws when an edge fades and the picture is narrower than `2 * band`, so the two bands never overlap.
 */
export function fadeEdges(frame: Frame, geo: SceneGeometry, fill: Rgb, band: number): Frame {
  if (!Number.isInteger(band) || band < 1) throw new Error(`edge band must be a positive integer, got ${String(band)}`);
  if (frame.width !== geo.frameWidth || frame.height !== geo.frameHeight) {
    throw new Error(
      `fadeEdges: frame is ${frame.width} x ${frame.height} but the geometry is for ${geo.frameWidth} x ${geo.frameHeight}`,
    );
  }
  const fadeLeft = geo.left >= 1;
  const fadeRight = geo.rightMargin >= 1;
  if (!fadeLeft && !fadeRight) return frame;
  if (geo.width < 2 * band) {
    throw new Error(`fadeEdges: picture is ${geo.width} columns wide, narrower than 2 x band (${2 * band})`);
  }
  const out = new Uint8Array(frame.data);
  const lastColumn = geo.left + geo.width - 1;
  for (let x = geo.left; x <= lastColumn; x++) {
    const eL = fadeLeft ? x - geo.left : Number.POSITIVE_INFINITY;
    const eR = fadeRight ? lastColumn - x : Number.POSITIVE_INFINITY;
    const e = Math.min(eL, eR);
    if (e >= band) continue;
    const wq = edgeFadeWeight(e, band);
    const inv = 256 - wq;
    for (let y = geo.top; y < geo.frameHeight; y++) {
      const p = (y * geo.frameWidth + x) * 4;
      out[p] = (wq * out[p]! + inv * fill.r + 128) >> 8;
      out[p + 1] = (wq * out[p + 1]! + inv * fill.g + 128) >> 8;
      out[p + 2] = (wq * out[p + 2]! + inv * fill.b + 128) >> 8;
    }
  }
  return { width: frame.width, height: frame.height, data: out };
}

/**
 * Smallest and largest row that holds a foreground pixel (summed RGB distance to `bg` above `threshold`),
 * or undefined if there is none. Integer math only.
 */
export function foregroundRows(frame: Frame, bg: Rgb, threshold: number): { minY: number; maxY: number } | undefined {
  const { width, height, data } = frame;
  let minY = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      if (Math.abs(data[p]! - bg.r) + Math.abs(data[p + 1]! - bg.g) + Math.abs(data[p + 2]! - bg.b) > threshold) {
        if (minY < 0) minY = y;
        maxY = y;
        break;
      }
    }
  }
  return minY < 0 ? undefined : { minY, maxY };
}

/** Height of the foreground bounding box (distance above `GROUP_FOREGROUND_THRESHOLD`), 0 without foreground. */
export function groupHeight(frame: Frame, bg: Rgb): number {
  const rows = foregroundRows(frame, bg, GROUP_FOREGROUND_THRESHOLD);
  return rows === undefined ? 0 : rows.maxY - rows.minY + 1;
}

/** Median of the group heights of a mood. Even count: `roundDiv` mean of the two middle values. Throws if empty. */
export function medianGroupHeight(heights: readonly number[]): number {
  if (heights.length === 0) throw new Error("medianGroupHeight needs at least one height");
  const sorted = [...heights].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : roundDiv(sorted[mid - 1]! + sorted[mid]!, 2);
}

/**
 * Scale one PNG frame (R13.21, R13.22). The margins get the measured background of that same frame, rounded
 * half up. At scale 1.0 the very same Buffer is returned, with no decode and no encode (R13.23).
 * Throws for an invalid scale before anything else.
 */
export async function scaleSceneFrame(png: Buffer, scale: number): Promise<Buffer> {
  const p = scenePerMille(scale);
  if (p === 1000) return png;
  const channels = await frameChannels(png);
  const fill = marginFill(await measureBackground(png));
  const frame = await toFrame(png);
  const geo = sceneGeometry(scale, frame.width, frame.height);
  return fromFrame(scaleFrame(frame, geo, fill), channels);
}
