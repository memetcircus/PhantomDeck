/**
 * Scene build step 5: the alternating loop (R13.9 to R13.13).
 * Forward pass, mirrored pass, and K motion-compensated in-between frames (cross-dissolve fallback) after every base frame,
 * including the forward-to-mirrored junction and the wrap-around to the first frame.
 * Everything is computed on full normalized frames, in memory, with integer math.
 */
import sharp from "sharp";
import { measureBackground } from "./background";
import { DX_MAX, estimateShift, interpolate } from "./motion";
import type { Frame } from "./motion";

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

export interface LoopResult {
  frames: Buffer[];
  /** Estimated shift per base pair n -> n + 1 (2S entries, last is the wrap-around). */
  shifts: number[];
}

async function toFrame(buf: Buffer): Promise<Frame> {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data) };
}

async function fromFrame(frame: Frame, channels: 3 | 4): Promise<Buffer> {
  const img = sharp(Buffer.from(frame.data), { raw: { width: frame.width, height: frame.height, channels: 4 } });
  return (channels === 3 ? img.removeAlpha() : img).png(PNG).toBuffer();
}

/**
 * Builds the loop of S x 2 x (K + 1) frames from S normalized, background-corrected frames.
 * One shift is estimated per pair of consecutive loop frames and reused for its K in-betweens.
 * A zero shift (or a gain below the margin) gives the plain cross-dissolve.
 */
export async function buildLoopDetailed(frames: readonly Buffer[], k: number): Promise<LoopResult> {
  if (!Number.isInteger(k) || k < 0) throw new Error(`K must be an integer of 0 or more, got ${k}`);
  const mirrored = await Promise.all(frames.map((f) => mirrorFrame(f)));
  const base = [...frames, ...mirrored];
  const loop: Buffer[] = [];
  const shifts: number[] = [];
  const raws = k > 0 ? await Promise.all(base.map((f) => toFrame(f))) : [];
  const bgs = k > 0 ? await Promise.all(base.map((f) => measureBackground(f))) : [];
  for (let n = 0; n < base.length; n++) {
    const nn = (n + 1) % base.length;
    loop.push(base[n]!);
    if (k === 0) continue;
    const dx = estimateShift(raws[n]!, raws[nn]!, { dxMax: DX_MAX });
    shifts.push(dx);
    const channels = (await sharp(base[n]!).metadata()).channels === 3 ? 3 : 4;
    for (let i = 1; i <= k; i++) {
      loop.push(
        dx === 0
          ? await dissolveFrames(base[n]!, base[nn]!, i, k)
          : await fromFrame(interpolate(raws[n]!, raws[nn]!, i, k, dx, bgs[n]!, bgs[nn]!), channels),
      );
    }
  }
  return { frames: loop, shifts };
}

/** Same as buildLoopDetailed, frames only. */
export async function buildLoop(frames: readonly Buffer[], k: number): Promise<Buffer[]> {
  return (await buildLoopDetailed(frames, k)).frames;
}
