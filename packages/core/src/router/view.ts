import { isKeyAvailable } from "../layout/types";
import type { DrawerId, KeyDef, Layout } from "../layout/types";
import type { RouterState } from "./types";

/** What one deck position shows: a layout key or a tile of the running scene. */
export type Cell = { kind: "key"; key: KeyDef; page: "home" | DrawerId } | { kind: "scene" };

/**
 * Pure view resolution (R4.3, R5.7, R9.2, R9.3).
 * - Drawer open: every cell is a key of that drawer, so a scene cannot overwrite it.
 * - Working, no drawer: a home key stays only if it is excluded from animation
 *   and available in `phase`; every other position shows the scene.
 * - Idle, no drawer: all home keys.
 */
export function resolveView(state: RouterState, layout: Layout, phase: number): Cell[] {
  if (state.drawer !== null) {
    const drawer = state.drawer;
    return layout.drawers[drawer].map((key): Cell => ({ kind: "key", key, page: drawer }));
  }
  return layout.home.map((key): Cell => {
    if (state.mode === "working" && !(key.excludeFromAnimation === true && isKeyAvailable(key, phase))) {
      return { kind: "scene" };
    }
    return { kind: "key", key, page: "home" };
  });
}
