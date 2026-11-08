import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { stitchFrame } from "../scripts/review-strip";
import { sliceFrame, tileFileName } from "../scripts/scenes/slice";

describe("review strip stitch", () => {
  it("stitching the 15 tiles of a sliced frame gives back the frame", async () => {
    const w = 720;
    const h = 432;
    const raw = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 3;
        raw[o] = x % 256;
        raw[o + 1] = y % 256;
        raw[o + 2] = (x * 7 + y * 3) % 256;
      }
    }
    const frame = await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
    const tiles = await sliceFrame(frame);
    const dir = await mkdtemp(path.join(os.tmpdir(), "pd-stitch-"));
    try {
      await Promise.all(tiles.map((t, i) => writeFile(path.join(dir, tileFileName(0, i)), t)));
      const out = await sharp(await stitchFrame(dir, 0)).removeAlpha().raw().toBuffer();
      expect(out.equals(raw)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
