/**
 * LP-22 (R13.27, R30.11): the preview video command. No video is encoded here; ffmpeg is always a fake.
 */
import { mkdtemp, readdir, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { buildLoopLayout, SCENE_FRAME_INTERVAL_MS, storedFrame } from "@phantomdeck/core";
import type { SceneEntry } from "@phantomdeck/core";
import {
  assertUnderTmp,
  defaultDeps,
  ffmpegArgs,
  FfmpegMissingError,
  FRAMERATE,
  parseMood,
  parsePreviewArgs,
  positionFileName,
  PreviewPathError,
  previewFrames,
  runPreview,
  ScenesMissingError,
  UnknownMoodError,
  WORK_DIR_PREFIX,
} from "../scripts/preview-scene";
import type { ExecFileFn, PreviewDeps } from "../scripts/preview-scene";
import { stitchFrame } from "../scripts/review-strip";
import { TILE_COUNT, TILE_SIZE, tileFileName } from "../scripts/scenes/slice";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(here, "..", "src");

const cleanup: string[] = [];
afterEach(async () => {
  for (const p of cleanup.splice(0)) await rm(p, { recursive: true, force: true });
});
async function tmpDir(base: string, prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(base, prefix));
  cleanup.push(dir);
  return dir;
}
async function workDirs(): Promise<string[]> {
  return (await readdir("/tmp")).filter((n) => n.startsWith(path.basename(WORK_DIR_PREFIX))).sort();
}

const entryArb = fc
  .record({
    counts: fc.array(fc.integer({ min: 0, max: 6 }), { minLength: 2, maxLength: 8 }).map((c) => (c.length % 2 === 0 ? c : [...c, 0])),
    hold: fc.integer({ min: 0, max: 20 }),
  })
  .map(({ counts, hold }) => buildLoopLayout(counts.length >= 4 ? counts : [...counts, 0, 0], hold));

describe("LP-22 (a) preview frame list", () => {
  it("equals the player mapping for random entries and every mood, holds included", () => {
    fc.assert(
      fc.property(entryArb, fc.constantFrom("normal", "worried", "onfire"), (entry, mood) => {
        expect(parseMood(mood)).toBe(mood);
        const frames = previewFrames(entry);
        expect(frames).toHaveLength(entry.N);
        expect(frames).toEqual(Array.from({ length: entry.N }, (_, p) => storedFrame(p, entry)));
        for (const f of frames) expect(f >= 0 && f < entry.F).toBe(true);
        // The hold after each pass repeats the same stored frame H + 1 times in a row.
        const [, b] = entry.holdAfter;
        for (let p = 0; p <= entry.H; p++) expect(frames[p]).toBe(0);
        for (let p = b + entry.H; p <= b + 2 * entry.H; p++) expect(frames[p]).toBe(b);
      }),
    );
  });

  it("is a plain list for a small example with holds", () => {
    const entry: SceneEntry = { F: 4, H: 2, N: 8, holdAfter: [0, 2] };
    expect(previewFrames(entry)).toEqual([0, 0, 0, 1, 2, 2, 2, 3]);
  });
});

describe("LP-22 (b) stitch geometry", () => {
  it("puts tile t at column t % 5 and row floor(t / 5), found by 15 distinct flat colors", async () => {
    const dir = await tmpDir(os.tmpdir(), "pd-preview-stitch-");
    const color = (t: number) => ({ r: 10 + t * 15, g: 200 - t * 10, b: (t * 37) % 256 });
    for (let t = 0; t < TILE_COUNT; t++) {
      const tile = await sharp({ create: { width: TILE_SIZE, height: TILE_SIZE, channels: 3, background: color(t) } })
        .png()
        .toBuffer();
      await writeFile(path.join(dir, tileFileName(0, t)), tile);
    }
    const { data, info } = await sharp(await stitchFrame(dir, 0)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([720, 432]);
    for (let t = 0; t < TILE_COUNT; t++) {
      const row = Math.floor(t / 5);
      const col = t % 5;
      for (const [dx, dy] of [[0, 0], [TILE_SIZE - 1, TILE_SIZE - 1], [70, 70]] as const) {
        const o = ((row * TILE_SIZE + dy) * info.width + col * TILE_SIZE + dx) * 3;
        expect([data[o], data[o + 1], data[o + 2]]).toEqual([color(t).r, color(t).g, color(t).b]);
      }
    }
  });
});

describe("LP-22 (c) assertUnderTmp", () => {
  it("accepts paths under /tmp, also through the /private/tmp link", async () => {
    const realTmp = await realpath("/tmp");
    expect(await assertUnderTmp("/tmp/out.mp4")).toBe(path.join(realTmp, "out.mp4"));
    expect(await assertUnderTmp("out.mp4", "/tmp")).toBe(path.join(realTmp, "out.mp4"));
    expect(await assertUnderTmp(path.join(realTmp, "out.mp4"))).toBe(path.join(realTmp, "out.mp4"));
    if (realTmp === "/private/tmp") expect(await assertUnderTmp("/private/tmp/out.mp4")).toBe("/private/tmp/out.mp4");
  });

  it("rejects paths outside /tmp and writes nothing", async () => {
    const before = await workDirs();
    const bad: Array<[string, string?]> = [
      ["/Users/x/out.mp4"],
      ["/tmp/../etc/x"],
      ["/tmpx/out.mp4"],
      ["../etc/x", "/tmp"],
      ["out.mp4", "/"],
      ["/etc/out.mp4"],
    ];
    for (const [target, cwd] of bad) {
      await expect(assertUnderTmp(target, cwd), target).rejects.toBeInstanceOf(PreviewPathError);
    }
    const err = await assertUnderTmp("/tmp/../etc/x").catch((e: unknown) => e);
    expect((err as PreviewPathError).offendingPath).toBe("/etc/x");
    expect((err as PreviewPathError).message).toContain("/etc/x");
    await expect(stat("/etc/x")).rejects.toThrow();
    await expect(stat("/tmpx")).rejects.toThrow();
    expect(await workDirs()).toEqual(before);
  });

  it("rejects a link inside /tmp that leads outside, for the parent and for the file", async () => {
    const dir = await tmpDir("/tmp", "pd-preview-link-");
    const outside = await tmpDir(os.tmpdir(), "pd-preview-outside-");
    if ((await realpath(outside)).startsWith(await realpath("/tmp"))) return; // os.tmpdir() is under /tmp here: nothing to test
    await symlink(outside, path.join(dir, "dirlink"));
    await symlink(path.join(outside, "target.mp4"), path.join(dir, "filelink.mp4"));
    await expect(assertUnderTmp(path.join(dir, "dirlink", "out.mp4"))).rejects.toBeInstanceOf(PreviewPathError);
    await expect(assertUnderTmp(path.join(dir, "filelink.mp4"))).rejects.toBeInstanceOf(PreviewPathError);
    expect(await readdir(outside)).toEqual([]);
  });
});

describe("LP-22 (d) ffmpeg arguments", () => {
  it("uses the player's rate and yuv420p, as one array element per argument", () => {
    expect(FRAMERATE).toBe("500/33");
    expect(500 / 33).toBe(1000 / SCENE_FRAME_INTERVAL_MS);
    const args = ffmpegArgs("/tmp/phantomdeck-preview-abc", "/tmp/out.mp4");
    expect(args).toEqual([
      "-y", "-framerate", "500/33", "-i", "/tmp/phantomdeck-preview-abc/pos-%05d.png",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "/tmp/out.mp4",
    ]);
  });

  it("passes shell metacharacters through as data in a single element", () => {
    const out = "/tmp/a b; rm -rf $HOME `x`.mp4";
    const args = ffmpegArgs("/tmp/d", out);
    expect(args.at(-1)).toBe(out);
    expect(args.filter((a) => a.includes("rm -rf"))).toHaveLength(1);
  });
});

describe("argument parsing", () => {
  it("reads the mood and --out, ignores a leading --, and rejects an unknown mood", () => {
    expect(parsePreviewArgs(["--", "onfire"])).toEqual({ mood: "onfire" });
    expect(parsePreviewArgs(["worried", "--out", "/tmp/w.mp4"])).toEqual({ mood: "worried", out: "/tmp/w.mp4" });
    expect(() => parsePreviewArgs(["happy"])).toThrow(UnknownMoodError);
    expect(() => parsePreviewArgs([])).toThrow(/Usage/);
    expect(() => parsePreviewArgs(["onfire", "--out"])).toThrow(/--out/);
    expect(() => parsePreviewArgs(["onfire", "--bogus"])).toThrow(/Unknown option/);
  });
});

/** A scenes folder with a scenes.json for `onfire` only; tiles are not needed because `stitch` is a fake. */
async function scenesFixture(entry: SceneEntry | undefined): Promise<string> {
  const dir = await tmpDir(os.tmpdir(), "pd-preview-scenes-");
  if (entry !== undefined) await writeFile(path.join(dir, "scenes.json"), JSON.stringify({ onfire: entry }));
  return dir;
}
interface Calls {
  execFile: Array<[string, readonly string[]]>;
  makeWorkDir: number;
  stitch: number[];
}
function fakeDeps(scenesDir: string, execFile?: ExecFileFn): { deps: PreviewDeps; calls: Calls } {
  const calls: Calls = { execFile: [], makeWorkDir: 0, stitch: [] };
  const real = defaultDeps();
  const deps: PreviewDeps = {
    scenesDir,
    execFile: async (file, args) => {
      calls.execFile.push([file, args]);
      return execFile === undefined ? { stdout: "", stderr: "" } : execFile(file, args);
    },
    makeWorkDir: async () => {
      calls.makeWorkDir += 1;
      const dir = await real.makeWorkDir();
      cleanup.push(dir);
      return dir;
    },
    stitch: async (_dir, frame) => {
      calls.stitch.push(frame);
      return Buffer.from(`frame-${frame}`);
    },
  };
  return { deps, calls };
}
const enoent: ExecFileFn = async () => {
  throw Object.assign(new Error("spawn ffmpeg ENOENT"), { code: "ENOENT" });
};

describe("LP-22 (e) command order and failures", () => {
  const entry: SceneEntry = { F: 4, H: 2, N: 8, holdAfter: [0, 2] };

  it("a missing ffmpeg gives FfmpegMissingError naming ffmpeg and creates no directory", async () => {
    const before = await workDirs();
    const { deps, calls } = fakeDeps(await scenesFixture(entry), enoent);
    const err = await runPreview({ mood: "onfire" }, deps).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FfmpegMissingError);
    expect((err as Error).message).toContain("ffmpeg");
    expect(calls.makeWorkDir).toBe(0);
    expect(calls.execFile).toEqual([["ffmpeg", ["-version"]]]);
    expect(await workDirs()).toEqual(before);
  });

  it("an unknown mood or a bad path fails before ffmpeg is even asked", async () => {
    const before = await workDirs();
    const { deps, calls } = fakeDeps(await scenesFixture(entry));
    await expect(runPreview({ mood: "happy" as never }, deps)).rejects.toBeInstanceOf(UnknownMoodError);
    await expect(runPreview({ mood: "onfire", out: "/Users/x/out.mp4" }, deps)).rejects.toBeInstanceOf(PreviewPathError);
    expect(calls.execFile).toEqual([]);
    expect(calls.makeWorkDir).toBe(0);
    expect(await workDirs()).toEqual(before);
  });

  it("a missing or invalid scenes.json stops with a message that says so, before any directory", async () => {
    const before = await workDirs();
    const missing = fakeDeps(await scenesFixture(undefined));
    const err = await runPreview({ mood: "onfire" }, missing.deps).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ScenesMissingError);
    expect((err as Error).message).toMatch(/scenes\.json is missing.*build:keys/);
    const invalid = fakeDeps(await scenesFixture({ F: 4, H: 2, N: 9, holdAfter: [0, 2] }));
    await expect(runPreview({ mood: "onfire" }, invalid.deps)).rejects.toBeInstanceOf(ScenesMissingError);
    const noMood = fakeDeps(await scenesFixture(entry));
    await expect(runPreview({ mood: "worried" }, noMood.deps)).rejects.toBeInstanceOf(ScenesMissingError);
    expect(missing.calls.makeWorkDir + invalid.calls.makeWorkDir + noMood.calls.makeWorkDir).toBe(0);
    expect(await workDirs()).toEqual(before);
  });

  it("stitches each distinct frame once, writes one PNG per position, removes the PNGs and keeps the video", async () => {
    let seen: string[] = [];
    const { deps, calls } = fakeDeps(await scenesFixture(entry), async (_file, args) => {
      if (args[0] === "-y") {
        const dir = path.dirname(args[args.indexOf("-i") + 1]!);
        seen = (await readdir(dir)).sort();
        expect(((await stat(dir)).mode & 0o777).toString(8)).toBe("700");
        await writeFile(args.at(-1)!, "fake video");
      }
      return { stdout: "", stderr: "" };
    });
    const result = await runPreview({ mood: "onfire" }, deps);
    expect(result.positions).toBe(8);
    expect(result.distinctFrames).toBe(4);
    expect([...calls.stitch].sort()).toEqual([0, 1, 2, 3]);
    expect(seen).toEqual(Array.from({ length: 8 }, (_, p) => positionFileName(p)));
    expect(result.videoPath.startsWith(WORK_DIR_PREFIX)).toBe(true);
    expect(path.basename(result.videoPath)).toBe("onfire-loop.mp4");
    expect(await readFile(result.videoPath, "utf8")).toBe("fake video");
    expect(await readdir(path.dirname(result.videoPath))).toEqual(["onfire-loop.mp4"]);
  });

  it("with --out the video goes there and the working directory is removed; a failed encode removes the PNGs", async () => {
    const outDir = await tmpDir("/tmp", "pd-preview-out-");
    const out = path.join(outDir, "x.mp4");
    const ok = fakeDeps(await scenesFixture(entry), async (_f, args) => {
      if (args[0] === "-y") await writeFile(args.at(-1)!, "v");
      return { stdout: "", stderr: "" };
    });
    const result = await runPreview({ mood: "onfire", out }, ok.deps);
    expect(result.videoPath).toBe(path.join(await realpath(outDir), "x.mp4"));
    expect(await readdir(outDir)).toEqual(["x.mp4"]);

    let workDir = "";
    const bad = fakeDeps(await scenesFixture(entry), async (_f, args) => {
      if (args[0] === "-y") {
        workDir = path.dirname(args[args.indexOf("-i") + 1]!);
        throw new Error("encode failed");
      }
      return { stdout: "", stderr: "" };
    });
    await expect(runPreview({ mood: "onfire" }, bad.deps)).rejects.toThrow("encode failed");
    expect(await readdir(workDir)).toEqual([]);
    await expect(runPreview({ mood: "onfire", out: path.join(outDir, "y.mp4") }, bad.deps)).rejects.toThrow("encode failed");
    await expect(stat(workDir)).rejects.toThrow();
  });
});

describe("LP-22 (f) the tool is not in the plugin", () => {
  it("no src/ file imports or mentions preview-scene, and rollup starts from plugin.ts", async () => {
    const files = (await readdir(SRC_DIR, { recursive: true })).filter((f) => f.endsWith(".ts"));
    expect(files).toContain("plugin.ts");
    for (const f of files) {
      const text = await readFile(path.join(SRC_DIR, f), "utf8");
      expect(text, f).not.toMatch(/preview-scene|run-preview-scene/);
    }
    const rollup = await readFile(path.join(here, "..", "rollup.config.mjs"), "utf8");
    expect(rollup).toMatch(/input:\s*"src\/plugin\.ts"/);
    expect(rollup).not.toContain("scripts/");
  });

  it("runs ffmpeg through execFile with an argument array and no shell", async () => {
    const text = await readFile(path.join(here, "..", "scripts", "preview-scene.ts"), "utf8");
    expect(text).not.toMatch(/\bexec\(|execSync|shell:\s*true|spawnSync/);
  });
});
