import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { MAX_TEXT_WIDTH_PX, wrapLabel } from "../src/images/text-wrap.js";

describe("wrapLabel", () => {
  it("TX-1: at most two lines and width within 124 px", () => {
    // Validates: Requirements 3.3
    const printable = fc
      .array(fc.char(), { minLength: 1, maxLength: 24 })
      .map((a) => a.join(""));
    fc.assert(
      fc.property(printable, (label) => {
        const r = wrapLabel(label);
        expect(r.lines.length).toBeGreaterThanOrEqual(1);
        expect(r.lines.length).toBeLessThanOrEqual(2);
        expect(r.width).toBeLessThanOrEqual(MAX_TEXT_WIDTH_PX);
      }),
      { numRuns: 500 },
    );
  });

  it("wraps \"Don't Code Yet\" on two lines", () => {
    const r = wrapLabel("Don't Code Yet");
    expect(r.lines).toEqual(["Don't", "Code Yet"]);
    expect(r.fontSize).toBe(24);
    expect(r.truncated).toBe(false);
  });

  it("wraps \"Understand Workspace\" and shrinks the font", () => {
    const r = wrapLabel("Understand Workspace");
    expect(r.lines).toEqual(["Understand", "Workspace"]);
    expect(r.fontSize).toBe(20);
  });

  it("wraps \"Resolve Conflicts\" on two lines", () => {
    const r = wrapLabel("Resolve Conflicts");
    expect(r.lines).toEqual(["Resolve", "Conflicts"]);
    expect(r.fontSize).toBe(20);
  });

  it("keeps a short label on one line at the largest size", () => {
    const r = wrapLabel("Go!");
    expect(r.lines).toEqual(["Go!"]);
    expect(r.fontSize).toBe(28);
  });

  it("truncates with an ellipsis as a last resort", () => {
    const r = wrapLabel("Supercalifragilisticexpi");
    expect(r.truncated).toBe(true);
    expect(r.fontSize).toBe(14);
    expect(r.lines[0]?.endsWith("\u2026")).toBe(true);
  });
});
