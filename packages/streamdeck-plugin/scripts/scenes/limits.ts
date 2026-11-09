/**
 * Build assertion and test limits for the scene look (R13.24 to R13.26). One place only.
 * The per-mood look constants (scale, soft seam switch, edge band, faint floor) live in
 * `packages/core/src/scene/constants.ts`.
 */

/** No foreground pixel in the first rows of a scaled picture, so the group is never cut by its top edge. */
export const TOP_CLEARANCE_PX = 8; // proposal
/** The outermost picture column at an edge inside the deck lies within this summed RGB distance of the background. */
export const EDGE_CUT_TOLERANCE = 8; // proposal
/** A vertical cut is a run of at least this many rows. */
export const EDGE_CUT_RUN_MIN = 24; // proposal
/** Seam step limit: S_seam <= SEAM_STEP_FACTOR x max(S_ref, SEAM_STEP_FLOOR). */
export const SEAM_STEP_FACTOR = 2.0; // proposal
/** Floor of the reference step in the seam step limit. */
export const SEAM_STEP_FLOOR = 6; // proposal
/** Creature group height: foreground is a summed RGB distance to the frame background above this. */
export const GROUP_FOREGROUND_THRESHOLD = 120;
/** Onfire median group height must be within this percent of normal. */
export const GROUP_HEIGHT_TOLERANCE_PERCENT = 10;

/**
 * Scene scale as an integer per-mille `p = round(1000 s)`, so no float reaches the geometry.
 * Throws unless 0 < s <= 1 and s has at most three decimals.
 */
export function scenePerMille(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0 || scale > 1) {
    throw new Error(`scene scale must satisfy 0 < s <= 1, got ${String(scale)}`);
  }
  const p = Math.round(scale * 1000);
  // Compare in the float domain with a tolerance far below one per-mille step (1e-3).
  if (p < 1 || Math.abs(scale * 1000 - p) > 1e-9) {
    throw new Error(`scene scale must have at most three decimals, got ${String(scale)}`);
  }
  return p;
}
