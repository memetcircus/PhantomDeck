import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decide, type BasketDecision } from "../src/flows/basket";

const actionKinds = new Set<BasketDecision["action"]>([
  "add",
  "empty",
  "not-foreground",
  "flush",
]);

describe("basket decision", () => {
  // **Validates: Requirements 17.2, 17.3, 17.4, 17.5**
  it("adds a trimmed non-empty selection", () => {
    expect(decide("  selected text  ", ["existing"], false)).toEqual({
      action: "add",
      item: "selected text",
    });
  });

  it("reports empty when there is no selection or queued item", () => {
    expect(decide(" \t\n", [], true)).toEqual({ action: "empty" });
  });

  it("keeps the basket when Kiro is not frontmost", () => {
    expect(decide("", ["first", "second"], false)).toEqual({
      action: "not-foreground",
    });
  });

  it("flushes queued items in order with a blank line between them", () => {
    expect(decide("", ["first", "second", "third"], true)).toEqual({
      action: "flush",
      text: "first\n\nsecond\n\nthird",
      count: 3,
    });
  });

  // **Validates: Requirements 17.2, 17.3, 17.4, 17.5**
  it("is total and exclusive for every input", () => {
    fc.assert(
      fc.property(fc.string(), fc.array(fc.string()), fc.boolean(), (copied, items, kiroFront) => {
        const result = decide(copied, items, kiroFront);
        expect(actionKinds.has(result.action)).toBe(true);

        if (copied.trim() !== "") {
          expect(result).toEqual({ action: "add", item: copied.trim() });
        } else if (items.length === 0) {
          expect(result).toEqual({ action: "empty" });
        } else if (!kiroFront) {
          expect(result).toEqual({ action: "not-foreground" });
        } else {
          expect(result).toEqual({
            action: "flush",
            text: items.join("\n\n"),
            count: items.length,
          });
        }

        if (result.action === "flush") {
          expect(items.length).toBeGreaterThan(0);
          expect(kiroFront).toBe(true);
        }
      }),
    );
  });
});
