/**
 * Asset build, part 1: key icons.
 *
 * Reads the icons that the Layout references from `assets/icons` (472x472) and
 * writes 144x144 PNGs to `imgs/generated/keys/<name>.png`. Never writes into
 * `assets/`. Output is deterministic: fixed resize kernel, fixed PNG settings,
 * no metadata.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { LAYOUT } from "@phantomdeck/core";
import type { Layout } from "@phantomdeck/core";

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

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(here, "..");
const repoRoot = path.resolve(pluginRoot, "../..");

export async function main(): Promise<void> {
  const result = await buildKeyIcons({
    layout: LAYOUT,
    iconsDir: path.join(repoRoot, "assets", "icons"),
    outDir: path.join(pluginRoot, "imgs", "generated", "keys"),
    warn: (m) => process.stderr.write(`warn: ${m}\n`),
  });
  process.stdout.write(`Wrote ${result.written.length} key icons\n`);
}
