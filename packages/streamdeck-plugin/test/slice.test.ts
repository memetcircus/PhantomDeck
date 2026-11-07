import { describe, expect, it } from "vitest";
import fc from "fast-check";
import sharp from "sharp";
import { sliceFrame, tileFileName, TILE_COUNT, TILE_SIZE } from "../scripts/scenes/slice";

const W = 720;
const H = 432;

async function stitch(tiles: Buffer[]): Promise<Buffer> {
  return sharp({ create: { width: W, height: H, channels: 3, background: { r: 0, g: 0, b: 0 } } })
    .composite(
      tiles.map((input, i) => ({
        input,
        left: (i % 5) * TILE_SIZE,
        top: Math.floor(i / 5) * TILE_SIZE,
      })),
    )
    .removeAlpha()
    .raw()
    .toBuffer();
}

describe("tileFileName", () => {
  it("zero-pads both numbers to two digits", () => {
    expect(tileFileName(0, 0)).toBe("frame-00-tile-00.png");
    expect(tileFileName(5, 14)).toBe("frame-05-tile-14.png");
    expect(tileFileName(12, 7)).toBe("frame-12-tile-07.png");
  });
});

describe("sliceFrame", () => {
  it("returns 15 tiles of 144x144 with index row*5+col", async () => {
    // Each tile gets a unique red value equal to its expected index.
    const data = Buffer.alloc(W * H * 3);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = Math.floor(y / TILE_SIZE) * 5 + Math.floor(x / TILE_SIZE);
        data[(y * W + x) * 3] = idx * 10;
      }
    }
    const png = await sharp(data, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
    const tiles = await sliceFrame(png);
    expect(tiles).toHaveLength(TILE_COUNT);
    for (let i = 0; i < tiles.length; i++) {
      const { data: d, info } = await sharp(tiles[i]!).raw().toBuffer({ resolveWithObject: true });
      expect(info.width).toBe(TILE_SIZE);
      expect(info.height).toBe(TILE_SIZE);
      expect(d[0]).toBe(i * 10);
    }
  });

  it("rejects a frame of the wrong size", async () => {
    const png = await sharp({
      create: { width: 100, height: 100, channels: 3, background: "#000" },
    })
      .png()
      .toBuffer();
    await expect(sliceFrame(png)).rejects.toThrow(/expects 720x432/);
  });

  it("SL-1: slice then stitch equals the original", async () => {
    // Validates: Requirements 13.5, 13.8
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 0x7fffffff }),
        async (seed) => {
          // Random full-size image from a seeded xorshift PRNG; a 933 KB array
          // arbitrary would overflow fast-check's shrinker.
          const original = Buffer.alloc(W * H * 3);
          let s = seed;
          for (let i = 0; i < original.length; i++) {
            s ^= s << 13;
            s ^= s >>> 17;
            s ^= s << 5;
            original[i] = s & 0xff;
          }
          const png = await sharp(original, { raw: { width: W, height: H, channels: 3 } })
            .png()
            .toBuffer();
          const restored = await stitch(await sliceFrame(png));
          expect(restored.equals(original)).toBe(true);
        },
      ),
      { numRuns: 15 },
    );
  }, 60_000);
});
