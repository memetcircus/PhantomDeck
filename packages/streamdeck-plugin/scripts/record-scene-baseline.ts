/**
 * Records the scene baseline fixture (RA-1, R13.23).
 *
 * Builds the accepted moods `normal` and `worried` from `assets/` with the current code into a
 * temporary folder (never into `assets/`) and writes `test/fixtures/scene-baseline.json`:
 * the commit hash it ran at, the installed `sharp` version, per stored frame the sha256 of the
 * concatenated bytes of its 15 tile files and the sha256 of its decoded pixels, and the
 * `scenes.json` entries of both moods. The fixture holds no absolute or personal paths.
 *
 * Run it only on a commit the owner has accepted: `npm run record:scene-baseline`.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import type { SceneEntry } from "@phantomdeck/core";
import { buildScenes } from "./build-assets";
import { TILE_COUNT, tileFileName } from "./scenes/slice";

/** The moods whose scenes must stay byte-identical across the onfire amendment. */
export const BASELINE_MOODS = ["normal", "worried"] as const;
export type BaselineMood = (typeof BASELINE_MOODS)[number];

export interface FrameDigest {
  /** sha256 (hex) of the concatenated bytes of the 15 tile files, in tile order. */
  files: string;
  /** sha256 (hex) of the concatenated decoded RGBA pixels of the 15 tiles, in tile order. */
  pixels: string;
}

export interface SceneBaseline {
  /** Commit hash the fixture was recorded at. */
  commit: string;
  /** Installed `sharp` package version. */
  sharp: string;
  moods: Record<BaselineMood, { scene: SceneEntry; frames: FrameDigest[] }>;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(here, "..");
const repoRoot = path.resolve(pluginRoot, "../..");

/** Path of the committed fixture. */
export const BASELINE_FIXTURE_PATH = path.join(pluginRoot, "test", "fixtures", "scene-baseline.json");

const sha256 = (...parts: Uint8Array[]): string => {
  const h = createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest("hex");
};

/** Version of the installed `sharp` package. Its `exports` hide package.json, so find it from the entry file. */
export async function installedSharpVersion(): Promise<string> {
  let dir = path.dirname(createRequire(import.meta.url).resolve("sharp"));
  for (;;) {
    try {
      const pkg = JSON.parse(await readFile(path.join(dir, "package.json"), "utf8")) as { name?: string; version?: string };
      if (pkg.name === "sharp" && pkg.version !== undefined) return pkg.version;
    } catch {
      // no package.json in this folder: keep walking up
    }
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error("Cannot find the sharp package.json");
    dir = parent;
  }
}

/** File digest and pixel digest of every stored frame of one built mood folder. */
export async function digestMood(moodDir: string, frameCount: number): Promise<FrameDigest[]> {
  const out: FrameDigest[] = [];
  for (let frame = 0; frame < frameCount; frame++) {
    const files: Buffer[] = [];
    const pixels: Buffer[] = [];
    for (let tile = 0; tile < TILE_COUNT; tile++) {
      const bytes = await readFile(path.join(moodDir, tileFileName(frame, tile)));
      files.push(bytes);
      pixels.push(await sharp(bytes).ensureAlpha().raw().toBuffer());
    }
    out.push({ files: sha256(...files), pixels: sha256(...pixels) });
  }
  return out;
}

/** Builds normal and worried from `assetsDir` into a temporary folder and returns the baseline. */
export async function recordBaseline(assetsDir: string, commit: string): Promise<SceneBaseline> {
  const tmp = await mkdtemp(path.join(tmpdir(), "phantomdeck-baseline-"));
  try {
    const out = path.join(tmp, "scenes");
    const { scenes } = await buildScenes({ scenesSrcDir: assetsDir, outDir: out, moods: BASELINE_MOODS });
    const moods = {} as SceneBaseline["moods"];
    for (const mood of BASELINE_MOODS) {
      const scene = scenes[mood]!;
      moods[mood] = { scene, frames: await digestMood(path.join(out, mood), scene.F) };
    }
    return { commit, sharp: await installedSharpVersion(), moods };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

/** The fixture text: stable key order, two-space indent, trailing newline. */
export function serializeBaseline(b: SceneBaseline): string {
  return JSON.stringify(b, null, 2) + "\n";
}

export async function main(): Promise<void> {
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
  const baseline = await recordBaseline(path.join(repoRoot, "assets"), commit);
  await mkdir(path.dirname(BASELINE_FIXTURE_PATH), { recursive: true });
  await writeFile(BASELINE_FIXTURE_PATH, serializeBaseline(baseline));
  for (const mood of BASELINE_MOODS) {
    const m = baseline.moods[mood];
    process.stdout.write(`${mood}: ${m.frames.length} digest pairs, scene ${JSON.stringify(m.scene)}\n`);
  }
  process.stdout.write(`Recorded at commit ${commit} with sharp ${baseline.sharp}\n`);
}
