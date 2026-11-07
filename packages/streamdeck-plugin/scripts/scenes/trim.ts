/**
 * Scene build step 1: border trim.
 *
 * Source frames carry dark border artifacts 1 to 2 px wide. For each edge, move
 * inward up to MAX_TRIM px while the mean luminance of the pixel line is below
 * DARK_THRESHOLD (of 255), and cut that many pixels. The cap keeps real dark
 * scene content from being eaten. Each frame is trimmed on its own.
 */
import sharp from "sharp";

export const MAX_TRIM = 6;
export const DARK_THRESHOLD = 24;

export interface TrimAmounts {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Decide how many pixels to cut per edge from a single-channel luminance buffer. */
export function computeTrim(luma: Uint8Array, width: number, height: number): TrimAmounts {
  const rowMean = (y: number): number => {
    let sum = 0;
    for (let x = 0; x < width; x++) sum += luma[y * width + x]!;
    return sum / width;
  };
  const colMean = (x: number): number => {
    let sum = 0;
    for (let y = 0; y < height; y++) sum += luma[y * width + x]!;
    return sum / height;
  };
  const count = (size: number, mean: (i: number) => number, fromEnd: boolean): number => {
    const cap = Math.min(MAX_TRIM, Math.floor((size - 1) / 2));
    let n = 0;
    while (n < cap && mean(fromEnd ? size - 1 - n : n) < DARK_THRESHOLD) n++;
    return n;
  };
  return {
    top: count(height, rowMean, false),
    bottom: count(height, rowMean, true),
    left: count(width, colMean, false),
    right: count(width, colMean, true),
  };
}

/** Trim the dark border from one frame and return a PNG buffer. */
export async function trimBorders(input: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(input)
    .removeAlpha()
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const t = computeTrim(data, info.width, info.height);
  let img = sharp(input).removeAlpha();
  if (t.top + t.right + t.bottom + t.left > 0) {
    img = img.extract({
      left: t.left,
      top: t.top,
      width: info.width - t.left - t.right,
      height: info.height - t.top - t.bottom,
    });
  }
  return img
    .png({ compressionLevel: 9, adaptiveFiltering: false, palette: false, progressive: false })
    .toBuffer();
}
