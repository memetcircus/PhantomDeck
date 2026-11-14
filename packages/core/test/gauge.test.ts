import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { DEFAULT_THRESHOLDS } from "../src/config/defaults.js";
import {
  BAR_WIDTH,
  GAUGE_COLORS,
  contextGaugeSteps,
  gaugeColor,
  gaugeSvg,
  mediaGaugeSteps,
} from "../src/images/gauge.js";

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
  expect((svg.match(/</g) ?? []).length).toBe((svg.match(/<\/?[a-zA-Z]/g) ?? []).length);
}

/** Width and fill of the filled bar, or undefined when the gauge has no bar. */
function fill(svg: string): { width: number; color: string } | undefined {
  const m = svg.match(/<rect class="gauge-fill"[^>]* width="([\d.]+)"[^>]* fill="(#[0-9a-f]{6})"/);
  return m ? { width: Number(m[1]), color: m[2]! } : undefined;
}

const ctx = contextGaugeSteps(DEFAULT_THRESHOLDS);
const media = mediaGaugeSteps(DEFAULT_THRESHOLDS);

describe("gauge svg", () => {
  it("is a well-formed 144x144 SVG", () => {
    const svg = gaugeSvg("Context", "42%", 0.42);
    expect(svg).toContain('width="144"');
    expect(svg).toContain('height="144"');
    assertWellFormed(svg);
  });

  it("draws -- for an unknown value", () => {
    for (const v of [null, undefined, "", "   "]) {
      const svg = gaugeSvg("Model", v);
      expect(svg).toContain(">--<");
      assertWellFormed(svg);
    }
  });

  it("escapes title and value", () => {
    const svg = gaugeSvg("A&B", "<x>", 0.5);
    expect(svg).toContain("A&amp;B");
    expect(svg).toContain("&lt;x&gt;");
    assertWellFormed(svg);
  });

  it("draws no bar for undefined or NaN fraction", () => {
    expect(fill(gaugeSvg("Model", "claude"))).toBeUndefined();
    expect(fill(gaugeSvg("Context", "--", Number.NaN))).toBeUndefined();
  });

  it("bar width follows the fraction and is clamped", () => {
    expect(fill(gaugeSvg("C", "0%", 0))!.width).toBe(0);
    expect(fill(gaugeSvg("C", "50%", 0.5))!.width).toBe(BAR_WIDTH / 2);
    expect(fill(gaugeSvg("C", "100%", 1))!.width).toBe(BAR_WIDTH);
    expect(fill(gaugeSvg("C", "x", -3))!.width).toBe(0);
    expect(fill(gaugeSvg("C", "x", 7))!.width).toBe(BAR_WIDTH);
  });

  it("color steps sit exactly at the mood thresholds", () => {
    const below = (t: number): number => t / 100 - 1e-9;
    expect(gaugeColor(below(DEFAULT_THRESHOLDS.ctxWorried), ctx)).toBe(GAUGE_COLORS.lavender);
    expect(gaugeColor(DEFAULT_THRESHOLDS.ctxWorried / 100, ctx)).toBe(GAUGE_COLORS.orange);
    expect(gaugeColor(below(DEFAULT_THRESHOLDS.ctxOnfire), ctx)).toBe(GAUGE_COLORS.orange);
    expect(gaugeColor(DEFAULT_THRESHOLDS.ctxOnfire / 100, ctx)).toBe(GAUGE_COLORS.red);
    expect(gaugeColor(below(DEFAULT_THRESHOLDS.mediaWorried), media)).toBe(GAUGE_COLORS.lavender);
    expect(gaugeColor(DEFAULT_THRESHOLDS.mediaWorried / 100, media)).toBe(GAUGE_COLORS.orange);
    expect(gaugeColor(DEFAULT_THRESHOLDS.mediaOnfire / 100, media)).toBe(GAUGE_COLORS.red);
    // The SVG bar uses the same color.
    expect(fill(gaugeSvg("C", "75%", DEFAULT_THRESHOLDS.ctxOnfire / 100))!.color).toBe(GAUGE_COLORS.red);
  });

  it("long values stay within two lines", () => {
    const svg = gaugeSvg("Model", "claude-sonnet-4.5 extended thinking");
    expect((svg.match(/<tspan/g) ?? []).length).toBeLessThanOrEqual(2);
    assertWellFormed(svg);
  });

  it("property: well-formed for any title, value and fraction", () => {
    fc.assert(
      fc.property(
        fc.string({ maxLength: 40 }),
        fc.option(fc.string({ maxLength: 40 }), { nil: undefined }),
        fc.option(fc.double(), { nil: undefined }),
        (title, value, fraction) => assertWellFormed(gaugeSvg(title, value, fraction)),
      ),
      { numRuns: 300 },
    );
  });

  it("property: bar width is monotonic in the fraction and stays in [0, BAR_WIDTH]", () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true }), fc.double({ noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const wLo = fill(gaugeSvg("C", "v", lo))!.width;
        const wHi = fill(gaugeSvg("C", "v", hi))!.width;
        expect(wLo).toBeLessThanOrEqual(wHi);
        expect(wLo).toBeGreaterThanOrEqual(0);
        expect(wHi).toBeLessThanOrEqual(BAR_WIDTH);
      }),
      { numRuns: 300 },
    );
  });

  it("property: color step equals the mood severity on the same axis", () => {
    const rank: Record<string, number> = { [GAUGE_COLORS.lavender]: 0, [GAUGE_COLORS.orange]: 1, [GAUGE_COLORS.red]: 2 };
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), (pct) => {
        const f = pct / 100;
        const expectedCtx = pct >= DEFAULT_THRESHOLDS.ctxOnfire ? 2 : pct >= DEFAULT_THRESHOLDS.ctxWorried ? 1 : 0;
        const expectedMedia = pct >= DEFAULT_THRESHOLDS.mediaOnfire ? 2 : pct >= DEFAULT_THRESHOLDS.mediaWorried ? 1 : 0;
        expect(rank[gaugeColor(f, ctx)]).toBe(expectedCtx);
        expect(rank[gaugeColor(f, media)]).toBe(expectedMedia);
      }),
      { numRuns: 101 },
    );
  });
});

describe("gauge text and z-order", () => {
  it("value and title text are pure white with no outline; the frame image is last", () => {
    const svg = gaugeSvg("Context", "13%", 0.13, undefined, { frameUri: "data:image/png;base64,AAAA" });
    for (const t of svg.match(/<text [^>]*>/g) ?? []) {
      expect(t).toContain('fill="#ffffff"');
      expect(t).toContain('font-weight="bold"');
      expect(t).not.toMatch(/stroke|paint-order|filter/);
    }
    expect(svg.indexOf("<image")).toBeGreaterThan(svg.lastIndexOf("<text"));
    expect(svg.indexOf("<image")).toBeGreaterThan(svg.indexOf("gauge-fill"));
  });
});
