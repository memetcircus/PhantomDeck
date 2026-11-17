import { isKeyAvailable, subPageOf } from "../layout/types";
import type { DrawerId, KeyDef, Layout } from "../layout/types";
import { isAlertingOpener } from "./router";
import type { RouterState, SubPageId } from "./types";

/**
 * What one deck position shows: a layout key or a tile of the running scene.
 * A key of a sub-page carries `sub` (phantomdeck-cli X6); other keys have no `sub` field.
 */
export type Cell =
  | { kind: "key"; key: KeyDef; page: "home" | DrawerId; sub?: SubPageId }
  | { kind: "scene" };

/**
 * Pure view resolution (R4.3, R5.7, R9.2, R9.3).
 * - Sub-page open (X6): every cell is a key of `layout.subPages[drawer][sub]`.
 * - Drawer open: every cell is a key of that drawer, so a scene cannot overwrite it.
 * - Working, no drawer: a home key stays only if it is excluded from animation
 *   and available in `phase`, or it is an available opener of an alerting drawer (X5);
 *   every other position shows the scene.
 * - Idle, no drawer: all home keys.
 */
export function resolveView(state: RouterState, layout: Layout, phase: number): Cell[] {
  if (state.drawer !== null) {
    const drawer = state.drawer;
    const sub = state.sub ?? null;
    const subPage = sub === null ? undefined : subPageOf(layout, drawer, sub);
    if (sub !== null && subPage !== undefined) {
      return subPage.map((key): Cell => ({ kind: "key", key, page: drawer, sub }));
    }
    return layout.drawers[drawer].map((key): Cell => ({ kind: "key", key, page: drawer }));
  }
  return layout.home.map((key): Cell => {
    const live = key.excludeFromAnimation === true || isAlertingOpener(state, key);
    if (state.mode === "working" && !(live && isKeyAvailable(key, phase))) {
      return { kind: "scene" };
    }
    return { kind: "key", key, page: "home" };
  });
}
