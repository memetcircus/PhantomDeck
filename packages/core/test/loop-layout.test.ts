import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { holdFrames, SCENE_PAUSE_MS } from "../src/scene/constants";
import { isValidEntry, sceneEntry, storedFrame } from "../src/scene/loop-layout";

describe("loop layout", () => {
  it("shipped constants: H = 10 at K = 2, and the entries match the design", () => {
    expect(SCENE_PAUSE_MS).toBe(800);
    expect(holdFrames(SCENE_PAUSE_MS, 250 / 3)).toBe(10);
    expect(sceneEntry(6, 2, 10)).toEqual({ F: 36, H: 10, N: 56, holdAfter: [15, 33] });
    expect(sceneEntry(5, 2, 10)).toEqual({ F: 30, H: 10, N: 50, holdAfter: [12, 27] });
  });

  // Validates: Requirements 13.18, 13.19
  it("LP-8: holds repeat the end-of-pass frames and everything else is monotonic", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.integer({ min: 0, max: 4 }),
        fc.integer({ min: 0, max: 12 }),
        (s, k, h) => {
          const e = sceneEntry(s, k, h);
          const [a, b] = e.holdAfter;
          expect(e.N).toBe(e.F + 2 * h);
          expect(isValidEntry(e)).toBe(true);
          for (let i = 1; i <= h; i += 1) {
            expect(storedFrame(a + i, e)).toBe(a);
            expect(storedFrame(b + h + i, e)).toBe(b);
          }
          // the position after the first hold is the first in-between of the run to the next pass
          expect(storedFrame(a + h + 1, e)).toBe(a + 1);
          if (k > 0) expect(storedFrame(b + 2 * h + 1, e)).toBe(b + 1);
          const mapped = Array.from({ length: e.N }, (_, p) => storedFrame(p, e));
          for (let p = 1; p < e.N; p += 1) {
            const d = mapped[p]! - mapped[p - 1]!;
            expect(d === 0 || d === 1).toBe(true);
          }
        },
      ),
    );
  });

  // Validates: Requirements 14.1, 14.15
  it("covers every stored frame and every position maps into [0, F)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 8 }), fc.integer({ min: 0, max: 4 }), fc.integer({ min: 0, max: 12 }), (s, k, h) => {
        const e = sceneEntry(s, k, h);
        const seen = new Set<number>();
        for (let p = 0; p < e.N; p += 1) {
          const f = storedFrame(p, e);
          expect(f).toBeGreaterThanOrEqual(0);
          expect(f).toBeLessThan(e.F);
          seen.add(f);
        }
        expect(seen.size).toBe(e.F);
      }),
    );
  });
});
