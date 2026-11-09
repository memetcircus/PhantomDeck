import { describe, expect, it } from "vitest";
import fc from "fast-check";
import sharp from "sharp";
import { measureBackground } from "../scripts/scenes/background";
import { roundDiv } from "../scripts/scenes/motion";
import type { Frame, Rgb } from "../scripts/scenes/motion";
import { marginFill, overlapWeight, resampleArea, scaleFrame, scaleSceneFrame, sceneGeometry } from "../scripts/scenes/scale";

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

  it("scale 0.80 is 576 x 346, left 72, right margin 72, top 86", () => {
    const g = sceneGeometry(0.8);
    expect(g).toMatchObject({ permille: 800, width: 576, height: 346, left: 72, rightMargin: 72, top: 86 });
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
    const out = resampleArea(solid(720, 432, { r: 255, g: 255, b: 255 }), 576, 346);
    expect(px(out, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(px(out, 575, 345)).toEqual([255, 255, 255, 255]);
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

  it("at 0.80 on 720 x 432 the picture box is columns 72..647 and rows 86..431", () => {
    const fill: Rgb = { r: 10, g: 20, b: 30 };
    const out = scaleFrame(solid(720, 432, { r: 200, g: 100, b: 50 }), sceneGeometry(0.8), fill);
    expect(px(out, 71, 300)).toEqual([10, 20, 30, 255]);
    expect(px(out, 72, 300)).toEqual([200, 100, 50, 255]);
    expect(px(out, 647, 300)).toEqual([200, 100, 50, 255]);
    expect(px(out, 648, 300)).toEqual([10, 20, 30, 255]);
    expect(px(out, 300, 85)).toEqual([10, 20, 30, 255]);
    expect(px(out, 300, 86)).toEqual([200, 100, 50, 255]);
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

describe("scaleSceneFrame at 0.80", () => {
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
      const out = await scaleSceneFrame(input, 0.8);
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
      expect(px(f, 71, 300)).toEqual([BG.r, BG.g, BG.b, 255]); // left margin
      expect(px(f, 648, 300)).toEqual([BG.r, BG.g, BG.b, 255]); // right margin
      // the block moved with the picture: 72 + 300 x 0.8 = 312, 86 + 150 x 0.8 = 206
      expect(px(f, 360, 300)).toEqual([250, 200, 20, 255]);
      // the later corner-patch measurement returns exactly the fill
      expect(await measureBackground(out)).toEqual(BG);
    });
  }

  it("is deterministic", async () => {
    const input = await pngOf(3);
    expect((await scaleSceneFrame(input, 0.8)).equals(await scaleSceneFrame(input, 0.8))).toBe(true);
  });
});
