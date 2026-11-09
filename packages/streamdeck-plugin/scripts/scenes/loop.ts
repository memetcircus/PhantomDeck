/**
 * Scene build step 5: the alternating loop (R13.9 to R13.13).
 * Base sequence: clean frame, mirrored pass, clean frame, forward pass (cyclic), so the scene opens on the clean frame.
 * k_n in-between frames follow every base frame. In-pass pairs are motion-compensated (cross-dissolve fallback), k_n from
 * the shift of the pair. Pairs clean -> first frame of a pass are slide-ins from off the deck at constant speed
 * (mirrored pass from the right, forward pass from the left). Pairs last frame of a pass -> clean are K0 cross-dissolves.
 * No shift search runs on a pair that contains a clean frame.
 * Everything is computed on full normalized frames, in memory, with integer math.
 */
import sharp from "sharp";
import { measureBackground } from "./background";
import { SCENE_INBETWEEN_FRAMES_FALLBACK } from "@phantomdeck/core";
import { DX_MAX, ROW_STEP, entryDistance, estimateShiftDetailed, grayValue, interpolate, pairInBetweens, roundDiv, slideIn, slideInCount, substituteShifts } from "./motion";
import type { Frame } from "./motion";
import type { Rgb } from "./normalize";

const PNG = { compressionLevel: 9, adaptiveFiltering: false, palette: false, progressive: false };

/** Horizontal flip. An exact pixel flip, so flipping twice gives the original. */
export async function mirrorFrame(frame: Buffer): Promise<Buffer> {
  return sharp(frame).flop().png(PNG).toBuffer();
}

interface Raw {
  data: Buffer;
  width: number;
  height: number;
  channels: 1 | 2 | 3 | 4;
}

async function toRaw(frame: Buffer): Promise<Raw> {
  const { data, info } = await sharp(frame).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

/**
 * Cross-dissolve of `a` and `b` with weight i / (k + 1) on `b`.
 * Per channel: floor((2 * ((k + 1 - i) * a + i * b) + (k + 1)) / (2 * (k + 1))), which is
 * round-half-up of the exact weighted mean. Two identical frames give that frame.
 */
export async function dissolveFrames(a: Buffer, b: Buffer, i: number, k: number): Promise<Buffer> {
  const ra = await toRaw(a);
  const rb = await toRaw(b);
  if (ra.width !== rb.width || ra.height !== rb.height || ra.channels !== rb.channels) {
    throw new Error("dissolveFrames needs two frames of the same size and channel count");
  }
  const k1 = k + 1;
  const out = Buffer.alloc(ra.data.length);
  for (let p = 0; p < out.length; p++) {
    out[p] = Math.floor((2 * ((k1 - i) * ra.data[p]! + i * rb.data[p]!) + k1) / (2 * k1));
  }
  return sharp(out, { raw: { width: ra.width, height: ra.height, channels: ra.channels } })
    .png(PNG)
    .toBuffer();
}

/** Alignment of one in-pass pair (diagnostic, changes no output). */
export interface PairAlignment {
  /** Pass 0 = mirrored, 1 = forward; `index` counts the in-pass pairs of that pass from 0. */
  pass: 0 | 1;
  index: number;
  /** Shift the search returned (0 = rejected or none). */
  dx: number;
  /** SAD at dx = 0 and of the best shift found (before the margin rule). */
  sad0: number;
  sadBest: number;
  /** (sad0 - sadBest) / sad0 in percent, 0 when sad0 is 0. */
  gainPercent: number;
  /** Mean absolute residual per sampled pixel of the best shift (sadBest / sampled pixels). */
  residual: number;
}

export interface LoopResult {
  frames: Buffer[];
  /**
   * Per stored frame, the horizontal translations of the pictures that contribute to it: `[]` clean frame,
   * `[0]` source frame, `[0, 0]` K0 dissolve, `[sA, sB]` motion-compensated in-between, `[s]` slide-in in-between.
   * Used to locate the picture edges inside the deck (R13.25).
   */
  translations: number[][];
  /** Per in-pass pair, mirrored pass first. */
  alignment: PairAlignment[];
  /** Estimated shift per pair n -> n + 1 (2S entries, last is the wrap-around). Junction pairs are 0. */
  shifts: number[];
  /** Shift actually used per pair, after substituteShifts (same order as `shifts`). */
  finalShifts: number[];
  /** Per pass (mirrored first, forward second): estimated and final shifts of the in-pass pairs only. */
  passShifts: { estimated: number[]; final: number[] }[];
  /** Wall time of all estimateShift calls of this loop, in ms (printed by the build). */
  estimationMs: number;
  /** In-between count per pair, same order. */
  counts: number[];
  /** The two entry slide-ins: mirrored pass (from the right) first, then forward pass (from the left). */
  entries: { direction: "fromRight" | "fromLeft"; distance: number; count: number }[];
}
export async function toFrame(buf: Buffer): Promise<Frame> {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data) };
}
export async function fromFrame(frame: Frame, channels: 3 | 4): Promise<Buffer> {
  const img = sharp(Buffer.from(frame.data), { raw: { width: frame.width, height: frame.height, channels: 4 } });
  return (channels === 3 ? img.removeAlpha() : img).png(PNG).toBuffer();
}
/** Channel count (3 or 4) a PNG buffer has, so a re-encoded frame keeps the layout of its source. */
export async function frameChannels(buf: Buffer): Promise<3 | 4> {
  return (await sharp(buf).metadata()).channels === 3 ? 3 : 4;
}
/** Options of `buildLoopDetailed`. */
export interface LoopOptions {
  /** Soft seam weight in the motion-compensated in-betweens (R13.26). Default false: byte-identical to the build before it. */
  softSeam?: boolean;
}
/**
 * Builds the loop from S normalized, background-corrected frames and the clean frame (default: a solid frame of the
 * first frame's measured background): 2S + 2 base frames and k_n in-betweens after each. In-pass pairs estimate a
 * shift and get k_n = pairInBetweens(dx); a zero shift (or a gain below the margin) gives the plain cross-dissolve
 * with K0. The four pairs with a clean frame are not searched: cross-dissolve with K0.
 * `options.softSeam` is passed on to `interpolate` for the motion-compensated pairs only.
 */
export async function buildLoopDetailed(
  frames: readonly Buffer[],
  clean?: Buffer,
  options: LoopOptions = {},
): Promise<LoopResult> {
  const softSeam = options.softSeam ?? false;
  const s = frames.length;
  const mirrored = await Promise.all(frames.map((f) => mirrorFrame(f)));
  const cleanFrame = clean ?? (await solidFrame(frames[0]!, await measureBackground(frames[0]!)));
  // Cyclic base sequence: clean, mirrored pass, clean, forward pass. The clean frame is uniform, so it is not mirrored.
  const base = [cleanFrame, ...mirrored, cleanFrame, ...frames];
  const entryAt = (n: number): "fromRight" | "fromLeft" | undefined => (n === 0 ? "fromRight" : n === s + 1 ? "fromLeft" : undefined);
  const fadeAt = (n: number): boolean => n === s || n === 2 * s + 1;
  const raws = await Promise.all(base.map((f) => toFrame(f)));
  const bgs = await Promise.all(base.map((f) => measureBackground(f)));
  // The clean frame is uniform: its first pixel is the (integer) corrected background target.
  const bg: Rgb = { r: raws[0]!.data[0]!, g: raws[0]!.data[1]!, b: raws[0]!.data[2]! };
  const bgGray = grayValue(bg.r, bg.g, bg.b);
  // In-pass pairs: mirrored pass n = 1 .. s - 1, forward pass n = s + 2 .. 2s. Estimate per pass, then substitute.
  const estimatedAt = new Map<number, number>();
  const finalAt = new Map<number, number>();
  const passes: number[][] = [[], []];
  for (let n = 1; n < s; n++) passes[0]!.push(n);
  for (let n = s + 2; n <= 2 * s; n++) passes[1]!.push(n);
  const passShifts: LoopResult["passShifts"] = [];
  const alignment: PairAlignment[] = [];
  const estimationStart = Date.now();
  for (const pairs of passes) {
    const details = pairs.map((n) => estimateShiftDetailed(raws[n]!, raws[n + 1]!, { dxMax: DX_MAX, background: bgGray }));
    const estimated = details.map((d) => d.dx);
    details.forEach((d, j) => {
      const sampled = Math.ceil(raws[pairs[j]!]!.height / ROW_STEP) * raws[pairs[j]!]!.width;
      alignment.push({
        pass: passes[0] === pairs ? 0 : 1,
        index: j,
        dx: d.dx,
        sad0: d.sad0,
        sadBest: d.sadBest,
        gainPercent: d.sad0 === 0 ? 0 : ((d.sad0 - d.sadBest) * 100) / d.sad0,
        residual: d.sadBest / sampled,
      });
    });
    const final = substituteShifts(estimated);
    pairs.forEach((n, j) => {
      estimatedAt.set(n, estimated[j]!);
      finalAt.set(n, final[j]!);
    });
    passShifts.push({ estimated, final });
  }
  const estimationMs = Date.now() - estimationStart;
  const loop: Buffer[] = [];
  const translations: number[][] = [];
  const shifts: number[] = [];
  const finalShifts: number[] = [];
  const counts: number[] = [];
  const entries: LoopResult["entries"] = [];
  for (let n = 0; n < base.length; n++) {
    const nn = (n + 1) % base.length;
    const channels = (await sharp(base[n]!).metadata()).channels === 3 ? 3 : 4;
    loop.push(base[n]!);
    translations.push(n === 0 || n === s + 1 ? [] : [0]);
    const direction = entryAt(n);
    if (direction !== undefined) {
      const target = raws[nn]!;
      const distance = entryDistance(target, direction, bg);
      const m = slideInCount(distance);
      shifts.push(0);
      finalShifts.push(0);
      counts.push(m);
      entries.push({ direction, distance, count: m });
      for (const f of slideIn(target, direction, bg, m)) loop.push(await fromFrame(f, channels));
      // Same shift as slideIn: the entering picture is translated away from the deck edge it enters from.
      for (let i = 1; i <= m; i++) translations.push([(direction === "fromRight" ? 1 : -1) * roundDiv(distance * (m + 1 - i), m + 1)]);
      continue;
    }
    const dx = fadeAt(n) ? 0 : finalAt.get(n)!;
    const k = fadeAt(n) ? SCENE_INBETWEEN_FRAMES_FALLBACK : pairInBetweens(dx);
    shifts.push(fadeAt(n) ? 0 : estimatedAt.get(n)!);
    finalShifts.push(dx);
    counts.push(k);
    for (let i = 1; i <= k; i++) {
      translations.push(dx === 0 ? [0, 0] : [roundDiv(dx * i, k + 1), -roundDiv(dx * (k + 1 - i), k + 1)]);
      loop.push(
        dx === 0
          ? await dissolveFrames(base[n]!, base[nn]!, i, k)
          : await fromFrame(interpolate(raws[n]!, raws[nn]!, i, k, dx, bgs[n]!, bgs[nn]!, softSeam), channels),
      );
    }
  }
  return { frames: loop, translations, alignment, shifts, finalShifts, passShifts, estimationMs, counts, entries };
}

/** A uniform frame with the size and channel count of `like` and the given color (opaque when it has alpha). */
export async function solidFrame(like: Buffer, color: Rgb): Promise<Buffer> {
  const meta = await sharp(like).metadata();
  const channels = meta.channels === 3 ? 3 : 4;
  return sharp({
    create: { width: meta.width!, height: meta.height!, channels, background: { r: color.r, g: color.g, b: color.b, alpha: 1 } },
  })
    .png(PNG)
    .toBuffer();
}
/** Same as buildLoopDetailed, frames only. */
export async function buildLoop(frames: readonly Buffer[], clean?: Buffer): Promise<Buffer[]> {
  return (await buildLoopDetailed(frames, clean)).frames;
}
