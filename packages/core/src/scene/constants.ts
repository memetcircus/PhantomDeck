/**
 * Scene loop constants. The single place for the frame interval, the pause, the speed per image
 * and the fallback in-between count. The asset build and the player both import from here (R13.11, R14.12).
 */
import type { Mood } from "../store";
/** Interval between two displayed scene frames, in milliseconds. Fixed. */
export const SCENE_FRAME_INTERVAL_MS = 66;
/** Pause at the end of each pass, in milliseconds. */
export const SCENE_PAUSE_MS = 800;
/** Target displacement of the moving content per displayed image, in pixels. */
export const PX_PER_FRAME = 44;
/** K0: cross-dissolve in-betweens for a pair with no usable shift and for junction pairs. */
export const SCENE_INBETWEEN_FRAMES_FALLBACK = 2;
/**
 * A pixel is foreground if its summed |dR|+|dG|+|dB| to the scene background is above this (of 765).
 * Shared by the slide-in entry (bounding box of the creatures) and the foreground priority of `interpolate`. One place only.
 */
export const FOREGROUND_THRESHOLD = 48;
/**
 * Per-mood scene scale: the build shrinks every corrected frame by this factor before slicing (R13.21).
 * 1.0 is a no-op. The build only; the player never imports it and `scenes.json` does not carry it.
 */
export const SCENE_SCALE: Record<Mood, number> = { normal: 1.0, worried: 1.0, onfire: 0.8 };
/** Per-mood switch for the soft seam weight of in-between frames (R13.26). Build only. */
export const SOFT_SEAM_ENABLED: Record<Mood, boolean> = { normal: false, worried: false, onfire: true };
/** Columns of the edge fade just inside each picture edge that lies inside the deck (R13.25). Build only. */
export const EDGE_BAND_PX = 40; // proposal
/** A pixel with a summed RGB distance above this (up to FOREGROUND_THRESHOLD) is "faint" (R13.26). Build only. */
export const FAINT_FLOOR = 12; // proposal
/** Hold positions H for a pause: pause / interval, rounded. */
export function holdFrames(pauseMs: number, intervalMs: number): number {
  return Math.round(pauseMs / intervalMs);
}
