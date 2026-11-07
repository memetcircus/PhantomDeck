/**
 * Scene build step 2: normalize every frame to the deck canvas, 720x432 px (5:3).
 *
 * Source frames are wider than 5:3. Two modes:
 * - `cover` (default): scale to fill the canvas and crop the overflow, centered.
 * - `letterbox`: scale to fit inside the canvas and fill the bars with the frame's
 *   sampled background color.
 * The content aspect ratio is preserved in both modes.
 */
import sharp from "sharp";

export const SCENE_WIDTH = 720;
export const SCENE_HEIGHT = 432;

export type NormalizeMode = "cover" | "letterbox";
/** Owner decision (task 7.6): crop to 5:3 so the scene fills the whole deck. */
export const DEFAULT_SCENE_MODE: NormalizeMode = "cover";

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Sample the background color as the per-channel median of the outermost pixel ring. */
export async function sampleBackground(input: Buffer): Promise<Rgb> {
  const { data, info } = await sharp(input)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const push = (x: number, y: number): void => {
    const i = (y * width + x) * 3;
    rs.push(data[i]!);
    gs.push(data[i + 1]!);
    bs.push(data[i + 2]!);
  };
  for (let x = 0; x < width; x++) {
    push(x, 0);
    if (height > 1) push(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    push(0, y);
    if (width > 1) push(width - 1, y);
  }
  const median = (a: number[]): number => {
    a.sort((p, q) => p - q);
    return a[Math.floor(a.length / 2)]!;
  };
  return { r: median(rs), g: median(gs), b: median(bs) };
}

/** Normalize one frame to exactly 720x432 and return a PNG buffer. */
export async function normalizeFrame(
  input: Buffer,
  mode: NormalizeMode = DEFAULT_SCENE_MODE,
): Promise<Buffer> {
  const png = { compressionLevel: 9, adaptiveFiltering: false, palette: false, progressive: false };
  if (mode === "cover") {
    return sharp(input)
      .removeAlpha()
      .resize(SCENE_WIDTH, SCENE_HEIGHT, { fit: "cover", position: "centre" })
      .png(png)
      .toBuffer();
  }
  const background = await sampleBackground(input);
  return sharp(input)
    .removeAlpha()
    .resize(SCENE_WIDTH, SCENE_HEIGHT, { fit: "contain", position: "centre", background })
    .png(png)
    .toBuffer();
}
