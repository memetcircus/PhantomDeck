// Feature: phantomdeck-cli, Property 23: Unused extension points keep core behavior
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SHIPPED_PHASE } from "../src/config/defaults";
import { LAYOUT } from "../src/layout/deck-layout";
import { DRAWER_IDS } from "../src/layout/types";
import type { Col, Row } from "../src/layout/types";
import { route } from "../src/router/router";
import { INITIAL_ROUTER_STATE } from "../src/router/types";
import type { RouterState } from "../src/router/types";
import { resolveView } from "../src/router/view";
import { LEGACY_INITIAL_STATE, legacyResolveView, legacyRoute } from "./fixtures/legacy-router";
import type { LegacyRouterEvent, LegacyRouterState } from "./fixtures/legacy-router";

/** Only the event types that existed before the phantomdeck-cli Core_Changes. */
const legacyEvent: fc.Arbitrary<LegacyRouterEvent> = fc.oneof(
  { weight: 6, arbitrary: fc.record({ row: fc.constantFrom<Row>(0, 1, 2), col: fc.constantFrom<Col>(0, 1, 2, 3, 4) }).map((pos): LegacyRouterEvent => ({ type: "PRESS", pos })) },
  { weight: 2, arbitrary: fc.constant<LegacyRouterEvent>({ type: "PRESS", pos: { row: 0, col: 0 } }) },
  { weight: 1, arbitrary: fc.constant<LegacyRouterEvent>({ type: "WORK_START" }) },
  { weight: 1, arbitrary: fc.constant<LegacyRouterEvent>({ type: "WORK_END" }) },
  { weight: 1, arbitrary: fc.constant<LegacyRouterEvent>({ type: "KEYS_LOST" }) },
  { weight: 1, arbitrary: fc.constantFrom(...DRAWER_IDS).map((drawer): LegacyRouterEvent => ({ type: "AUTO_CLOSE", drawer })) },
);

/** Fields added by later core changes must stay at their unused values (design Property 23). */
function expectExtensionsUnused(state: RouterState): void {
  const extended = state as RouterState & { sub?: unknown; alerts?: unknown };
  expect(extended.sub ?? null).toBeNull();
  expect(extended.alerts ?? []).toEqual([]);
}

function agreesWithOracle(events: LegacyRouterEvent[], phase: number): void {
  let live: RouterState = INITIAL_ROUTER_STATE;
  let legacy: LegacyRouterState = LEGACY_INITIAL_STATE;
  expect(resolveView(live, LAYOUT, phase)).toEqual(legacyResolveView(legacy, LAYOUT, phase));
  for (const event of events) {
    const [nextLive, liveEffect] = route(live, event, LAYOUT, phase);
    const [nextLegacy, legacyEffect] = legacyRoute(legacy, event, LAYOUT, phase);
    expect({ mode: nextLive.mode, drawer: nextLive.drawer }).toEqual(nextLegacy);
    expectExtensionsUnused(nextLive);
    expect(liveEffect).toEqual(legacyEffect);
    expect(resolveView(nextLive, LAYOUT, phase)).toEqual(legacyResolveView(nextLegacy, LAYOUT, phase));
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
          agreesWithOracle(events, phase);
        }),
        { numRuns: 200 },
      );
    });
  }
});
