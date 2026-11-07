/**
 * Writes the manifest icons (plugin, category, action list, default key image) from the
 * ghost in assets/normal/normal_1.png. The output is committed because the manifest must
 * only point at tracked files. Originals are never edited. Run: npm run build:plugin-icons
 */
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const source = join(root, "assets", "normal", "normal_1.png");
const out = join(root, "packages", "streamdeck-plugin", "com.phantomdeck.deck.sdPlugin", "imgs");

// Square crop around the ghost in the 1028x573 frame.
const crop = { left: 475, top: 120, width: 330, height: 330 };

const targets: Array<{ file: string; size: number }> = [
  { file: "plugin/marketplace.png", size: 256 },
  { file: "plugin/marketplace@2x.png", size: 512 },
  { file: "plugin/category-icon.png", size: 28 },
  { file: "plugin/category-icon@2x.png", size: 56 },
  { file: "actions/slot/icon.png", size: 20 },
  { file: "actions/slot/icon@2x.png", size: 40 },
  { file: "actions/slot/key.png", size: 72 },
  { file: "actions/slot/key@2x.png", size: 144 },
];

for (const t of targets) {
  const path = join(out, t.file);
  mkdirSync(dirname(path), { recursive: true });
  await sharp(source).extract(crop).resize(t.size, t.size).png().toFile(path);
}
