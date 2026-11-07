import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  BACKGROUND_TOLERANCE,
  correctSceneBackground,
  measureBackground,
} from "../scripts/scenes/background";

type Color = [number, number, number];
const W = 120;
const H = 96;

/** Frame filled with `bg`; `paint` may overwrite regions as [x, y, w, h, color]. */
async function frame(bg: Color, paint: Array<[number, number, number, number, Color]> = []) {
  const data = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i++) data.set(bg, i * 3);
  for (const [x0, y0, w, h, c] of paint) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) data.set(c, (y * W + x) * 3);
  }
  return sharp(data, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
}

describe("correctSceneBackground", () => {
  it("brings frames with known drift within tolerance of the scene target", async () => {
    const frames = [
      await frame([60, 30, 90], [[50, 40, 20, 20, [255, 255, 255]]]),
      await frame([66, 28, 97]),
      await frame([55, 35, 84]),
    ];
    const out = await correctSceneBackground(frames);
    const bgs = await Promise.all(out.map((f) => measureBackground(f)));
    for (const bg of bgs) {
      expect(Math.abs(bg.r - 60)).toBeLessThanOrEqual(BACKGROUND_TOLERANCE);
      expect(Math.abs(bg.g - 30)).toBeLessThanOrEqual(BACKGROUND_TOLERANCE);
      expect(Math.abs(bg.b - 90)).toBeLessThanOrEqual(BACKGROUND_TOLERANCE);
    }
  });

  it("rejects a corner patch that holds foreground content", async () => {
    const white: Color = [255, 255, 255];
    const dirty = await frame([60, 30, 90], [[0, 0, 24, 24, white]]);
    const bg = await measureBackground(dirty);
    expect(bg).toEqual({ r: 60, g: 30, b: 90 });
  });

  it("tolerates foreground covering under half of a patch", async () => {
    const dirty = await frame([60, 30, 90], [[0, 0, 24, 10, [255, 0, 0]]]);
    const bg = await measureBackground(dirty);
    expect(bg).toEqual({ r: 60, g: 30, b: 90 });
  });

  it("fails with an error when a frame cannot be corrected", async () => {
    // Top corners at 250 and bottom corners at 0: a +75 offset clips the top patches.
    const split = await frame([0, 0, 0], [[0, 0, W, 30, [250, 250, 250]]]);
    const frames = [await frame([200, 200, 200]), await frame([200, 200, 200]), split];
    await expect(correctSceneBackground(frames)).rejects.toThrow(/could not be corrected/);
  });

  it("returns an empty list for an empty scene", async () => {
    expect(await correctSceneBackground([])).toEqual([]);
  });
});
