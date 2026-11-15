import { describe, expect, it } from "vitest";
import { LAYOUT } from "../src/layout/deck-layout";
import { DRAWER_IDS } from "../src/layout/types";
import { route } from "../src/router/router";
import type { RouterState } from "../src/router/types";
import { resolveView } from "../src/router/view";

/** **Validates: Requirements 31.4, 12.4, 13.5, 25.1** (design X4) */
describe("route: CLOSE_DRAWER", () => {
  const phase = 2;

  it("closing while idle shows home", () => {
    for (const drawer of DRAWER_IDS) {
      const [next, effect] = route({ mode: "idle", drawer }, { type: "CLOSE_DRAWER", drawer }, LAYOUT, phase);
      expect(next).toEqual({ mode: "idle", drawer: null });
      expect(effect).toBeNull();
      expect(resolveView(next, LAYOUT, phase)).toEqual(
        resolveView({ mode: "idle", drawer: null }, LAYOUT, phase),
      );
    }
  });

  it("closing while working shows the working screen", () => {
    for (const drawer of DRAWER_IDS) {
      const [next, effect] = route({ mode: "working", drawer }, { type: "CLOSE_DRAWER", drawer }, LAYOUT, phase);
      expect(next).toEqual({ mode: "working", drawer: null });
      expect(effect).toBeNull();
      expect(resolveView(next, LAYOUT, phase)).toEqual(
        resolveView({ mode: "working", drawer: null }, LAYOUT, phase),
      );
    }
  });

  it("a close for another drawer changes nothing", () => {
    for (const mode of ["idle", "working"] as const) {
      for (const open of [null, ...DRAWER_IDS]) {
        for (const drawer of DRAWER_IDS) {
          if (drawer === open) continue;
          const s: RouterState = { mode, drawer: open };
          const [next, effect] = route(s, { type: "CLOSE_DRAWER", drawer }, LAYOUT, phase);
          expect(next).toBe(s);
          expect(effect).toBeNull();
        }
      }
    }
  });
});
