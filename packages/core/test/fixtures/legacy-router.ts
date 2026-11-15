/**
 * Frozen copy of the core router before the phantomdeck-cli Core_Changes
 * (taken from `src/router/router.ts` and `src/router/view.ts` at commit 0527174).
 *
 * Test-only oracle for Requirement 31.9 (Property 23): with no `custom` keys and
 * no sub-pages, the live `route` and `resolveView` must keep matching it.
 * Never import this file from `src`, and never edit it to follow later changes.
 *
 * The router types and the two layout helpers are copied too, so later edits to
 * them in `src` cannot shift the oracle. Only the layout data types are shared.
 */
import type { ActionId, DrawerId, KeyDef, Layout, Pos } from "../../src/layout/types";

export type LegacyMode = "idle" | "working";

export interface LegacyRouterState {
  mode: LegacyMode;
  drawer: DrawerId | null;
}

export type LegacyRouterEvent =
  | { type: "PRESS"; pos: Pos }
  | { type: "WORK_START" }
  | { type: "WORK_END" }
  | { type: "KEYS_LOST" }
  | { type: "AUTO_CLOSE"; drawer: DrawerId };

export type LegacyEffect = { type: "RUN"; action: ActionId } | null;

export type LegacyCell = { kind: "key"; key: KeyDef; page: "home" | DrawerId } | { kind: "scene" };

export const LEGACY_INITIAL_STATE: LegacyRouterState = { mode: "idle", drawer: null };

const COLUMNS = 5;
const posIndex = (p: Pos): number => p.row * COLUMNS + p.col;
const isKeyAvailable = (key: KeyDef, phase: number): boolean =>
  key.availableFrom <= phase && key.inert !== true;

export function legacyRoute(
  state: LegacyRouterState,
  event: LegacyRouterEvent,
  layout: Layout,
  phase: number,
): [LegacyRouterState, LegacyEffect] {
  switch (event.type) {
    case "WORK_START":
      return state.mode === "working" ? [state, null] : [{ mode: "working", drawer: null }, null];
    case "WORK_END":
      return [{ mode: "idle", drawer: null }, null];
    case "KEYS_LOST":
      return [state.drawer === null ? state : { ...state, drawer: null }, null];
    case "AUTO_CLOSE":
      return [state.drawer === event.drawer ? { ...state, drawer: null } : state, null];
    case "PRESS":
      return press(state, event.pos, layout, phase);
  }
}

function press(
  state: LegacyRouterState,
  pos: Pos,
  layout: Layout,
  phase: number,
): [LegacyRouterState, LegacyEffect] {
  const page = state.drawer === null ? layout.home : layout.drawers[state.drawer];
  const key = page[posIndex(pos)];
  if (key === undefined || key.kind === "empty" || !isKeyAvailable(key, phase)) {
    return [state, null];
  }
  if (key.kind === "back") {
    return state.drawer === null ? [state, null] : [{ ...state, drawer: null }, null];
  }
  if (state.mode === "working" && state.drawer === null && !key.excludeFromAnimation) {
    return [state, null];
  }
  if (key.kind === "opener") {
    if (state.drawer !== null || key.opens === undefined) return [state, null];
    return [{ ...state, drawer: key.opens }, null];
  }
  if ((key.kind === "action" || key.kind === "stat") && key.action !== undefined) {
    return [state, { type: "RUN", action: key.action }];
  }
  return [state, null];
}

export function legacyResolveView(state: LegacyRouterState, layout: Layout, phase: number): LegacyCell[] {
  if (state.drawer !== null) {
    const drawer = state.drawer;
    return layout.drawers[drawer].map((key): LegacyCell => ({ kind: "key", key, page: drawer }));
  }
  return layout.home.map((key): LegacyCell => {
    if (state.mode === "working" && !(key.excludeFromAnimation === true && isKeyAvailable(key, phase))) {
      return { kind: "scene" };
    }
    return { kind: "key", key, page: "home" };
  });
}
