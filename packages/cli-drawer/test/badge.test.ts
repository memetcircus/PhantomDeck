import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DAY_MS, HOUR_MS, MINUTE_MS, timeBadge, WEEK_MS } from "../src/model/badge";

describe("timeBadge (R11)", () => {
  it("shows now below one minute, for negative ages and for NaN", () => {
    expect(timeBadge(0)).toBe("now");
    expect(timeBadge(59_999)).toBe("now");
    expect(timeBadge(-5)).toBe("now");
    expect(timeBadge(-WEEK_MS)).toBe("now");
    expect(timeBadge(Number.NaN)).toBe("now");
  });

  it("switches units at 60 minutes, 24 hours and 7 days, flooring the count", () => {
    expect(timeBadge(MINUTE_MS)).toBe("1m");
    expect(timeBadge(HOUR_MS - 1)).toBe("59m");
    expect(timeBadge(HOUR_MS)).toBe("1h");
    expect(timeBadge(DAY_MS - 1)).toBe("23h");
    expect(timeBadge(DAY_MS)).toBe("1d");
    expect(timeBadge(WEEK_MS - 1)).toBe("6d");
    expect(timeBadge(WEEK_MS)).toBe("1w");
    expect(timeBadge(5 * WEEK_MS + DAY_MS)).toBe("5w");
  });

  it("gives the owner examples 2h and 1w", () => {
    expect(timeBadge(2 * HOUR_MS + 30 * MINUTE_MS)).toBe("2h");
    expect(timeBadge(10 * DAY_MS)).toBe("1w");
  });
});

/** Duration a badge denotes, as its unit rank and count, compared lexicographically. */
const RANK: Record<string, number> = { m: 1, h: 2, d: 3, w: 4 };
function denoted(badge: string): [number, number] {
  if (badge === "now") return [0, 0];
  const m = /^(\d+)([mhdw])$/.exec(badge);
  if (m === null) throw new Error(`bad badge ${badge}`);
  return [RANK[m[2]!]!, Number(m[1])];
}
const UNIT_MS: Record<string, number> = { m: MINUTE_MS, h: HOUR_MS, d: DAY_MS, w: WEEK_MS };

// Ages around every boundary plus the whole range up to a few years, negative included.
const age = fc.oneof(
  fc.integer({ min: -2 * WEEK_MS, max: 200 * WEEK_MS }),
  fc
    .tuple(fc.constantFrom(MINUTE_MS, HOUR_MS, DAY_MS, WEEK_MS), fc.integer({ min: -2, max: 2 }))
    .map(([b, d]) => b + d),
);

describe("Time badge (property)", () => {
  // Feature: phantomdeck-cli, Property 8: Time badge
  // **Validates: Requirements 11.1, 11.2, 11.3, 11.4**
  it("is now below one minute, else the floored largest unit, and never shorter for a larger age", () => {
    fc.assert(
      fc.property(age, age, (x, y) => {
        for (const a of [x, y]) {
          const badge = timeBadge(a);
          if (a < MINUTE_MS) {
            expect(badge).toBe("now");
            continue;
          }
          const unit = a < HOUR_MS ? "m" : a < DAY_MS ? "h" : a < WEEK_MS ? "d" : "w";
          expect(badge).toBe(`${Math.floor(a / UNIT_MS[unit]!)}${unit}`);
        }
        const [a, b] = x <= y ? [x, y] : [y, x];
        const [ra, ca] = denoted(timeBadge(a));
        const [rb, cb] = denoted(timeBadge(b));
        expect(ra < rb || (ra === rb && ca <= cb)).toBe(true);
      }),
      { numRuns: 500 },
    );
  });
});
