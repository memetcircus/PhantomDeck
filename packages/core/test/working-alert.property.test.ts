// Feature: phantomdeck-cli, Property 22: Working-screen alert key
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LAYOUT } from "../src/layout/deck-layout";
import { DRAWER_IDS, isKeyAvailable, posOfIndex } from "../src/layout/types";
import type { DrawerId, KeyDef, Layout } from "../src/layout/types";
import { route } from "../src/router/router";
import type { RouterState } from "../src/router/types";
import { resolveView } from "../src/router/view";

const BACK = { row: 0, col: 0 } as const;

/**
 * LAYOUT with random home availability and random `excludeFromAnimation` flags,
 * so openers and live keys sit in many combinations. Drawer pages are unchanged.
 */
const layoutArb: fc.Arbitrary<Layout> = fc
  .tuple(
    fc.array(fc.constantFrom<1 | 2>(1, 2), { minLength: 15, maxLength: 15 }),
    fc.array(fc.nat(5).map((n) => n === 0), { minLength: 15, maxLength: 15 }),
  )
  .map(([phases, flags]) => ({
    ...LAYOUT,
    home: LAYOUT.home.map((k, i): KeyDef => {
      if (k.kind === "empty") return k;
      const { excludeFromAnimation: _x, ...rest } = k;
      return { ...rest, availableFrom: phases[i]!, ...(flags[i]! || k.excludeFromAnimation === true ? { excludeFromAnimation: true } : {}) };
    }),
  }));

/** ALERT events; the model set is the drawers whose last event was `on`. */
const alertEvents = fc.array(fc.record({ drawer: fc.constantFrom(...DRAWER_IDS), on: fc.boolean() }), { maxLength: 20 });

describe("Property 22: working-screen alert key", () => {
  /** **Validates: Requirements 23.3, 23.5, 23.6, 23.7, 31.5** */
  it("an opener is a live key on the working screen iff its drawer alerts; its press opens the drawer and BACK returns", () => {
    let opened = 0;
    fc.assert(
      fc.property(layoutArb, fc.constantFrom(1, 2, 3), alertEvents, (layout, phase, events) => {
        let state: RouterState = { mode: "working", drawer: null };
        const model = new Set<DrawerId>();
        for (const e of events) {
          [state] = route(state, { type: "ALERT", drawer: e.drawer, on: e.on }, layout, phase);
          if (e.on) model.add(e.drawer);
          else model.delete(e.drawer);
        }
        expect(state.alerts ?? []).toEqual([...model].sort());
        expect(state.mode).toBe("working");
        expect(state.drawer).toBeNull();

        const cells = resolveView(state, layout, phase);
        layout.home.forEach((key, i) => {
          const alerting = key.kind === "opener" && key.opens !== undefined && model.has(key.opens);
          const shown = isKeyAvailable(key, phase) && (key.excludeFromAnimation === true || alerting);
          expect(cells[i]).toEqual(shown ? { kind: "key", key, page: "home" } : { kind: "scene" });

          if (key.kind !== "opener" || key.opens === undefined) return;
          const [after, effect] = route(state, { type: "PRESS", pos: posOfIndex(i) }, layout, phase);
          expect(effect).toBeNull();
          if (!shown) {
            expect(after).toBe(state);
            return;
          }
          opened += 1;
          expect(after.drawer).toBe(key.opens);
          expect(after.mode).toBe("working");
          const [back] = route(after, { type: "PRESS", pos: BACK }, layout, phase);
          expect(back).toEqual(state);
        });
      }),
      { numRuns: 300 },
    );
    expect(opened).toBeGreaterThan(0);
  });
});
