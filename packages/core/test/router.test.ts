import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LAYOUT } from "../src/layout/deck-layout";
import { DRAWER_IDS, isKeyAvailable, posIndex, posOfIndex } from "../src/layout/types";
import type { DrawerId, Pos } from "../src/layout/types";
import { route } from "../src/router/router";
import { INITIAL_ROUTER_STATE } from "../src/router/types";
import type { RouterEvent, RouterState } from "../src/router/types";

const posArb: fc.Arbitrary<Pos> = fc.integer({ min: 0, max: 14 }).map(posOfIndex);
const drawerArb = fc.constantFrom<DrawerId>(...DRAWER_IDS);
const phaseArb = fc.constantFrom(1, 2);
const eventArb: fc.Arbitrary<RouterEvent> = fc.oneof(
  { weight: 6, arbitrary: posArb.map((pos): RouterEvent => ({ type: "PRESS", pos })) },
  fc.constant<RouterEvent>({ type: "WORK_START" }),
  fc.constant<RouterEvent>({ type: "WORK_END" }),
  fc.constant<RouterEvent>({ type: "KEYS_LOST" }),
  drawerArb.map((drawer): RouterEvent => ({ type: "AUTO_CLOSE", drawer })),
);
const stateArb: fc.Arbitrary<RouterState> = fc.record({
  mode: fc.constantFrom<"idle" | "working">("idle", "working"),
  drawer: fc.option(drawerArb, { nil: null }),
});

const run = (events: RouterEvent[], phase: number, from = INITIAL_ROUTER_STATE) => {
  let s = from;
  const states: RouterState[] = [s];
  for (const e of events) {
    s = route(s, e, LAYOUT, phase)[0];
    states.push(s);
  }
  return states;
};

const liveOpener = (drawer: DrawerId, phase: number): boolean =>
  LAYOUT.home.some(
    (k) => k.opens === drawer && k.excludeFromAnimation === true && isKeyAvailable(k, phase),
  );

const idx = (id: string) => LAYOUT.home.findIndex((k) => k.id === id);

describe("route: examples", () => {
  it("opens a drawer from home and BACK returns (R5.3, R5.4)", () => {
    const [open] = route(INITIAL_ROUTER_STATE, { type: "PRESS", pos: posOfIndex(idx("home.snippets")) }, LAYOUT, 1);
    expect(open).toEqual({ mode: "idle", drawer: "snippets" });
    const [home] = route(open, { type: "PRESS", pos: { row: 0, col: 0 } }, LAYOUT, 1);
    expect(home).toEqual(INITIAL_ROUTER_STATE);
  });

  it("a leaf action keeps the drawer open and returns RUN (R5.10)", () => {
    const state: RouterState = { mode: "idle", drawer: "snippets" };
    const [next, effect] = route(state, { type: "PRESS", pos: { row: 0, col: 1 } }, LAYOUT, 1);
    expect(next).toEqual(state);
    expect(effect).toEqual({ type: "RUN", action: "snippet.be-honest" });
  });

  it("Stop runs while working; Sessions opens only in phase 2 (R5.7, R5.8)", () => {
    const working: RouterState = { mode: "working", drawer: null };
    const stop = route(working, { type: "PRESS", pos: posOfIndex(idx("home.stop")) }, LAYOUT, 1);
    expect(stop).toEqual([working, { type: "RUN", action: "stop" }]);
    const sessions = posOfIndex(idx("home.sessions"));
    expect(route(working, { type: "PRESS", pos: sessions }, LAYOUT, 1)).toEqual([working, null]);
    expect(route(working, { type: "PRESS", pos: sessions }, LAYOUT, 2)[0]).toEqual({
      mode: "working",
      drawer: "sessions",
    });
  });

  it("KEYS_LOST and AUTO_CLOSE close the drawer, mode unchanged", () => {
    const s: RouterState = { mode: "working", drawer: "sessions" };
    expect(route(s, { type: "KEYS_LOST" }, LAYOUT, 2)[0]).toEqual({ mode: "working", drawer: null });
    expect(route(s, { type: "AUTO_CLOSE", drawer: "sessions" }, LAYOUT, 2)[0].drawer).toBeNull();
    expect(route(s, { type: "AUTO_CLOSE", drawer: "git" }, LAYOUT, 2)[0]).toEqual(s);
  });
});

describe("route: properties", () => {
  /** **Validates: Requirements 5.1, 5.2, 5.11, 5.12** RT-1 */
  it("RT-1 invariants hold for any event sequence", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 40 }), phaseArb, (events, phase) => {
        for (const s of run(events, phase)) {
          expect(["idle", "working"]).toContain(s.mode);
          if (s.drawer !== null) {
            expect(DRAWER_IDS).toContain(s.drawer);
            if (s.mode === "working") expect(liveOpener(s.drawer, phase)).toBe(true);
          }
        }
      }),
    );
  });

  /** **Validates: Requirements 5.4, 5.9** RT-2 */
  it("RT-2 BACK closes the drawer and keeps the mode", () => {
    fc.assert(
      fc.property(stateArb, phaseArb, (s, phase) => {
        fc.pre(s.drawer !== null);
        const [next, effect] = route(s, { type: "PRESS", pos: { row: 0, col: 0 } }, LAYOUT, phase);
        expect(next).toEqual({ mode: s.mode, drawer: null });
        expect(effect).toBeNull();
      }),
    );
  });

  /** **Validates: Requirements 5.5** RT-3 */
  it("RT-3 WORK_START from idle yields working with no drawer", () => {
    fc.assert(
      fc.property(stateArb, phaseArb, (s, phase) => {
        fc.pre(s.mode === "idle");
        expect(route(s, { type: "WORK_START" }, LAYOUT, phase)).toEqual([{ mode: "working", drawer: null }, null]);
      }),
    );
  });

  /** **Validates: Requirements 5.7** RT-4 */
  it("RT-4 non-Live presses are ignored while working", () => {
    fc.assert(
      fc.property(posArb, phaseArb, (pos, phase) => {
        const key = LAYOUT.home[posIndex(pos)];
        fc.pre(key !== undefined && !key.excludeFromAnimation);
        const s: RouterState = { mode: "working", drawer: null };
        expect(route(s, { type: "PRESS", pos }, LAYOUT, phase)).toEqual([s, null]);
      }),
    );
  });

  /** **Validates: Requirements 5.6** RT-5 */
  it("RT-5 WORK_END always yields idle home", () => {
    fc.assert(
      fc.property(stateArb, phaseArb, (s, phase) => {
        expect(route(s, { type: "WORK_END" }, LAYOUT, phase)).toEqual([INITIAL_ROUTER_STATE, null]);
      }),
    );
  });

  /** **Validates: Requirements 5.5** RT-7 */
  it("RT-7 WORK_START while working changes nothing", () => {
    fc.assert(
      fc.property(stateArb, phaseArb, (s, phase) => {
        fc.pre(s.mode === "working");
        expect(route(s, { type: "WORK_START" }, LAYOUT, phase)).toEqual([s, null]);
      }),
    );
  });

  /** **Validates: Requirements 5.12** RT-9 */
  it("RT-9 empty and unavailable keys never act", () => {
    fc.assert(
      fc.property(stateArb, posArb, phaseArb, (s, pos, phase) => {
        const page = s.drawer === null ? LAYOUT.home : LAYOUT.drawers[s.drawer];
        const key = page[posIndex(pos)];
        fc.pre(key !== undefined && (key.kind === "empty" || !isKeyAvailable(key, phase)));
        expect(route(s, { type: "PRESS", pos }, LAYOUT, phase)).toEqual([s, null]);
      }),
    );
  });

  /** **Validates: Requirements 5.1** RT-10 */
  it("RT-10 replaying a sequence gives the same result", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 40 }), phaseArb, (events, phase) => {
        expect(run(events, phase)).toEqual(run(events, phase));
      }),
    );
  });
});
