import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { computeTrim, LIGHT_ARTIFACT_MAX_BY_MOOD, trimBorders } from "../scripts/scenes/trim";

const BG = { r: 120, g: 60, b: 180 };
const DARK = { r: 5, g: 5, b: 5 };

/** Image of `w`x`h` with background BG, and per-edge dark borders. */
async function framed(
  w: number,
  h: number,
  b: { top: number; right: number; bottom: number; left: number },
): Promise<Buffer> {
  const innerW = w - b.left - b.right;
  const innerH = h - b.top - b.bottom;
  const inner = await sharp({
    create: { width: innerW, height: innerH, channels: 3, background: BG },
  })
    .png()
    .toBuffer();
  return sharp({ create: { width: w, height: h, channels: 3, background: DARK } })
    .composite([{ input: inner, left: b.left, top: b.top }])
    .png()
    .toBuffer();
}

async function raw(buf: Buffer) {
  const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

describe("trimBorders", () => {
  it("trims 1 px and 2 px dark borders exactly", async () => {
    const src = await framed(100, 60, { top: 1, right: 2, bottom: 2, left: 1 });
    const out = await raw(await trimBorders(src));
    expect(out.width).toBe(100 - 1 - 2);
    expect(out.height).toBe(60 - 1 - 2);
    // every remaining pixel is background
    for (let i = 0; i < out.data.length; i += 3) {
      expect([out.data[i], out.data[i + 1], out.data[i + 2]]).toEqual([BG.r, BG.g, BG.b]);
    }
  });

  it("does not eat a dark scene region wider than the cap", async () => {
    const src = await framed(100, 60, { top: 0, right: 0, bottom: 0, left: 10 });
    const out = await raw(await trimBorders(src));
    expect(out.width).toBe(100 - 6);
    expect(out.height).toBe(60);
  });

  it("leaves an image with no border unchanged", async () => {
    const src = await framed(80, 50, { top: 0, right: 0, bottom: 0, left: 0 });
    const before = await raw(src);
    const after = await raw(await trimBorders(src));
    expect(after.width).toBe(before.width);
    expect(after.height).toBe(before.height);
    expect(Buffer.compare(after.data, before.data)).toBe(0);
  });
});

const W = 40;
const H = 30;
/** Grey luma image of W x H whose value depends on the row (`rowLuma`) and column (`colLuma`, default: none). */
function lumaImage(rowLuma: (y: number) => number, colLuma?: (x: number) => number | undefined): Uint8Array {
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) out[y * W + x] = colLuma?.(x) ?? rowLuma(y);
  }
  return out;
}
const ONFIRE = LIGHT_ARTIFACT_MAX_BY_MOOD.onfire!;

describe("computeTrim light artifact rim", () => {
  it("only onfire lists a light artifact bound", () => {
    expect(LIGHT_ARTIFACT_MAX_BY_MOOD).toEqual({ onfire: 45 });
  });

  it("cuts a luma 30 rim on a luma 12 background for onfire, and nothing with the default threshold", () => {
    const img = lumaImage((y) => (y < 2 ? 30 : 12));
    expect(computeTrim(img, W, H, ONFIRE).top).toBe(2);
    expect(computeTrim(img, W, H).top).toBe(0);
    expect(computeTrim(img, W, H, undefined).top).toBe(0);
  });

  it("cuts only the rim and never the background lines behind it", () => {
    const img = lumaImage((y) => (y === 0 ? 30 : 12));
    const t = computeTrim(img, W, H, ONFIRE);
    expect(t.top).toBe(1);
  });

  it("also cuts one dark line between the rim and the content when it is a clear step", () => {
    const img = lumaImage((y) => (y === 0 ? 36 : y === 1 ? 6 : 14));
    expect(computeTrim(img, W, H, ONFIRE).top).toBe(2);
  });

  it("keeps a dark line behind the rim that matches the background", () => {
    const img = lumaImage((y) => (y === 0 ? 36 : y === 1 ? 12 : 14));
    expect(computeTrim(img, W, H, ONFIRE).top).toBe(1);
  });

  it("keeps real content: a smooth mid-tone region at the edge, and bright content", () => {
    expect(computeTrim(lumaImage(() => 30), W, H, ONFIRE).top).toBe(0);
    expect(computeTrim(lumaImage((y) => (y < 4 ? 30 : 33)), W, H, ONFIRE).top).toBe(0);
    expect(computeTrim(lumaImage(() => 60), W, H, ONFIRE).top).toBe(0);
    expect(computeTrim(lumaImage((y) => (y < 3 ? 52 : 12)), W, H, ONFIRE).top).toBe(0);
  });

  it("does not cut a rim wider than the cap", () => {
    expect(computeTrim(lumaImage((y) => (y < 8 ? 30 : 12)), W, H, ONFIRE).top).toBe(0);
  });

  it("leaves the default dark walk unchanged when the edge already starts dark", () => {
    const img = lumaImage((y) => (y < 2 ? 5 : 60));
    expect(computeTrim(img, W, H, ONFIRE)).toEqual(computeTrim(img, W, H));
  });

  it("works on columns and from the bottom and right edges", () => {
    const img = lumaImage(
      (y) => (y >= H - 2 ? 30 : 12),
      (x) => (x >= W - 3 ? 28 : x === 0 ? 36 : x === 1 ? 6 : undefined),
    );
    // columns override rows: columns 0..1 are rim and dark line, columns W-3.. are a rim of 3
    const t = computeTrim(img, W, H, ONFIRE);
    expect(t.left).toBe(2);
    expect(t.right).toBe(3);
  });
});

describe("trimBorders with a light artifact bound", () => {
  it("removes a two-line luma 30 rim on top for onfire but not by default", async () => {
    const bg = { r: 12, g: 12, b: 12 };
    const rim = await sharp({ create: { width: 100, height: 2, channels: 3, background: { r: 30, g: 30, b: 30 } } })
      .png()
      .toBuffer();
    const src = await sharp({ create: { width: 100, height: 60, channels: 3, background: bg } })
      .composite([{ input: rim, left: 0, top: 0 }])
      .png()
      .toBuffer();
    // The dark background itself is walked by the default rule up to the cap (6) on the other three edges.
    const dflt = await raw(await trimBorders(src));
    const fire = await raw(await trimBorders(src, ONFIRE));
    expect(dflt.height).toBe(60 - 6);
    expect(fire.height).toBe(60 - 6 - 2);
    expect(fire.width).toBe(dflt.width);
  });
});
