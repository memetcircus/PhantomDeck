import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { holdFrames, PX_PER_FRAME, SCENE_FRAME_INTERVAL_MS, SCENE_INBETWEEN_FRAMES_FALLBACK, SCENE_PAUSE_MS } from "../src/scene/constants";
import { buildLoopLayout, isValidEntry, storedFrame } from "../src/scene/loop-layout";

describe("loop layout", () => {
  it("shipped constants and a hand-computed layout", () => {
    expect(SCENE_FRAME_INTERVAL_MS).toBe(66);
    expect(SCENE_PAUSE_MS).toBe(800);
    expect(PX_PER_FRAME).toBe(44);
    expect(SCENE_INBETWEEN_FRAMES_FALLBACK).toBe(2);
    expect(holdFrames(SCENE_PAUSE_MS, SCENE_FRAME_INTERVAL_MS)).toBe(12);
    expect(holdFrames(800, 66)).toBe(12);
    // S = 1: base sequence clean, mirror(F0), clean, F0. Pairs: entry 1, fade 2, entry 3, fade 2. Clean frames at stored 0 and 5.
    expect(buildLoopLayout([1, 2, 3, 2], 10)).toEqual({
      F: 12,
      H: 10,
      N: 32,
      holdAfter: [0, 5],
      pairStart: [0, 2, 5, 9],
    });
  });
  // Validates: Requirements 13.9, 13.19
  it("LP-11: the first clean frame is stored frame 0 and loop position 0 maps to it", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 9 }), { minLength: 2, maxLength: 9 }), (ks) => {
        const e = buildLoopLayout([...ks, ...ks], 10);
        expect(e.holdAfter[0]).toBe(0);
        expect(storedFrame(0, e)).toBe(0);
        expect(e.holdAfter[1]).toBe(e.pairStart[ks.length]!); // first frame of pair S + 1 (M / 2 = S + 1)
      }),
    );
  });
  it("rejects odd or invalid pair counts", () => {
    expect(() => buildLoopLayout([2, 2, 2], 1)).toThrow();
    expect(() => buildLoopLayout([2, -1], 1)).toThrow();
    expect(() => buildLoopLayout([2, 2], 1)).toThrow(); // a loop with clean frames has at least 4 pairs
    expect(() => buildLoopLayout([2, 2, 2, -1], 1)).toThrow();
  });
  // Validates: Requirements 13.18, 13.19
  it("LP-8: holds repeat the clean frames and everything else is monotonic", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 9 }), { minLength: 2, maxLength: 9 }),
        fc.integer({ min: 0, max: 12 }),
        (ks, h) => {
          const e = buildLoopLayout([...ks, ...ks], h);
          const [a, b] = e.holdAfter;
          expect(e.N).toBe(e.F + 2 * h);
          expect(isValidEntry(e)).toBe(true);
          for (let i = 1; i <= h; i += 1) {
            expect(storedFrame(a + i, e)).toBe(a);
            expect(storedFrame(b + h + i, e)).toBe(b);
          }
          // the position after the first hold is the first in-between of the run to the next pass
          expect(storedFrame(a + h + 1, e)).toBe(a + 1);
          expect(storedFrame(b + 2 * h + 1, e)).toBe(b + 1);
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
  it("isValidEntry refuses inconsistent holdAfter entries", () => {
    const ok = { F: 12, H: 10, N: 32, holdAfter: [0, 5] as [number, number] };
    expect(isValidEntry(ok)).toBe(true);
    expect(isValidEntry({ ...ok, holdAfter: [2, 9] })).toBe(false); // the scene opens on the clean frame: a = 0
    expect(isValidEntry({ ...ok, holdAfter: [9, 2] })).toBe(false);
    expect(isValidEntry({ ...ok, holdAfter: [0, 0] })).toBe(false); // 0 < b
    expect(isValidEntry({ ...ok, holdAfter: [-1, 9] })).toBe(false);
    expect(isValidEntry({ ...ok, holdAfter: [0, 12] })).toBe(false); // b < F
    expect(isValidEntry({ ...ok, holdAfter: [0, 9.5] })).toBe(false);
    expect(isValidEntry({ ...ok, N: 31 })).toBe(false);
  });

  // Validates: Requirements 14.1, 14.15
  it("covers every stored frame and every position maps into [0, F)", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 9 }), { minLength: 2, maxLength: 9 }), fc.integer({ min: 0, max: 12 }), (ks, h) => {
        const e = buildLoopLayout([...ks, ...ks], h);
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
