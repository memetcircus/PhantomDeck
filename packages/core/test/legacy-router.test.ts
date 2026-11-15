import { describe, expect, it } from "vitest";
import { SHIPPED_PHASE } from "../src/config/defaults";
import { LAYOUT } from "../src/layout/deck-layout";
import { posOfIndex } from "../src/layout/types";
import type { Pos } from "../src/layout/types";
import { route } from "../src/router/router";
import { INITIAL_ROUTER_STATE } from "../src/router/types";
import type { RouterState } from "../src/router/types";
import { resolveView } from "../src/router/view";
import { LEGACY_INITIAL_STATE, legacyResolveView, legacyRoute } from "./fixtures/legacy-router";
import type { LegacyRouterEvent, LegacyRouterState } from "./fixtures/legacy-router";

const homePos = (id: string): Pos => {
  const index = LAYOUT.home.findIndex((k) => k.id === id);
  if (index < 0) throw new Error(`no home key ${id}`);
  return posOfIndex(index);
};
const press = (pos: Pos): LegacyRouterEvent => ({ type: "PRESS", pos });
const BACK = press({ row: 0, col: 0 });
const START: LegacyRouterEvent = { type: "WORK_START" };
const END: LegacyRouterEvent = { type: "WORK_END" };

/** Runs both routers side by side and checks state, effect and cells after every event. */
function expectAgreement(events: LegacyRouterEvent[], phase: number): void {
  let live: RouterState = INITIAL_ROUTER_STATE;
  let legacy: LegacyRouterState = LEGACY_INITIAL_STATE;
  expect(resolveView(live, LAYOUT, phase)).toEqual(legacyResolveView(legacy, LAYOUT, phase));
  for (const event of events) {
    const [nextLive, liveEffect] = route(live, event, LAYOUT, phase);
    const [nextLegacy, legacyEffect] = legacyRoute(legacy, event, LAYOUT, phase);
    expect({ mode: nextLive.mode, drawer: nextLive.drawer }).toEqual(nextLegacy);
    expect(liveEffect).toEqual(legacyEffect);
    expect(resolveView(nextLive, LAYOUT, phase)).toEqual(legacyResolveView(nextLegacy, LAYOUT, phase));
    live = nextLive;
    legacy = nextLegacy;
  }
}

describe("legacy router oracle", () => {
  /** **Validates: Requirements 31.9** */
  const sequences: Record<string, LegacyRouterEvent[]> = {
    "open a drawer, run a key, go back": [press(homePos("home.snippets")), press({ row: 0, col: 1 }), BACK, BACK],
    "home action runs while idle": [press(homePos("home.go")), press(homePos("home.voice"))],
    "work start closes a drawer and blocks non-live keys": [
      press(homePos("home.git")),
      START,
      press(homePos("home.go")),
      press(homePos("home.stop")),
      END,
    ],
    "sessions stays live on the working screen": [
      START,
      press(homePos("home.sessions")),
      START,
      BACK,
      press(homePos("home.sessions")),
      END,
    ],
    "keys lost and auto close": [
      press(homePos("home.rec")),
      { type: "KEYS_LOST" },
      press(homePos("home.stats")),
      { type: "AUTO_CLOSE", drawer: "git" },
      { type: "AUTO_CLOSE", drawer: "stats" },
    ],
  };

  for (const [name, events] of Object.entries(sequences)) {
    it(`agrees with the live router: ${name} (phase ${SHIPPED_PHASE})`, () => {
      expectAgreement(events, SHIPPED_PHASE);
    });
    it(`agrees with the live router: ${name} (phase 1)`, () => {
      expectAgreement(events, 1);
    });
  }

  it("the first sequence really opens a drawer and runs an action", () => {
    const [opened] = legacyRoute(LEGACY_INITIAL_STATE, press(homePos("home.snippets")), LAYOUT, SHIPPED_PHASE);
    expect(opened.drawer).toBe("snippets");
    const [, effect] = legacyRoute(opened, press({ row: 0, col: 1 }), LAYOUT, SHIPPED_PHASE);
    expect(effect?.type).toBe("RUN");
  });
});
