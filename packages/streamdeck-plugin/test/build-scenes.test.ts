import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { SCENE_FRAME_INTERVAL_MS, SCENE_INBETWEEN_FRAMES_FALLBACK as K0 } from "@phantomdeck/core";
import { buildScenes } from "../scripts/build-assets";
import { dissolveFrames, mirrorFrame } from "../scripts/scenes/loop";
import { DEFAULT_SCENE_MODE } from "../scripts/scenes/normalize";

const repoRoot = path.resolve(__dirname, "../../..");
const tmpDirs: string[] = [];

async function tmp(): Promise<string> {
  const d = await mkdtemp(path.join(tmpdir(), "phantomdeck-test-"));
  tmpDirs.push(d);
  return d;
}

async function hashTree(dir: string): Promise<string> {
  const h = createHash("sha256");
  const walk = async (d: string): Promise<void> => {
    const entries = (await readdir(d, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else {
        h.update(path.relative(dir, p));
        h.update(await readFile(p));
      }
    }
  };
  await walk(dir);
  return h.digest("hex");
}

/** Wide purple frames with a dark 2 px border, like the real sources. */
async function makeFixture(counts: Record<string, number>): Promise<string> {
  const root = await tmp();
  for (const [mood, n] of Object.entries(counts)) {
    const dir = path.join(root, mood);
    await mkdir(dir, { recursive: true });
    for (let i = 1; i <= n; i++) {
      const inner = await sharp({
        create: { width: 400, height: 200, channels: 3, background: { r: 90 + i, g: 40, b: 120 } },
      })
        .png()
        .toBuffer();
      const frame = await sharp(inner)
        .extend({ top: 2, bottom: 2, left: 2, right: 2, background: { r: 5, g: 5, b: 5 } })
        .png()
        .toBuffer();
      await writeFile(path.join(dir, `${mood}_${i}.png`), frame);
    }
  }
  return root;
}

afterEach(async () => {
  while (tmpDirs.length) await rm(tmpDirs.pop()!, { recursive: true, force: true });
});

describe("scene build step", () => {
  it("writes the right counts for 1, 3 and 7 frames", async () => {
    const src = await makeFixture({ normal: 1, worried: 3, onfire: 7 });
    const out = await tmp();
    const { counts } = await buildScenes({ scenesSrcDir: src, outDir: out });
    // Flat fixtures have no usable shift: every pair is a K0 cross-dissolve, so F = 2S x (1 + K0).
    expect(K0).toBe(2);
    expect(SCENE_FRAME_INTERVAL_MS).toBe(83);
    expect(counts).toEqual({ normal: 6, worried: 18, onfire: 42 });
    expect(JSON.parse(await readFile(path.join(out, "scenes.json"), "utf8"))).toEqual({
      normal: { F: 6, H: 10, N: 26, holdAfter: [0, 3] },
      worried: { F: 18, H: 10, N: 38, holdAfter: [6, 15] },
      onfire: { F: 42, H: 10, N: 62, holdAfter: [18, 39] },
    });
    for (const [mood, n] of Object.entries(counts)) {
      expect((await readdir(path.join(out, mood))).length).toBe(n * 15);
    }
  }, 60_000);

  it("defaults to cover mode: default build equals an explicit cover build", async () => {
    expect(DEFAULT_SCENE_MODE).toBe("cover");
    const src = await makeFixture({ normal: 2, worried: 1, onfire: 1 });
    const a = await tmp();
    const b = await tmp();
    const { counts } = await buildScenes({ scenesSrcDir: src, outDir: a });
    await buildScenes({ scenesSrcDir: src, outDir: b, mode: "cover" });
    for (const [mood, n] of Object.entries(counts)) {
      expect((await readdir(path.join(a, mood))).length).toBe(n * 15);
    }
    expect(await hashTree(a)).toBe(await hashTree(b));
  });
  it("writes a contact sheet for each mode", async () => {
    const src = await makeFixture({ normal: 2, worried: 2, onfire: 2 });
    const out = await tmp();
    const { contactSheets } = await buildScenes({ scenesSrcDir: src, outDir: out });
    expect(contactSheets.map((p) => path.basename(p))).toEqual([
      "contact-sheet-cover.png",
      "contact-sheet-letterbox.png",
    ]);
    for (const p of contactSheets) expect((await sharp(p).metadata()).format).toBe("png");
  });

  it("fails on zero frames", async () => {
    const src = await makeFixture({ normal: 1, worried: 0, onfire: 1 });
    await expect(buildScenes({ scenesSrcDir: src, outDir: await tmp() })).rejects.toThrow(/zero source frames/);
  });

  it("produces identical bytes on two runs", async () => {
    const src = await makeFixture({ normal: 2, worried: 3, onfire: 1 });
    const a = await tmp();
    const b = await tmp();
    await buildScenes({ scenesSrcDir: src, outDir: a });
    await buildScenes({ scenesSrcDir: src, outDir: b });
    expect(await hashTree(a)).toBe(await hashTree(b));
  });

  it("builds the real assets: variable in-between counts, F matches the files, 15 tiles per frame, assets/ untouched", async () => {
    const assets = path.join(repoRoot, "assets");
    const before = await hashTree(assets);
    const out = await tmp();
    const { counts, stats } = await buildScenes({ scenesSrcDir: assets, outDir: out });
    const scenes = JSON.parse(await readFile(path.join(out, "scenes.json"), "utf8")) as Record<
      string,
      { F: number; H: number; N: number; holdAfter: [number, number] }
    >;
    for (const [mood, n] of Object.entries(counts)) {
      const e = scenes[mood]!;
      // LP-3: F is the sum of (1 + k) over the pairs and equals the frames written.
      expect(stats[mood]!.pairCounts.reduce((t, k) => t + 1 + k, 0)).toBe(n);
      expect(e).toEqual({ F: n, H: 10, N: n + 20, holdAfter: e.holdAfter });
      const starts = stats[mood]!.pairCounts.map((_, i, all) => all.slice(0, i).reduce((t, k) => t + 1 + k, 0));
      const sIn = stats[mood]!.s;
      expect(e.holdAfter).toEqual([starts[sIn - 1], starts[2 * sIn - 1]]);
      expect(stats[mood]!.pairCounts[sIn - 1]).toBe(K0);
      expect(stats[mood]!.pairCounts[2 * sIn - 1]).toBe(K0);
    }
    for (const [mood, n] of Object.entries(counts)) {
      expect((await readdir(path.join(out, mood))).length).toBe(n * 15);
    }
    expect(await hashTree(assets)).toBe(before);
  }, 120_000);

});

async function pixels(png: Buffer): Promise<Buffer> {
  return sharp(png).raw().toBuffer();
}

async function randomFrame(seed: number): Promise<Buffer> {
  const raw = Buffer.alloc(8 * 4 * 3);
  let x = seed + 1;
  for (let i = 0; i < raw.length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    raw[i] = x >> 16;
  }
  return sharp(raw, { raw: { width: 8, height: 4, channels: 3 } }).png().toBuffer();
}

describe("loop primitives", () => {
  it("LP-1: mirroring twice equals the original", async () => {
    for (let seed = 0; seed < 20; seed++) {
      const f = await randomFrame(seed);
      expect(await pixels(await mirrorFrame(await mirrorFrame(f)))).toEqual(await pixels(f));
    }
  });

  it("LP-2: dissolving two identical frames equals the frame, for every weight", async () => {
    for (let k = 0; k <= 4; k++) {
      const f = await randomFrame(k);
      for (let i = 1; i <= k; i++) {
        expect(await pixels(await dissolveFrames(f, f, i, k))).toEqual(await pixels(f));
      }
    }
  });

  it("dissolve uses weight i / (K + 1) with round-half-up", async () => {
    const mk = (v: number) =>
      sharp(Buffer.from([v, v, v]), { raw: { width: 1, height: 1, channels: 3 } }).png().toBuffer();
    const out = await pixels(await dissolveFrames(await mk(0), await mk(100), 1, 2));
    expect([...out]).toEqual([33, 33, 33]);
    const out2 = await pixels(await dissolveFrames(await mk(0), await mk(100), 2, 2));
    expect([...out2]).toEqual([67, 67, 67]);
  });
});
