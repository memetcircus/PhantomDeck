/**
 * Preview video (development only, R13.27): stitches the generated tiles of one mood back into 720x432 frames, one per
 * loop position (holds included, so the video has N images) and encodes them with ffmpeg at the player's frame rate.
 * Not imported by `plugin.ts` or any `src/` file, not part of the plugin bundle, never run by tests (R30.11).
 * The video and the working frames live under /tmp and are never committed.
 *
 * Order of checks: mood name, output path, ffmpeg, scenes.json, then the private working directory. A failure before
 * the last step leaves nothing on disk.
 */
import { execFile as nodeExecFile } from "node:child_process";
import { chmod, lstat, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { isValidEntry, SCENE_FRAME_INTERVAL_MS, storedFrame } from "@phantomdeck/core";
import type { SceneEntry } from "@phantomdeck/core";
import { buildOutputDirs, SCENE_MOODS } from "./build-assets";
import type { SceneMood } from "./build-assets";
import { stitchFrame } from "./review-strip";

export const TMP_ROOT = "/tmp";
export const WORK_DIR_PREFIX = "/tmp/phantomdeck-preview-";

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}
/** `1000 / SCENE_FRAME_INTERVAL_MS` as an exact fraction for ffmpeg: 500/33 for 66 ms (15.1515 images per second). */
export const FRAMERATE = `${1000 / gcd(1000, SCENE_FRAME_INTERVAL_MS)}/${SCENE_FRAME_INTERVAL_MS / gcd(1000, SCENE_FRAME_INTERVAL_MS)}`;

export class PreviewPathError extends Error {
  constructor(public readonly offendingPath: string, reason = "is not under /tmp") {
    super(`Output path ${offendingPath} ${reason}; the preview video must stay under /tmp.`);
    this.name = "PreviewPathError";
  }
}
export class FfmpegMissingError extends Error {
  constructor() {
    super("ffmpeg is not installed; install it, for example with Homebrew (brew install ffmpeg).");
    this.name = "FfmpegMissingError";
  }
}
export class UnknownMoodError extends Error {
  constructor(public readonly mood: string) {
    super(`Unknown mood "${mood}". Use one of: ${SCENE_MOODS.join(", ")}.`);
    this.name = "UnknownMoodError";
  }
}
export class ScenesMissingError extends Error {
  constructor(public readonly scenesDir: string, detail: string) {
    super(`${detail} in ${scenesDir}. Generate the scenes first: npm run build:keys -w @phantomdeck/streamdeck-plugin`);
    this.name = "ScenesMissingError";
  }
}

/** Validates the mood name. Always the first check. */
export function parseMood(name: string): SceneMood {
  const mood = SCENE_MOODS.find((m) => m === name);
  if (mood === undefined) throw new UnknownMoodError(name);
  return mood;
}

export interface PreviewArgs {
  mood: SceneMood;
  out?: string;
}
/** Parses `<mood> [--out <path>]`. A leading `--` (from npm) is ignored. The mood name is validated here. */
export function parsePreviewArgs(argv: readonly string[]): PreviewArgs {
  const args = argv.filter((a) => a !== "--");
  let mood: string | undefined;
  let out: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--out") {
      const value = args[++i];
      if (value === undefined || value.length === 0) throw new Error("--out needs a path");
      out = value;
    } else if (a.startsWith("--")) {
      throw new Error(`Unknown option ${a}. Usage: preview:scene <mood> [--out <path>]`);
    } else if (mood === undefined) {
      mood = a;
    } else {
      throw new Error(`Unexpected argument ${a}. Usage: preview:scene <mood> [--out <path>]`);
    }
  }
  if (mood === undefined) throw new Error(`Usage: preview:scene <mood> [--out <path>] (moods: ${SCENE_MOODS.join(", ")})`);
  return out === undefined ? { mood: parseMood(mood) } : { mood: parseMood(mood), out };
}

/** The loop positions of the preview, mapped to stored frames by the same `storedFrame` the player uses. Holds included. */
export function previewFrames(entry: SceneEntry): number[] {
  return Array.from({ length: entry.N }, (_, p) => storedFrame(p, entry));
}

/** File name of the frame at one loop position: `pos-00000.png`. */
export const positionFileName = (position: number): string => `pos-${String(position).padStart(5, "0")}.png`;

/** The ffmpeg argument vector. Passed to `execFile` as an array; no shell is involved. */
export function ffmpegArgs(dir: string, out: string): string[] {
  return [
    "-y",
    "-framerate",
    FRAMERATE,
    "-i",
    path.join(dir, "pos-%05d.png"),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    "18",
    out,
  ];
}

function isInside(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/**
 * Resolves `target` (against `cwd`) and returns the real output path, which lies inside the real path of /tmp
 * (`/private/tmp` on macOS). The parent directory must already exist; an existing symlink at the target is followed
 * and checked as well. Throws `PreviewPathError` otherwise. Writes nothing.
 */
export async function assertUnderTmp(target: string, cwd: string = process.cwd()): Promise<string> {
  const resolved = path.resolve(cwd, target);
  const realTmp = await realpath(TMP_ROOT);
  let realParent: string;
  try {
    realParent = await realpath(path.dirname(resolved));
  } catch {
    throw new PreviewPathError(resolved, "has a parent directory that does not exist or is not under /tmp");
  }
  if (!isInside(realTmp, realParent)) throw new PreviewPathError(resolved);
  const real = path.join(realParent, path.basename(resolved));
  let isLink = false;
  try {
    isLink = (await lstat(real)).isSymbolicLink();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  if (isLink) {
    // ffmpeg would write through the link. A link whose target does not exist cannot be checked, so it is refused too.
    const linked = await realpath(real).catch(() => undefined);
    if (linked === undefined || !isInside(realTmp, linked)) throw new PreviewPathError(resolved, "is a link that leads outside /tmp");
  }
  return real;
}

export type ExecFileFn = (file: string, args: readonly string[]) => Promise<{ stdout: string; stderr: string }>;

const execFileAsync = promisify(nodeExecFile);
export const realExecFile: ExecFileFn = (file, args) => execFileAsync(file, [...args], { maxBuffer: 64 * 1024 * 1024 });

export interface PreviewDeps {
  execFile: ExecFileFn;
  /** Creates the private working directory (mode 0700). */
  makeWorkDir: () => Promise<string>;
  /** Folder that holds `scenes.json` and one folder of tiles per mood. */
  scenesDir: string;
  stitch: (moodDir: string, frame: number) => Promise<Buffer>;
}
export function defaultDeps(): PreviewDeps {
  return {
    execFile: realExecFile,
    makeWorkDir: async () => {
      const dir = await mkdtemp(WORK_DIR_PREFIX);
      await chmod(dir, 0o700);
      return dir;
    },
    scenesDir: buildOutputDirs().scenes,
    stitch: stitchFrame,
  };
}

export interface PreviewResult {
  videoPath: string;
  /** Loop positions, one image each in the video. */
  positions: number;
  /** Distinct stored frames that were stitched. */
  distinctFrames: number;
}

async function readEntry(scenesDir: string, mood: SceneMood): Promise<SceneEntry> {
  let raw: string;
  try {
    raw = await readFile(path.join(scenesDir, "scenes.json"), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new ScenesMissingError(scenesDir, "scenes.json is missing");
    throw err;
  }
  let entries: Record<string, SceneEntry | undefined>;
  try {
    entries = JSON.parse(raw) as Record<string, SceneEntry | undefined>;
  } catch {
    throw new ScenesMissingError(scenesDir, "scenes.json is not valid JSON");
  }
  const entry = entries[mood];
  if (entry === undefined || !isValidEntry(entry)) throw new ScenesMissingError(scenesDir, `scenes.json has no valid entry for ${mood}`);
  return entry;
}

/** Builds the preview video of one mood and returns its path. See the file header for the order of checks. */
export async function runPreview(args: PreviewArgs, deps: PreviewDeps = defaultDeps()): Promise<PreviewResult> {
  const mood = parseMood(args.mood);
  const customOut = args.out === undefined ? undefined : await assertUnderTmp(args.out);

  try {
    await deps.execFile("ffmpeg", ["-version"]);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new FfmpegMissingError();
    throw err;
  }
  const entry = await readEntry(deps.scenesDir, mood);

  const dir = await deps.makeWorkDir();
  try {
    const out = customOut ?? path.join(dir, `${mood}-loop.mp4`);
    const frames = previewFrames(entry);
    const moodDir = path.join(deps.scenesDir, mood);
    const stitched = new Map<number, Buffer>();
    for (const f of new Set(frames)) stitched.set(f, await deps.stitch(moodDir, f));
    for (const [p, f] of frames.entries()) await writeFile(path.join(dir, positionFileName(p)), stitched.get(f)!);
    await deps.execFile("ffmpeg", ffmpegArgs(dir, out));
    return { videoPath: out, positions: frames.length, distinctFrames: stitched.size };
  } finally {
    // The frames always go. With the default output the video lives in the working directory and stays there.
    if (customOut === undefined) {
      await Promise.all(
        Array.from({ length: entry.N }, (_, p) => rm(path.join(dir, positionFileName(p)), { force: true })),
      );
    } else {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
