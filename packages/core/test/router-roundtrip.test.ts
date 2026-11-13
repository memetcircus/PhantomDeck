import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LAYOUT } from "../src/layout/deck-layout";
import { isKeyAvailable, posOfIndex } from "../src/layout/types";
import type { RouterEvent, RouterState } from "../src/router/types";
import { INITIAL_ROUTER_STATE } from "../src/router/types";
import { route } from "../src/router/router";

const BACK_POS = { row: 0, col: 0 } as const;
const sessionsIndex = LAYOUT.home.findIndex((k) => k.id === "home.sessions");

/** Home keys that open a drawer and are available in the given phase. */
const openersFor = (phase: number) =>
  LAYOUT.home
    .map((k, i) => ({ k, i }))
    .filter(({ k }) => k.kind === "opener" && k.opens !== undefined && isKeyAvailable(k, phase));

const step = (s: RouterState, e: RouterEvent, phase: number): RouterState =>
  route(s, e, LAYOUT, phase)[0];

describe("router round trip (RT-6)", () => {
  /** **Validates: Requirements 5.8, 5.9, 5.11, 30.3** */
  for (const phase of [1, 2]) {
    it(`RT-6 phase ${phase}: open drawer, work, Sessions, BACK, work end ends idle/home`, () => {
      const openers = openersFor(phase);
      expect(openers.length).toBeGreaterThan(0);
      fc.assert(
        fc.property(fc.constantFrom(...openers), fc.boolean(), ({ k, i }, openFirst) => {
          let s = INITIAL_ROUTER_STATE;
          if (openFirst) {
            s = step(s, { type: "PRESS", pos: posOfIndex(i) }, phase);
            expect(s).toEqual({ mode: "idle", drawer: k.opens });
          }
          // Work start replaces any open drawer with the working screen.
          s = step(s, { type: "WORK_START" }, phase);
          expect(s).toEqual({ mode: "working", drawer: null });
          // Sessions opens in phase 2 and is ignored in phase 1.
          const before = s;
          s = step(s, { type: "PRESS", pos: posOfIndex(sessionsIndex) }, phase);
          if (phase >= 2) expect(s).toEqual({ mode: "working", drawer: "sessions" });
          else expect(s).toEqual(before);
          // BACK closes the drawer, or is ignored on the working screen.
          s = step(s, { type: "PRESS", pos: BACK_POS }, phase);
          expect(s).toEqual({ mode: "working", drawer: null });
          s = step(s, { type: "WORK_END" }, phase);
          expect(s).toEqual({ mode: "idle", drawer: null });
        }),
      );
    });
  }
});
