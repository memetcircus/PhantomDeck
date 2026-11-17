import { isKeyAvailable, posIndex, subPageOf } from "../layout/types";
import type { DrawerId, Layout, Page, Pos } from "../layout/types";
import type { Effect, RouterEvent, RouterState, SubPageId } from "./types";

/**
 * Pure navigation reducer (R5). No I/O, no clock. A press is mapped to exactly
 * one result: navigate, run an action, or ignore (R5.12).
 *
 * Sub-pages (phantomdeck-cli X6): every rule that clears or changes `drawer`
 * also clears `sub`. With no sub-page open every rule is the old rule.
 *
 * Alerts (X5): `ALERT` changes only `alerts`. Every other rule keeps them,
 * `WORK_START` and `WORK_END` included. With no alert every rule is the old rule.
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
      return state.mode === "working" ? [state, null] : [keepAlerts({ mode: "working", drawer: null }, state), null];
    case "WORK_END":
      return [keepAlerts({ mode: "idle", drawer: null }, state), null];
    case "ALERT":
      return [setAlert(state, event.drawer, event.on, layout), null];
    case "KEYS_LOST":
      return [state.drawer === null ? state : closeDrawer(state), null];
    case "AUTO_CLOSE":
    case "CLOSE_DRAWER":
      // Mode is kept, so the parent Screen is home when idle and the
      // working screen when working (R25.1, R31.4).
      return [state.drawer === event.drawer ? closeDrawer(state) : state, null];
    case "SUB_OPEN":
      if (state.drawer !== event.drawer || subPageOf(layout, event.drawer, event.sub) === undefined) return [state, null];
      return [currentSub(state) === event.sub ? state : { ...state, sub: event.sub }, null];
    case "SUB_CLOSE":
      return [state.drawer === event.drawer && currentSub(state) !== null ? closeSub(state) : state, null];
    case "PRESS":
      return press(state, event.pos, layout, phase);
  }
}

const currentSub = (state: RouterState): SubPageId | null => state.sub ?? null;
const currentAlerts = (state: RouterState): readonly DrawerId[] => state.alerts ?? [];
/** `next` with the alerts of `state`; the field stays absent while no drawer alerts. */
function keepAlerts(next: RouterState, state: RouterState): RouterState {
  const alerts = currentAlerts(state);
  return alerts.length === 0 ? next : { ...next, alerts };
}
/** Adds or removes `drawer` in `alerts` (sorted, unique). An unknown drawer or no change returns `state`. */
function setAlert(state: RouterState, drawer: DrawerId, on: boolean, layout: Layout): RouterState {
  if (!Object.prototype.hasOwnProperty.call(layout.drawers, drawer)) return state;
  const alerts = currentAlerts(state);
  if (alerts.includes(drawer) === on) return state;
  const next = on ? [...alerts, drawer].sort() : alerts.filter((d) => d !== drawer);
  const { alerts: _alerts, ...rest } = state;
  return next.length === 0 ? rest : { ...rest, alerts: next };
}
/** True when the home opener `key` is live on the working screen because its drawer alerts (X5). */
export function isAlertingOpener(state: RouterState, key: { kind: string; opens?: DrawerId }): boolean {
  return key.kind === "opener" && key.opens !== undefined && currentAlerts(state).includes(key.opens);
}

/** `drawer` and `sub` cleared, every other field kept. */
function closeDrawer(state: RouterState): RouterState {
  const { sub: _sub, ...rest } = state;
  return { ...rest, drawer: null };
}

/** `sub` cleared, the drawer stays open. */
function closeSub(state: RouterState): RouterState {
  const { sub: _sub, ...rest } = state;
  return rest;
}

/** The page the deck shows: the open sub-page, else the open drawer, else home. */
function currentPage(state: RouterState, layout: Layout): Page {
  if (state.drawer === null) return layout.home;
  const sub = currentSub(state);
  return (sub === null ? undefined : subPageOf(layout, state.drawer, sub)) ?? layout.drawers[state.drawer];
}

function press(
  state: RouterState,
  pos: Pos,
  layout: Layout,
  phase: number,
): [RouterState, Effect] {
  const page = currentPage(state, layout);
  const key = page[posIndex(pos)];
  if (key === undefined || key.kind === "empty" || !isKeyAvailable(key, phase)) {
    return [state, null];
  }

  if (key.kind === "back") {
    if (state.drawer === null) return [state, null];
    // BACK in a sub-page returns to its drawer; BACK in a drawer returns to the parent Screen (R31.6).
    return [currentSub(state) !== null ? closeSub(state) : closeDrawer(state), null];
  }

  // Working screen: only available, animation-excluded (Live) keys act (R5.7),
  // and the opener of an alerting drawer (X5).
  if (state.mode === "working" && state.drawer === null && !key.excludeFromAnimation && !isAlertingOpener(state, key)) {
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
    return [state, { type: "KEY", drawer: state.drawer, sub: currentSub(state), keyId: key.id }];
  }
  if ((key.kind === "action" || key.kind === "stat") && key.action !== undefined) {
    return [state, { type: "RUN", action: key.action }];
  }
  return [state, null];
}
