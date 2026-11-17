import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type CatalogueItem, formatCatalogue, formatRate, modelShortName, parseCatalogue } from "../src/model/catalogue";
import { buildKeystrokes, toModelId } from "../src/model/commands";

const ID_CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._:-".split("");
const validId = fc.array(fc.constantFrom(...ID_CHARS), { minLength: 1, maxLength: 64 }).map((c) => c.join(""));
const rate = fc.option(
  fc.double({ noNaN: true, noDefaultInfinity: true, min: -1e6, max: 1e6 }).map((r) => (Object.is(r, -0) ? 0 : r)),
  { nil: null },
);
const validItem: fc.Arbitrary<CatalogueItem> = fc.record({
  model_id: validId,
  model_name: fc.option(fc.string(), { nil: null }),
  rate_multiplier: rate,
});
/** Items `parseCatalogue` must skip: no string model_id, or one that breaks the pattern. */
const invalidItem: fc.Arbitrary<unknown> = fc.oneof(
  fc.constant(null),
  fc.integer(),
  fc.string(),
  fc.record({ model_name: fc.string() }),
  fc.record({ model_id: fc.integer(), model_name: fc.string() }),
  fc.record({ model_id: fc.constantFrom("", "has space", "quo'te", "semi;colon", "a".repeat(65), "new\nline") }),
);

describe("parseCatalogue examples (R20.2, R20.3, R20.4)", () => {
  it("keeps model_id, model_name and rate_multiplier of the real --list-models shape", () => {
    const stdout = JSON.stringify({
      models: [
        { model_name: "auto", description: "d", model_id: "auto", context_window_tokens: 1, rate_multiplier: 1.0, rate_unit: "Credit" },
        { model_name: "claude-sonnet-5.5", model_id: "claude-sonnet-5.5", rate_multiplier: 1.3 },
      ],
      default_model: "auto",
    });
    expect(parseCatalogue(stdout)).toEqual([
      { model_id: "auto", model_name: "auto", rate_multiplier: 1 },
      { model_id: "claude-sonnet-5.5", model_name: "claude-sonnet-5.5", rate_multiplier: 1.3 },
    ]);
  });
  it("bad JSON, a non-object and a missing models array give null", () => {
    for (const s of ["", "{", "[]", "null", '{"models":{}}', '{"other":[]}']) expect(parseCatalogue(s)).toBeNull();
    expect(parseCatalogue('{"models":[]}')).toEqual([]);
  });
  it("a wrong-typed name or rate reads as null", () => {
    expect(parseCatalogue('{"models":[{"model_id":"a","model_name":3,"rate_multiplier":"1.3"}]}')).toEqual([
      { model_id: "a", model_name: null, rate_multiplier: null },
    ]);
  });
  it("short name and rate text", () => {
    expect(modelShortName({ model_id: "x", model_name: "  claude  haiku ", rate_multiplier: null })).toBe("claude haiku");
    expect(modelShortName({ model_id: "x", model_name: null, rate_multiplier: null })).toBe("x");
    expect(modelShortName({ model_id: "x", model_name: "  ", rate_multiplier: null })).toBe("x");
    expect([formatRate(1.3), formatRate(1), formatRate(0.06), formatRate(2.0), formatRate(null)]).toEqual(["1.3x", "1x", "0.06x", "2x", ""]);
  });
});

describe("toModelId examples (R17.4)", () => {
  const cat: CatalogueItem[] = [{ model_id: "auto", model_name: null, rate_multiplier: null }];
  it("refuses an id that breaks the pattern or is not in the catalogue", () => {
    expect(toModelId("auto", cat)).toBe("auto");
    expect(toModelId("claude-sonnet-5.5", cat)).toBeNull();
    expect(toModelId("auto ", cat)).toBeNull();
    expect(toModelId("", [{ model_id: "", model_name: null, rate_multiplier: null }])).toBeNull();
    expect(toModelId(42, cat)).toBeNull();
  });
});

describe("Model_Id acceptance", () => {
  // Feature: phantomdeck-cli, Property 12: Model_Id acceptance
  // **Validates: Requirements 17.4**
  it("accepts exactly pattern-valid catalogue ids and builds `/model <id>`", () => {
    const anyString = fc.oneof(validId, fc.string(), fc.string({ unit: "binary" }));
    fc.assert(
      fc.property(
        anyString,
        fc.array(fc.record({ model_id: anyString, model_name: fc.constant(null), rate_multiplier: fc.constant(null) }), { maxLength: 6 }),
        fc.boolean(),
        (s, items, include) => {
          const catalogue = include ? [...items, { model_id: s, model_name: null, rate_multiplier: null }] : items;
          const expected = /^[A-Za-z0-9._:-]{1,64}$/.test(s) && catalogue.some((i) => i.model_id === s);
          const id = toModelId(s, catalogue);
          expect(id !== null).toBe(expected);
          if (id !== null) expect(buildKeystrokes({ name: "model", id })).toEqual({ text: `/model ${s}`, enter: true });
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe("Model catalogue round trip", () => {
  // Feature: phantomdeck-cli, Property 16: Model catalogue round trip
  // **Validates: Requirements 20.2, 20.3, 20.7**
  it("parse(format(c)) equals c, and invalid items mixed in are skipped in order", () => {
    fc.assert(
      fc.property(
        fc.array(validItem, { maxLength: 30 }),
        fc.array(fc.tuple(fc.nat(), invalidItem), { maxLength: 10 }),
        (items, junk) => {
          expect(parseCatalogue(formatCatalogue(items))).toEqual(items);
          const mixed: unknown[] = items.map((i) => ({ ...i, description: "x", rate_unit: "Credit" }));
          for (const [at, bad] of junk) mixed.splice(at % (mixed.length + 1), 0, bad);
          expect(parseCatalogue(JSON.stringify({ models: mixed, default_model: "auto" }))).toEqual(items);
        },
      ),
      { numRuns: 200 },
    );
  });
});
