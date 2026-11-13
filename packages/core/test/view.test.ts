import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LAYOUT } from "../src/layout/deck-layout";
import { DRAWER_IDS, isKeyAvailable } from "../src/layout/types";
import type { DrawerId } from "../src/layout/types";
import type { RouterState } from "../src/router/types";
import { resolveView } from "../src/router/view";

const drawerArb = fc.constantFrom<DrawerId>(...DRAWER_IDS);
const phaseArb = fc.constantFrom(1, 2);
const stateArb: fc.Arbitrary<RouterState> = fc.record({
  mode: fc.constantFrom<"idle" | "working">("idle", "working"),
  drawer: fc.option(drawerArb, { nil: null }),
});
const sessionsIdx = LAYOUT.home.findIndex((k) => k.id === "home.sessions");

describe("resolveView", () => {
  it("RT-8: scene cell iff working, no drawer, key not an available excluded key (R5.7, R9.2)", () => {
    fc.assert(
      fc.property(stateArb, phaseArb, (state, phase) => {
        const view = resolveView(state, LAYOUT, phase);
        expect(view).toHaveLength(15);
        view.forEach((cell, i) => {
          const key = LAYOUT.home[i]!;
          const expectScene =
            state.mode === "working" &&
            state.drawer === null &&
            !(key.excludeFromAnimation === true && isKeyAvailable(key, phase));
          expect(cell.kind === "scene").toBe(expectScene);
        });
      }),
    );
  });

  it("drawer views contain only keys of that drawer (R4.3)", () => {
    fc.assert(
      fc.property(stateArb, phaseArb, (state, phase) => {
        if (state.drawer === null) return;
        const view = resolveView(state, LAYOUT, phase);
        view.forEach((cell, i) => {
          expect(cell).toEqual({
            kind: "key",
            key: LAYOUT.drawers[state.drawer!][i],
            page: state.drawer,
          });
        });
      }),
    );
  });

  it("idle home view shows all home keys", () => {
    const view = resolveView({ mode: "idle", drawer: null }, LAYOUT, 1);
    expect(view.every((c) => c.kind === "key" && c.page === "home")).toBe(true);
  });

  it("phase 1 working: Sessions position is a scene tile; Stop stays a key (R9.3)", () => {
    const view = resolveView({ mode: "working", drawer: null }, LAYOUT, 1);
    expect(view[sessionsIdx]).toEqual({ kind: "scene" });
    const stopIdx = LAYOUT.home.findIndex((k) => k.id === "home.stop");
    expect(view[stopIdx]!.kind).toBe("key");
  });

  it("phase 2 working: Sessions shows the Sessions key (R9.3)", () => {
    const view = resolveView({ mode: "working", drawer: null }, LAYOUT, 2);
    const cell = view[sessionsIdx]!;
    expect(cell.kind).toBe("key");
    if (cell.kind === "key") expect(cell.key.id).toBe("home.sessions");
  });
});
