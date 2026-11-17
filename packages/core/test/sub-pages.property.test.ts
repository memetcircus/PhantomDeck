// Feature: phantomdeck-cli, Property 21: Router safety with sub-pages and close requests
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, DRAWER_IDS, back, custom, empty, isKeyAvailable, posIndex, posOfIndex } from "../src/layout/types";
import type { Col, KeyDef, Layout, Page, Pos, Row } from "../src/layout/types";
import { route } from "../src/router/router";
import { INITIAL_ROUTER_STATE } from "../src/router/types";
import type { RouterEvent, RouterState } from "../src/router/types";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const DRAWER = "kiro-cli" as const;
const SUB = "model";

/** BACK, custom keys (one shipped in phase 1, two in phase 2, one inert), empties elsewhere. */
function contributedPage(prefix: string, backId: string): Page {
  const keys: KeyDef[] = [
    { ...back(DRAWER), id: backId },
    custom(`${prefix}.a`, "A"),
    custom(`${prefix}.b`, "B", { phase: 2 }),
    custom(`${prefix}.c`, "C", { phase: 2 }),
    custom(`${prefix}.inert`, "Inert", { phase: 2, inert: true }),
  ];
  while (keys.length < 15) keys.push(empty(`${prefix}.empty-${keys.length}`));
  return keys;
}

function contributedLayout(): Layout {
  const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
  registry.contributeDrawer({
    drawer: DRAWER,
    page: contributedPage(DRAWER, `${DRAWER}.back`),
    subPages: { [SUB]: contributedPage(`${DRAWER}.${SUB}`, `${DRAWER}.${SUB}.back`) },
    onPress: () => ({ feedback: "ok" }),
  });
  return registry.freeze();
}

const layout = contributedLayout();
const OPENER: Pos = posOfIndex(LAYOUT.home.findIndex((k) => k.opens === DRAWER));

const pos = fc.record({ row: fc.constantFrom<Row>(0, 1, 2), col: fc.constantFrom<Col>(0, 1, 2, 3, 4) });
const drawerId = fc.oneof({ weight: 3, arbitrary: fc.constant(DRAWER) }, { weight: 1, arbitrary: fc.constantFrom(...DRAWER_IDS) });
const subId = fc.oneof(
  { weight: 4, arbitrary: fc.constant(SUB) },
  { weight: 1, arbitrary: fc.constantFrom("other", "constructor", "__proto__", "hasOwnProperty") },
  { weight: 1, arbitrary: fc.string({ maxLength: 8 }) },
);

/** Every router event that exists, ALERT (design X5) included. */
const event: fc.Arbitrary<RouterEvent> = fc.oneof(
  { weight: 6, arbitrary: pos.map((p): RouterEvent => ({ type: "PRESS", pos: p })) },
  { weight: 3, arbitrary: fc.constantFrom<RouterEvent>({ type: "PRESS", pos: OPENER }, { type: "PRESS", pos: { row: 0, col: 0 } }) },
  { weight: 3, arbitrary: fc.constantFrom<RouterEvent>({ type: "PRESS", pos: posOfIndex(1) }, { type: "PRESS", pos: posOfIndex(2) }) },
  { weight: 1, arbitrary: fc.constant<RouterEvent>({ type: "WORK_START" }) },
  { weight: 1, arbitrary: fc.constant<RouterEvent>({ type: "WORK_END" }) },
  { weight: 1, arbitrary: fc.constant<RouterEvent>({ type: "KEYS_LOST" }) },
  { weight: 1, arbitrary: drawerId.map((drawer): RouterEvent => ({ type: "AUTO_CLOSE", drawer })) },
  { weight: 1, arbitrary: drawerId.map((drawer): RouterEvent => ({ type: "CLOSE_DRAWER", drawer })) },
  { weight: 3, arbitrary: fc.tuple(drawerId, subId).map(([drawer, sub]): RouterEvent => ({ type: "SUB_OPEN", drawer, sub })) },
  { weight: 1, arbitrary: drawerId.map((drawer): RouterEvent => ({ type: "SUB_CLOSE", drawer })) },
  { weight: 2, arbitrary: fc.tuple(drawerId, fc.boolean()).map(([drawer, on]): RouterEvent => ({ type: "ALERT", drawer, on })) },
);

/** Start states: home, the drawer and its sub-page, idle or working (phase 1 cannot open the drawer by a press). */
const start: fc.Arbitrary<RouterState> = fc.constantFrom<RouterState>(
  INITIAL_ROUTER_STATE,
  { mode: "idle", drawer: DRAWER },
  { mode: "working", drawer: DRAWER },
  { mode: "idle", drawer: DRAWER, sub: SUB },
  { mode: "working", drawer: DRAWER, sub: SUB },
);

const subOf = (s: RouterState): string | null => s.sub ?? null;
const alertsOf = (s: RouterState): readonly string[] => s.alerts ?? [];

/** Independent page lookup: the open sub-page, else the open drawer, else home. */
function pageOf(s: RouterState): Page {
  if (s.drawer === null) return layout.home;
  const sub = subOf(s);
  if (sub !== null) return layout.subPages?.[s.drawer]?.[sub] ?? layout.drawers[s.drawer];
  return layout.drawers[s.drawer];
}

function checkInvariant(s: RouterState): void {
  // Alerts are sorted and unique.
  const alerts = alertsOf(s);
  expect([...new Set(alerts)].sort()).toEqual(alerts);
  const sub = subOf(s);
  if (sub === null) return;
  expect(s.drawer).not.toBeNull();
  const subs = layout.subPages?.[s.drawer!] ?? {};
  expect(Object.prototype.hasOwnProperty.call(subs, sub)).toBe(true);
}

function checkStep(before: RouterState, e: RouterEvent, after: RouterState, effect: unknown, phase: number): void {
  checkInvariant(after);

  // The work flag is never lost or duplicated: only WORK_START and WORK_END change it.
  const expectedMode = e.type === "WORK_START" ? "working" : e.type === "WORK_END" ? "idle" : before.mode;
  expect(after.mode).toBe(expectedMode);

  if (e.type === "WORK_START" && before.mode === "idle") {
    expect(after.drawer).toBeNull();
    expect(subOf(after)).toBeNull();
  }
  if (e.type === "KEYS_LOST" || (e.type === "CLOSE_DRAWER" && e.drawer === before.drawer)) {
    expect(after.drawer).toBeNull();
    expect(subOf(after)).toBeNull();
  }
  // Only ALERT changes the alerts, and it changes nothing else.
  if (e.type === "ALERT") {
    const expected = new Set(alertsOf(before));
    if (e.on) expected.add(e.drawer);
    else expected.delete(e.drawer);
    expect(alertsOf(after)).toEqual([...expected].sort());
    expect({ ...after, alerts: undefined }).toEqual({ ...before, alerts: undefined });
    expect(effect).toBeNull();
    return;
  }
  expect(alertsOf(after)).toEqual(alertsOf(before));
  if (e.type !== "PRESS") {
    if (e.type !== "SUB_OPEN" && e.type !== "SUB_CLOSE") return;
    // Sub-page events never change the drawer.
    expect(after.drawer).toBe(before.drawer);
    expect(effect).toBeNull();
    return;
  }

  const key = pageOf(before)[posIndex(e.pos)];
  if (key === undefined || !isKeyAvailable(key, phase)) return;
  if (key.kind === "back" && before.drawer !== null) {
    if (subOf(before) !== null) {
      // BACK in a sub-page clears only `sub`.
      expect(after).toEqual({ mode: before.mode, drawer: before.drawer, ...(alertsOf(before).length > 0 ? { alerts: before.alerts } : {}) });
    } else {
      expect(after.drawer).toBeNull();
      expect(subOf(after)).toBeNull();
    }
  }
  if (key.kind === "custom" && before.drawer !== null) {
    expect(after).toBe(before);
    expect(effect).toEqual({ type: "KEY", drawer: before.drawer, sub: subOf(before), keyId: key.id });
  }
}

describe("Property 21: router safety with sub-pages and close requests", () => {
  /** **Validates: Requirements 19.10, 25.1, 25.2, 31.2, 31.4, 31.6, 31.7** */
  for (const phase of [1, 2]) {
    it(`holds for random event sequences on a contributed drawer with one sub-page (phase ${phase})`, () => {
      let reachedSub = false;
      fc.assert(
        fc.property(start, fc.array(event, { maxLength: 50 }), (initial, events) => {
          let state: RouterState = initial;
          for (const e of events) {
            const [next, effect] = route(state, e, layout, phase);
            checkStep(state, e, next, effect, phase);
            if (subOf(next) !== null) reachedSub = true;
            state = next;
          }
        }),
        { numRuns: 300 },
      );
      expect(reachedSub).toBe(true);
    });
  }
});
