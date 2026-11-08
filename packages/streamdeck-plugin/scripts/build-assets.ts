/**
 * Asset build.
 *
 * Part 1, key icons: reads the icons that the Layout references from
 * `assets/icons` (472x472) and writes 144x144 PNGs to
 * `<name>.sdPlugin/imgs/generated/keys/<name>.png`.
 *
 * Part 2, scenes: for each mood folder runs trim, normalize, background
 * correction, alternating loop (mirror and in-between frames) and slice, and writes `<name>.sdPlugin/imgs/generated/scenes/<mood>/frame-FF-tile-TT.png`,
 * `scenes.json` and a contact sheet per normalize mode.
 *
 * Never writes into `assets/`. Output is deterministic: fixed resize kernel,
 * fixed PNG settings, no metadata, sorted file order.
 */
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  buildLoopLayout,
  holdFrames,
  keyTileFileName,
  LAYOUT,
  SCENE_FRAME_INTERVAL_MS,
  SCENE_PAUSE_MS,
  tileSvg,
} from "@phantomdeck/core";
import type { SceneEntry, TileKind } from "@phantomdeck/core";
import type { Layout } from "@phantomdeck/core";
import { generatedKeysDir, generatedScenesDir, PLUGIN_FOLDER_NAME } from "../src/generated-dir";
import { trimBorders } from "./scenes/trim";
import { DEFAULT_SCENE_MODE, normalizeFrame, SCENE_HEIGHT, SCENE_WIDTH } from "./scenes/normalize";
import type { NormalizeMode } from "./scenes/normalize";
import { correctSceneBackgroundWithTarget } from "./scenes/background";
import { buildLoopDetailed, solidFrame } from "./scenes/loop";
import { sliceFrame, tileFileName } from "./scenes/slice";

export const KEY_SIZE = 144;

export interface BuildKeyIconsOptions {
  layout: Layout;
  iconsDir: string;
  /** Directory that receives `<name>.png`. Must not be inside `assets/`. */
  outDir: string;
  warn?: (message: string) => void;
}

export interface BuildKeyIconsResult {
  written: string[];
  unreferenced: string[];
}

/** Names of all icons the layout references, sorted and unique. */
export function referencedIcons(layout: Layout): string[] {
  const names = new Set<string>();
  const pages = [layout.home, ...Object.values(layout.drawers)];
  for (const page of pages) {
    for (const key of page) {
      if (key.art !== undefined) names.add(key.art);
    }
  }
  return [...names].sort();
}

export async function buildKeyIcons(opts: BuildKeyIconsOptions): Promise<BuildKeyIconsResult> {
  const warn = opts.warn ?? (() => {});
  const iconsDir = path.resolve(opts.iconsDir);
  const outDir = path.resolve(opts.outDir);
  if (outDir === iconsDir || outDir.startsWith(iconsDir + path.sep)) {
    throw new Error("Refusing to write key icons into the icons source directory");
  }

  const referenced = referencedIcons(opts.layout);
  const onDisk = (await readdir(iconsDir))
    .filter((f) => f.toLowerCase().endsWith(".png"))
    .map((f) => f.slice(0, -4))
    .sort();

  const unreferenced = onDisk.filter((n) => !referenced.includes(n));
  for (const name of unreferenced) warn(`Unreferenced icon: ${name}.png is not used by the layout`);

  await mkdir(outDir, { recursive: true });
  const written: string[] = [];
  for (const name of referenced) {
    const src = path.join(iconsDir, `${name}.png`);
    let input: Buffer;
    try {
      input = await readFile(src);
    } catch {
      throw new Error(`Layout references icon "${name}" but ${name}.png is missing`);
    }
    const png = await sharp(input)
      .resize(KEY_SIZE, KEY_SIZE, { kernel: sharp.kernel.lanczos3 })
      .png({ compressionLevel: 9, adaptiveFiltering: false, palette: false, progressive: false })
      .toBuffer();
    const dest = path.join(outDir, `${name}.png`);
    await writeFile(dest, png);
    written.push(dest);
  }
  return { written, unreferenced };
}

/** One generated tile the runtime resolver may ask for. */
export interface TileSpec {
  kind: TileKind;
  label: string;
  fileName: string;
  /** Icon name when the key has art. A dimmed tile is then the icon, dimmed; otherwise it is a label tile. */
  art?: string;
}

/** Brightness (RGB multiplier) and saturation factors of a dimmed icon (unavailable keys, R3.6). */
export const DIM_BRIGHTNESS = 0.5;
export const DIM_SATURATION = 0.4;

/**
 * Tiles the resolver needs for a layout: a placeholder for every key without art (and every
 * `stat` key), a dimmed tile for every key of a later phase (the dimmed icon when it has art),
 * and the blank tile.
 * Sorted by file name. Throws when two different tiles map to the same file name.
 */
export function requiredTiles(layout: Layout): TileSpec[] {
  const byName = new Map<string, TileSpec>();
  const add = (kind: TileKind, label: string, art?: string): void => {
    const fileName = keyTileFileName(kind, label, art);
    const existing = byName.get(fileName);
    // Keys with the same art share one dimmed icon, whatever their label. Label tiles must not clash.
    if (existing !== undefined && art === undefined && existing.label !== label) {
      throw new Error(`Tile file name clash: "${existing.label}" and "${label}" both map to ${fileName}`);
    }
    byName.set(fileName, art === undefined ? { kind, label, fileName } : { kind, label, fileName, art });
  };
  add("empty", "");
  for (const page of [layout.home, ...Object.values(layout.drawers)]) {
    for (const key of page) {
      if (key.kind === "empty" && key.label === "") continue;
      if (key.art === undefined || key.kind === "stat") add("placeholder", key.label);
      if (key.availableFrom > 1) add("unavailable", key.label, key.art);
    }
  }
  return [...byName.values()].sort((a, b) => a.fileName.localeCompare(b.fileName));
}

/**
 * Rasterizes the placeholder, dimmed and blank tiles to 144x144 PNG files. The Stream Deck app
 * does not draw SVG text, so the labels must be baked into pixels here. A dimmed key with art
 * is the icon with lower brightness and saturation.
 */
export async function buildPlaceholderTiles(opts: { layout: Layout; iconsDir: string; outDir: string }): Promise<string[]> {
  const outDir = path.resolve(opts.outDir);
  await mkdir(outDir, { recursive: true });
  const written: string[] = [];
  for (const tile of requiredTiles(opts.layout)) {
    const source =
      tile.art === undefined
        ? sharp(Buffer.from(tileSvg(tile.kind, tile.label), "utf8")).resize(KEY_SIZE, KEY_SIZE)
        : sharp(await readFile(path.join(opts.iconsDir, `${tile.art}.png`)))
            .resize(KEY_SIZE, KEY_SIZE, { kernel: sharp.kernel.lanczos3 })
            .modulate({ saturation: DIM_SATURATION })
            .linear([DIM_BRIGHTNESS, DIM_BRIGHTNESS, DIM_BRIGHTNESS, 1], [0, 0, 0, 0]);
    const png = await source
      .png({ compressionLevel: 9, adaptiveFiltering: false, palette: false, progressive: false })
      .toBuffer();
    const dest = path.join(outDir, tile.fileName);
    await writeFile(dest, png);
    written.push(dest);
  }
  return written;
}

export const SCENE_MOODS = ["normal", "worried", "onfire"] as const;
export type SceneMood = (typeof SCENE_MOODS)[number];

export interface BuildScenesOptions {
  /** Folder that holds one sub-folder per mood with the source PNG frames. */
  scenesSrcDir: string;
  /** Receives `<mood>/frame-FF-tile-TT.png`, `scenes.json` and the contact sheets. */
  outDir: string;
  /** Moods to build. Defaults to normal, worried and onfire. */
  moods?: readonly string[];
  /** Normalize mode for the tiles. Defaults to DEFAULT_SCENE_MODE. */
  mode?: NormalizeMode;
}

export interface BuildScenesResult {
  /** Stored frame count F per mood (sum over all pairs of 1 + k): the number of frames with tile files. */
  counts: Record<string, number>;
  /** The `scenes.json` entry per mood: `{ F, H, N, holdAfter }`. */
  scenes: Record<string, SceneEntry>;
  /** Per mood: source frame count S, per-pair in-between counts and tile file count. */
  stats: Record<string, { s: number; pairCounts: number[]; entries: { direction: string; distance: number; count: number }[]; passShifts: { estimated: number[]; final: number[] }[]; estimationMs: number; tileFiles: number; target: { r: number; g: number; b: number } }>;
  contactSheets: string[];
}

const SHEET_PNG = { compressionLevel: 9, adaptiveFiltering: false, palette: false, progressive: false };
const THUMB_W = SCENE_WIDTH / 3;
const THUMB_H = SCENE_HEIGHT / 3;
const SHEET_COLS = 5;

async function listFrames(dir: string, mood: string): Promise<string[]> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    throw new Error(`Scene folder for mood "${mood}" is missing: ${dir}`);
  }
  const files = entries
    .filter((f) => f.toLowerCase().endsWith(".png"))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (files.length === 0) throw new Error(`Scene "${mood}" has zero source frames in ${dir}`);
  return files;
}

/** Lay thumbnails out in a grid, SHEET_COLS per row. */
async function contactSheet(frames: Buffer[]): Promise<Buffer> {
  const rows = Math.ceil(frames.length / SHEET_COLS);
  const thumbs = await Promise.all(
    frames.map((f) => sharp(f).resize(THUMB_W, THUMB_H, { fit: "fill" }).png(SHEET_PNG).toBuffer()),
  );
  return sharp({
    create: {
      width: THUMB_W * SHEET_COLS,
      height: THUMB_H * rows,
      channels: 3,
      background: { r: 0, g: 0, b: 0 },
    },
  })
    .composite(
      thumbs.map((input, i) => ({
        input,
        left: (i % SHEET_COLS) * THUMB_W,
        top: Math.floor(i / SHEET_COLS) * THUMB_H,
      })),
    )
    .png(SHEET_PNG)
    .toBuffer();
}

export async function buildScenes(opts: BuildScenesOptions): Promise<BuildScenesResult> {
  const srcDir = path.resolve(opts.scenesSrcDir);
  const outDir = path.resolve(opts.outDir);
  if (outDir === srcDir || outDir.startsWith(srcDir + path.sep) || srcDir.startsWith(outDir + path.sep)) {
    throw new Error("Scene output directory must not overlap the scene source directory");
  }
  const mode = opts.mode ?? DEFAULT_SCENE_MODE;
  const moods = opts.moods ?? SCENE_MOODS;

  // Read and validate everything before touching the output.
  const sources = new Map<string, Buffer[]>();
  for (const mood of moods) {
    const dir = path.join(srcDir, mood);
    const files = await listFrames(dir, mood);
    sources.set(mood, await Promise.all(files.map((f) => readFile(path.join(dir, f)))));
  }

  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  const counts: Record<string, number> = {};
  const scenes: Record<string, SceneEntry> = {};
  const stats: BuildScenesResult["stats"] = {};
  const holds = holdFrames(SCENE_PAUSE_MS, SCENE_FRAME_INTERVAL_MS);
  const sheetFrames: Record<NormalizeMode, Buffer[]> = { cover: [], letterbox: [] };

  for (const mood of moods) {
    const trimmed = await Promise.all(sources.get(mood)!.map((f) => trimBorders(f)));
    for (const m of ["cover", "letterbox"] as const) {
      sheetFrames[m].push(...(await Promise.all(trimmed.map((f) => normalizeFrame(f, m)))));
    }
    const normalized = await Promise.all(trimmed.map((f) => normalizeFrame(f, mode)));
    const { frames: corrected, target } = await correctSceneBackgroundWithTarget(normalized);
    const clean = await solidFrame(corrected[0]!, target);
    const { frames: loop, counts: pairCounts, entries, passShifts, estimationMs } = await buildLoopDetailed(corrected, clean);
    const layout = buildLoopLayout(pairCounts, holds);
    if (layout.F !== loop.length) throw new Error(`Scene "${mood}": layout F ${layout.F} != ${loop.length} built frames`);

    const moodDir = path.join(outDir, mood);
    await mkdir(moodDir, { recursive: true });
    for (let frame = 0; frame < loop.length; frame++) {
      const tiles = await sliceFrame(loop[frame]!);
      for (let t = 0; t < tiles.length; t++) {
        await writeFile(path.join(moodDir, tileFileName(frame, t)), tiles[t]!);
      }
    }
    const tileFiles = (await readdir(moodDir)).length;
    if (tileFiles !== layout.F * 15) {
      throw new Error(`Scene "${mood}": wrote ${tileFiles} tile files, expected F x 15 = ${layout.F * 15}`);
    }
    counts[mood] = layout.F;
    scenes[mood] = { F: layout.F, H: layout.H, N: layout.N, holdAfter: layout.holdAfter };
    stats[mood] = { s: corrected.length, pairCounts, entries, passShifts, estimationMs, tileFiles, target };
  }

  await writeFile(path.join(outDir, "scenes.json"), JSON.stringify(scenes) + "\n");

  const contactSheets: string[] = [];
  for (const m of ["cover", "letterbox"] as const) {
    const dest = path.join(outDir, `contact-sheet-${m}.png`);
    await writeFile(dest, await contactSheet(sheetFrames[m]));
    contactSheets.push(dest);
  }
  return { counts, scenes, stats, contactSheets };
}

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(here, "..");
const repoRoot = path.resolve(pluginRoot, "../..");

/** Output folders of the build: inside the `.sdPlugin` folder, where the plugin reads them. */
export function buildOutputDirs(): { keys: string; scenes: string } {
  const pluginDir = path.join(pluginRoot, PLUGIN_FOLDER_NAME);
  return { keys: generatedKeysDir(pluginDir), scenes: generatedScenesDir(pluginDir) };
}
async function folderBytes(dir: string): Promise<number> {
  let total = 0;
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? await folderBytes(p) : (await stat(p)).size;
  }
  return total;
}
export async function main(): Promise<void> {
  const started = Date.now();
  const out = buildOutputDirs();
  const result = await buildKeyIcons({
    layout: LAYOUT,
    iconsDir: path.join(repoRoot, "assets", "icons"),
    outDir: out.keys,
    warn: (m) => process.stderr.write(`warn: ${m}\n`),
  });
  process.stdout.write(`Wrote ${result.written.length} key icons\n`);
  const tiles = await buildPlaceholderTiles({ layout: LAYOUT, iconsDir: path.join(repoRoot, "assets", "icons"), outDir: out.keys });
  process.stdout.write(`Wrote ${tiles.length} placeholder tiles\n`);
  const scenes = await buildScenes({
    scenesSrcDir: path.join(repoRoot, "assets"),
    outDir: out.scenes,
  });
  for (const [mood, st] of Object.entries(scenes.stats)) {
    const e = scenes.scenes[mood]!;
    process.stdout.write(
      `Scene ${mood}: S=${st.s} k=[${st.pairCounts.join(",")}] F=${e.F} H=${e.H} N=${e.N} holdAfter=[${e.holdAfter.join(",")}] tileFiles=${st.tileFiles} estimationMs=${st.estimationMs} clean=rgb(${st.target.r},${st.target.g},${st.target.b})\n`,
    );
    st.passShifts.forEach((p, i) => {
      process.stdout.write(
        `  pass ${i === 0 ? "mirrored" : "forward"}: estimated=[${p.estimated.join(",")}] substituted=[${p.final.join(",")}]\n`,
      );
    });
    for (const en of st.entries) {
      process.stdout.write(`  entry ${en.direction}: D=${en.distance} m=${en.count}\n`);
    }
  }
  process.stdout.write(`Scenes folder: ${await folderBytes(out.scenes)} bytes\n`);
  process.stdout.write(`Scene build time: ${Date.now() - started} ms\n`);
  for (const sheet of scenes.contactSheets) process.stdout.write(`Contact sheet: ${sheet}\n`);
}
