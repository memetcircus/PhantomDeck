/**
 * Scene build step 1: border trim.
 *
 * Source frames carry dark border artifacts 1 to 2 px wide. For each edge, move
 * inward up to MAX_TRIM px while the mean luminance of the pixel line is below
 * DARK_THRESHOLD (of 255), and cut that many pixels. The cap keeps real dark
 * scene content from being eaten. Each frame is trimmed on its own.
 *
 * Optional second step (`lightArtifactMax`, off by default): when an edge starts with a light
 * artifact rim, cut it. A rim is the run, from the edge, of lines whose mean luma lies in
 * [DARK_THRESHOLD, lightArtifactMax), at most MAX_TRIM lines. It is cut only if the first line
 * after the run differs from the run by at least ARTIFACT_STEP, which marks a discontinuity.
 * A smooth dark or mid-tone region that merely starts at the edge continues without a step
 * and is kept. If one dark line follows the rim and is at least DARK_LINE_STEP darker than the
 * line inside it, that line is cut too. Background lines are never cut by this step.
 */
import sharp from "sharp";

export const MAX_TRIM = 6;
export const DARK_THRESHOLD = 24;

/** A light artifact rim must differ from the line inside it by at least this much luma (of 255). */
export const ARTIFACT_STEP = 10;
/** A dark line behind a rim is cut when it is at least this much darker than the line inside it. Real background changes by about 1 per line. */
export const DARK_LINE_STEP = 5;

/**
 * Per-mood upper luma bound for light artifact rims. Moods not listed use the default trim only.
 *
 * The onfire source frames have rim lines of luma 28 to 36 along some edges. They are lighter than
 * the onfire background (luma 13 to 17), so the dark walk (luma < DARK_THRESHOLD) stops at them and
 * leaves a grey line that breaks the top clearance check. Real content that touches an onfire edge
 * measures 50 and above, so 45 separates the two. Normal and worried frames have similar lines but
 * are accepted as built, so they are not listed and stay byte-identical.
 */
export const LIGHT_ARTIFACT_MAX_BY_MOOD: Readonly<Record<string, number>> = { onfire: 45 };

export interface TrimAmounts {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Decide how many pixels to cut per edge from a single-channel luminance buffer. */
export function computeTrim(
  luma: Uint8Array,
  width: number,
  height: number,
  lightArtifactMax?: number,
): TrimAmounts {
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
    const line = (k: number): number => mean(fromEnd ? size - 1 - k : k);
    let n = 0;
    while (n < cap && line(n) < DARK_THRESHOLD) n++;
    if (n > 0 || lightArtifactMax === undefined) return n;
    let run = 0;
    while (run < cap && line(run) >= DARK_THRESHOLD && line(run) < lightArtifactMax) run++;
    if (run === 0 || Math.abs(line(run) - line(run - 1)) < ARTIFACT_STEP) return 0;
    if (run < cap && line(run) < DARK_THRESHOLD && line(run + 1) - line(run) >= DARK_LINE_STEP) run++;
    return run;
  };
  return {
    top: count(height, rowMean, false),
    bottom: count(height, rowMean, true),
    left: count(width, colMean, false),
    right: count(width, colMean, true),
  };
}

/** Trim the dark border from one frame and return a PNG buffer. */
export async function trimBorders(input: Buffer, lightArtifactMax?: number): Promise<Buffer> {
  const { data, info } = await sharp(input)
    .removeAlpha()
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const t = computeTrim(data, info.width, info.height, lightArtifactMax);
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
