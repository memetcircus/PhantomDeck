/**
 * Scene loop constants. The single place for the frame interval, the pause, the speed per image
 * and the fallback in-between count. The asset build and the player both import from here (R13.11, R14.12).
 */
/** Interval between two displayed scene frames, in milliseconds. Fixed. */
export const SCENE_FRAME_INTERVAL_MS = 83;
/** Pause at the end of each pass, in milliseconds. */
export const SCENE_PAUSE_MS = 800;
/** Target displacement of the moving content per displayed image, in pixels. */
export const PX_PER_FRAME = 55;
/** K0: cross-dissolve in-betweens for a pair with no usable shift and for junction pairs. */
export const SCENE_INBETWEEN_FRAMES_FALLBACK = 2;
/** Hold positions H for a pause: pause / interval, rounded. */
export function holdFrames(pauseMs: number, intervalMs: number): number {
  return Math.round(pauseMs / intervalMs);
}
