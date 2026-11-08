import { describe, expect, it } from "vitest";
import fc from "fast-check";
import sharp from "sharp";
import { buildLoopDetailed, dissolveFrames, mirrorFrame } from "../scripts/scenes/loop";
import { PX_PER_FRAME, SCENE_INBETWEEN_FRAMES_FALLBACK } from "@phantomdeck/core";
import {
  DX_MAX,
  FOREGROUND_THRESHOLD,
  entryDistance,
  estimateShift,
  foregroundBox,
  blendWeight,
  interpolate,
  pairInBetweens,
  roundDiv,
  substituteShifts,
  slideIn,
  slideInCount,
  warpHorizontal,
} from "../scripts/scenes/motion";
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

const gray = (c: Rgb): number => (77 * c.r + 150 * c.g + 29 * c.b) >> 8;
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
        // the search works on luminance, so the block must differ from the background in luminance, not only in color
        rgb.filter((c) => Math.abs(gray(c) - gray(BG)) > 30),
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

  // Validates: Requirements 13.16
  it("LP-16: blendWeight is the narrow-window weight", () => {
    const table: Record<number, number[]> = {
      2: [128],
      3: [0, 256],
      4: [0, 128, 256],
      5: [0, 26, 230, 256],
      6: [0, 0, 128, 256, 256],
      7: [0, 0, 55, 201, 256, 256],
    };
    for (const [m, ws] of Object.entries(table)) {
      expect(Array.from({ length: Number(m) - 1 }, (_, n) => blendWeight(n + 1, Number(m)))).toEqual(ws);
    }
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 64 }), (m) => {
        let prev = -1;
        for (let i = 0; i <= m; i++) {
          const w = blendWeight(i, m);
          expect(Number.isInteger(w)).toBe(true);
          expect(w).toBeGreaterThanOrEqual(0);
          expect(w).toBeLessThanOrEqual(256);
          if (8 * i <= 3 * m) expect(w).toBe(0);
          if (8 * i >= 5 * m) expect(w).toBe(256);
          if (2 * i === m) expect(w).toBe(128);
          expect(w).toBeGreaterThanOrEqual(prev);
          prev = w;
          expect(w + blendWeight(m - i, m)).toBe(256);
        }
      }),
      { numRuns: 63 },
    );
  });

  it("a block that leaves the deck keeps its exact colour before the middle of the pair and is gone after it", () => {
    const color: Rgb = { r: 250, g: 30, b: 60 };
    const a = withBlock(flat(720, 12), 600, 2, 40, 8, color);
    const b = flat(720, 12);
    const k = 3; // m = 4: wB = 0, 128, 256
    const first = interpolate(a, b, 1, k, 60, BG, BG);
    const cols = blockColumns(first, BG)!;
    for (let x = cols[0]; x <= cols[1]; x++) {
      const o = (5 * 720 + x) * 4;
      expect([...first.data.slice(o, o + 3)]).toEqual([color.r, color.g, color.b]);
    }
    expect(blockColumns(interpolate(a, b, 3, k, 60, BG, BG), BG)).toBeUndefined();
    const again = interpolate(a, b, 1, k, 60, BG, BG);
    expect([...again.data]).toEqual([...first.data]); // determinism
  });

  it("pairInBetweens: K0 for dx = 0, otherwise max(1, round(|dx| / 44) - 1) with half up", () => {
    expect(SCENE_INBETWEEN_FRAMES_FALLBACK).toBe(2);
    expect(pairInBetweens(0)).toBe(2);
    // The owner's measured shifts.
    expect([103, 162, 207, 184].map(pairInBetweens)).toEqual([1, 3, 4, 3]);
    expect(pairInBetweens(-207)).toBe(4);
    expect(pairInBetweens(1)).toBe(1);
    expect(pairInBetweens(65)).toBe(1); // 65 / 44 = 1.48 rounds to 1, clamped to 1
    expect(pairInBetweens(66)).toBe(1); // 1.5 rounds to 2, minus 1
    expect(pairInBetweens(109)).toBe(1); // 2.48 -> 2 -> 1
    expect(pairInBetweens(110)).toBe(2); // 2.5 -> 3 -> 2
    expect(pairInBetweens(Math.floor(PX_PER_FRAME * 2.5))).toBe(2); // 110
    expect(pairInBetweens(DX_MAX)).toBe(7); // 360 / 44 = 8.18 -> 8 -> 7
  });
  // Validates: Requirements 13.10, 13.16
  it("LP-9: the block moves about 44 px between consecutive images of a pair", () => {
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

  it("buildLoop: clean frame first, uniform pairs get the dissolve or the entry, and the build is deterministic", async () => {
    const mk = (v: number) =>
      sharp({ create: { width: 16, height: 8, channels: 3, background: { r: v, g: 30, b: 90 } } }).png().toBuffer();
    const frames = [await mk(40), await mk(120)];
    const one = await buildLoopDetailed(frames);
    const two = await buildLoopDetailed(frames);
    expect(one.shifts).toEqual([0, 0, 0, 0, 0, 0]); // S = 2: 2S + 2 pairs, clean frames included
    // Entry pairs 0 and 3: the first frames equal the background (no foreground), so D = W = 16 and m = 1.
    expect(one.counts).toEqual([1, 2, 2, 1, 2, 2]);
    expect(one.entries).toEqual([
      { direction: "fromRight", distance: 16, count: 1 },
      { direction: "fromLeft", distance: 16, count: 1 },
    ]);
    expect(one.frames.map((f) => f.toString("base64"))).toEqual(two.frames.map((f) => f.toString("base64")));
    // pairStart = [0, 2, 5, 8, 10, 13]: pair 1 is the in-pass mirrored pair, a plain dissolve.
    const m0 = await mirrorFrame(frames[0]!);
    const m1 = await mirrorFrame(frames[1]!);
    expect(one.frames[3]!.equals(await dissolveFrames(m0, m1, 1, 2))).toBe(true);
  });
});

/** Scene-like frame: background, with a 24 px wide block of bright pixels from x0. */
const FG: Rgb = { r: 250, g: 250, b: 250 };
const scene = (x0: number, w = 24): Frame => withBlock(flat(720, 12), x0, 2, w, 8, FG);

describe("slide-in entry", () => {
  it("foregroundBox: strict threshold, undefined without foreground", () => {
    expect(FOREGROUND_THRESHOLD).toBe(48);
    expect(foregroundBox(flat(20, 4), BG, FOREGROUND_THRESHOLD)).toBeUndefined();
    const f = withBlock(flat(20, 4), 5, 1, 3, 2, FG);
    expect(foregroundBox(f, BG, FOREGROUND_THRESHOLD)).toEqual({ minX: 5, maxX: 7 });
    const edge = withBlock(flat(20, 4), 5, 1, 3, 2, { r: BG.r + 48, g: BG.g, b: BG.b }); // sum exactly 48: not foreground
    expect(foregroundBox(edge, BG, FOREGROUND_THRESHOLD)).toBeUndefined();
  });

  it("slideInCount follows the constant-speed rule", () => {
    expect(slideInCount(1)).toBe(1);
    expect(slideInCount(65)).toBe(1);
    expect(slideInCount(66)).toBe(1);
    expect(slideInCount(110)).toBe(2);
    expect(slideInCount(720)).toBe(roundDiv(720, PX_PER_FRAME) - 1);
  });

  it("entryDistance: mirrored W - minX, forward maxX + 1, clamped, W without foreground", () => {
    expect(entryDistance(scene(600), "fromRight", BG)).toBe(120);
    expect(entryDistance(scene(100), "fromLeft", BG)).toBe(124);
    expect(entryDistance(flat(720, 12), "fromRight", BG)).toBe(720);
    expect(entryDistance(flat(720, 12), "fromLeft", BG)).toBe(720);
    expect(entryDistance(scene(0, 720), "fromRight", BG)).toBe(720); // clamped to W
    expect(entryDistance(scene(719, 1), "fromRight", BG)).toBe(1);
  });

  // Validates: Requirements 13.20
  it("slide-in property: shifting back by the shift restores every column that was not uncovered", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 600 }),
        fc.integer({ min: 1, max: 100 }),
        fc.boolean(),
        fc.integer({ min: 1, max: 6 }),
        (x0, w, right, m) => {
          const dir = right ? "fromRight" : "fromLeft";
          const f = scene(x0, w);
          const d = entryDistance(f, dir, BG);
          const out = slideIn(f, dir, BG, m);
          expect(out.length).toBe(m);
          out.forEach((img, idx) => {
            const i = idx + 1;
            const shift = roundDiv(d * (m + 1 - i), m + 1);
            const back = warpHorizontal(img, right ? -shift : shift, BG);
            // columns that were pushed off the deck are gone; all others must match the original
            for (let y = 0; y < f.height; y++) {
              for (let x = 0; x < f.width; x++) {
                const covered = right ? x < f.width - shift : x >= shift;
                if (!covered) continue;
                const o = (y * f.width + x) * 4;
                expect([...back.data.slice(o, o + 3)]).toEqual([...f.data.slice(o, o + 3)]);
              }
            }
          });
        },
      ),
      { numRuns: 25 },
    );
  }, 30_000);

  // Validates: Requirements 13.20
  it("LP-12: the first image after the hold shows foreground only within one step of the entering edge", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 640 }), fc.integer({ min: 4, max: 80 }), fc.boolean(), (x0, w, right) => {
        const dir = right ? "fromRight" : "fromLeft";
        const f = scene(x0, w);
        const d = entryDistance(f, dir, BG);
        // the implied position at offset D has nothing inside the deck
        const m = slideInCount(d);
        const first = slideIn(f, dir, BG, m)[0]!;
        const box = foregroundBox(first, BG, FOREGROUND_THRESHOLD);
        const step = Math.ceil(d / (m + 1)) + 1;
        if (box !== undefined) {
          if (right) expect(box.minX).toBeGreaterThanOrEqual(720 - step);
          else expect(box.maxX).toBeLessThanOrEqual(step - 1);
        }
        // fully shifted by D: no foreground inside the deck
        const gone = warpHorizontal(f, right ? d : -d, BG);
        expect(foregroundBox(gone, BG, FOREGROUND_THRESHOLD)).toBeUndefined();
      }),
      { numRuns: 60 },
    );
  });

  // Validates: Requirements 13.20
  it("LP-13: the entry moves D / (m + 1) per image, within 0.5x to 1.5x PX_PER_FRAME", () => {
    for (let d = PX_PER_FRAME; d <= 720; d++) {
      const m = slideInCount(d);
      expect(d / (m + 1)).toBeGreaterThanOrEqual(PX_PER_FRAME * 0.5);
      expect(d / (m + 1)).toBeLessThanOrEqual(PX_PER_FRAME * 1.5);
    }
  });
});

// Validates: Requirements 13.11, 13.17
describe("LP-14: substituteShifts", () => {
  it("examples from the design", () => {
    expect(substituteShifts([-103, -162, -207, 0, -184])).toEqual([-103, -162, -207, -196, -184]);
    expect(substituteShifts([103, 162, 207, 0, 184])).toEqual([103, 162, 207, 196, 184]);
    expect(substituteShifts([0, 0, 0])).toEqual([0, 0, 0]);
    expect(substituteShifts([0, 100, 0])).toEqual([100, 100, 100]);
    expect(substituteShifts([])).toEqual([]);
  });

  it("a rejected 4th pair after three usable ones takes its one earlier neighbour", () => {
    expect(substituteShifts([-139, -234, -106, 0])).toEqual([-139, -234, -106, -106]);
  });
  it("a rejected pair at the start or the end takes the one neighbour", () => {
    expect(substituteShifts([0, 100, 200, 0])).toEqual([100, 100, 200, 200]);
    expect(substituteShifts([0, 0, 90, 0, 0])).toEqual([90, 90, 90, 90, 90]);
  });

  it("does not feed substituted values into each other (neighbours come from the input)", () => {
    expect(substituteShifts([100, 0, 0, 200])).toEqual([100, 150, 150, 200]);
  });

  // Within one pass the creatures move one way, so all usable shifts of a pass share a sign (opposite signs could
  // average to 0, for example [-308, 0, 308]).
  const shiftsArb = fc
    .tuple(
      fc.boolean(),
      fc.array(fc.oneof({ weight: 1, arbitrary: fc.constant(0) }, { weight: 2, arbitrary: fc.integer({ min: 1, max: 360 }) }), { maxLength: 12 }),
    )
    .map(([neg, xs]) => xs.map((v) => (neg && v !== 0 ? -v : v)));
  it("properties: same length, usable entries unchanged, no zero left, substitutes between neighbours, deterministic, idempotent", () => {
    fc.assert(
      fc.property(shiftsArb, (input) => {
        const copy = [...input];
        const out = substituteShifts(input);
        expect(input).toEqual(copy); // input not mutated
        expect(out.length).toBe(input.length);
        input.forEach((s, n) => {
          if (s !== 0) {
            expect(out[n]).toBe(s);
            return;
          }
          const prev = input.slice(0, n).reverse().find((v) => v !== 0);
          const next = input.slice(n + 1).find((v) => v !== 0);
          if (prev !== undefined && next !== undefined) {
            expect(out[n]).toBeGreaterThanOrEqual(Math.min(prev, next));
            expect(out[n]).toBeLessThanOrEqual(Math.max(prev, next));
          } else if (prev !== undefined || next !== undefined) {
            expect(out[n]).toBe(prev ?? next);
          } else {
            expect(out[n]).toBe(0);
          }
        });
        if (input.some((s) => s !== 0)) expect(out.every((s) => s !== 0)).toBe(true);
        expect(substituteShifts(input)).toEqual(out);
        expect(substituteShifts(out)).toEqual(out);
      }),
      { numRuns: 200 },
    );
  });
});

describe("buildLoopDetailed with substituted shifts", () => {
  const W = 1440; // wide enough that a shifted block never leaves the frame (that would lower the SAD and fake a match)
  const H = 24;
  const BLOCK = 8;
  const png = async (x0: number): Promise<Buffer> => {
    const f = withBlock(flat(W, H), x0, 6, BLOCK, 10, FG);
    const rgbData = Buffer.alloc(W * H * 3);
    for (let p = 0, q = 0; p < f.data.length; p += 4, q += 3) {
      rgbData[q] = f.data[p]!;
      rgbData[q + 1] = f.data[p + 1]!;
      rgbData[q + 2] = f.data[p + 2]!;
    }
    return sharp(rgbData, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  };
  const firstBlockColumn = async (buf: Buffer): Promise<number> => {
    const { data } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) {
        const o = (y * W + x) * 3;
        if (Math.abs(data[o]! - BG.r) + Math.abs(data[o + 1]! - BG.g) + Math.abs(data[o + 2]! - BG.b) > 20) return x;
      }
    }
    return -1;
  };

  it("a rejected middle pair interpolates with the substitute shift", async () => {
    // The middle pair moves 400 px, beyond DX_MAX, so it is rejected; its neighbours move 150 px.
    const res = await buildLoopDetailed([await png(500), await png(650), await png(1050), await png(1200)]);
    const { passShifts } = res;
    expect(passShifts[1]!.estimated).toEqual([150, 0, 150]);
    expect(passShifts[1]!.final).toEqual([150, 150, 150]);
    expect(passShifts[0]!.estimated).toEqual([-150, 0, -150]);
    expect(passShifts[0]!.final).toEqual([-150, -150, -150]);
    // Forward middle pair is base pair n = s + 3 = 7.
    const n = 7;
    expect(res.finalShifts[n]).toBe(150);
    expect(res.shifts[n]).toBe(0);
    const k = pairInBetweens(150);
    expect(res.counts[n]).toBe(k);
    const start = res.counts.slice(0, n).reduce((t, c) => t + 1 + c, 0);
    const m = k + 1;
    for (let i = 1; i <= k; i++) {
      const col = await firstBlockColumn(res.frames[start + i]!);
      // The substitute shift (150) does not match the real distance (400), so the two translated blocks do not
      // overlap. The narrow blend shows only the earlier frame's block before the middle and only the later one after.
      const expected = blendWeight(i, m) === 0 ? 650 + roundDiv(150 * i, m) : 1050 - roundDiv(150 * (m - i), m);
      expect(Math.abs(col - expected)).toBeLessThanOrEqual(1);
    }
  });

  it("a pass without a usable pair keeps the cross-dissolve with K0", async () => {
    const res = await buildLoopDetailed([await png(500), await png(910), await png(500)]);
    for (const p of res.passShifts) {
      expect(p.estimated).toEqual([0, 0]);
      expect(p.final).toEqual([0, 0]);
    }
    // S = 3: in-pass pairs are 1, 2 (mirrored) and 5, 6 (forward).
    for (const n of [1, 2, 5, 6]) expect(res.counts[n]).toBe(SCENE_INBETWEEN_FRAMES_FALLBACK);
  });
});

// ---- LP-15 helpers: independent references, written from the rules, not from the production code ----
const grayAt = (f: Frame, p: number): number => (77 * f.data[p * 4]! + 150 * f.data[p * 4 + 1]! + 29 * f.data[p * 4 + 2]!) >> 8;
function grayPlane(f: Frame): number[] {
  return Array.from({ length: f.width * f.height }, (_, p) => grayAt(f, p));
}
function cornerBg(g: number[], w: number, h: number): number {
  const c = [g[0]!, g[w - 1]!, g[(h - 1) * w]!, g[h * w - 1]!].sort((p, q) => p - q);
  return (c[1]! + c[2]!) >> 1;
}
/** Plain SAD with a per-pixel branch, rows 0, 4, 8, ... */
function refSad(a: number[], b: number[], w: number, h: number, d: number, bg: number): number {
  let t = 0;
  for (let y = 0; y < h; y += 4) {
    for (let x = 0; x < w; x++) {
      const sx = x - d;
      t += Math.abs((sx >= 0 && sx < w ? a[y * w + sx]! : bg) - b[y * w + x]!);
    }
  }
  return t;
}
/** Exhaustive minimum with the tie rule and the 5 percent margin. */
function bruteForce(a: Frame, b: Frame, dxMax: number): number {
  const w = a.width;
  const h = a.height;
  const ga = grayPlane(a);
  const gb = grayPlane(b);
  const bg = cornerBg(ga, w, h);
  const zero = refSad(ga, gb, w, h, 0, bg);
  let bd = 0;
  let bc = zero;
  for (let d = -Math.min(dxMax, w - 1); d <= Math.min(dxMax, w - 1); d++) {
    const c = refSad(ga, gb, w, h, d, bg);
    if (c < bc || (c === bc && (Math.abs(d) < Math.abs(bd) || (Math.abs(d) === Math.abs(bd) && d < bd)))) {
      bd = d;
      bc = c;
    }
  }
  return bd === 0 || bc * 100 > zero * 95 ? 0 : bd;
}
/** The old algorithm: 4x box-downscaled coarse search, then +-4 px refinement at full resolution. */
function coarseThenRefine(a: Frame, b: Frame, dxMax: number): number {
  const w = a.width;
  const h = a.height;
  const ga = grayPlane(a);
  const gb = grayPlane(b);
  const small = (g: number[]): { v: number[]; w: number; h: number } => {
    const sw = Math.ceil(w / 4);
    const sh = Math.ceil(h / 4);
    const v: number[] = [];
    for (let by = 0; by < sh; by++) {
      for (let bx = 0; bx < sw; bx++) {
        let s = 0;
        let n = 0;
        for (let y = by * 4; y < Math.min(h, by * 4 + 4); y++) {
          for (let x = bx * 4; x < Math.min(w, bx * 4 + 4); x++) {
            s += g[y * w + x]!;
            n++;
          }
        }
        v.push(Math.floor((2 * s + n) / (2 * n)));
      }
    }
    return { v, w: sw, h: sh };
  };
  const sa = small(ga);
  const sb = small(gb);
  const sad = (x: number[], y: number[], ww: number, hh: number, d: number, bg: number, step: number): number => {
    let t = 0;
    for (let r = 0; r < hh; r += step) for (let c = 0; c < ww; c++) t += Math.abs((c - d >= 0 && c - d < ww ? x[r * ww + c - d]! : bg) - y[r * ww + c]!);
    return t;
  };
  const sbg = cornerBg(sa.v, sa.w, sa.h);
  let cd = 0;
  let cc = Infinity;
  const cMax = Math.floor(dxMax / 4);
  for (let c = -cMax; c <= cMax; c++) {
    const cost = sad(sa.v, sb.v, sa.w, sa.h, c, sbg, 1);
    if (cost < cc || (cost === cc && Math.abs(c) < Math.abs(cd))) {
      cd = c;
      cc = cost;
    }
  }
  const bg = cornerBg(ga, w, h);
  const zero = refSad(ga, gb, w, h, 0, bg);
  let bd = 0;
  let bc = zero;
  for (let d = Math.max(-dxMax, cd * 4 - 4); d <= Math.min(dxMax, cd * 4 + 4); d++) {
    const c = refSad(ga, gb, w, h, d, bg);
    if (c < bc || (c === bc && Math.abs(d) < Math.abs(bd))) {
      bd = d;
      bc = c;
    }
  }
  return bd === 0 || bc * 100 > zero * 95 ? 0 : bd;
}
// Validates: Requirements 13.14, 13.15
describe("LP-15: estimateShift is exhaustive", () => {
  const W = 160;
  const H = 48;
  const blockArb = fc.record({
    w: fc.integer({ min: 4, max: 40 }),
    h: fc.integer({ min: 4, max: 40 }),
    y: fc.integer({ min: 0, max: 8 }),
    color: rgb,
    xa: fc.integer({ min: 0, max: 100 }),
    xb: fc.integer({ min: 0, max: 100 }),
  });
  it("(a) equals an independent brute-force minimum on random two-block pairs", () => {
    fc.assert(
      fc.property(rgb, blockArb, blockArb, (bgc, p, q) => {
        const draw = (useB: boolean): Frame => {
          let f = flat(W, H, bgc);
          for (const k of [p, q]) f = withBlock(f, Math.min(useB ? k.xb : k.xa, W - k.w), k.y, k.w, k.h, k.color);
          return f;
        };
        const a = draw(false);
        const b = draw(true);
        expect(estimateShift(a, b, { dxMax: 60 })).toBe(bruteForce(a, b, 60));
      }),
      { numRuns: 60 },
    );
  });
  it("(b) a large faint object plus a small high-contrast object: the coarse search misses the true minimum", () => {
    // Mid-grey background. The faint object (contrast 6) moves 22 px left. The small object is a 16x12 patch of
    // alternating white and black columns, so its mean equals the background: a 4x downscale erases it, while at full
    // resolution it is the strongest feature and moves 37 px left.
    const bgc: Rgb = { r: 128, g: 128, b: 128 };
    const make = (faintX: number, stripeX: number): Frame => {
      let f = withBlock(flat(W, H, bgc), faintX, 4, 60, 40, { r: 134, g: 134, b: 134 });
      for (let i = 0; i < 16; i += 2) {
        f = withBlock(f, stripeX + i, 20, 1, 12, { r: 255, g: 255, b: 255 });
        f = withBlock(f, stripeX + i + 1, 20, 1, 12, { r: 0, g: 0, b: 0 });
      }
      return f;
    };
    const a = make(50, 100);
    const b = make(28, 63);
    expect(bruteForce(a, b, 60)).toBe(-37);
    expect(estimateShift(a, b, { dxMax: 60 })).toBe(-37);
    // The reference of the old algorithm settles on the faint object's neighbourhood instead.
    expect(coarseThenRefine(a, b, 60)).toBe(-27);
  });
});
