/**
 * Scene build step 3: correct background drift between the frames of one scene.
 *
 * Per frame, four 24x24 corner patches are measured (per-channel median of each
 * patch). The frame background is the mean of the two middle patch values per
 * channel, so one patch that holds foreground content is rejected. The scene
 * target is the per-channel median of all frame backgrounds. Each frame gets a
 * per-channel offset via sharp `linear(1, offset)`. Every frame is re-measured
 * afterwards and the step fails when any channel is further than the tolerance
 * from the target.
 */
import sharp from "sharp";
import type { Rgb } from "./normalize";

export const PATCH_SIZE = 24;
/** Maximum allowed per-channel deviation from the scene target, in 0..255 units. */
export const BACKGROUND_TOLERANCE = 2;

const CHANNELS = ["r", "g", "b"] as const;
const PNG = { compressionLevel: 9, adaptiveFiltering: false, palette: false, progressive: false };

function median(values: number[]): number {
  const a = [...values].sort((p, q) => p - q);
  return a[Math.floor(a.length / 2)]!;
}

/** Robust center of the four patch values: mean of the two middle values. */
function middleMean(values: number[]): number {
  const a = [...values].sort((p, q) => p - q);
  return (a[1]! + a[2]!) / 2;
}

/** Measure the background of one frame from its four corner patches. */
export async function measureBackground(input: Buffer): Promise<Rgb> {
  const { data, info } = await sharp(input)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const size = Math.min(PATCH_SIZE, width, height);
  const origins: Array<[number, number]> = [
    [0, 0],
    [width - size, 0],
    [0, height - size],
    [width - size, height - size],
  ];
  const perChannel: Record<(typeof CHANNELS)[number], number[]> = { r: [], g: [], b: [] };
  for (const [ox, oy] of origins) {
    const samples: number[][] = [[], [], []];
    for (let y = oy; y < oy + size; y++) {
      for (let x = ox; x < ox + size; x++) {
        const i = (y * width + x) * 3;
        samples[0]!.push(data[i]!);
        samples[1]!.push(data[i + 1]!);
        samples[2]!.push(data[i + 2]!);
      }
    }
    CHANNELS.forEach((c, k) => perChannel[c].push(median(samples[k]!)));
  }
  return {
    r: middleMean(perChannel.r),
    g: middleMean(perChannel.g),
    b: middleMean(perChannel.b),
  };
}

/** Largest per-channel absolute difference between two colors. */
function maxDelta(a: Rgb, b: Rgb): number {
  return Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
}

/**
 * Bring every frame of one scene to a common background color.
 * Throws when a frame is still outside the tolerance after correction.
 */
export async function correctSceneBackground(
  frames: Buffer[],
  tolerance: number = BACKGROUND_TOLERANCE,
): Promise<Buffer[]> {
  return (await correctSceneBackgroundWithTarget(frames, tolerance)).frames;
}

export interface CorrectedScene {
  frames: Buffer[];
  /** The scene target the correction aims at, rounded to integers (round half up). Black for an empty scene. */
  target: Rgb;
}

/** Same as correctSceneBackground, and also returns the integer scene target (used for the clean pause frame). */
export async function correctSceneBackgroundWithTarget(
  frames: Buffer[],
  tolerance: number = BACKGROUND_TOLERANCE,
): Promise<CorrectedScene> {
  if (frames.length === 0) return { frames: [], target: { r: 0, g: 0, b: 0 } };
  const measured = await Promise.all(frames.map((f) => measureBackground(f)));
  const target: Rgb = {
    r: median(measured.map((m) => m.r)),
    g: median(measured.map((m) => m.g)),
    b: median(measured.map((m) => m.b)),
  };
  const corrected = await Promise.all(
    frames.map((frame, i) => {
      const m = measured[i]!;
      const offset = [target.r - m.r, target.g - m.g, target.b - m.b];
      return sharp(frame).removeAlpha().linear([1, 1, 1], offset).png(PNG).toBuffer();
    }),
  );
  const after = await Promise.all(corrected.map((f) => measureBackground(f)));
  after.forEach((m, i) => {
    const delta = maxDelta(m, target);
    if (delta > tolerance) {
      throw new Error(
        `Background drift in frame ${i} could not be corrected: ` +
          `deviation ${delta.toFixed(1)}/255 exceeds tolerance ${tolerance}/255`,
      );
    }
  });
  const rounded: Rgb = { r: Math.floor(target.r + 0.5), g: Math.floor(target.g + 0.5), b: Math.floor(target.b + 0.5) };
  return { frames: corrected, target: rounded };
}
