import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { parseChunk, parseModelId, parseModelLabel } from "../src/health/parser";

const ctx = (pct: number) =>
  JSON.stringify({ payload: { key: "contextUsage", value: { usagePercentage: pct } } });
const user = (n: number) =>
  JSON.stringify({ payload: { type: "user", images: Array.from({ length: n }, (_, i) => `img${i}`) } });

describe("parseChunk examples", () => {
  it("returns null usage and zero media for empty input", () => {
    expect(parseChunk("")).toEqual({ usage: null, media: 0, credits: null });
  });

  it("keeps the last contextUsage and sums user images", () => {
    const chunk = [ctx(10), user(2), ctx(42.5), user(1)].join("\n") + "\n";
    expect(parseChunk(chunk)).toEqual({ usage: 42.5, media: 3, credits: null });
  });

  it("ignores images on non-user records and users without images", () => {
    const a = JSON.stringify({ payload: { type: "assistant", images: [1, 2] } });
    const b = JSON.stringify({ payload: { type: "user", text: "hi" } });
    expect(parseChunk([a, b].join("\n"))).toEqual({ usage: null, media: 0, credits: null });
  });

  it("skips blank, malformed and partial last lines", () => {
    const chunk = [ctx(30), "", "   ", "not json", "[1,2]", '{"payload": 5}', user(1)].join("\n") +
      '\n{"payload":{"key":"contextUsage","value":{"usagePercentage":9';
    expect(parseChunk(chunk)).toEqual({ usage: 30, media: 1, credits: null });
  });

  it("rejects non-numeric usagePercentage", () => {
    const bad = JSON.stringify({ payload: { key: "contextUsage", value: { usagePercentage: "80" } } });
    expect(parseChunk([ctx(20), bad].join("\n"))).toEqual({ usage: 20, media: 0, credits: null });
  });
});

/** Synthetic `usage_summary` record in the shape seen in spike 27.3 (unit `credit`). */
const summary = (...usages: unknown[]) =>
  JSON.stringify({
    payload: { type: "usage_summary", promptTurnSummaries: usages.map((usage) => ({ usage, unit: "credit", unitPlural: "credits" })) },
  });

describe("parseChunk credits", () => {
  it("sums usage over all usage_summary records", () => {
    const chunk = [summary(0.1, 0.25), ctx(10), summary(1)].join("\n") + "\n";
    expect(parseChunk(chunk).credits).toBeCloseTo(1.35, 10);
  });

  it("is unknown (null), not 0, when no usage_summary exists", () => {
    expect(parseChunk([ctx(10), user(1)].join("\n")).credits).toBeNull();
  });

  it("ignores non-numeric and non-finite usage values", () => {
    const odd = JSON.stringify({
      payload: {
        type: "usage_summary",
        promptTurnSummaries: [{ usage: "5", unit: "credit" }, { usage: null, unit: "credit" }, {}, 7, null, { usage: 2, unit: "credit" }],
      },
    });
    expect(parseChunk(odd + "\n" + summary(Number.NaN)).credits).toBe(2);
  });

  it("an empty summary list is a known zero", () => {
    expect(parseChunk(summary()).credits).toBe(0);
  });

  it("ignores usage_summary without a promptTurnSummaries array", () => {
    const bad = JSON.stringify({ payload: { type: "usage_summary", promptTurnSummaries: { usage: 3 } } });
    expect(parseChunk(bad).credits).toBeNull();
  });

  it("counts only items whose unit is credit (owner decision, spike 27.3)", () => {
    const mixed = JSON.stringify({
      payload: {
        type: "usage_summary",
        promptTurnSummaries: [{ usage: 0.5, unit: "credit" }, { usage: 9, unit: "token" }, { usage: 4 }, { usage: 0.25, unit: "credit" }],
      },
    });
    expect(parseChunk(mixed).credits).toBe(0.75);
  });
  it("a record with only foreign units is a known zero, not unknown", () => {
    const foreign = JSON.stringify({ payload: { type: "usage_summary", promptTurnSummaries: [{ usage: 3, unit: "token" }] } });
    expect(parseChunk(foreign).credits).toBe(0);
  });
  it("continues from the given base", () => {
    expect(parseChunk(summary(2), 1).credits).toBe(3);
    expect(parseChunk(ctx(5), 4).credits).toBe(4);
  });
});

describe("parseModelId", () => {
  it("reads a string modelId", () => {
    expect(parseModelId(JSON.stringify({ id: "x", modelId: "model-a" }))).toBe("model-a");
  });

  it("gives unknown for a missing, empty, non-string or malformed source", () => {
    expect(parseModelId(JSON.stringify({ id: "x" }))).toBeNull();
    expect(parseModelId(JSON.stringify({ modelId: "  " }))).toBeNull();
    expect(parseModelId(JSON.stringify({ modelId: 42 }))).toBeNull();
    expect(parseModelId("[]")).toBeNull();
    expect(parseModelId("{broken")).toBeNull();
  });
});

describe("parseModelLabel", () => {
  it("prefers contextSnapshotModelDisplay.display", () => {
    const text = JSON.stringify({ modelId: "claude-opus-5.5", contextSnapshotModelDisplay: { modelId: "claude-opus-5.5", display: "Claude Opus 5.5" } });
    expect(parseModelLabel(text)).toBe("Claude Opus 5.5");
  });
  it("falls back to modelId when display is missing, null or blank", () => {
    expect(parseModelLabel(JSON.stringify({ modelId: "m-1", contextSnapshotModelDisplay: null }))).toBe("m-1");
    expect(parseModelLabel(JSON.stringify({ modelId: "m-1", contextSnapshotModelDisplay: { display: " " } }))).toBe("m-1");
    expect(parseModelLabel(JSON.stringify({ modelId: "m-1", contextSnapshotModelDisplay: { display: 5 } }))).toBe("m-1");
    expect(parseModelLabel(JSON.stringify({ modelId: "m-1" }))).toBe("m-1");
  });
  it("is unknown when both are missing or the text is malformed", () => {
    expect(parseModelLabel(JSON.stringify({ contextSnapshotModelDisplay: null }))).toBeNull();
    expect(parseModelLabel("{broken")).toBeNull();
    expect(parseModelLabel("[]")).toBeNull();
  });
});
describe("HL-1", () => {
  const record = fc.oneof(
    fc.record({ kind: fc.constant("ctx" as const), pct: fc.integer({ min: 0, max: 100 }) }),
    fc.record({ kind: fc.constant("user" as const), n: fc.integer({ min: 0, max: 5 }) }),
  );
  const junk = fc.oneof(
    fc.constant(""),
    fc.constant("   "),
    fc.constant("{broken"),
    fc.constant("[]"),
    fc.constant('{"payload":null}'),
  );

  /**
   * **Validates: Requirements 11.1, 11.2**
   */
  it("last contextUsage wins, media is the image sum, and junk lines change nothing", () => {
    fc.assert(
      fc.property(
        fc.array(record, { maxLength: 20 }),
        fc.array(junk, { maxLength: 10 }),
        fc.constantFrom('{"payload":{"key":"contextUsage","value":{"usagePercentage":', '{"payl', "{"),
        (records, junkLines, partial) => {
          const lines = records.map((r) => (r.kind === "ctx" ? ctx(r.pct) : user(r.n)));
          let expectedUsage: number | null = null;
          let expectedMedia = 0;
          for (const r of records) {
            if (r.kind === "ctx") expectedUsage = r.pct;
            else expectedMedia += r.n;
          }
          const base = parseChunk(lines.join("\n"));
          expect(base).toEqual({ usage: expectedUsage, media: expectedMedia, credits: null });

          const noisy = [...junkLines, ...lines, ...junkLines].join("\n") + "\n" + partial;
          expect(parseChunk(noisy)).toEqual(base);
        },
      ),
    );
  });
});
