import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { trimBorders } from "../scripts/scenes/trim";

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
