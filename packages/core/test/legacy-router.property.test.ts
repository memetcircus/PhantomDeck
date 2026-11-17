// Feature: phantomdeck-cli, Property 23: Unused extension points keep core behavior
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SHIPPED_PHASE } from "../src/config/defaults";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, DRAWER_IDS, posOfIndex } from "../src/layout/types";
import type { Col, KeyDef, Layout, Row } from "../src/layout/types";
import { route } from "../src/router/router";
import { INITIAL_ROUTER_STATE } from "../src/router/types";
import type { RouterEvent, RouterState } from "../src/router/types";
import { resolveView } from "../src/router/view";
import { LEGACY_INITIAL_STATE, legacyResolveView, legacyRoute } from "./fixtures/legacy-router";
import type { LegacyRouterEvent, LegacyRouterState } from "./fixtures/legacy-router";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
/** LAYOUT frozen by a registry that no contributor used: `subPages` is present and empty. */
const FROZEN: Layout = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS }).freeze();
/** Home openers of LAYOUT, so presses on them are generated often. */
const OPENERS = LAYOUT.home.flatMap((k, i) => (k.kind === "opener" ? [posOfIndex(i)] : []));

/**
 * Layouts without `custom` keys and without sub-pages: LAYOUT, the frozen LAYOUT,
 * and either one with random availability and `excludeFromAnimation` flags on home and drawer keys.
 */
const layoutArb: fc.Arbitrary<Layout> = fc
  .tuple(
    fc.constantFrom(LAYOUT, FROZEN),
    fc.boolean(),
    fc.array(fc.constantFrom<1 | 2>(1, 2), { minLength: 15, maxLength: 15 }),
    fc.array(fc.nat(5).map((n) => n === 0), { minLength: 15, maxLength: 15 }),
  )
  .map(([base, perturb, phases, flags]) => {
    if (!perturb) return base;
    const vary = (k: KeyDef, i: number): KeyDef => {
      if (k.kind === "empty" || k.kind === "back") return k;
      const { excludeFromAnimation: _x, ...rest } = k;
      return { ...rest, availableFrom: phases[i]!, ...(flags[i]! || k.excludeFromAnimation === true ? { excludeFromAnimation: true } : {}) };
    };
    const drawers = Object.fromEntries(Object.entries(base.drawers).map(([id, page]) => [id, page.map(vary)])) as unknown as Layout["drawers"];
    return { ...base, home: base.home.map(vary), drawers };
  });

/** Only the event types that existed before the phantomdeck-cli Core_Changes. */
const legacyEvent: fc.Arbitrary<LegacyRouterEvent> = fc.oneof(
  { weight: 6, arbitrary: fc.record({ row: fc.constantFrom<Row>(0, 1, 2), col: fc.constantFrom<Col>(0, 1, 2, 3, 4) }).map((pos): LegacyRouterEvent => ({ type: "PRESS", pos })) },
  { weight: 2, arbitrary: fc.constant<LegacyRouterEvent>({ type: "PRESS", pos: { row: 0, col: 0 } }) },
  { weight: 3, arbitrary: fc.constantFrom(...OPENERS).map((pos): LegacyRouterEvent => ({ type: "PRESS", pos })) },
  { weight: 1, arbitrary: fc.constant<LegacyRouterEvent>({ type: "WORK_START" }) },
  { weight: 1, arbitrary: fc.constant<LegacyRouterEvent>({ type: "WORK_END" }) },
  { weight: 1, arbitrary: fc.constant<LegacyRouterEvent>({ type: "KEYS_LOST" }) },
  { weight: 1, arbitrary: fc.constantFrom(...DRAWER_IDS).map((drawer): LegacyRouterEvent => ({ type: "AUTO_CLOSE", drawer })) },
);

/**
 * Extension events with no contributor using them: a sub-page open or close with
 * no sub-page registered, and an alert end for a drawer that never alerted.
 * Each one must be a no-op, so the oracle sees nothing.
 */
const unusedExtensionEvent: fc.Arbitrary<RouterEvent> = fc.oneof(
  fc.tuple(fc.constantFrom(...DRAWER_IDS), fc.constantFrom("model", "x", "constructor")).map(([drawer, sub]): RouterEvent => ({ type: "SUB_OPEN", drawer, sub })),
  fc.constantFrom(...DRAWER_IDS).map((drawer): RouterEvent => ({ type: "SUB_CLOSE", drawer })),
  fc.constantFrom(...DRAWER_IDS).map((drawer): RouterEvent => ({ type: "ALERT", drawer, on: false })),
);
const anyEvent: fc.Arbitrary<{ live: RouterEvent; legacy: LegacyRouterEvent | null }> = fc.oneof(
  { weight: 4, arbitrary: legacyEvent.map((e) => ({ live: e as RouterEvent, legacy: e })) },
  { weight: 1, arbitrary: unusedExtensionEvent.map((e) => ({ live: e, legacy: null })) },
);
/** Start states: the initial state, and the same state with the unused fields written out. */
const startArb = fc.constantFrom<RouterState>(INITIAL_ROUTER_STATE, { mode: "idle", drawer: null, sub: null, alerts: [] });

/** Fields added by later core changes must stay at their unused values (design Property 23). */
function expectExtensionsUnused(state: RouterState): void {
  const extended = state as RouterState & { sub?: unknown; alerts?: unknown };
  expect(extended.sub ?? null).toBeNull();
  expect(extended.alerts ?? []).toEqual([]);
}

function agreesWithOracle(
  events: { live: RouterEvent; legacy: LegacyRouterEvent | null }[],
  phase: number,
  layout: Layout = LAYOUT,
  start: RouterState = INITIAL_ROUTER_STATE,
): void {
  let live: RouterState = start;
  let legacy: LegacyRouterState = LEGACY_INITIAL_STATE;
  expect(resolveView(live, layout, phase)).toEqual(legacyResolveView(legacy, layout, phase));
  for (const event of events) {
    const [nextLive, liveEffect] = route(live, event.live, layout, phase);
    const [nextLegacy, legacyEffect] = event.legacy === null ? [legacy, null] : legacyRoute(legacy, event.legacy, layout, phase);
    expect({ mode: nextLive.mode, drawer: nextLive.drawer }).toEqual(nextLegacy);
    expectExtensionsUnused(nextLive);
    expect(liveEffect).toEqual(legacyEffect);
    expect(resolveView(nextLive, layout, phase)).toEqual(legacyResolveView(nextLegacy, layout, phase));
    live = nextLive;
    legacy = nextLegacy;
  }
}

describe("Property 23: unused extension points keep core behavior", () => {
  /** **Validates: Requirements 31.9** */
  for (const phase of [1, SHIPPED_PHASE]) {
    it(`route and resolveView match the frozen oracle on LAYOUT (phase ${phase})`, () => {
      fc.assert(
        fc.property(fc.array(legacyEvent, { maxLength: 40 }), (events) => {
          agreesWithOracle(
            events.map((e) => ({ live: e as RouterEvent, legacy: e })),
            phase,
          );
        }),
        { numRuns: 200 },
      );
    });
  }
  it("route and resolveView match the frozen oracle on generated layouts, with no-op extension events and opener presses", () => {
    fc.assert(
      fc.property(layoutArb, fc.constantFrom(1, 2, 3), startArb, fc.array(anyEvent, { maxLength: 40 }), (layout, phase, start, events) => {
        agreesWithOracle(events, phase, layout, start);
      }),
      { numRuns: 300 },
    );
  });
});
