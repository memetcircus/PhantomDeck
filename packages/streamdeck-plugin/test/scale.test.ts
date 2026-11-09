import { describe, expect, it } from "vitest";
import fc from "fast-check";
import sharp from "sharp";
import { measureBackground } from "../scripts/scenes/background";
import { interpolate, roundDiv } from "../scripts/scenes/motion";
import type { Frame, Rgb } from "../scripts/scenes/motion";
import { EDGE_CUT_RUN_MIN, EDGE_CUT_TOLERANCE, GROUP_FOREGROUND_THRESHOLD } from "../scripts/scenes/limits";
import { FOREGROUND_THRESHOLD } from "@phantomdeck/core";
import {
  edgeFadeWeight,
  fadeEdges,
  foregroundRows,
  groupHeight,
  marginFill,
  medianGroupHeight,
  overlapWeight,
  resampleArea,
  scaleFrame,
  scaleSceneFrame,
  sceneGeometry,
} from "../scripts/scenes/scale";
import type { SceneGeometry } from "../scripts/scenes/scale";

const PNG = { compressionLevel: 9, adaptiveFiltering: false, palette: false, progressive: false };

function solid(width: number, height: number, c: Rgb): Frame {
  const data = new Uint8Array(width * height * 4);
  for (let p = 0; p < data.length; p += 4) {
    data[p] = c.r;
    data[p + 1] = c.g;
    data[p + 2] = c.b;
    data[p + 3] = 255;
  }
  return { width, height, data };
}

function row(values: number[]): Frame {
  const data = new Uint8Array(values.length * 4);
  values.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  return { width: values.length, height: 1, data };
}

function column(values: number[]): Frame {
  const data = new Uint8Array(values.length * 4);
  values.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  return { width: 1, height: values.length, data };
}

const rgbArb: fc.Arbitrary<Rgb> = fc.record({ r: fc.integer({ min: 0, max: 255 }), g: fc.integer({ min: 0, max: 255 }), b: fc.integer({ min: 0, max: 255 }) });
const permilleArb = fc.integer({ min: 1, max: 1000 });

function frameArb(min: number, max: number): fc.Arbitrary<Frame> {
  return fc
    .tuple(fc.integer({ min, max }), fc.integer({ min, max }))
    .chain(([width, height]) =>
      fc.uint8Array({ minLength: width * height * 4, maxLength: width * height * 4 }).map((data) => ({ width, height, data })),
    );
}

function px(f: Frame, x: number, y: number): number[] {
  const p = (y * f.width + x) * 4;
  return [f.data[p]!, f.data[p + 1]!, f.data[p + 2]!, f.data[p + 3]!];
}

describe("LP-19(a) sceneGeometry", () => {
  it("scale 1.0 is the identity geometry", () => {
    expect(sceneGeometry(1.0)).toEqual({
      permille: 1000, frameWidth: 720, frameHeight: 432, width: 720, height: 432, left: 0, rightMargin: 0, top: 0,
    });
  });

  it("scale 0.90 is 648 x 389, left 36, right margin 36, top 43", () => {
    const g = sceneGeometry(0.9);
    expect(g).toMatchObject({ permille: 900, width: 648, height: 389, left: 36, rightMargin: 36, top: 43 });
  });

  it("an odd leftover column goes to the right margin", () => {
    // 720 * 0.999 = 719.28 -> 719 wide, one leftover column.
    const g = sceneGeometry(0.999);
    expect(g.width).toBe(719);
    expect(g.left).toBe(0);
    expect(g.rightMargin).toBe(1);
  });

  it("holds the geometry rules for every per-mille from 1 to 1000", () => {
    fc.assert(
      fc.property(permilleArb, (p) => {
        const g = sceneGeometry(p / 1000);
        expect(g.permille).toBe(p);
        expect(g.width).toBe(roundDiv(720 * p, 1000));
        expect(g.height).toBe(roundDiv(432 * p, 1000));
        expect(g.left + g.width + g.rightMargin).toBe(720);
        expect(g.rightMargin - g.left).toBeGreaterThanOrEqual(0);
        expect(g.rightMargin - g.left).toBeLessThanOrEqual(1);
        expect(g.top + g.height).toBe(432);
      }),
      { numRuns: 1000 },
    );
  });

  it("throws for 0, negative, above 1, NaN and more than three decimals", () => {
    for (const bad of [0, -0.5, 1.001, 2, Number.NaN, 0.0005, 0.8001, 0.1234]) {
      expect(() => sceneGeometry(bad), String(bad)).toThrow();
    }
  });
});

describe("LP-19(b) output size", () => {
  it("scaleFrame returns a frame of the input size for any frame and valid scale", () => {
    fc.assert(
      fc.property(frameArb(8, 64), permilleArb, rgbArb, (frame, p, fill) => {
        const geo = sceneGeometry(p / 1000, frame.width, frame.height);
        const out = scaleFrame(frame, geo, fill);
        expect(out.width).toBe(frame.width);
        expect(out.height).toBe(frame.height);
        expect(out.data.length).toBe(frame.data.length);
      }),
      { numRuns: 60 },
    );
  });

  it("rejects a frame whose size differs from the geometry", () => {
    expect(() => scaleFrame(solid(10, 10, { r: 1, g: 2, b: 3 }), sceneGeometry(0.5, 20, 20), { r: 0, g: 0, b: 0 })).toThrow();
  });
});

describe("LP-19(c) no-op at 1.0", () => {
  it("scaleFrame with the identity geometry returns the pixels unchanged, also with alpha not 255", () => {
    fc.assert(
      fc.property(frameArb(8, 64), rgbArb, (frame, fill) => {
        const out = scaleFrame(frame, sceneGeometry(1.0, frame.width, frame.height), fill);
        expect(Array.from(out.data)).toEqual(Array.from(frame.data));
      }),
      { numRuns: 30 },
    );
  });

  it("scaleSceneFrame(png, 1.0) returns the very same Buffer", async () => {
    const png = await sharp(Buffer.from(solid(16, 9, { r: 70, g: 30, b: 110 }).data), { raw: { width: 16, height: 9, channels: 4 } })
      .png(PNG)
      .toBuffer();
    const out = await scaleSceneFrame(png, 1.0);
    expect(out === png).toBe(true);
  });

  it("scaleSceneFrame validates the scale even when it would be a no-op", async () => {
    const png = Buffer.from([0]);
    await expect(scaleSceneFrame(png, 1.5)).rejects.toThrow();
    await expect(scaleSceneFrame(png, 0)).rejects.toThrow();
  });
});

describe("LP-19(d) exact example", () => {
  it("[10, 20, 30, 40, 50] to width 4 is [12, 24, 36, 48]", () => {
    const out = resampleArea(row([10, 20, 30, 40, 50]), 4, 1);
    expect(out.width).toBe(4);
    expect(out.height).toBe(1);
    expect([0, 1, 2, 3].map((x) => px(out, x, 0)[0])).toEqual([12, 24, 36, 48]);
    for (let x = 0; x < 4; x++) expect(px(out, x, 0)).toEqual([px(out, x, 0)[0], px(out, x, 0)[0], px(out, x, 0)[0], 255]);
  });

  it("the vertical weights work the same way", () => {
    const out = resampleArea(column([10, 20, 30, 40, 50]), 1, 4);
    expect([0, 1, 2, 3].map((y) => px(out, 0, y)[0])).toEqual([12, 24, 36, 48]);
  });

  it("a 2 x 2 frame expanded to 3 x 3 keeps a uniform color and weights the middle row and column by half", () => {
    expect(Array.from(resampleArea(solid(2, 2, { r: 9, g: 8, b: 7 }), 3, 3).data)).toEqual(Array.from(solid(3, 3, { r: 9, g: 8, b: 7 }).data));
    const out = resampleArea(column([0, 90]), 1, 3);
    expect([0, 1, 2].map((y) => px(out, 0, y)[0])).toEqual([0, 45, 90]);
  });

  it("rounds half up exactly once", () => {
    // (1 x 1 + 1 x 2) / 2 = 1.5 -> 2 ; (1 x 0 + 1 x 1) / 2 = 0.5 -> 1
    expect(px(resampleArea(row([1, 2]), 1, 1), 0, 0)[0]).toBe(2);
    expect(px(resampleArea(row([0, 1]), 1, 1), 0, 0)[0]).toBe(1);
    // 2 x 2 source to 1 x 1: (0 + 0 + 0 + 1) / 4 = 0.25 -> 0 ; (0 + 0 + 1 + 1) / 4 = 0.5 -> 1
    const f = { width: 2, height: 2, data: new Uint8Array([0, 0, 0, 255, 0, 0, 0, 255, 1, 1, 1, 255, 1, 1, 1, 255]) };
    expect(px(resampleArea(f, 1, 1), 0, 0)[0]).toBe(1);
  });

  it("an output side of 0 gives an empty frame", () => {
    const out = resampleArea(row([1, 2, 3]), 0, 1);
    expect(out.width).toBe(0);
    expect(out.data.length).toBe(0);
  });
});

describe("LP-19(e) weights", () => {
  const sizeArb = fc.integer({ min: 1, max: 40 });

  it("the overlap weights sum to the source size for every output index", () => {
    fc.assert(
      fc.property(sizeArb, sizeArb, (src, out) => {
        for (let j = 0; j < out; j++) {
          let sum = 0;
          for (let i = 0; i < src; i++) sum += overlapWeight(src, out, i, j);
          expect(sum).toBe(src);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("every output channel lies between the minimum and maximum of its source window", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 12 }),
        fc.infiniteStream(fc.integer({ min: 0, max: 255 })),
        (W, H, ow, oh, stream) => {
          const it = stream[Symbol.iterator]();
          const data = new Uint8Array(W * H * 4);
          for (let p = 0; p < data.length; p++) data[p] = it.next().value as number;
          const frame = { width: W, height: H, data };
          const out = resampleArea(frame, ow, oh);
          for (let r = 0; r < oh; r++) {
            for (let j = 0; j < ow; j++) {
              for (let c = 0; c < 3; c++) {
                let lo = 255;
                let hi = 0;
                for (let y = 0; y < H; y++) {
                  if (overlapWeight(H, oh, y, r) === 0) continue;
                  for (let x = 0; x < W; x++) {
                    if (overlapWeight(W, ow, x, j) === 0) continue;
                    const v = px(frame, x, y)[c]!;
                    lo = Math.min(lo, v);
                    hi = Math.max(hi, v);
                  }
                }
                const v = px(out, j, r)[c]!;
                expect(v).toBeGreaterThanOrEqual(lo);
                expect(v).toBeLessThanOrEqual(hi);
              }
              expect(px(out, j, r)[3]).toBe(255);
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it("a uniform frame stays exactly uniform", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 60 }), fc.integer({ min: 1, max: 60 }), fc.integer({ min: 1, max: 60 }), fc.integer({ min: 1, max: 60 }), rgbArb, (W, H, ow, oh, c) => {
        const out = resampleArea(solid(W, H, c), ow, oh);
        expect(Array.from(out.data)).toEqual(Array.from(solid(ow, oh, c).data));
      }),
      { numRuns: 100 },
    );
  });

  it("the full-size frame sums to 255 x 720 x 432 without leaving the safe integer range", () => {
    const out = resampleArea(solid(720, 432, { r: 255, g: 255, b: 255 }), 648, 389);
    expect(px(out, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(px(out, 647, 388)).toEqual([255, 255, 255, 255]);
  });
});

describe("LP-19(f) anchor and centering", () => {
  it("a fully foreground frame scales to a picture at [left, left + w') x [top, frameHeight)", () => {
    const fill: Rgb = { r: 10, g: 20, b: 30 };
    const fg: Rgb = { r: 200, g: 100, b: 50 };
    fc.assert(
      fc.property(fc.integer({ min: 8, max: 64 }), fc.integer({ min: 8, max: 64 }), fc.integer({ min: 100, max: 1000 }), (W, H, p) => {
        const geo = sceneGeometry(p / 1000, W, H);
        fc.pre(geo.width >= 1 && geo.height >= 1);
        const out = scaleFrame(solid(W, H, fg), geo, fill);
        let minX = W;
        let maxX = -1;
        let minY = H;
        let maxY = -1;
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const v = px(out, x, y);
            if (v[0] !== fill.r || v[1] !== fill.g || v[2] !== fill.b) {
              minX = Math.min(minX, x);
              maxX = Math.max(maxX, x);
              minY = Math.min(minY, y);
              maxY = Math.max(maxY, y);
            }
          }
        }
        expect(minX).toBe(geo.left);
        expect(maxX).toBe(geo.left + geo.width - 1);
        expect(minY).toBe(geo.top);
        expect(maxY).toBe(H - 1); // ground line stays at the bottom row
        expect(Math.abs(geo.left - geo.rightMargin)).toBeLessThanOrEqual(1);
      }),
      { numRuns: 200 },
    );
  });

  it("at 0.90 on 720 x 432 the picture box is columns 36..683 and rows 43..431", () => {
    const fill: Rgb = { r: 10, g: 20, b: 30 };
    const out = scaleFrame(solid(720, 432, { r: 200, g: 100, b: 50 }), sceneGeometry(0.9), fill);
    expect(px(out, 35, 300)).toEqual([10, 20, 30, 255]);
    expect(px(out, 36, 300)).toEqual([200, 100, 50, 255]);
    expect(px(out, 683, 300)).toEqual([200, 100, 50, 255]);
    expect(px(out, 684, 300)).toEqual([10, 20, 30, 255]);
    expect(px(out, 300, 42)).toEqual([10, 20, 30, 255]);
    expect(px(out, 300, 43)).toEqual([200, 100, 50, 255]);
    expect(px(out, 300, 431)).toEqual([200, 100, 50, 255]);
  });
});

describe("LP-19(g) margin color", () => {
  it("every margin pixel equals the fill, with alpha 255, for any frame and fill", () => {
    fc.assert(
      fc.property(frameArb(8, 64), permilleArb, rgbArb, (frame, p, fill) => {
        const geo = sceneGeometry(p / 1000, frame.width, frame.height);
        fc.pre(p < 1000);
        const out = scaleFrame(frame, geo, fill);
        for (let y = 0; y < frame.height; y++) {
          for (let x = 0; x < frame.width; x++) {
            const inside = x >= geo.left && x < geo.left + geo.width && y >= geo.top;
            if (!inside) expect(px(out, x, y)).toEqual([fill.r, fill.g, fill.b, 255]);
          }
        }
      }),
      { numRuns: 60 },
    );
  });

  it("marginFill rounds each channel half up", () => {
    expect(marginFill({ r: 12.5, g: 12.49, b: 0.5 })).toEqual({ r: 13, g: 12, b: 1 });
    expect(marginFill({ r: 254.5, g: 0, b: 255 })).toEqual({ r: 255, g: 0, b: 255 });
    expect(marginFill({ r: 80, g: 40, b: 120 })).toEqual({ r: 80, g: 40, b: 120 });
  });
});

describe("LP-19(h) determinism", () => {
  it("the same input twice gives identical bytes", () => {
    fc.assert(
      fc.property(frameArb(8, 64), permilleArb, rgbArb, (frame, p, fill) => {
        const geo = sceneGeometry(p / 1000, frame.width, frame.height);
        const a = scaleFrame(frame, geo, fill);
        const b = scaleFrame(frame, geo, fill);
        expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
      }),
      { numRuns: 40 },
    );
  });
});

describe("scaleSceneFrame at 0.90", () => {
  const BG: Rgb = { r: 80, g: 40, b: 120 };

  async function pngOf(channels: 3 | 4): Promise<Buffer> {
    const f = solid(720, 432, BG);
    // a foreground block that is clear of the 24 x 24 corner patches
    for (let y = 150; y < 400; y++) for (let x = 300; x < 420; x++) f.data.set([250, 200, 20, 255], (y * 720 + x) * 4);
    const img = sharp(Buffer.from(f.data), { raw: { width: 720, height: 432, channels: 4 } });
    return (channels === 3 ? img.removeAlpha() : img).png(PNG).toBuffer();
  }

  for (const channels of [3, 4] as const) {
    it(`returns a 720 x 432 PNG with ${channels} channels and margins equal to the measured background`, async () => {
      const input = await pngOf(channels);
      const out = await scaleSceneFrame(input, 0.9);
      expect(out === input).toBe(false);
      const meta = await sharp(out).metadata();
      expect(meta.width).toBe(720);
      expect(meta.height).toBe(432);
      expect(meta.channels).toBe(channels);
      const fill = marginFill(await measureBackground(input));
      expect(fill).toEqual(BG);
      const raw = await sharp(out).ensureAlpha().raw().toBuffer();
      const f: Frame = { width: 720, height: 432, data: new Uint8Array(raw) };
      expect(px(f, 10, 10)).toEqual([BG.r, BG.g, BG.b, 255]); // top margin
      expect(px(f, 35, 300)).toEqual([BG.r, BG.g, BG.b, 255]); // left margin
      expect(px(f, 684, 300)).toEqual([BG.r, BG.g, BG.b, 255]); // right margin
      // the block moved with the picture: 36 + 300 x 0.9 = 306, 43 + 150 x 0.9 = 178
      expect(px(f, 360, 300)).toEqual([250, 200, 20, 255]);
      // the later corner-patch measurement returns exactly the fill
      expect(await measureBackground(out)).toEqual(BG);
    });
  }

  it("is deterministic", async () => {
    const input = await pngOf(3);
    expect((await scaleSceneFrame(input, 0.9)).equals(await scaleSceneFrame(input, 0.9))).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Task 8.20: edge fade (R13.25) and group height (R13.24)
// ---------------------------------------------------------------------------------------------------------

/** A geometry with explicit columns, for tests that need a left-only, right-only or odd layout. */
function geoOf(frameWidth: number, frameHeight: number, width: number, left: number, top: number): SceneGeometry {
  return {
    permille: 0,
    frameWidth,
    frameHeight,
    width,
    height: frameHeight - top,
    left,
    rightMargin: frameWidth - width - left,
    top,
  };
}

function flipH(f: Frame): Frame {
  const out = new Uint8Array(f.data.length);
  for (let y = 0; y < f.height; y++) {
    for (let x = 0; x < f.width; x++) {
      const s = (y * f.width + x) * 4;
      const d = (y * f.width + (f.width - 1 - x)) * 4;
      out.set(f.data.subarray(s, s + 4), d);
    }
  }
  return { width: f.width, height: f.height, data: out };
}

function sameBytes(a: Frame, b: Frame): boolean {
  return a.width === b.width && a.height === b.height && Buffer.from(a.data).equals(Buffer.from(b.data));
}

const dist = (v: number[], c: Rgb): number => Math.abs(v[0]! - c.r) + Math.abs(v[1]! - c.g) + Math.abs(v[2]! - c.b);

/** Longest run of consecutive rows where the foreground masks of columns `a` and `b` differ. */
function maxMismatchRun(f: Frame, a: number, b: number, bg: Rgb): number {
  let best = 0;
  let run = 0;
  for (let y = 0; y < f.height; y++) {
    const ma = dist(px(f, a, y), bg) > FOREGROUND_THRESHOLD;
    const mb = dist(px(f, b, y), bg) > FOREGROUND_THRESHOLD;
    run = ma !== mb ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

// Validates: Requirements 13.25
describe("LP-20(a) edgeFadeWeight", () => {
  it("the example row for band 40", () => {
    const es = [0, 1, 5, 10, 20, 30, 39, 40];
    expect(es.map((e) => edgeFadeWeight(e, 40))).toEqual([0, 6, 32, 64, 128, 192, 250, 256]);
  });

  it("is an integer in 0..256, 0 at e = 0, 256 from e = band on and non-decreasing", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 80 }), fc.integer({ min: 0, max: 300 }), (band, e) => {
        const w = edgeFadeWeight(e, band);
        expect(Number.isInteger(w)).toBe(true);
        expect(w).toBeGreaterThanOrEqual(0);
        expect(w).toBeLessThanOrEqual(256);
        expect(edgeFadeWeight(0, band)).toBe(0);
        if (e >= band) expect(w).toBe(256);
        expect(edgeFadeWeight(e + 1, band)).toBeGreaterThanOrEqual(w);
      }),
      { numRuns: 500 },
    );
  });

  it("rejects a band below 1 and a negative or fractional distance", () => {
    expect(() => edgeFadeWeight(3, 0)).toThrow();
    expect(() => edgeFadeWeight(-1, 40)).toThrow();
    expect(() => edgeFadeWeight(1.5, 40)).toThrow();
  });
});

// Validates: Requirements 13.25
describe("LP-20(b) never farther from the fill", () => {
  it("every channel lies between source and fill; fill pixels, margins and columns at e >= band are unchanged", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 24, max: 64 }),
        fc.integer({ min: 4, max: 12 }),
        fc.integer({ min: 500, max: 999 }),
        rgbArb,
        fc.integer({ min: 0, max: 2 ** 31 - 1 }),
        (W, H, p, fill, seed) => {
          const geo = sceneGeometry(p / 1000, W, H);
          fc.pre(geo.width >= 4 && geo.left >= 1);
          const band = 2 + (seed % Math.max(1, Math.floor(geo.width / 2) - 1));
          fc.pre(geo.width >= 2 * band);
          // a frame in which about every fourth pixel already equals the fill
          const data = new Uint8Array(W * H * 4);
          let s = seed;
          for (let i = 0; i < W * H; i++) {
            s = (Math.imul(s, 1103515245) + 12345) >>> 0;
            const same = (s >>> 8) % 4 === 0;
            data[i * 4] = same ? fill.r : (s >>> 4) & 255;
            data[i * 4 + 1] = same ? fill.g : (s >>> 12) & 255;
            data[i * 4 + 2] = same ? fill.b : (s >>> 20) & 255;
            data[i * 4 + 3] = 255;
          }
          const scaled = scaleFrame({ width: W, height: H, data }, geo, fill);
          const out = fadeEdges(scaled, geo, fill, band);
          for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
              const a = px(scaled, x, y);
              const b = px(out, x, y);
              const inPicture = x >= geo.left && x < geo.left + geo.width && y >= geo.top;
              const e = Math.min(x - geo.left, geo.left + geo.width - 1 - x);
              const fillV = [fill.r, fill.g, fill.b];
              for (let c = 0; c < 3; c++) {
                expect(b[c]!).toBeGreaterThanOrEqual(Math.min(a[c]!, fillV[c]!));
                expect(b[c]!).toBeLessThanOrEqual(Math.max(a[c]!, fillV[c]!));
              }
              expect(b[3]).toBe(a[3]);
              expect(dist(b, fill)).toBeLessThanOrEqual(dist(a, fill));
              if (dist(a, fill) === 0) expect(b).toEqual(a);
              if (!inPicture || e >= band) expect(b).toEqual(a);
            }
          }
        },
      ),
      { numRuns: 80 },
    );
  });

  it("applies (wq x src + (256 - wq) x fill + 128) >> 8 per channel: worked values", () => {
    const fill: Rgb = { r: 100, g: 100, b: 100 };
    const geo = sceneGeometry(0.9, 720, 432);
    const out = fadeEdges(scaleFrame(solid(720, 432, { r: 200, g: 200, b: 200 }), geo, fill), geo, fill, 40);
    const at = (e: number): number => px(out, geo.left + e, 300)[0]!;
    expect([0, 1, 5, 20, 39, 40].map(at)).toEqual([100, 102, 113, 150, 198, 200]);
    // the right edge mirrors the left edge
    expect(px(out, geo.left + geo.width - 1, 300)[0]).toBe(100);
    expect(px(out, geo.left + geo.width - 1 - 20, 300)[0]).toBe(150);
    // margins untouched
    expect(px(out, geo.left - 1, 300)).toEqual([100, 100, 100, 255]);
  });

  it("throws when the picture is narrower than 2 x band, and accepts exactly 2 x band", () => {
    const fill: Rgb = { r: 1, g: 2, b: 3 };
    const f = solid(100, 4, { r: 9, g: 9, b: 9 });
    expect(() => fadeEdges(f, geoOf(100, 4, 79, 10, 0), fill, 40)).toThrow();
    expect(() => fadeEdges(f, geoOf(100, 4, 80, 10, 0), fill, 40)).not.toThrow();
  });
});

// Validates: Requirements 13.25
describe("LP-20(c) only edges inside the deck fade", () => {
  it("the identity geometry returns the input unchanged", () => {
    fc.assert(
      fc.property(frameArb(8, 64), rgbArb, fc.integer({ min: 2, max: 80 }), (frame, fill, band) => {
        const out = fadeEdges(frame, sceneGeometry(1.0, frame.width, frame.height), fill, band);
        expect(sameBytes(out, frame)).toBe(true);
      }),
      { numRuns: 30 },
    );
  });

  it("a left margin without a right margin fades only the left edge, and the reverse", () => {
    const fill: Rgb = { r: 10, g: 20, b: 30 };
    const src: Rgb = { r: 200, g: 150, b: 100 };
    const f = solid(200, 6, src);
    const leftOnly = fadeEdges(f, geoOf(200, 6, 150, 50, 0), fill, 20);
    expect(px(leftOnly, 50, 3)).toEqual([10, 20, 30, 255]); // outermost left picture column
    expect(px(leftOnly, 199, 3)).toEqual([200, 150, 100, 255]); // right edge at the deck edge: untouched
    expect(px(leftOnly, 180, 3)).toEqual([200, 150, 100, 255]);
    const rightOnly = fadeEdges(f, geoOf(200, 6, 150, 0, 0), fill, 20);
    expect(px(rightOnly, 149, 3)).toEqual([10, 20, 30, 255]); // outermost right picture column
    expect(px(rightOnly, 0, 3)).toEqual([200, 150, 100, 255]); // left edge at the deck edge: untouched
    // the two are mirror images
    expect(sameBytes(flipH(fadeEdges(flipH(f), geoOf(200, 6, 150, 50, 0), fill, 20)), rightOnly)).toBe(true);
  });

  it("rows above the picture top are not touched", () => {
    const fill: Rgb = { r: 10, g: 20, b: 30 };
    const f = solid(200, 8, { r: 200, g: 150, b: 100 });
    const out = fadeEdges(f, geoOf(200, 8, 150, 25, 3), fill, 20);
    expect(px(out, 25, 2)).toEqual([200, 150, 100, 255]); // above the picture: left as it was
    expect(px(out, 25, 3)).toEqual([10, 20, 30, 255]);
  });
});

// Validates: Requirements 13.25, 13.24
describe("LP-20(d) no vertical cut at a picture edge", () => {
  const W = 200;
  const H = 120;
  const BAND = 40;

  it("a block touching the left and right source edge ends within EDGE_CUT_TOLERANCE; the control shows the cut", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 800, max: 950 }),
        fc.record({ r: fc.integer({ min: 0, max: 120 }), g: fc.integer({ min: 0, max: 120 }), b: fc.integer({ min: 0, max: 120 }) }),
        fc.record({ r: fc.integer({ min: 180, max: 255 }), g: fc.integer({ min: 180, max: 255 }), b: fc.integer({ min: 180, max: 255 }) }),
        fc.integer({ min: 60, max: 100 }), // left block height
        fc.integer({ min: 60, max: 100 }), // right block height
        fc.integer({ min: 4, max: 60 }), // block width
        (p, fill, fg, hL, hR, bw) => {
          const geo = sceneGeometry(p / 1000, W, H);
          const src = solid(W, H, fill);
          for (let y = 10; y < 10 + hL; y++) for (let x = 0; x < bw; x++) src.data.set([fg.r, fg.g, fg.b, 255], (y * W + x) * 4);
          for (let y = 5; y < 5 + hR; y++) for (let x = W - bw; x < W; x++) src.data.set([fg.r, fg.g, fg.b, 255], (y * W + x) * 4);
          const scaled = scaleFrame(src, geo, fill);
          const faded = fadeEdges(scaled, geo, fill, BAND);
          const lastCol = geo.left + geo.width - 1;
          // control: the unfaded picture does end in a cut at both edges
          expect(maxMismatchRun(scaled, geo.left, geo.left - 1, fill)).toBeGreaterThanOrEqual(EDGE_CUT_RUN_MIN);
          expect(maxMismatchRun(scaled, lastCol, lastCol + 1, fill)).toBeGreaterThanOrEqual(EDGE_CUT_RUN_MIN);
          // with the fade
          for (let y = 0; y < H; y++) {
            expect(dist(px(faded, geo.left, y), fill)).toBeLessThanOrEqual(EDGE_CUT_TOLERANCE);
            expect(dist(px(faded, lastCol, y), fill)).toBeLessThanOrEqual(EDGE_CUT_TOLERANCE);
          }
          expect(maxMismatchRun(faded, geo.left, geo.left - 1, fill)).toBeLessThan(EDGE_CUT_RUN_MIN);
          expect(maxMismatchRun(faded, lastCol, lastCol + 1, fill)).toBeLessThan(EDGE_CUT_RUN_MIN);
          // content at e = BAND is unchanged
          for (let y = 0; y < H; y++) {
            expect(px(faded, geo.left + BAND, y)).toEqual(px(scaled, geo.left + BAND, y));
            expect(px(faded, lastCol - BAND, y)).toEqual(px(scaled, lastCol - BAND, y));
          }
        },
      ),
      { numRuns: 25 },
    );
  });
});

// Validates: Requirements 13.25, 13.16
describe("LP-20(f) no vertical cut at a picture edge after interpolate", () => {
  const W = 400;
  const H = 60;
  const BAND = 40;
  const fill: Rgb = { r: 40, g: 20, b: 70 };
  const fg: Rgb = { r: 240, g: 230, b: 200 };

  /**
   * A scaled, faded picture whose source has a ragged block touching its left and its right edge. The block tapers
   * (width 50 at the middle row, 25 at its first and last row) and its brightness varies by row, so its own inner boundary
   * and the threshold crossing of the fade are not one straight vertical line. A uniform rectangle has such a line, and
   * a picture edge of the other frame that lands on it by chance would read as a cut (dx -279 did exactly that).
   */
  function picture(leftRows: [number, number], rightRows: [number, number]): { frame: Frame; geo: SceneGeometry } {
    const geo = sceneGeometry(0.8, W, H);
    const src = solid(W, H, fill);
    const paint = (rows: [number, number], fromLeft: boolean): void => {
      const mid = (rows[0] + rows[1]) / 2;
      const half = (rows[1] - rows[0]) / 2;
      for (let y = rows[0]; y < rows[1]; y++) {
        const width = 25 + Math.floor((25 * (half - Math.abs(y + 0.5 - mid))) / half);
        const k = 200 + ((y * 7) % 56);
        const c = [Math.floor((fg.r * k) / 255), Math.floor((fg.g * k) / 255), Math.floor((fg.b * k) / 255), 255];
        for (let x = 0; x < width; x++) src.data.set(c, (y * W + (fromLeft ? x : W - 1 - x)) * 4);
      }
    };
    paint(leftRows, true);
    paint(rightRows, false);
    return { frame: fadeEdges(scaleFrame(src, geo, fill), geo, fill, BAND), geo };
  }

  it("for dx from -300 to 300, k = 1 to 3 and every i, no edge column of a contributing picture has a mismatch run of EDGE_CUT_RUN_MIN rows", () => {
    const a = picture([8, 58], [4, 56]);
    const b = picture([6, 56], [10, 58]);
    const { geo } = a;
    const lastCol = geo.left + geo.width - 1;
    let longest = 0;
    let checked = 0;
    for (let dx = -300; dx <= 300; dx += 7) {
      if (dx === 0) continue;
      for (let k = 1; k <= 3; k++) {
        const m = k + 1;
        for (let i = 1; i <= k; i++) {
          const out = interpolate(a.frame, b.frame, i, k, dx, fill, fill);
          const sA = roundDiv(dx * i, m);
          const sB = -roundDiv(dx * (m - i), m);
          for (const s of [sA, sB]) {
            for (const [c, outside] of [
              [geo.left + s, geo.left + s - 1],
              [lastCol + s, lastCol + s + 1],
            ] as const) {
              if (c < 1 || c > W - 2) continue;
              checked++;
              const run = maxMismatchRun(out, c, outside, fill);
              longest = Math.max(longest, run);
              expect(run, `dx ${dx}, k ${k}, i ${i}, picture shift ${s}, edge column ${c}`).toBeLessThan(EDGE_CUT_RUN_MIN);
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
    expect(longest).toBeGreaterThanOrEqual(0);
  });

  it("the control without the fade does show the cut through interpolate", () => {
    const geo = sceneGeometry(0.8, W, H);
    const src = solid(W, H, fill);
    for (let y = 8; y < 58; y++) for (let x = 0; x < 50; x++) src.data.set([fg.r, fg.g, fg.b, 255], (y * W + x) * 4);
    const raw = scaleFrame(src, geo, fill); // no fade
    const out = interpolate(raw, raw, 1, 1, 100, fill, fill);
    const sA = roundDiv(100 * 1, 2);
    expect(maxMismatchRun(out, geo.left + sA, geo.left + sA - 1, fill)).toBeGreaterThanOrEqual(EDGE_CUT_RUN_MIN);
  });
});

// Validates: Requirements 13.25
describe("LP-20(e) mirror symmetry", () => {
  it("flip, fade, flip equals fade for a geometry with equal margins", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 10 }), // band
        fc.integer({ min: 0, max: 30 }), // extra picture width above 2 x band
        fc.integer({ min: 1, max: 20 }), // margin
        fc.integer({ min: 1, max: 6 }), // height
        fc.integer({ min: 0, max: 5 }), // top
        rgbArb,
        fc.infiniteStream(fc.integer({ min: 0, max: 255 })),
        (band, extra, margin, H, top, fill, stream) => {
          fc.pre(top < H);
          const width = 2 * band + extra;
          const W = width + 2 * margin;
          const geo = geoOf(W, H, width, margin, top);
          expect(geo.rightMargin).toBe(geo.left);
          const it = stream[Symbol.iterator]();
          const data = new Uint8Array(W * H * 4);
          for (let i = 0; i < data.length; i++) data[i] = it.next().value as number;
          const f = { width: W, height: H, data };
          expect(sameBytes(flipH(fadeEdges(flipH(f), geo, fill, band)), fadeEdges(f, geo, fill, band))).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// Validates: Requirements 13.25, 30.11
describe("LP-20(g) determinism", () => {
  it("the same input twice gives identical bytes and the input is not modified", () => {
    fc.assert(
      fc.property(frameArb(24, 64), fc.integer({ min: 500, max: 999 }), rgbArb, (frame, p, fill) => {
        const geo = sceneGeometry(p / 1000, frame.width, frame.height);
        fc.pre(geo.width >= 8);
        const scaled = scaleFrame(frame, geo, fill);
        const before = Buffer.from(scaled.data);
        const a = fadeEdges(scaled, geo, fill, 4);
        const b = fadeEdges(scaled, geo, fill, 4);
        expect(sameBytes(a, b)).toBe(true);
        expect(before.equals(Buffer.from(scaled.data))).toBe(true);
      }),
      { numRuns: 40 },
    );
  });
});

describe("foregroundRows, groupHeight and medianGroupHeight", () => {
  const BG: Rgb = { r: 80, g: 40, b: 120 };

  function withRows(y0: number, y1: number, c: Rgb): Frame {
    const f = solid(20, 30, BG);
    for (let y = y0; y <= y1; y++) f.data.set([c.r, c.g, c.b, 255], (y * 20 + 7) * 4);
    return f;
  }

  it("foregroundRows finds the first and last foreground row, strictly above the threshold", () => {
    expect(foregroundRows(withRows(5, 12, { r: 250, g: 200, b: 20 }), BG, FOREGROUND_THRESHOLD)).toEqual({ minY: 5, maxY: 12 });
    expect(foregroundRows(solid(20, 30, BG), BG, FOREGROUND_THRESHOLD)).toBeUndefined();
    const at = (d: number): Rgb => ({ r: BG.r + d, g: BG.g, b: BG.b });
    expect(foregroundRows(withRows(3, 4, at(FOREGROUND_THRESHOLD)), BG, FOREGROUND_THRESHOLD)).toBeUndefined();
    expect(foregroundRows(withRows(3, 4, at(FOREGROUND_THRESHOLD + 1)), BG, FOREGROUND_THRESHOLD)).toEqual({ minY: 3, maxY: 4 });
  });

  it("groupHeight uses GROUP_FOREGROUND_THRESHOLD and is 0 without foreground", () => {
    expect(GROUP_FOREGROUND_THRESHOLD).toBe(120);
    expect(groupHeight(withRows(5, 12, { r: 250, g: 200, b: 20 }), BG)).toBe(8);
    expect(groupHeight(withRows(9, 9, { r: 250, g: 200, b: 20 }), BG)).toBe(1);
    expect(groupHeight(solid(20, 30, BG), BG)).toBe(0);
    // distance 120 is not group, 121 is; distance 100 is foreground for the priority but not for the group
    const at = (d: number): Rgb => ({ r: BG.r + d, g: BG.g, b: BG.b });
    expect(groupHeight(withRows(2, 20, at(GROUP_FOREGROUND_THRESHOLD)), BG)).toBe(0);
    expect(groupHeight(withRows(2, 20, at(GROUP_FOREGROUND_THRESHOLD + 1)), BG)).toBe(19);
    expect(groupHeight(withRows(2, 20, at(100)), BG)).toBe(0);
  });

  it("medianGroupHeight: odd count is the middle value, even count the rounded mean of the middle two", () => {
    expect(medianGroupHeight([297])).toBe(297);
    expect(medianGroupHeight([300, 10, 200])).toBe(200);
    expect(medianGroupHeight([10, 20])).toBe(15);
    expect(medianGroupHeight([10, 21])).toBe(16); // 15.5 rounds up
    expect(medianGroupHeight([1, 100, 4, 3])).toBe(4); // sorted 1 3 4 100 -> (3 + 4) / 2 = 3.5 -> 4
    expect(() => medianGroupHeight([])).toThrow();
  });

  it("does not modify its input", () => {
    const hs = [5, 1, 3];
    medianGroupHeight(hs);
    expect(hs).toEqual([5, 1, 3]);
  });
});
