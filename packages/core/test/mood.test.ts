import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { mood, moodFromHealth } from "../src/health/mood";
import type { Mood } from "../src/store";

const rank = (m: Mood) => ["normal", "worried", "onfire"].indexOf(m);
const pct = fc.double({ min: 0, max: 100, noNaN: true });
const count = fc.integer({ min: 0, max: 200 });

describe("mood boundaries", () => {
  it("context boundaries 59/60/74/75", () => {
    expect(mood(59, 0)).toBe("normal");
    expect(mood(60, 0)).toBe("worried");
    expect(mood(74, 0)).toBe("worried");
    expect(mood(75, 0)).toBe("onfire");
  });
  it("media boundaries 49/50/69/70", () => {
    expect(mood(0, 49)).toBe("normal");
    expect(mood(0, 50)).toBe("worried");
    expect(mood(0, 69)).toBe("worried");
    expect(mood(0, 70)).toBe("onfire");
  });
  it("the more severe axis wins", () => {
    expect(mood(80, 0)).toBe("onfire");
    expect(mood(10, 75)).toBe("onfire");
    expect(mood(65, 75)).toBe("onfire");
    expect(mood(80, 55)).toBe("onfire");
    expect(mood(65, 10)).toBe("worried");
  });
  it("unknown health gives normal", () => {
    expect(mood(null, 0)).toBe("normal");
    expect(moodFromHealth(null)).toBe("normal");
    expect(moodFromHealth(undefined)).toBe("normal");
    expect(moodFromHealth("x")).toBe("normal");
    expect(moodFromHealth({ usage: null, media: 0 })).toBe("normal");
    expect(moodFromHealth({ usage: 80, media: 0 })).toBe("onfire");
    expect(moodFromHealth({ usage: null, media: 55 })).toBe("worried");
  });
  it("uses custom thresholds", () => {
    const t = { ctxWorried: 10, ctxOnfire: 20, mediaWorried: 1, mediaOnfire: 2 };
    expect(mood(15, 0, t)).toBe("worried");
    expect(mood(0, 2, t)).toBe("onfire");
  });
});

describe("mood properties", () => {
  it("MD-1 monotonic: raising either input never lowers the mood", () => {
    // **Validates: Requirements 12.5**
    fc.assert(
      fc.property(pct, pct, count, count, (c1, c2, m1, m2) => {
        const [cLo, cHi] = c1 <= c2 ? [c1, c2] : [c2, c1];
        const [mLo, mHi] = m1 <= m2 ? [m1, m2] : [m2, m1];
        expect(rank(mood(cHi, mLo))).toBeGreaterThanOrEqual(rank(mood(cLo, mLo)));
        expect(rank(mood(cLo, mHi))).toBeGreaterThanOrEqual(rank(mood(cLo, mLo)));
        expect(rank(mood(cHi, mHi))).toBeGreaterThanOrEqual(rank(mood(cLo, mLo)));
      }),
    );
  });
  it("MD-2 mood equals the worse of the two axes", () => {
    // **Validates: Requirements 12.2, 12.3, 12.4**
    fc.assert(
      fc.property(pct, count, (c, m) => {
        const worse = Math.max(rank(mood(c, 0)), rank(mood(null, m)));
        expect(rank(mood(c, m))).toBe(worse);
      }),
    );
  });
});
