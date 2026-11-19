import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DAY_PALETTE, dateBadge, dayColorIndexes, dayKey } from "../src/crew/model";

const at = (y: number, m: number, d: number, h = 12): number => new Date(y, m - 1, d, h).getTime();

describe("dateBadge and dayKey", () => {
  it("formats the local short month and day", () => {
    expect(dateBadge(at(2026, 11, 7))).toBe("Nov 7");
    expect(dateBadge(at(2026, 1, 31, 23))).toBe("Jan 31");
  });
  it("is empty for a missing or invalid time", () => {
    expect(dateBadge(undefined)).toBe("");
    expect(dateBadge(Number.NaN)).toBe("");
    expect(dayKey(undefined)).toBeNull();
  });
});

describe("dayColorIndexes", () => {
  it("gives the same colour to one day and the newest day index 0", () => {
    expect(dayColorIndexes([at(2026, 11, 6, 9), at(2026, 11, 7, 8), at(2026, 11, 7, 22), undefined])).toEqual([1, 0, 0, null]);
  });

  it("property: same day same colour, consecutive distinct days differ", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 40 }), { maxLength: 14 }), fc.array(fc.integer({ min: 0, max: 23 }), { minLength: 14, maxLength: 14 }), (days, hours) => {
        const times = days.map((d, i) => at(2026, 10, 1 + d, hours[i]));
        const idx = dayColorIndexes(times);
        const distinct = [...new Set(days)].sort((a, b) => b - a);
        days.forEach((d, i) => {
          expect(idx[i]).toBe(distinct.indexOf(d) % DAY_PALETTE.length);
          days.forEach((e, j) => {
            if (d === e) expect(idx[i]).toBe(idx[j]);
            else if (Math.abs(distinct.indexOf(d) - distinct.indexOf(e)) === 1) expect(idx[i]).not.toBe(idx[j]);
          });
        });
      }),
      { numRuns: 200 },
    );
  });
});
