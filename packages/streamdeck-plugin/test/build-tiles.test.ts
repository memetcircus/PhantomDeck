import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { createKeyImageResolver, LAYOUT, keyTileFileName } from "@phantomdeck/core";
import type { Layout } from "@phantomdeck/core";
import { action, empty } from "@phantomdeck/core";
import { buildPlaceholderTiles, requiredTiles } from "../scripts/build-assets";

const tmpDirs: string[] = [];
async function tmp(): Promise<string> {
  const d = await mkdtemp(path.join(tmpdir(), "phantomdeck-test-"));
  tmpDirs.push(d);
  return d;
}
afterEach(async () => {
  await Promise.all(tmpDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("pre-rendered placeholder tiles (the app does not draw SVG text)", () => {
  it("lists a placeholder for every key without art (not for keys that have art), the Phase 2 dimmed variants and the blank tile", () => {
    const names = requiredTiles(LAYOUT).map((t) => t.fileName);
    for (const wanted of ["Review Changes", "PR Description", "Next Task", "Update Spec", "Kiro CLI"]) {
      expect(names).toContain(keyTileFileName("placeholder", wanted));
    }
    for (const wanted of ["Sessions", "Stats", "Kiro CLI"]) {
      expect(names).toContain(keyTileFileName("unavailable", wanted));
    }
    expect(names).not.toContain(keyTileFileName("placeholder", "Voice"));
    expect(names).toContain("tile-empty.png");
    expect(new Set(names).size).toBe(names.length);
  });

  it("writes 144x144 PNGs that are not a flat colour (the label is drawn)", async () => {
    const out = await tmp();
    const written = await buildPlaceholderTiles({ layout: LAYOUT, outDir: out });
    expect(written.length).toBe(requiredTiles(LAYOUT).length);
    const git = sharp(await readFile(path.join(out, keyTileFileName("placeholder", "Review Changes"))));
    expect((await git.metadata()).width).toBe(144);
    expect((await git.metadata()).height).toBe(144);
    // The tile fill is dark (red channel below 70). The label colour is #f3e6ff, so a drawn label
    // puts light pixels into the centre of the tile.
    const centre = async (file: string) =>
      (await sharp(await readFile(path.join(out, file))).extract({ left: 40, top: 50, width: 64, height: 44 }).stats()).channels[0]!.max;
    expect(await centre(keyTileFileName("placeholder", "Review Changes"))).toBeGreaterThan(200);
    expect(await centre("tile-empty.png")).toBeLessThan(100);
  });

  it("is byte-identical on two runs", async () => {
    const a = await tmp();
    const b = await tmp();
    await buildPlaceholderTiles({ layout: LAYOUT, outDir: a });
    await buildPlaceholderTiles({ layout: LAYOUT, outDir: b });
    for (const f of await readdir(a)) {
      expect((await readFile(path.join(a, f))).equals(await readFile(path.join(b, f))), f).toBe(true);
    }
  });

  it("rejects two labels that map to the same file name", () => {
    const clash: Layout = {
      ...LAYOUT,
      home: [action("x.a", "Git!", "go"), action("x.b", "Git?", "go"), ...LAYOUT.home.slice(2)],
    };
    expect(() => requiredTiles(clash)).toThrow(/clash/);
  });

  it("covers every key the resolver can draw: no key falls back to SVG when the tiles are built", async () => {
    const out = await tmp();
    await buildPlaceholderTiles({ layout: LAYOUT, outDir: out });
    const imageFor = createKeyImageResolver({ keysDir: out, readFile: (p) => readFileSync(p) });
    for (const page of [LAYOUT.home, ...Object.values(LAYOUT.drawers)]) {
      for (const key of page) {
        for (const available of [true, false]) {
          if (available && key.art !== undefined && key.kind !== "stat") continue; // art, not a tile
          if (!available && key.availableFrom <= 1) continue; // a phase 1 key is never unavailable
          const image = imageFor(key, available).image;
          expect(image.startsWith("data:image/png;base64,"), `${key.id} available=${available}`).toBe(true);
        }
      }
    }
    expect(imageFor(empty("x"), true).image.startsWith("data:image/png;base64,")).toBe(true);
  });
});
