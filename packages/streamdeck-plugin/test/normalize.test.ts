import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  normalizeFrame,
  sampleBackground,
  SCENE_HEIGHT,
  SCENE_WIDTH,
} from "../scripts/scenes/normalize";

const BG = { r: 120, g: 60, b: 180 };
const MARK = { r: 255, g: 140, b: 0 };

/** Frame with BG fill and a centered MARK square covering the full height. */
async function frame(w: number, h: number): Promise<Buffer> {
  const side = Math.floor(h / 2);
  const square = await sharp({
    create: { width: side, height: side, channels: 3, background: MARK },
  })
    .png()
    .toBuffer();
  return sharp({ create: { width: w, height: h, channels: 3, background: BG } })
    .composite([{ input: square, left: Math.floor((w - side) / 2), top: Math.floor((h - side) / 2) }])
    .png()
    .toBuffer();
}

async function raw(buf: Buffer) {
  const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

const px = (r: Awaited<ReturnType<typeof raw>>, x: number, y: number) => {
  const i = (y * r.width + x) * 3;
  return { r: r.data[i]!, g: r.data[i + 1]!, b: r.data[i + 2]! };
};

const SIZES: Array<[number, number]> = [
  [1024, 573],
  [1020, 570],
  [1030, 575],
  [720, 432],
  [400, 400],
  [300, 600],
];

describe("normalizeFrame", () => {
  for (const mode of ["cover", "letterbox"] as const) {
    it(`outputs exactly 720x432 in ${mode} mode for several input sizes`, async () => {
      for (const [w, h] of SIZES) {
        const out = await raw(await normalizeFrame(await frame(w, h), mode));
        expect([out.width, out.height]).toEqual([SCENE_WIDTH, SCENE_HEIGHT]);
      }
    });
  }

  it("defaults to cover mode", async () => {
    const src = await frame(1024, 573);
    const a = await raw(await normalizeFrame(src));
    const b = await raw(await normalizeFrame(src, "cover"));
    expect(Buffer.compare(a.data, b.data)).toBe(0);
  });

  it("cover keeps the aspect ratio: a centered square stays square", async () => {
    // 400x400 source with a 200px square; cover scales by 720/400 = 1.8 -> 360px square.
    const out = await raw(await normalizeFrame(await frame(400, 400), "cover"));
    const isMark = (x: number, y: number) => {
      const p = px(out, x, y);
      return p.r === MARK.r && p.g === MARK.g && p.b === MARK.b;
    };
    let minX = out.width;
    let maxX = -1;
    for (let x = 0; x < out.width; x++) if (isMark(x, SCENE_HEIGHT / 2)) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
    const widthPx = maxX - minX + 1;
    // Vertical extent is cropped (432 < 720), so check width only: ~360 px.
    // Only exact-color pixels are counted, so resampled edges shave a few px.
    expect(Math.abs(widthPx - 360)).toBeLessThanOrEqual(8);
  });

  it("letterbox keeps the aspect ratio and fills bars with the sampled background", async () => {
    // 400x400 fits to 432x432, centered with 144px bars left and right.
    const out = await raw(await normalizeFrame(await frame(400, 400), "letterbox"));
    expect(px(out, 5, 200)).toEqual(BG);
    expect(px(out, SCENE_WIDTH - 5, 200)).toEqual(BG);
    const isMark = (x: number, y: number) => px(out, x, y).r === MARK.r;
    let minX = out.width;
    let maxX = -1;
    let minY = out.height;
    let maxY = -1;
    for (let y = 0; y < out.height; y++)
      for (let x = 0; x < out.width; x++)
        if (isMark(x, y)) {
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
    // 200px square scaled by 1.08 -> 216px, still square.
    expect(Math.abs((maxX - minX) - (maxY - minY))).toBeLessThanOrEqual(2);
    expect(Math.abs(maxX - minX + 1 - 216)).toBeLessThanOrEqual(8);
  });
});

describe("sampleBackground", () => {
  it("returns the border color, ignoring the interior mark", async () => {
    expect(await sampleBackground(await frame(200, 100))).toEqual(BG);
  });
});
