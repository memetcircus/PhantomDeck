/**
 * Scene build step 5: the alternating loop (R13.9 to R13.13).
 * Base sequence: forward pass, clean frame, mirrored pass, clean frame (cyclic). k_n motion-compensated in-between frames
 * (cross-dissolve fallback) follow every base frame, k_n from the shift of the pair (constant speed per image).
 * Every pair that contains a clean frame is a junction pair: no search, K0 cross-dissolve.
 * Everything is computed on full normalized frames, in memory, with integer math.
 */
import sharp from "sharp";
import { measureBackground } from "./background";
import { SCENE_INBETWEEN_FRAMES_FALLBACK } from "@phantomdeck/core";
import { DX_MAX, estimateShift, interpolate, pairInBetweens } from "./motion";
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

export interface LoopResult {
  frames: Buffer[];
  /** Estimated shift per pair n -> n + 1 (2S entries, last is the wrap-around). Junction pairs are 0. */
  shifts: number[];
  /** In-between count per pair, same order. */
  counts: number[];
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
 * Builds the loop from S normalized, background-corrected frames and the clean frame (default: a solid frame of the
 * first frame's measured background): 2S + 2 base frames and k_n in-betweens after each. In-pass pairs estimate a
 * shift and get k_n = pairInBetweens(dx); a zero shift (or a gain below the margin) gives the plain cross-dissolve
 * with K0. The four pairs with a clean frame are not searched: cross-dissolve with K0.
 */
export async function buildLoopDetailed(frames: readonly Buffer[], clean?: Buffer): Promise<LoopResult> {
  const s = frames.length;
  const mirrored = await Promise.all(frames.map((f) => mirrorFrame(f)));
  const cleanFrame = clean ?? (await solidFrame(frames[0]!, await measureBackground(frames[0]!)));
  // Cyclic base sequence: forward pass, clean, mirrored pass, clean. The clean frame is uniform, so it is not mirrored.
  const base = [...frames, cleanFrame, ...mirrored, cleanFrame];
  const cleanAt = (n: number): boolean => n === s || n === 2 * s + 1;
  const raws = await Promise.all(base.map((f) => toFrame(f)));
  const bgs = await Promise.all(base.map((f) => measureBackground(f)));
  const loop: Buffer[] = [];
  const shifts: number[] = [];
  const counts: number[] = [];
  for (let n = 0; n < base.length; n++) {
    const nn = (n + 1) % base.length;
    const junction = cleanAt(n) || cleanAt(nn);
    const dx = junction ? 0 : estimateShift(raws[n]!, raws[nn]!, { dxMax: DX_MAX });
    const k = junction ? SCENE_INBETWEEN_FRAMES_FALLBACK : pairInBetweens(dx);
    shifts.push(dx);
    counts.push(k);
    loop.push(base[n]!);
    const channels = (await sharp(base[n]!).metadata()).channels === 3 ? 3 : 4;
    for (let i = 1; i <= k; i++) {
      loop.push(
        dx === 0
          ? await dissolveFrames(base[n]!, base[nn]!, i, k)
          : await fromFrame(interpolate(raws[n]!, raws[nn]!, i, k, dx, bgs[n]!, bgs[nn]!), channels),
      );
    }
  }
  return { frames: loop, shifts, counts };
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
