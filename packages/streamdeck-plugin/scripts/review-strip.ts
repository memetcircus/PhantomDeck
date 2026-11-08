/**
 * Review strip (development only, never committed): for each mood, stitches the 15 tiles of every stored frame of the
 * first (mirrored) pass back into a 720x432 frame, shrinks it to 240x144 and lays the frames out 5 per row, in loop
 * order including the in-betweens, so double images are easy to spot. Reads the built output, writes to
 * /tmp/phantomdeck-shots/pass-<mood>.png.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { buildOutputDirs, SCENE_MOODS } from "./build-assets";
import { TILE_COLS, TILE_COUNT, TILE_SIZE, tileFileName } from "./scenes/slice";

const OUT_DIR = "/tmp/phantomdeck-shots";
const THUMB_W = 240;
const THUMB_H = 144;
const PER_ROW = 5;
const PNG = { compressionLevel: 9, adaptiveFiltering: false, palette: false, progressive: false };

async function stitch(moodDir: string, frame: number): Promise<Buffer> {
  const tiles = await Promise.all(
    Array.from({ length: TILE_COUNT }, async (_, t) => ({
      input: await readFile(path.join(moodDir, tileFileName(frame, t))),
      left: (t % TILE_COLS) * TILE_SIZE,
      top: Math.floor(t / TILE_COLS) * TILE_SIZE,
    })),
  );
  return sharp({
    create: { width: TILE_SIZE * TILE_COLS, height: TILE_SIZE * 3, channels: 3, background: { r: 0, g: 0, b: 0 } },
  })
    .composite(tiles)
    .resize(THUMB_W, THUMB_H, { fit: "fill" })
    .png(PNG)
    .toBuffer();
}

async function main(): Promise<void> {
  const scenesDir = buildOutputDirs().scenes;
  const scenes = JSON.parse(await readFile(path.join(scenesDir, "scenes.json"), "utf8")) as Record<
    string,
    { F: number; holdAfter: number[] }
  >;
  await mkdir(OUT_DIR, { recursive: true });
  for (const mood of SCENE_MOODS) {
    const entry = scenes[mood];
    if (entry === undefined) continue;
    // The first pass is stored frames 0 .. b - 1, where b is the stored index of the second clean frame.
    const count = entry.holdAfter[1]!;
    const thumbs = [];
    for (let f = 0; f < count; f++) thumbs.push(await stitch(path.join(scenesDir, mood), f));
    const rows = Math.ceil(count / PER_ROW);
    const sheet = await sharp({
      create: { width: THUMB_W * PER_ROW, height: THUMB_H * rows, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .composite(thumbs.map((input, i) => ({ input, left: (i % PER_ROW) * THUMB_W, top: Math.floor(i / PER_ROW) * THUMB_H })))
      .png(PNG)
      .toBuffer();
    const dest = path.join(OUT_DIR, `pass-${mood}.png`);
    await writeFile(dest, sheet);
    process.stdout.write(`${mood}: ${count} frames -> ${dest}\n`);
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
