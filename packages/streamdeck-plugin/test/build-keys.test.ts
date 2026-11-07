import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { LAYOUT } from "@phantomdeck/core";
import { buildKeyIcons, referencedIcons } from "../scripts/build-assets";

const repoRoot = path.resolve(__dirname, "../../..");
const iconsDir = path.join(repoRoot, "assets", "icons");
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

async function hashOut(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const f of (await readdir(dir)).sort()) {
    out[f] = createHash("sha256").update(await readFile(path.join(dir, f))).digest("hex");
  }
  return out;
}

afterEach(async () => {
  while (tmpDirs.length) await rm(tmpDirs.pop()!, { recursive: true, force: true });
});

describe("key icon build step", () => {
  it("writes a 144x144 PNG for every referenced icon", async () => {
    const outDir = await tmp();
    const { written } = await buildKeyIcons({ layout: LAYOUT, iconsDir, outDir });
    const names = referencedIcons(LAYOUT);
    expect(names.length).toBeGreaterThan(0);
    expect(written.length).toBe(names.length);
    for (const name of names) {
      const meta = await sharp(path.join(outDir, `${name}.png`)).metadata();
      expect(meta.format).toBe("png");
      expect(meta.width).toBe(144);
      expect(meta.height).toBe(144);
    }
  });

  it("leaves assets/ byte-identical", async () => {
    const before = await hashTree(path.join(repoRoot, "assets"));
    await buildKeyIcons({ layout: LAYOUT, iconsDir, outDir: await tmp() });
    expect(await hashTree(path.join(repoRoot, "assets"))).toBe(before);
  });

  it("produces identical bytes on two runs", async () => {
    const a = await tmp();
    const b = await tmp();
    await buildKeyIcons({ layout: LAYOUT, iconsDir, outDir: a });
    await buildKeyIcons({ layout: LAYOUT, iconsDir, outDir: b });
    expect(await hashOut(a)).toEqual(await hashOut(b));
  });

  it("warns about unreferenced icons", async () => {
    const warnings: string[] = [];
    const referenced = new Set(referencedIcons(LAYOUT));
    const onDisk = (await readdir(iconsDir)).filter((f) => f.endsWith(".png")).map((f) => f.slice(0, -4));
    const expected = onDisk.filter((n) => !referenced.has(n));
    await buildKeyIcons({ layout: LAYOUT, iconsDir, outDir: await tmp(), warn: (m) => warnings.push(m) });
    expect(warnings.length).toBe(expected.length);
    for (const n of expected) expect(warnings.some((w) => w.includes(`${n}.png`))).toBe(true);
  });

  it("refuses to write into the icons directory", async () => {
    await expect(buildKeyIcons({ layout: LAYOUT, iconsDir, outDir: iconsDir })).rejects.toThrow();
  });
});
