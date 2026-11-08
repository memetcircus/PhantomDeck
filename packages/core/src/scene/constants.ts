/**
 * Scene loop constants. The single place for the in-between frame count K and the source step.
 * The asset build and the player both import from here (R13.11, R14.12).
 */

/** K: in-between frames inserted between every pair of consecutive loop frames. Integer, 0 or more. */
export const SCENE_INBETWEEN_FRAMES = 2;

/** Time one source frame is shown, in milliseconds. */
export const SCENE_SOURCE_STEP_MS = 250;

/** Pause at the end of each pass, in milliseconds. */
export const SCENE_PAUSE_MS = 800;

/** Hold positions H for a pause: pause / interval, rounded. The build passes the exact interval. */
export function holdFrames(pauseMs: number, intervalMs: number): number {
  return Math.round(pauseMs / intervalMs);
}

/** Total frame count N of the alternating loop: forward pass, mirrored pass, K in-betweens after each frame. */
export function loopLength(s: number, k: number): number {
  return s * 2 * (k + 1);
}

/** Interval between two displayed frames: the source step divided by (K + 1), rounded. */
export function frameIntervalMs(step: number, k: number): number {
  return Math.round(step / (k + 1));
}
