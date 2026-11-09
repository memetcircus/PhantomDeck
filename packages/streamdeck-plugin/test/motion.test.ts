import { describe, expect, it } from "vitest";
import fc from "fast-check";
import sharp from "sharp";
import { buildLoopDetailed, dissolveFrames, mirrorFrame } from "../scripts/scenes/loop";
import { FAINT_FLOOR, FOREGROUND_THRESHOLD, PX_PER_FRAME, SCENE_INBETWEEN_FRAMES_FALLBACK } from "@phantomdeck/core";
import {
  BOUNDARY_GUARD,
  columnSegments,
  coverage,
  DX_MAX,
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
  SRC_A,
  SRC_B,
  SRC_BOTH,
  warpHorizontal,
} from "../scripts/scenes/motion";
import type { Frame, Rgb } from "../scripts/scenes/motion";
import { interpolate as frozenInterpolate } from "./fixtures/interpolate-5d475f6";
import { seamMeasures } from "./seam-step";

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

  it("a block that leaves the deck keeps its exact colour and its full width in every in-between and is cut only at the deck edge", () => {
    // Task 8.15 changed the rule this test checked (8.14: "gone after the middle", because the strip B leaves uncovered
    // was filled with the background). Now the columns that only A covers (from W + sB - BOUNDARY_GUARD) show A's pixels
    // unchanged whatever the weight is, so a block that overlaps them stays visible there and ends at the deck edge.
    const color: Rgb = { r: 250, g: 30, b: 60 };
    const k = 3; // m = 4: wB = 0, 128, 256
    const dx = 60;
    // Block well inside the deck: whole in every in-between (8.14 let it vanish after the middle; 8.16 does not).
    const inside = withBlock(flat(720, 12), 600, 2, 40, 8, color);
    const b = flat(720, 12);
    const first = interpolate(inside, b, 1, k, dx, BG, BG);
    const cols = blockColumns(first, BG)!;
    for (let x = cols[0]; x <= cols[1]; x++) {
      const o = (5 * 720 + x) * 4;
      expect([...first.data.slice(o, o + 3)]).toEqual([color.r, color.g, color.b]);
    }
    // Foreground priority (8.16): the block exists in A only, so it stays whole at full opacity after the middle too, at
    // the position of the translated A (sA = 45), and is not cut inside the deck.
    expect(blockColumns(interpolate(inside, b, 3, k, dx, BG, BG), BG)).toEqual([645, 684]);
    // Block that reaches into the A-only strip at the right: at i = 3 (wB = 256, sA = 45, sB = -15) it is at 705..744,
    // so it shows from 705 and is cut only at the deck edge 719.
    const edge = withBlock(flat(720, 12), 660, 2, 40, 8, color);
    const last = interpolate(edge, b, 3, k, dx, BG, BG);
    const lastCols = blockColumns(last, BG)!;
    expect(lastCols[0]).toBe(705); // the translated A, whole up to the deck edge (8.16)
    expect(lastCols[1]).toBe(719);
    const again = interpolate(inside, b, 1, k, dx, BG, BG);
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
      // overlap, and each is foreground in one frame only. Foreground priority (8.16) shows both at full opacity, whatever
      // the weight is, so the first block column is the earlier frame's block at its interpolated position.
      expect(Math.abs(col - (650 + roundDiv(150 * i, m)))).toBeLessThanOrEqual(1);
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

// ---- LP-17: coverage-aware compositing (task 8.15) ----
/** Horizontal flip of a raw frame. */
function mirrorRaw(f: Frame): Frame {
  const data = new Uint8Array(f.data.length);
  for (let y = 0; y < f.height; y++) {
    for (let x = 0; x < f.width; x++) {
      const s = (y * f.width + x) * 4;
      const o = (y * f.width + (f.width - 1 - x)) * 4;
      for (let c = 0; c < 4; c++) data[o + c] = f.data[s + c]!;
    }
  }
  return { ...f, data };
}

/** Block that is cut at the frame edges instead of wrapping into the next row. */
function clippedBlock(f: Frame, x0: number, y0: number, w: number, h: number, c: Rgb): Frame {
  const lo = Math.max(0, x0);
  const hi = Math.min(f.width, x0 + w);
  return hi > lo ? withBlock(f, lo, y0, hi - lo, h, c) : f;
}

const pixelAt = (f: Frame, x: number, y = 0): number[] => [...f.data.slice((y * f.width + x) * 4, (y * f.width + x) * 4 + 4)];

// Validates: Requirements 13.14, 13.16
describe("LP-17: coverage-aware compositing", () => {
  it("BOUNDARY_GUARD is 2 and coverage returns the half-open range of the translated frame", () => {
    expect(BOUNDARY_GUARD).toBe(2);
    expect(coverage(720, 0, 2)).toEqual({ from: 0, to: 720 });
    expect(coverage(720, 0, 0)).toEqual({ from: 0, to: 720 });
    expect(coverage(720, 100, 2)).toEqual({ from: 102, to: 720 });
    expect(coverage(720, 100, 0)).toEqual({ from: 100, to: 720 });
    expect(coverage(720, -100, 2)).toEqual({ from: 0, to: 618 });
    expect(coverage(720, -100, 0)).toEqual({ from: 0, to: 620 });
    // Empty ranges: from == to, never a negative width.
    expect(coverage(720, 719, 2)).toEqual({ from: 720, to: 720 });
    expect(coverage(720, 900, 2)).toEqual({ from: 720, to: 720 });
    expect(coverage(720, -900, 2)).toEqual({ from: 0, to: 0 });
  });

  it("coverage properties: inside [0, W], guard 0 is the geometric coverage, the guard only shrinks, mirror symmetric", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 800 }),
        fc.integer({ min: -900, max: 900 }),
        fc.integer({ min: 0, max: 6 }),
        (w, shift, guard) => {
          const c = coverage(w, shift, guard);
          expect(c.from).toBeGreaterThanOrEqual(0);
          expect(c.to).toBeLessThanOrEqual(w);
          expect(c.from).toBeLessThanOrEqual(c.to);
          const plain = coverage(w, shift, 0);
          const columns = Array.from({ length: w }, (_, x) => x).filter((x) => x - shift >= 0 && x - shift < w);
          expect(plain.to - plain.from).toBe(columns.length);
          if (columns.length > 0) expect(plain).toEqual({ from: columns[0], to: columns[columns.length - 1]! + 1 });
          expect(c.from).toBeGreaterThanOrEqual(plain.from);
          expect(c.to).toBeLessThanOrEqual(plain.to);
          if (shift === 0) expect(c).toEqual({ from: 0, to: w });
          // Mirror: flipping the deck turns the range [from, to) of shift s into [w - to, w - from) of shift -s.
          expect(coverage(w, -shift, guard)).toEqual({ from: w - c.to, to: w - c.from });
        },
      ),
      { numRuns: 300 },
    );
  });

  // Leaving right: A holds the whole block, B holds the same block cut by its right frame edge.
  const leaveArb = fc
    .record({
      bw: fc.integer({ min: 20, max: 80 }),
      pBOffset: fc.integer({ min: 1, max: 19 }), // columns of the block that B cuts off, below
      dx: fc.integer({ min: 40, max: 300 }),
      k: fc.integer({ min: 1, max: 3 }),
      left: fc.boolean(),
    })
    .map((r) => ({ ...r, pB: 720 - r.bw + r.pBOffset })) // B block starts at pB and is cut: pB + bw > 720
    .filter((r) => r.pB - r.dx >= 0 && r.pB - r.dx + r.bw <= 720);

  it("a block that leaves the deck on the right or on the left is cut only by the deck edge, for K = 1 to 3", () => {
    const color: Rgb = { r: 250, g: 30, b: 60 };
    fc.assert(
      fc.property(leaveArb, ({ bw, pB, dx, k, left }) => {
        const W = 720;
        const rightA = withBlock(flat(W, 12), pB - dx, 2, bw, 8, color);
        const rightB = clippedBlock(flat(W, 12), pB, 2, bw, 8, color);
        const a = left ? mirrorRaw(rightA) : rightA;
        const b = left ? mirrorRaw(rightB) : rightB;
        const shift = left ? -dx : dx;
        for (let i = 1; i <= k; i++) {
          const out = interpolate(a, b, i, k, shift, BG, BG);
          const cols = blockColumns(out, BG);
          expect(cols).toBeDefined();
          const [lo, hi] = cols!;
          // Either the block touches the leaving deck edge, or it lies fully inside the deck with its whole width
          // (the two translated copies can differ by 1 px of rounding, as in LP-7).
          const touches = left ? lo === 0 : hi === W - 1;
          if (!touches) {
            expect(hi - lo + 1).toBeGreaterThanOrEqual(bw);
            expect(hi - lo + 1).toBeLessThanOrEqual(bw + 1);
          }
          // No interior vertical edge: the block is one run of columns on its middle row.
          for (let x = lo; x <= hi; x++) expect(pixelAt(out, x, 5).slice(0, 3)).not.toEqual([BG.r, BG.g, BG.b]);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("a block that is inside both frames is not changed: it lands within 1 px of the interpolated position", () => {
    const color: Rgb = { r: 250, g: 30, b: 60 };
    fc.assert(
      fc.property(
        fc.integer({ min: 20, max: 80 }),
        fc.integer({ min: -250, max: 250 }).filter((s) => s !== 0),
        fc.integer({ min: 1, max: 3 }),
        (bw, s, k) => {
          const x0 = s > 0 ? 100 : 400;
          const a = withBlock(flat(720, 12), x0, 2, bw, 8, color);
          const b = withBlock(flat(720, 12), x0 + s, 2, bw, 8, color);
          for (let i = 1; i <= k; i++) {
            const [lo, hi] = blockColumns(interpolate(a, b, i, k, s, BG, BG), BG)!;
            expect(Math.abs(lo - (x0 + Math.round((s * i) / (k + 1))))).toBeLessThanOrEqual(1);
            expect(hi - lo + 1).toBeGreaterThanOrEqual(bw);
            expect(hi - lo + 1).toBeLessThanOrEqual(bw + 1);
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it("one covering frame is copied unchanged, both cover blends, and no background shows for |dx| <= DX_MAX", () => {
    // Every pixel is foreground in both frames (channels >= 100 against BG), so the weight decides (stage 2).
    const bytes = fc.array(fc.integer({ min: 100, max: 255 }), { minLength: 13, maxLength: 13 });
    fc.assert(
      fc.property(
        bytes,
        bytes,
        fc.integer({ min: 1, max: DX_MAX }),
        fc.boolean(),
        (ba, bb, mag, negative) => {
          const dx = negative ? -mag : mag;
          const k = 3; // m = 4: wB = 0, 128, 256
          const a = noise(720, 2, ba);
          const b = noise(720, 2, bb);
          const first = interpolate(a, b, 1, k, dx, BG, BG); // wB = 0
          const last = interpolate(a, b, 3, k, dx, BG, BG); // wB = 256
          const sA1 = roundDiv(dx * 1, 4);
          const sB3 = -roundDiv(dx * 1, 4);
          const sA3 = roundDiv(dx * 3, 4);
          const sB1 = -roundDiv(dx * 3, 4);
          for (let x = 0; x < 720; x++) {
            // wB = 0: every column that A covers shows A, the rest shows B alone.
            const inA1 = x >= coverage(720, sA1, BOUNDARY_GUARD).from && x < coverage(720, sA1, BOUNDARY_GUARD).to;
            expect(pixelAt(first, x)).toEqual(inA1 ? pixelAt(a, x - sA1) : pixelAt(b, x - sB1));
            // wB = 256: every column that B covers shows B, the rest shows A alone.
            const inB3 = x >= coverage(720, sB3, BOUNDARY_GUARD).from && x < coverage(720, sB3, BOUNDARY_GUARD).to;
            expect(pixelAt(last, x)).toEqual(inB3 ? pixelAt(b, x - sB3) : pixelAt(a, x - sA3));
          }
          // The background is never used here: other background colors give the same bytes.
          const other = interpolate(a, b, 2, k, dx, { r: 1, g: 2, b: 3 }, { r: 4, g: 5, b: 6 });
          expect([...other.data]).toEqual([...interpolate(a, b, 2, k, dx, BG, BG).data]);
        },
      ),
      { numRuns: 12 },
    );
  });

  it("uses the background only when neither frame covers a column (|dx| >= W)", () => {
    const a = flat(40, 3, { r: 10, g: 10, b: 10 });
    const b = flat(40, 3, { r: 20, g: 20, b: 20 });
    const bgA: Rgb = { r: 200, g: 100, b: 50 };
    const bgB: Rgb = { r: 50, g: 100, b: 200 };
    // k = 1, i = 1: wB = 128, so bgB; sA = 40 and sB = -40 leave nothing covered.
    const out = interpolate(a, b, 1, 1, 80, bgA, bgB);
    for (let p = 0; p < out.data.length; p += 4) expect([...out.data.slice(p, p + 4)]).toEqual([50, 100, 200, 255]);
    // k = 3, i = 1: wB = 0, so bgA.
    const early = interpolate(a, b, 1, 3, 160, bgA, bgB);
    for (let p = 0; p < early.data.length; p += 4) expect([...early.data.slice(p, p + 4)]).toEqual([200, 100, 50, 255]);
  });

  it("is mirror symmetric byte for byte, also where the guard exception and the background apply", () => {
    const bytes = fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 11, maxLength: 11 });
    fc.assert(
      fc.property(
        bytes,
        bytes,
        fc.integer({ min: 4, max: 24 }),
        fc.integer({ min: 1, max: 60 }),
        fc.boolean(),
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 1, max: 6 }),
        rgb,
        rgb,
        (ba, bb, w, mag, negative, k, iRaw, bgA, bgB) => {
          const dx = negative ? -mag : mag; // up to 60 on a 4 .. 24 px frame: |dx| >= W happens
          const i = 1 + ((iRaw - 1) % k);
          const a = noise(w, 3, ba);
          const b = noise(w, 3, bb);
          const direct = mirrorRaw(interpolate(a, b, i, k, dx, bgA, bgB));
          const flipped = interpolate(mirrorRaw(a), mirrorRaw(b), i, k, -dx, bgA, bgB);
          expect([...flipped.data]).toEqual([...direct.data]);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("is deterministic and leaves its inputs untouched", () => {
    const a = withBlock(flat(720, 12), 560, 2, 80, 8, { r: 250, g: 30, b: 60 });
    const b = clippedBlock(flat(720, 12), 680, 2, 80, 8, { r: 250, g: 30, b: 60 });
    const aCopy = [...a.data];
    const one = interpolate(a, b, 2, 3, 120, BG, BG);
    expect([...interpolate(a, b, 2, 3, 120, BG, BG).data]).toEqual([...one.data]);
    expect([...a.data]).toEqual(aCopy);
  });
});

// ---- LP-18: foreground priority in the both-covered columns (task 8.16) ----
const FG18: Rgb = { r: 250, g: 30, b: 60 };
const isFg = (p: number[], bg: Rgb): boolean =>
  Math.abs(p[0]! - bg.r) + Math.abs(p[1]! - bg.g) + Math.abs(p[2]! - bg.b) > FOREGROUND_THRESHOLD;

// Validates: Requirements 13.14, 13.16
describe("LP-18: foreground priority", () => {
  it("(a) in every both-covered column: exactly one foreground pixel wins, otherwise the weight blend", () => {
    const bytes = fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 31, maxLength: 31 });
    fc.assert(
      fc.property(
        bytes,
        bytes,
        rgb,
        rgb,
        fc.integer({ min: 40, max: 120 }),
        fc.integer({ min: 1, max: 34 }),
        fc.boolean(),
        fc.integer({ min: 1, max: 3 }),
        (ba, bb, bgA, bgB, w, mag, negative, k) => {
          const dx = negative ? -mag : mag;
          const a = noise(w, 2, ba);
          const b = noise(w, 2, bb);
          const m = k + 1;
          for (let i = 1; i <= k; i++) {
            const out = interpolate(a, b, i, k, dx, bgA, bgB);
            const sA = roundDiv(dx * i, m);
            const sB = -roundDiv(dx * (m - i), m);
            const cA = coverage(w, sA, BOUNDARY_GUARD);
            const cB = coverage(w, sB, BOUNDARY_GUARD);
            const wB = blendWeight(i, m);
            for (let x = Math.max(cA.from, cB.from); x < Math.min(cA.to, cB.to); x++) {
              const pa = pixelAt(a, x - sA, 1);
              const pb = pixelAt(b, x - sB, 1);
              const fa = isFg(pa, bgA);
              const fb = isFg(pb, bgB);
              const expected =
                fa && !fb
                  ? pa.slice(0, 3)
                  : fb && !fa
                    ? pb.slice(0, 3)
                    : [0, 1, 2].map((c) => ((256 - wB) * pa[c]! + wB * pb[c]! + 128) >> 8);
              expect(pixelAt(out, x, 1).slice(0, 3)).toEqual(expected);
            }
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it("(a) the weight does not matter when exactly one pixel is foreground (wB = 0 and wB = 256)", () => {
    // k = 3: i = 1 gives wB = 0 and i = 3 gives wB = 256. Block in A only, straddling nothing, both-covered columns.
    const a = withBlock(flat(720, 4), 300, 0, 40, 4, FG18);
    const b = flat(720, 4);
    for (const i of [1, 3]) {
      const sA = roundDiv(60 * i, 4);
      const cols = blockColumns(interpolate(a, b, i, 3, 60, BG, BG), BG)!;
      expect(cols).toEqual([300 + sA, 339 + sA]);
    }
  });

  it("(b) the threshold boundary: a summed difference of 48 is background, 49 is foreground", () => {
    expect(FOREGROUND_THRESHOLD).toBe(48);
    const bgA: Rgb = { r: 10, g: 20, b: 30 };
    const bgB: Rgb = { r: 200, g: 100, b: 50 };
    const at = (bg: Rgb, sum: number): Rgb => ({ r: bg.r + sum, g: bg.g, b: bg.b });
    const solid = (bg: Rgb, c: Rgb) => withBlock(flat(60, 2, bg), 0, 0, 60, 2, c);
    const T = FOREGROUND_THRESHOLD;
    // wB = 128 (k = 1, i = 1) so a blend is easy to tell from a copy.
    const px = (f: Frame) => pixelAt(f, 30, 1).slice(0, 3);
    const only = (aSum: number, bSum: number) =>
      px(interpolate(solid(bgA, at(bgA, aSum)), solid(bgB, { r: bgB.r - bSum, g: bgB.g, b: bgB.b }), 1, 1, 10, bgA, bgB));
    const pa = (sum: number) => [bgA.r + sum, bgA.g, bgA.b];
    const pb = (sum: number) => [bgB.r - sum, bgB.g, bgB.b];
    expect(only(T, T + 1)).toEqual(pb(T + 1)); // a at 48 is not foreground, b at 49 is: b wins
    expect(only(T + 1, T)).toEqual(pa(T + 1)); // a at 49 is foreground, b at 48 is not: a wins
    const blend = (x: number[], y: number[]) => [0, 1, 2].map((c) => (128 * x[c]! + 128 * y[c]! + 128) >> 8);
    expect(only(T, T)).toEqual(blend(pa(T), pb(T))); // neither: weight
    expect(only(T + 1, T + 1)).toEqual(blend(pa(T + 1), pb(T + 1))); // both: weight
  });

  it("(c) a block present in one frame only and straddling the seam keeps its full width, for K = 1 to 3", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 20, max: 80 }),
        fc.integer({ min: 20, max: 300 }),
        fc.integer({ min: 1, max: 3 }),
        fc.boolean(), // false: the block is in A only (leaving), true: in B only (entering)
        fc.boolean(), // mirror: leaves or enters on the other side
        (bw, mag, k, inB, left) => {
          const W = 720;
          const m = k + 1;
          for (let i = 1; i <= k; i++) {
            // Work with dx > 0 and mirror the frames afterwards.
            const sA = roundDiv(mag * i, m);
            const sB = -roundDiv(mag * (m - i), m);
            const seam = inB ? coverage(W, sA, BOUNDARY_GUARD).from : coverage(W, sB, BOUNDARY_GUARD).to;
            const shift = inB ? sB : sA;
            const x0 = seam - shift - Math.floor(bw / 2); // translated block covers [seam - bw/2, seam + bw/2)
            if (x0 < 0 || x0 + bw > W) continue;
            const block = withBlock(flat(W, 6), x0, 1, bw, 4, FG18);
            let a = inB ? flat(W, 6) : block;
            let b = inB ? block : flat(W, 6);
            if (left) {
              a = mirrorRaw(a);
              b = mirrorRaw(b);
            }
            const lo = x0 + shift;
            const hi = lo + bw - 1;
            const want: [number, number] = left ? [W - 1 - Math.min(hi, W - 1), W - 1 - Math.max(lo, 0)] : [Math.max(lo, 0), Math.min(hi, W - 1)];
            const out = interpolate(a, b, i, k, left ? -mag : mag, BG, BG);
            expect(blockColumns(out, BG)).toEqual(want);
            for (let x = want[0]; x <= want[1]; x++) expect(pixelAt(out, x, 2).slice(0, 3)).toEqual([FG18.r, FG18.g, FG18.b]);
          }
        },
      ),
      { numRuns: 120 },
    );
  });

  it("(d) a misaligned sprite present in both frames shows the union silhouette; an aligned one stays one block", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 20, max: 60 }),
        fc.integer({ min: 20, max: 100 }),
        fc.integer({ min: -30, max: 30 }),
        fc.integer({ min: 1, max: 3 }),
        (bw, dx, d, k) => {
          const m = k + 1;
          const xa = 250;
          const xb = xa + dx + d;
          const a = withBlock(flat(720, 6), xa, 1, bw, 4, FG18);
          const b = withBlock(flat(720, 6), xb, 1, bw, 4, FG18);
          for (let i = 1; i <= k; i++) {
            const la = xa + roundDiv(dx * i, m);
            const lb = xb - roundDiv(dx * (m - i), m);
            const out = interpolate(a, b, i, k, dx, BG, BG);
            for (let x = 0; x < 720; x++) {
              const inUnion = (x >= la && x < la + bw) || (x >= lb && x < lb + bw);
              expect(pixelAt(out, x, 2).slice(0, 3).join() !== [BG.r, BG.g, BG.b].join()).toBe(inUnion);
            }
            const offset = Math.abs(lb - la);
            if (offset <= 1) {
              const [lo, hi] = blockColumns(out, BG)!;
              expect(hi - lo + 1).toBeLessThanOrEqual(bw + 1);
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it("(e) dx = 0 is the plain cross-dissolve, also with foreground in one frame only", () => {
    const a = withBlock(flat(40, 3), 5, 0, 10, 3, FG18);
    const b = flat(40, 3);
    for (const k of [1, 2, 3]) {
      for (let i = 1; i <= k; i++) {
        const m = k + 1;
        const out = interpolate(a, b, i, k, 0, BG, BG);
        const o = (1 * 40 + 7) * 4;
        expect(out.data[o]).toBe(Math.floor((FG18.r * (m - i) + BG.r * i + Math.floor(m / 2)) / m));
      }
    }
  });

  it("(f) is mirror symmetric byte for byte and deterministic", () => {
    const bytes = fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 31, maxLength: 31 });
    fc.assert(
      fc.property(bytes, bytes, rgb, rgb, fc.integer({ min: 8, max: 60 }), fc.integer({ min: 1, max: 40 }), fc.boolean(), fc.integer({ min: 1, max: 3 }), (ba, bb, bgA, bgB, w, mag, negative, k) => {
        const dx = negative ? -mag : mag;
        const a = noise(w, 2, ba);
        const b = noise(w, 2, bb);
        for (let i = 1; i <= k; i++) {
          const direct = interpolate(a, b, i, k, dx, bgA, bgB);
          expect([...interpolate(a, b, i, k, dx, bgA, bgB).data]).toEqual([...direct.data]);
          const flipped = interpolate(mirrorRaw(a), mirrorRaw(b), i, k, -dx, bgA, bgB);
          expect([...flipped.data]).toEqual([...mirrorRaw(direct).data]);
        }
      }),
      { numRuns: 150 },
    );
  });
});

// ---------------------------------------------------------------------------------------------------------
// LP-21: soft seam weight (R13.26, task 8.22)
// ---------------------------------------------------------------------------------------------------------
const SB_BG: Rgb = { r: 40, g: 20, b: 70 };
const dist21 = (p: ArrayLike<number>, bg: Rgb): number => Math.abs(p[0]! - bg.r) + Math.abs(p[1]! - bg.g) + Math.abs(p[2]! - bg.b);
/** A pixel at exactly summed distance d from bg, spread over the channels (bg channels must leave room). */
const atDistance = (bg: Rgb, d: number): Rgb => {
  const q = Math.floor(d / 3);
  return { r: bg.r + q + (d - 3 * q), g: bg.g + q, b: bg.b + q };
};
const solid21 = (bg: Rgb, c: Rgb, width = 60): Frame => withBlock(flat(width, 2, bg), 0, 0, width, 2, c);
const clamp8 = (v: number): number => Math.min(255, Math.max(0, v));
/** A frame whose pixels are the background plus small or large offsets, so none, faint and clear pixels all occur. */
function nearBg(width: number, height: number, bg: Rgb, deltas: number[]): Frame {
  const data = new Uint8Array(width * height * 4);
  const bgc = [bg.r, bg.g, bg.b];
  for (let p = 0; p < width * height; p++) {
    for (let c = 0; c < 3; c++) data[p * 4 + c] = clamp8(bgc[c]! + deltas[(p * 3 + c) % deltas.length]!);
    data[p * 4 + 3] = 255;
  }
  return { width, height, data };
}
const deltaArb = fc.array(fc.oneof({ weight: 3, arbitrary: fc.integer({ min: -3, max: 3 }) }, { weight: 3, arbitrary: fc.integer({ min: -30, max: 30 }) }, { weight: 1, arbitrary: fc.integer({ min: -120, max: 120 }) }), {
  minLength: 47,
  maxLength: 47,
});
const bgArb21 = fc.record({ r: fc.integer({ min: 20, max: 235 }), g: fc.integer({ min: 20, max: 235 }), b: fc.integer({ min: 20, max: 235 }) });
const sameBytes = (x: Frame, y: Frame): boolean => Buffer.from(x.data).equals(Buffer.from(y.data));
const blend21 = (pa: ArrayLike<number>, pb: ArrayLike<number>, wB: number): number[] => [0, 1, 2].map((c) => ((256 - wB) * pa[c]! + wB * pb[c]! + 128) >> 8);

// Validates: Requirements 13.26, 13.16, 13.23
describe("LP-21: soft seam weight", () => {
  it("(a) the none / faint / clear boundaries at FAINT_FLOOR and FOREGROUND_THRESHOLD, for wB = 0, 128 and 256", () => {
    const F = FAINT_FLOOR;
    const T = FOREGROUND_THRESHOLD;
    for (const [k, i] of [[1, 1], [3, 1], [3, 2], [3, 3]] as const) {
      const wB = blendWeight(i, k + 1);
      const at = (aD: number, bD: number): number[] =>
        pixelAt(interpolate(solid21(SB_BG, atDistance(SB_BG, aD)), solid21(SB_BG, atDistance(SB_BG, bD)), i, k, 10, SB_BG, SB_BG, true), 30, 1).slice(0, 3);
      const pa = (d: number): number[] => Object.values(atDistance(SB_BG, d));
      const blend = (aD: number, bD: number): number[] => blend21(pa(aD), pa(bD), wB);
      // none / none at the floor: blended; one beyond the floor: that pixel, whatever the weight
      expect(at(F, 0)).toEqual(blend(F, 0));
      expect(at(F + 1, 0)).toEqual(pa(F + 1));
      expect(at(0, F + 1)).toEqual(pa(F + 1));
      expect(at(0, F)).toEqual(blend(0, F));
      // faint / none at the threshold: still faint, so taken; one more is clear, also taken
      expect(at(T, 0)).toEqual(pa(T));
      expect(at(T + 1, 0)).toEqual(pa(T + 1));
      // faint / faint is blended; clear / faint takes the clear pixel (48 is faint, 49 is clear)
      expect(at(T, F + 1)).toEqual(blend(T, F + 1));
      expect(at(T + 1, F + 1)).toEqual(pa(T + 1));
      expect(at(F + 1, T + 1)).toEqual(pa(T + 1));
      // clear / clear is blended
      expect(at(T + 1, T + 1)).toEqual(blend(T + 1, T + 1));
    }
  });

  it("(b) every both-covered column: clear wins, else the one pixel beyond FAINT_FLOOR, else the weight blend", () => {
    const seen = { clear: 0, faintPick: 0, blend: 0 };
    const wbSeen = new Set<number>();
    fc.assert(
      fc.property(deltaArb, deltaArb, bgArb21, bgArb21, fc.integer({ min: 1, max: DX_MAX }), fc.boolean(), fc.integer({ min: 1, max: 3 }), (da, db, bgA, bgB, mag, negative, k) => {
        const dx = negative ? -mag : mag;
        const W = 720;
        const a = nearBg(W, 2, bgA, da);
        const b = nearBg(W, 2, bgB, db.map((v) => -v));
        const m = k + 1;
        for (let i = 1; i <= k; i++) {
          const out = interpolate(a, b, i, k, dx, bgA, bgB, true);
          const sA = roundDiv(dx * i, m);
          const sB = -roundDiv(dx * (m - i), m);
          const cA = coverage(W, sA, BOUNDARY_GUARD);
          const cB = coverage(W, sB, BOUNDARY_GUARD);
          const wB = blendWeight(i, m);
          wbSeen.add(wB);
          for (let x = Math.max(cA.from, cB.from); x < Math.min(cA.to, cB.to); x++) {
            const pa = pixelAt(a, x - sA, 1);
            const pb = pixelAt(b, x - sB, 1);
            const dA = dist21(pa, bgA);
            const dB = dist21(pb, bgB);
            const clearA = dA > FOREGROUND_THRESHOLD;
            const clearB = dB > FOREGROUND_THRESHOLD;
            let expected: number[];
            if (clearA !== clearB) {
              expected = (clearA ? pa : pb).slice(0, 3);
              seen.clear++;
            } else if (!clearA && (dA > FAINT_FLOOR) !== (dB > FAINT_FLOOR)) {
              expected = (dA > FAINT_FLOOR ? pa : pb).slice(0, 3);
              seen.faintPick++;
            } else {
              expected = blend21(pa, pb, wB);
              seen.blend++;
            }
            expect(pixelAt(out, x, 1).slice(0, 3)).toEqual(expected);
          }
        }
      }),
      { numRuns: 120 },
    );
    // the generator reaches all three branches and the extreme weights
    expect(seen.clear).toBeGreaterThan(0);
    expect(seen.faintPick).toBeGreaterThan(0);
    expect(seen.blend).toBeGreaterThan(0);
    expect(wbSeen.has(0) && wbSeen.has(256)).toBe(true);
  });

  /** A flat background pair with a faint trail (distance 13 to 48, column steps up to 6) in one frame only, centred on the one-frame boundary. */
  function trailPair(inB: boolean, dx: number, k: number, i: number, base: number, steps: number[], H: number) {
    const W = 720;
    const m = k + 1;
    const sA = roundDiv(dx * i, m);
    const sB = -roundDiv(dx * (m - i), m);
    const want = inB ? SRC_B : SRC_A;
    const seg = columnSegments(W, sA, sB).find((s) => s.source === want)!;
    const sX = inB ? sB : sA;
    // the covering frame's column next to the boundary, from the both-covered side
    const edge = dx > 0 === !inB ? seg.from : seg.to - 1;
    const mid = edge - sX;
    const x0 = mid - Math.floor(steps.length / 2);
    const trail = flat(W, H, SB_BG);
    let d = base;
    steps.forEach((st, j) => {
      d = Math.min(FOREGROUND_THRESHOLD, Math.max(FAINT_FLOOR + 1, d + st));
      const c = atDistance(SB_BG, d);
      for (let y = 0; y < H; y++) {
        const o = (y * W + x0 + j) * 4;
        trail.data[o] = c.r;
        trail.data[o + 1] = c.g;
        trail.data[o + 2] = c.b;
      }
    });
    return { a: inB ? flat(W, H, SB_BG) : trail, b: inB ? trail : flat(W, H, SB_BG), sA, sB, x0, W };
  }

  it("(c) seam step limit on the faint trail pair: trail in A only and in B only, both directions, |dx| 60 to DX_MAX, k 1 to 3, every i", () => {
    const stepsArb = fc.array(fc.integer({ min: -6, max: 6 }), { minLength: 100, maxLength: 100 });
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.integer({ min: 60, max: DX_MAX }),
        fc.boolean(),
        fc.integer({ min: 1, max: 3 }),
        fc.integer({ min: FAINT_FLOOR + 1, max: FOREGROUND_THRESHOLD }),
        stepsArb,
        fc.integer({ min: 100, max: 130 }),
        (inB, mag, negative, k, base, steps, H) => {
          const dx = negative ? -mag : mag;
          for (let i = 1; i <= k; i++) {
            const { a, b, sA, sB } = trailPair(inB, dx, k, i, base, steps, H);
            const out = interpolate(a, b, i, k, dx, SB_BG, SB_BG, true);
            const measures = seamMeasures(out, a, b, sA, sB);
            expect(measures.some((m) => m.source === (inB ? "B" : "A"))).toBe(true);
            for (const m of measures) {
              expect(m.sumSeam, `i=${i} boundary c1=${m.c1} c2=${m.c2} source ${m.source} sumRef=${m.sumRef}`).toBeLessThanOrEqual(m.limit);
            }
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it("(c) the worked example: trail pixel (70, 20, 70) over (40, 20, 70), k = 3: steps 0, 15, 30 with the switch off, 0, 0, 0 with it on", () => {
    const TRAIL: Rgb = { r: 70, g: 20, b: 70 };
    const H = 150;
    const dx = 100;
    const k = 3;
    const stepsAt = (inB: boolean, soft: boolean): number[] =>
      [1, 2, 3].map((i) => {
        const sA = roundDiv(dx * i, k + 1);
        const sB = -roundDiv(dx * (k + 1 - i), k + 1);
        const seg = columnSegments(720, sA, sB).find((s) => s.source === (inB ? SRC_B : SRC_A))!;
        const mid = (inB ? seg.to - 1 : seg.from) - (inB ? sB : sA);
        const block = withBlock(flat(720, H, SB_BG), mid - 30, 0, 60, H, TRAIL);
        const a = inB ? flat(720, H, SB_BG) : block;
        const b = inB ? block : flat(720, H, SB_BG);
        const out = interpolate(a, b, i, k, dx, SB_BG, SB_BG, soft);
        const own = seamMeasures(out, a, b, sA, sB).filter((m) => m.source === (inB ? "B" : "A"));
        expect(own).toHaveLength(1);
        expect(own[0]!.sumRef).toBe(0); // flat trail: S_ref = 0, so the limit is 2 x 6
        expect(own[0]!.limit).toBe(2 * 6 * H);
        return own[0]!.sumSeam / H;
      });
    // trail in A only: the A-only strip is at the right for dx > 0, wB = 0, 128, 256
    const offA = stepsAt(false, false);
    expect(offA).toEqual([0, 15, 30]);
    expect(offA.filter((v) => v > 12).length).toBeGreaterThanOrEqual(2);
    expect(stepsAt(false, true)).toEqual([0, 0, 0]);
    // the mirrored fixture, trail in B only: the same steps on the other seam, in the reverse order of i
    const offB = stepsAt(true, false);
    expect(offB).toEqual([30, 15, 0]);
    expect(stepsAt(true, true)).toEqual([0, 0, 0]);
  });

  it("(c) control: with the switch off the trail fixture breaks the limit (the fixture is sensitive)", () => {
    const steps = Array.from({ length: 100 }, () => 0);
    let exceeded = 0;
    for (const dx of [-200, 200]) {
      for (const inB of [false, true]) {
        for (let i = 1; i <= 3; i++) {
          const { a, b, sA, sB } = trailPair(inB, dx, 3, i, 30, steps, 100);
          const measures = seamMeasures(interpolate(a, b, i, 3, dx, SB_BG, SB_BG, false), a, b, sA, sB);
          exceeded += measures.filter((m) => m.sumSeam > m.limit).length;
        }
      }
    }
    expect(exceeded).toBeGreaterThan(0);
  });

  it("(d) a clear pixel in one frame, and every dx = 0 call, are unchanged by the switch", () => {
    fc.assert(
      fc.property(deltaArb, deltaArb, bgArb21, bgArb21, fc.integer({ min: 8, max: 80 }), fc.integer({ min: -100, max: 100 }), fc.integer({ min: 1, max: 3 }), (da, db, bgA, bgB, w, dx, k) => {
        const a = nearBg(w, 2, bgA, da);
        const b = nearBg(w, 2, bgB, db);
        const m = k + 1;
        for (let i = 1; i <= k; i++) {
          const on = interpolate(a, b, i, k, dx, bgA, bgB, true);
          const off = interpolate(a, b, i, k, dx, bgA, bgB, false);
          if (dx === 0) {
            expect(sameBytes(on, off)).toBe(true);
            continue;
          }
          const sA = roundDiv(dx * i, m);
          const sB = -roundDiv(dx * (m - i), m);
          // columnSegments includes the guard exception (a column left uncovered by the guard is recomputed without it)
          const segments = columnSegments(w, sA, sB);
          for (let x = 0; x < w; x++) {
            const both = segments.some((seg) => seg.source === SRC_BOTH && x >= seg.from && x < seg.to);
            if (both) {
              const dA = dist21(pixelAt(a, x - sA, 1), bgA);
              const dB = dist21(pixelAt(b, x - sB, 1), bgB);
              // only a faint / none pair may differ
              if (dA <= FOREGROUND_THRESHOLD && dB <= FOREGROUND_THRESHOLD && dA > FAINT_FLOOR !== dB > FAINT_FLOOR) continue;
            }
            expect(pixelAt(on, x, 1)).toEqual(pixelAt(off, x, 1));
          }
        }
      }),
      { numRuns: 150 },
    );
  });

  it("(e) without the argument and with false, interpolate is byte-identical to the frozen copy of commit 5d475f6", () => {
    fc.assert(
      fc.property(deltaArb, deltaArb, bgArb21, bgArb21, fc.integer({ min: 8, max: 80 }), fc.integer({ min: -120, max: 120 }), fc.integer({ min: 1, max: 4 }), (da, db, bgA, bgB, w, dx, k) => {
        const a = nearBg(w, 3, bgA, da);
        const b = nearBg(w, 3, bgB, db);
        for (let i = 1; i <= k; i++) {
          const frozen = frozenInterpolate(a, b, i, k, dx, bgA, bgB);
          expect(sameBytes(interpolate(a, b, i, k, dx, bgA, bgB), frozen)).toBe(true);
          expect(sameBytes(interpolate(a, b, i, k, dx, bgA, bgB, false), frozen)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("(f) is mirror symmetric byte for byte and deterministic with the switch on", () => {
    fc.assert(
      fc.property(deltaArb, deltaArb, bgArb21, bgArb21, fc.integer({ min: 8, max: 80 }), fc.integer({ min: -100, max: 100 }), fc.integer({ min: 1, max: 3 }), (da, db, bgA, bgB, w, dx, k) => {
        const a = nearBg(w, 2, bgA, da);
        const b = nearBg(w, 2, bgB, db);
        for (let i = 1; i <= k; i++) {
          const direct = interpolate(a, b, i, k, dx, bgA, bgB, true);
          expect(sameBytes(interpolate(a, b, i, k, dx, bgA, bgB, true), direct)).toBe(true);
          const flipped = interpolate(mirrorRaw(a), mirrorRaw(b), i, k, -dx, bgA, bgB, true);
          expect(sameBytes(flipped, mirrorRaw(direct))).toBe(true);
        }
      }),
      { numRuns: 150 },
    );
  });

  it("(g) two none pixels and two faint pixels are blended as before", () => {
    const F = FAINT_FLOOR;
    const T = FOREGROUND_THRESHOLD;
    for (const [aD, bD] of [[5, 0], [F, F], [0, 3], [F + 8, F + 20], [T, F + 1], [T, T]] as const) {
      const a = solid21(SB_BG, atDistance(SB_BG, aD));
      const b = solid21(SB_BG, atDistance(SB_BG, bD));
      for (const [k, i] of [[1, 1], [3, 2]] as const) {
        const on = interpolate(a, b, i, k, 10, SB_BG, SB_BG, true);
        const off = interpolate(a, b, i, k, 10, SB_BG, SB_BG, false);
        expect(sameBytes(on, off)).toBe(true);
        expect(pixelAt(on, 30, 1).slice(0, 3)).toEqual(blend21(Object.values(atDistance(SB_BG, aD)), Object.values(atDistance(SB_BG, bD)), blendWeight(i, k + 1)));
      }
    }
  });
});
