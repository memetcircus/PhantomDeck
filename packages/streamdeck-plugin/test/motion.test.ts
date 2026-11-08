import { describe, expect, it } from "vitest";
import fc from "fast-check";
import sharp from "sharp";
import { buildLoopDetailed, dissolveFrames } from "../scripts/scenes/loop";
import { PX_PER_FRAME, SCENE_INBETWEEN_FRAMES_FALLBACK } from "@phantomdeck/core";
import { DX_MAX, estimateShift, interpolate, pairInBetweens, roundDiv, warpHorizontal } from "../scripts/scenes/motion";
import type { Frame, Rgb } from "../scripts/scenes/motion";

const BG: Rgb = { r: 80, g: 40, b: 120 };

function flat(width: number, height: number, bg: Rgb = BG): Frame {
  const data = new Uint8Array(width * height * 4);
  for (let p = 0; p < data.length; p += 4) {
    data[p] = bg.r;
    data[p + 1] = bg.g;
    data[p + 2] = bg.b;
    data[p + 3] = 255;
  }
  return { width, height, data };
}

function withBlock(f: Frame, x0: number, y0: number, w: number, h: number, c: Rgb): Frame {
  const data = new Uint8Array(f.data);
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const o = (y * f.width + x) * 4;
      data[o] = c.r;
      data[o + 1] = c.g;
      data[o + 2] = c.b;
    }
  }
  return { ...f, data };
}

/** Column range [min, max] of pixels that differ from the background; undefined if none. */
function blockColumns(f: Frame, bg: Rgb): [number, number] | undefined {
  let lo = Infinity;
  let hi = -Infinity;
  for (let y = 0; y < f.height; y++) {
    for (let x = 0; x < f.width; x++) {
      const o = (y * f.width + x) * 4;
      if (f.data[o] !== bg.r || f.data[o + 1] !== bg.g || f.data[o + 2] !== bg.b) {
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
    }
  }
  return lo === Infinity ? undefined : [lo, hi];
}

const rgb = fc.record({ r: fc.integer({ min: 0, max: 255 }), g: fc.integer({ min: 0, max: 255 }), b: fc.integer({ min: 0, max: 255 }) });

function noise(width: number, height: number, bytes: number[]): Frame {
  const data = new Uint8Array(width * height * 4);
  for (let p = 0; p < data.length; p++) data[p] = p % 4 === 3 ? 255 : bytes[p % bytes.length]!;
  return { width, height, data };
}

describe("motion-compensated in-betweens", () => {
  // Validates: Requirements 13.14, 13.17
  it("LP-6: interpolate with dx = 0 equals the plain cross-dissolve", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 12, maxLength: 12 }),
        fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 12, maxLength: 12 }),
        fc.integer({ min: 1, max: 4 }),
        async (ba, bb, k) => {
          const a = noise(4, 3, ba);
          const b = noise(4, 3, bb);
          const png = (f: Frame) =>
            sharp(Buffer.from(f.data), { raw: { width: 4, height: 3, channels: 4 } }).removeAlpha().png().toBuffer();
          for (let i = 1; i <= k; i++) {
            const mine = interpolate(a, b, i, k, 0, BG, BG);
            const ref = await sharp(await dissolveFrames(await png(a), await png(b), i, k)).ensureAlpha().raw().toBuffer();
            expect([...mine.data]).toEqual([...ref]);
          }
        },
      ),
      { numRuns: 40 },
    );
  });

  // Validates: Requirements 13.14, 13.15, 13.16
  it("LP-7: a block moved by a known shift is found and lands at the interpolated position", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 16, max: 60 }),
        fc.integer({ min: 8, max: 24 }),
        rgb.filter((c) => Math.abs(c.r - BG.r) + Math.abs(c.g - BG.g) + Math.abs(c.b - BG.b) > 90),
        fc.integer({ min: 8, max: 100 }), // a 1 px shift of a small block gains less than the SAD margin
        fc.boolean(),
        fc.integer({ min: 1, max: 3 }),
        (bw, bh, color, mag, negative, k) => {
          const W = 720;
          const H = 48;
          const s = negative ? -mag : mag;
          const x0 = negative ? 200 + mag : 100;
          const a = withBlock(flat(W, H), x0, 10, bw, bh, color);
          const b = withBlock(flat(W, H), x0 + s, 10, bw, bh, color);
          expect(estimateShift(a, b, { dxMax: DX_MAX })).toBe(s);
          for (let i = 1; i <= k; i++) {
            const out = interpolate(a, b, i, k, s, BG, BG);
            const cols = blockColumns(out, BG)!;
            const expected = x0 + Math.round((s * i) / (k + 1));
            expect(Math.abs(cols[0] - expected)).toBeLessThanOrEqual(1);
            // The two translated copies can differ by 1 px of rounding, so the blended block is at most 1 px wider.
            expect(cols[1] - cols[0] + 1).toBeGreaterThanOrEqual(bw);
            expect(cols[1] - cols[0] + 1).toBeLessThanOrEqual(bw + 1);
          }
        },
      ),
      { numRuns: 40 },
    );
  });

  it("pairInBetweens: K0 for dx = 0, otherwise max(1, round(|dx| / 55) - 1) with half up", () => {
    expect(SCENE_INBETWEEN_FRAMES_FALLBACK).toBe(2);
    expect(pairInBetweens(0)).toBe(2);
    // The owner's measured shifts.
    expect([103, 162, 207, 184].map(pairInBetweens)).toEqual([1, 2, 3, 2]);
    expect(pairInBetweens(-207)).toBe(3);
    expect(pairInBetweens(1)).toBe(1);
    expect(pairInBetweens(82)).toBe(1); // 82 / 55 = 1.49 rounds to 1, clamped to 1
    expect(pairInBetweens(83)).toBe(1); // 1.51 rounds to 2, minus 1
    expect(pairInBetweens(137)).toBe(1); // 2.49 -> 2 -> 1
    expect(pairInBetweens(138)).toBe(2); // 2.51 -> 3 -> 2
    expect(pairInBetweens(Math.floor(PX_PER_FRAME * 2.5))).toBe(1); // 137.5 floors to 137
    expect(pairInBetweens(DX_MAX)).toBe(6); // 360 / 55 = 6.55 -> 7 -> 6
  });
  // Validates: Requirements 13.10, 13.16
  it("LP-9: the block moves about 55 px between consecutive images of a pair", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 16, max: 60 }),
        fc.integer({ min: 8, max: 24 }),
        fc.integer({ min: PX_PER_FRAME, max: DX_MAX }),
        fc.boolean(),
        (bw, bh, mag, negative) => {
          const W = 720;
          const c = { r: 250, g: 250, b: 250 };
          const sh = negative ? -mag : mag;
          const x0 = negative ? 380 : 100;
          const a = withBlock(flat(W, 48), x0, 10, bw, bh, c);
          const b = withBlock(flat(W, 48), x0 + sh, 10, bw, bh, c);
          expect(estimateShift(a, b, { dxMax: DX_MAX })).toBe(sh);
          const k = pairInBetweens(sh);
          const m = k + 1;
          const pos = [x0];
          for (let i = 1; i <= k; i++) pos.push(blockColumns(interpolate(a, b, i, k, sh, BG, BG), BG)![0]);
          pos.push(x0 + sh);
          for (let i = 1; i < pos.length; i++) {
            const step = Math.abs(pos[i]! - pos[i - 1]!);
            expect(step).toBeGreaterThanOrEqual(PX_PER_FRAME * 0.5 - 1);
            expect(step).toBeLessThanOrEqual(PX_PER_FRAME * 1.5 + 1);
          }
          expect(mag / m).toBeGreaterThanOrEqual(PX_PER_FRAME * 0.5);
          expect(mag / m).toBeLessThanOrEqual(PX_PER_FRAME * 1.5);
        },
      ),
      { numRuns: 60 },
    );
  });
  it("estimateShift is deterministic", () => {
    const a = withBlock(flat(720, 48), 100, 10, 30, 12, { r: 250, g: 250, b: 250 });
    const b = withBlock(flat(720, 48), 190, 10, 30, 12, { r: 250, g: 250, b: 250 });
    const first = estimateShift(a, b, { dxMax: DX_MAX });
    expect(first).toBe(90);
    expect(estimateShift(a, b, { dxMax: DX_MAX })).toBe(first);
    const w1 = warpHorizontal(a, 37, BG);
    expect([...warpHorizontal(a, 37, BG).data]).toEqual([...w1.data]);
  });

  it("ties choose the smaller |dx|, then the negative one", () => {
    // Identical flat frames: every shift has the same SAD, so dx = 0 wins (and the margin gives 0 anyway).
    expect(estimateShift(flat(40, 8), flat(40, 8), { dxMax: 16 })).toBe(0);
    // A block that is symmetric about both candidates: dx = +8 and dx = -8 explain b equally well.
    const c = { r: 255, g: 255, b: 255 };
    const a = withBlock(flat(80, 8), 32, 2, 8, 4, c);
    const b = withBlock(withBlock(flat(80, 8), 24, 2, 8, 4, c), 40, 2, 8, 4, c);
    // b has two blocks, 8 px either side of a's block. Shifting a left or right matches one of them equally.
    expect(estimateShift(a, b, { dxMax: 16 })).toBe(-8);
  });

  it("a pair that gains less than the margin falls back to 0", () => {
    // Large static texture plus a tiny moving dot: the best shift barely lowers the SAD.
    const base = noise(80, 16, [10, 200, 30, 255, 120, 60, 240, 90, 15, 170, 220, 5]);
    const c = { r: 255, g: 255, b: 255 };
    const a = withBlock(base, 10, 2, 2, 2, c);
    const b = withBlock(base, 14, 2, 2, 2, c);
    expect(estimateShift(a, b, { dxMax: 40 })).toBe(0);
  });

  it("roundDiv rounds half away from zero", () => {
    expect([roundDiv(1, 2), roundDiv(-1, 2), roundDiv(3, 3), roundDiv(5, 3), roundDiv(-5, 3), roundDiv(0, 3)]).toEqual([
      1, -1, 1, 2, -2, 0,
    ]);
  });

  it("buildLoop uses the cross-dissolve for a pair with no usable shift and is deterministic", async () => {
    const mk = (v: number) =>
      sharp({ create: { width: 16, height: 8, channels: 3, background: { r: v, g: 30, b: 90 } } }).png().toBuffer();
    const frames = [await mk(40), await mk(120)];
    const one = await buildLoopDetailed(frames);
    const two = await buildLoopDetailed(frames);
    expect(one.shifts).toEqual([0, 0, 0, 0, 0, 0]); // S = 2: 2S + 2 pairs, clean frames included
    expect(one.counts).toEqual([2, 2, 2, 2, 2, 2]);
    expect(one.frames.map((f) => f.toString("base64"))).toEqual(two.frames.map((f) => f.toString("base64")));
    expect(one.frames[1]!.equals(await dissolveFrames(frames[0]!, frames[1]!, 1, 2))).toBe(true);
  });
});
