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
  EDGE_BAND_PX,
  FOREGROUND_THRESHOLD,
  holdFrames,
  keyTileFileName,
  SCENE_FRAME_INTERVAL_MS,
  SCENE_PAUSE_MS,
  SCENE_SCALE,
  STATS_FRAME_FILE,
  STATS_FRAME_ICON,
  SOFT_SEAM_ENABLED,
  tileSvg,
} from "@phantomdeck/core";
import type { SceneEntry, TileKind } from "@phantomdeck/core";
import type { Layout, Page } from "@phantomdeck/core";
import { generatedKeysDir, generatedScenesDir, PLUGIN_FOLDER_NAME } from "../src/generated-dir";
import { pluginLayout } from "../src/cli-wiring";
import { LIGHT_ARTIFACT_MAX_BY_MOOD, trimBorders } from "./scenes/trim";
import { DEFAULT_SCENE_MODE, normalizeFrame, SCENE_HEIGHT, SCENE_WIDTH } from "./scenes/normalize";
import type { NormalizeMode } from "./scenes/normalize";
import { correctSceneBackgroundWithTarget, measureBackground } from "./scenes/background";
import { buildLoopDetailed, frameChannels, fromFrame, solidFrame, toFrame } from "./scenes/loop";
import type { PairAlignment } from "./scenes/loop";
import { TOP_CLEARANCE_PX } from "./scenes/limits";
import {
  fadeEdges,
  foregroundRows,
  groupHeight,
  marginFill,
  medianGroupHeight,
  scaleSceneFrame,
  sceneGeometry,
} from "./scenes/scale";
import type { SceneGeometry } from "./scenes/scale";
import type { Rgb } from "./scenes/normalize";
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

/** Home, every drawer page and every sub-page of a contributed drawer (phantomdeck-cli X6). */
function allPages(layout: Layout): Page[] {
  const subs = Object.values(layout.subPages ?? {}).flatMap((pages) => (pages === undefined ? [] : Object.values(pages)));
  return [layout.home, ...Object.values(layout.drawers), ...subs];
}

/** Names of all icons the layout references, sorted and unique. */
export function referencedIcons(layout: Layout): string[] {
  const names = new Set<string>();
  for (const page of allPages(layout)) {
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

  // The Stats bone frame is not a key icon; buildStatsFrame handles it.
  const unreferenced = onDisk.filter((n) => !referenced.includes(n) && n !== STATS_FRAME_ICON);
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

/**
 * Downscales the Stats bone frame (`<iconsDir>/frame.png`, transparent) to 144x144 and writes
 * `<outDir>/stats-frame.png`. The plugin embeds it in the gauge SVG. Never touches the original.
 */
export async function buildStatsFrame(opts: { iconsDir: string; outDir: string }): Promise<string> {
  const iconsDir = path.resolve(opts.iconsDir);
  const outDir = path.resolve(opts.outDir);
  if (outDir === iconsDir || outDir.startsWith(iconsDir + path.sep)) {
    throw new Error("Refusing to write the Stats frame into the icons source directory");
  }
  await mkdir(outDir, { recursive: true });
  const png = await sharp(await readFile(path.join(iconsDir, `${STATS_FRAME_ICON}.png`)))
    .resize(KEY_SIZE, KEY_SIZE, { kernel: sharp.kernel.lanczos3 })
    .png({ compressionLevel: 9, adaptiveFiltering: false, palette: false, progressive: false })
    .toBuffer();
  const dest = path.join(outDir, STATS_FRAME_FILE);
  await writeFile(dest, png);
  return dest;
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
  for (const page of allPages(layout)) {
    for (const key of page) {
      if (key.kind === "empty" && key.label === "") continue;
      if (key.art === undefined || key.kind === "stat") add("placeholder", key.label);
      if (key.availableFrom > 1 || key.inert === true) add("unavailable", key.label, key.art);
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
  /** Per-mood scene scale override (tests). Defaults to `SCENE_SCALE[mood]`, and to 1.0 for a mood name not in it. */
  scale?: Record<string, number>;
  /** Per-mood light artifact rim bound override (tests). Defaults to `LIGHT_ARTIFACT_MAX_BY_MOOD[mood]`; absent means the default trim only. */
  lightArtifactMax?: Record<string, number>;
  /** Per-mood soft seam switch override (tests). Defaults to `SOFT_SEAM_ENABLED[mood]`, and to false for a mood name not in it. */
  softSeam?: Record<string, boolean>;
}

/** What the scale step measured for one mood; the build prints it and the real-asset tests assert on it. */
export interface SceneLook {
  scale: number;
  geometry: SceneGeometry;
  /** Margin fill per source frame: the measured background of the corrected frame, rounded half up. */
  fills: Rgb[];
  /** The scaled, faded source frames (the input of the loop). At scale 1.0 these are the corrected frames themselves. */
  scaledFrames: Buffer[];
  /** Group height per scaled source frame (threshold GROUP_FOREGROUND_THRESHOLD) and its median. */
  groupHeights: number[];
  medianGroupHeight: number;
  /** Smallest and largest foreground row (threshold FOREGROUND_THRESHOLD) over all scaled source frames, undefined without foreground. */
  minForegroundRow: number | undefined;
  maxForegroundRow: number | undefined;
  /** Whether the soft seam weight (R13.26) was on for this mood's in-between frames. */
  softSeam: boolean;
}

export interface BuildScenesResult {
  /** Stored frame count F per mood (sum over all pairs of 1 + k): the number of frames with tile files. */
  counts: Record<string, number>;
  /** The `scenes.json` entry per mood: `{ F, H, N, holdAfter }`. */
  scenes: Record<string, SceneEntry>;
  /** Per mood: source frame count S, per-pair in-between counts and tile file count. */
  stats: Record<string, { look: SceneLook; alignment: PairAlignment[]; translations: number[][]; s: number; pairCounts: number[]; entries: { direction: string; distance: number; count: number }[]; passShifts: { estimated: number[]; final: number[] }[]; estimationMs: number; tileFiles: number; target: { r: number; g: number; b: number } }>;
  contactSheets: string[];
}

/**
 * Scene build step 3b (R13.21 to R13.25): scale every corrected frame of a mood, anchor it at the bottom and fade the
 * picture edges that lie inside the deck. At scale 1.0 the corrected buffers are returned as they are (R13.23); the frames
 * are then only measured for the report. Fails when the picture is narrower than 2 x EDGE_BAND_PX, or when a scaled, faded
 * frame has foreground closer than TOP_CLEARANCE_PX to the picture top row.
 */
export async function scaleMoodFrames(mood: string, corrected: readonly Buffer[], scale: number, softSeam = false): Promise<{ frames: Buffer[]; look: SceneLook }> {
  const frames: Buffer[] = [];
  const fills: Rgb[] = [];
  const groupHeights: number[] = [];
  let minRow: number | undefined;
  let maxRow: number | undefined;
  let geometry: SceneGeometry | undefined;
  for (let index = 0; index < corrected.length; index++) {
    const source = corrected[index]!;
    const fill = marginFill(await measureBackground(source));
    const scaled = await scaleSceneFrame(source, scale); // validates the scale; the same Buffer at 1.0
    let out = scaled;
    const raw = await toFrame(scaled);
    const geo = sceneGeometry(scale, raw.width, raw.height);
    geometry ??= geo;
    let frame = raw;
    if (scaled !== source) {
      try {
        frame = fadeEdges(raw, geo, fill, EDGE_BAND_PX);
      } catch (err) {
        throw new Error(`Scene "${mood}" at scale ${scale}: ${err instanceof Error ? err.message : String(err)}`);
      }
      out = await fromFrame(frame, await frameChannels(source));
    }
    const rows = foregroundRows(frame, fill, FOREGROUND_THRESHOLD);
    if (geo.top >= 1 && rows !== undefined && rows.minY < geo.top + TOP_CLEARANCE_PX) {
      throw new Error(
        `Scene "${mood}" frame ${index}: foreground at row ${rows.minY}, but the picture top row is ${geo.top} ` +
          `and the top clearance is ${TOP_CLEARANCE_PX} rows (first allowed row ${geo.top + TOP_CLEARANCE_PX})`,
      );
    }
    if (rows !== undefined) {
      minRow = minRow === undefined ? rows.minY : Math.min(minRow, rows.minY);
      maxRow = maxRow === undefined ? rows.maxY : Math.max(maxRow, rows.maxY);
    }
    frames.push(out);
    fills.push(fill);
    groupHeights.push(groupHeight(frame, fill));
  }
  return {
    frames,
    look: {
      scale,
      geometry: geometry!,
      fills,
      scaledFrames: frames,
      groupHeights,
      medianGroupHeight: medianGroupHeight(groupHeights),
      minForegroundRow: minRow,
      maxForegroundRow: maxRow,
      softSeam,
    },
  };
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
    const trimmed = await Promise.all(sources.get(mood)!.map((f) => trimBorders(f, opts.lightArtifactMax?.[mood] ?? LIGHT_ARTIFACT_MAX_BY_MOOD[mood])));
    for (const m of ["cover", "letterbox"] as const) {
      sheetFrames[m].push(...(await Promise.all(trimmed.map((f) => normalizeFrame(f, m)))));
    }
    const normalized = await Promise.all(trimmed.map((f) => normalizeFrame(f, mode)));
    const { frames: corrected, target } = await correctSceneBackgroundWithTarget(normalized);
    const scale = opts.scale?.[mood] ?? (SCENE_SCALE as Record<string, number>)[mood] ?? 1;
    const softSeam = opts.softSeam?.[mood] ?? (SOFT_SEAM_ENABLED as Record<string, boolean>)[mood] ?? false;
    const { frames: scaled, look } = await scaleMoodFrames(mood, corrected, scale, softSeam);
    const clean = await solidFrame(scaled[0]!, target);
    const { frames: loop, counts: pairCounts, entries, passShifts, estimationMs, translations, alignment } = await buildLoopDetailed(scaled, clean, { softSeam });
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
    stats[mood] = { look, alignment, translations, s: corrected.length, pairCounts, entries, passShifts, estimationMs, tileFiles, target };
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
  const iconsDir = path.join(repoRoot, "assets", "icons");
  // The layout the plugin runs with, contributed drawers included, so their keys get tiles too.
  const { layout } = pluginLayout(iconsDir);
  const result = await buildKeyIcons({
    layout,
    iconsDir,
    outDir: out.keys,
    warn: (m) => process.stderr.write(`warn: ${m}\n`),
  });
  process.stdout.write(`Wrote ${result.written.length} key icons\n`);
  const tiles = await buildPlaceholderTiles({ layout, iconsDir, outDir: out.keys });
  process.stdout.write(`Wrote ${tiles.length} placeholder tiles\n`);
  await buildStatsFrame({ iconsDir, outDir: out.keys });
  process.stdout.write("Wrote the Stats bone frame\n");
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
    const lk = st.look;
    const g = lk.geometry;
    process.stdout.write(
      `  look: scale=${lk.scale} picture=${g.width}x${g.height} left=${g.left} rightMargin=${g.rightMargin} top=${g.top} ` +
        `medianGroupHeight=${lk.medianGroupHeight} (per frame [${lk.groupHeights.join(",")}]) ` +
        `foregroundRows min=${lk.minForegroundRow ?? "none"} max=${lk.maxForegroundRow ?? "none"} softSeam=${lk.softSeam ? "on" : "off"}\n`,
    );
    for (const al of st.alignment) {
      process.stdout.write(
        `  align ${al.pass === 0 ? "mirrored" : "forward"} pair ${al.index}: dx=${al.dx} sadGain=${al.gainPercent.toFixed(1)}% residual=${al.residual.toFixed(2)}\n`,
      );
    }
  }
  process.stdout.write(`Scenes folder: ${await folderBytes(out.scenes)} bytes\n`);
  process.stdout.write(`Scene build time: ${Date.now() - started} ms\n`);
  for (const sheet of scenes.contactSheets) process.stdout.write(`Contact sheet: ${sheet}\n`);
}
