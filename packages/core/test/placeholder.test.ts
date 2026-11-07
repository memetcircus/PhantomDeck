import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { emptyTileSvg, placeholderSvg, unavailableSvg } from "../src/images/placeholder.js";

/** Minimal well-formedness check: tags balance and no raw `&` or stray `<` in text. */
function assertWellFormed(svg: string): void {
  expect(svg.startsWith("<svg ")).toBe(true);
  expect(svg.endsWith("</svg>")).toBe(true);
  expect(svg).not.toMatch(/&(?!(amp|lt|gt|quot|apos);)/);
  const stack: string[] = [];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z]+)[^<>]*?(\/?)>/g)) {
    const [, close, name, selfClose] = m;
    if (selfClose) continue;
    if (close) expect(stack.pop()).toBe(name);
    else stack.push(name!);
  }
  expect(stack).toEqual([]);
  // Every '<' starts a tag we matched.
  expect((svg.match(/</g) ?? []).length).toBe((svg.match(/<\/?[a-zA-Z]/g) ?? []).length);
}

describe("placeholder svg", () => {
  it("is a 144x144 SVG", () => {
    for (const svg of [placeholderSvg("Ask Kiro"), unavailableSvg("Ask Kiro"), emptyTileSvg()]) {
      expect(svg).toContain('width="144"');
      expect(svg).toContain('height="144"');
      assertWellFormed(svg);
    }
  });

  it("escapes & and < in the label", () => {
    const svg = placeholderSvg("A&B <x>");
    expect(svg).toContain("A&amp;B");
    expect(svg).toContain("&lt;x&gt;");
    assertWellFormed(svg);
  });

  it("stays well-formed for any label", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 24 }), (label) => {
        assertWellFormed(placeholderSvg(label));
        assertWellFormed(unavailableSvg(label));
      }),
      { numRuns: 300 },
    );
  });

  it("unavailable variant differs from the normal one", () => {
    expect(unavailableSvg("Go")).not.toBe(placeholderSvg("Go"));
  });

  it("empty tile has no text", () => {
    const svg = emptyTileSvg();
    expect(svg).not.toContain("<text");
    expect(svg).not.toContain("<tspan");
  });
});
