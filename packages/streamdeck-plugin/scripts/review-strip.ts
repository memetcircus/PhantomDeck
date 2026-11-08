/**
 * Review strip (development only, never committed): for each mood, stitches the 15 tiles of every stored frame back
 * into a 720x432 frame, shrinks it to 240x144, writes the frame number on it and lays the frames out 5 per row.
 * Writes /tmp/phantomdeck-shots/pass-<mood>.png (first, mirrored pass in loop order: stored frames 0 .. holdAfter[1])
 * and /tmp/phantomdeck-shots/exit-<mood>.png (the last 16 stored frames, the forward pass exit).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { buildOutputDirs, SCENE_MOODS } from "./build-assets";
import { TILE_COLS, TILE_COUNT, TILE_ROWS, TILE_SIZE, tileFileName } from "./scenes/slice";

const OUT_DIR = "/tmp/phantomdeck-shots";
const THUMB_W = 240;
const THUMB_H = 144;
const PER_ROW = 5;
const EXIT_FRAMES = 16;
const PNG = { compressionLevel: 9, adaptiveFiltering: false, palette: false, progressive: false };

/** Stitches the 15 tiles of one stored frame into a 720x432 canvas (tile t at column t % 5, row floor(t / 5)). */
export async function stitchFrame(moodDir: string, frame: number): Promise<Buffer> {
  const tiles = await Promise.all(
    Array.from({ length: TILE_COUNT }, async (_, t) => ({
      input: await readFile(path.join(moodDir, tileFileName(frame, t))),
      left: (t % TILE_COLS) * TILE_SIZE,
      top: Math.floor(t / TILE_COLS) * TILE_SIZE,
    })),
  );
  return sharp({
    create: {
      width: TILE_SIZE * TILE_COLS,
      height: TILE_SIZE * TILE_ROWS,
      channels: 3,
      background: { r: 0, g: 0, b: 0 },
    },
  })
    .composite(tiles)
    .png(PNG)
    .toBuffer();
}

async function thumbnail(moodDir: string, frame: number): Promise<Buffer> {
  const label = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${THUMB_W}" height="${THUMB_H}">` +
      `<rect x="0" y="0" width="34" height="18" fill="#000" fill-opacity="0.7"/>` +
      `<text x="4" y="14" font-family="Helvetica, Arial, sans-serif" font-size="14" fill="#fff">${frame}</text></svg>`,
  );
  return sharp(await stitchFrame(moodDir, frame))
    .resize(THUMB_W, THUMB_H, { fit: "fill" })
    .composite([{ input: label }])
    .png(PNG)
    .toBuffer();
}

async function sheet(moodDir: string, frames: number[]): Promise<Buffer> {
  const thumbs = [];
  for (const f of frames) thumbs.push(await thumbnail(moodDir, f));
  const rows = Math.ceil(frames.length / PER_ROW);
  return sharp({
    create: { width: THUMB_W * PER_ROW, height: THUMB_H * rows, channels: 3, background: { r: 0, g: 0, b: 0 } },
  })
    .composite(thumbs.map((input, i) => ({ input, left: (i % PER_ROW) * THUMB_W, top: Math.floor(i / PER_ROW) * THUMB_H })))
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
    const moodDir = path.join(scenesDir, mood);
    const count = entry.holdAfter[1]!;
    const pass = path.join(OUT_DIR, `pass-${mood}.png`);
    await writeFile(pass, await sheet(moodDir, Array.from({ length: count }, (_, f) => f)));
    const first = Math.max(0, entry.F - EXIT_FRAMES);
    const exit = path.join(OUT_DIR, `exit-${mood}.png`);
    await writeFile(exit, await sheet(moodDir, Array.from({ length: entry.F - first }, (_, f) => first + f)));
    process.stdout.write(`${mood}: F=${entry.F}, pass ${count} frames -> ${pass}, exit ${first}..${entry.F - 1} -> ${exit}\n`);
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
