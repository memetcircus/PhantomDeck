import { isKeyAvailable, posIndex } from "../layout/types";
import type { Layout, Pos } from "../layout/types";
import type { Effect, RouterEvent, RouterState } from "./types";

/**
 * Pure navigation reducer (R5). No I/O, no clock. A press is mapped to exactly
 * one result: navigate, run an action, or ignore (R5.12).
 */
export function route(
  state: RouterState,
  event: RouterEvent,
  layout: Layout,
  phase: number,
): [RouterState, Effect] {
  switch (event.type) {
    case "WORK_START":
      // Already working: unchanged, so a duplicate hook cannot close Sessions.
      return state.mode === "working" ? [state, null] : [{ mode: "working", drawer: null }, null];
    case "WORK_END":
      return [{ mode: "idle", drawer: null }, null];
    case "KEYS_LOST":
      return [state.drawer === null ? state : { ...state, drawer: null }, null];
    case "AUTO_CLOSE":
    case "CLOSE_DRAWER":
      // Mode is kept, so the parent Screen is home when idle and the
      // working screen when working (R25.1, R31.4).
      return [state.drawer === event.drawer ? { ...state, drawer: null } : state, null];
    case "PRESS":
      return press(state, event.pos, layout, phase);
  }
}

function press(
  state: RouterState,
  pos: Pos,
  layout: Layout,
  phase: number,
): [RouterState, Effect] {
  const page = state.drawer === null ? layout.home : layout.drawers[state.drawer];
  const key = page[posIndex(pos)];
  if (key === undefined || key.kind === "empty" || !isKeyAvailable(key, phase)) {
    return [state, null];
  }

  if (key.kind === "back") {
    return state.drawer === null ? [state, null] : [{ ...state, drawer: null }, null];
  }

  // Working screen: only available, animation-excluded (Live) keys act (R5.7).
  if (state.mode === "working" && state.drawer === null && !key.excludeFromAnimation) {
    return [state, null];
  }

  if (key.kind === "opener") {
    // Drawers do not nest: an opener inside a drawer is ignored.
    if (state.drawer !== null || key.opens === undefined) return [state, null];
    return [{ ...state, drawer: key.opens }, null];
  }

  if (key.kind === "custom") {
    // Only a drawer page can hold a custom key; the state does not change.
    if (state.drawer === null) return [state, null];
    return [state, { type: "KEY", drawer: state.drawer, sub: null, keyId: key.id }];
  }
  if ((key.kind === "action" || key.kind === "stat") && key.action !== undefined) {
    return [state, { type: "RUN", action: key.action }];
  }
  return [state, null];
}
