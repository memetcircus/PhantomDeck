import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import type { CliFs } from "../src/io/cli-fs";
import { createHiddenModelsReader, HIDDEN_MODELS_KEY, parseHiddenModels } from "../src/io/hidden-models";
import { type CatalogueItem, dropHidden } from "../src/model/catalogue";
import { pageOfModel, pageSlots } from "../src/model/paging";

const HOME = "/Users/tester";
const PATH = `${HOME}/.kiro/settings/cli.json`;
const item = (id: string): CatalogueItem => ({ model_id: id, model_name: id, rate_multiplier: 1 });

describe("parseHiddenModels", () => {
  it("reads the flat dotted key, keeps only valid ids", () => {
    const text = JSON.stringify({ [HIDDEN_MODELS_KEY]: ["glm-5", "bad id", 3, null, "ok.1"] });
    expect([...parseHiddenModels(text)].sort()).toEqual(["glm-5", "ok.1"]);
  });
  it("anything else gives an empty set", () => {
    for (const text of [
      "not json",
      "[]",
      "null",
      JSON.stringify({}),
      JSON.stringify({ [HIDDEN_MODELS_KEY]: "glm-5" }),
      JSON.stringify({ [HIDDEN_MODELS_KEY]: { a: 1 } }),
      JSON.stringify({ chat: { modelPicker: { hiddenModels: ["glm-5"] } } }),
    ]) {
      expect(parseHiddenModels(text).size).toBe(0);
    }
  });
});

describe("createHiddenModelsReader", () => {
  const fsOf = (readCapped: CliFs["readCapped"]): CliFs => ({
    readDir: async () => [],
    lstat: async () => ({ isFile: true, size: 0, mtimeMs: 0 }),
    readCapped,
  });
  it("reads ~/.kiro/settings/cli.json with the 64 KiB cap", async () => {
    const readCapped = vi.fn(async (_p: string, _m: number) => JSON.stringify({ [HIDDEN_MODELS_KEY]: ["glm-5"] }));
    const hidden = await createHiddenModelsReader({ fs: fsOf(readCapped), home: HOME, log: undefined })();
    expect([...hidden]).toEqual(["glm-5"]);
    expect(readCapped).toHaveBeenCalledWith(PATH, 64 * 1024);
  });
  it("missing, oversize or throwing file gives an empty set and logs at debug only", async () => {
    const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), command: vi.fn() };
    for (const readCapped of [
      async () => null,
      async () => {
        throw new Error("ENOENT");
      },
    ]) {
      const hidden = await createHiddenModelsReader({ fs: fsOf(readCapped), home: HOME, log })();
      expect(hidden.size).toBe(0);
    }
    expect(log.warn).not.toHaveBeenCalled();
    expect(log.info).not.toHaveBeenCalled();
    expect(log.error).not.toHaveBeenCalled();
    expect(log.debug).toHaveBeenCalled();
  });
});

describe("dropHidden", () => {
  it("drops hidden ids but keeps the current model, order unchanged", () => {
    const items = ["a", "b", "c", "d"].map(item);
    expect(dropHidden(items, new Set(["b", "c"]), "c").map((i) => i.model_id)).toEqual(["a", "c", "d"]);
    expect(dropHidden(items, new Set(["b", "c"]), null).map((i) => i.model_id)).toEqual(["a", "d"]);
  });
  // Feature: phantomdeck-cli, Properties 15 and 16 with the hidden-model filter
  it("property: filtered list excludes hidden except current; paging covers it exactly once", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 40 }),
        fc.array(fc.integer({ min: 0, max: 45 }), { maxLength: 30 }),
        fc.option(fc.integer({ min: 0, max: 45 }), { nil: null }),
        (n, hiddenIdx, curIdx) => {
          const items = Array.from({ length: n }, (_, i) => item(`m-${i}`));
          const hidden = new Set(hiddenIdx.map((i) => `m-${i}`));
          const current = curIdx === null ? null : `m-${curIdx}`;
          const out = dropHidden(items, hidden, current);
          expect(out.every((i) => !hidden.has(i.model_id) || i.model_id === current)).toBe(true);
          expect(out).toEqual(items.filter((i) => !hidden.has(i.model_id) || i.model_id === current));
          const pages = Math.max(1, Math.ceil(out.length / 12));
          const shown = Array.from({ length: pages }, (_, p) => pageSlots(out, p)).flat().filter((s) => s !== null);
          expect(shown).toEqual(out);
          if (current !== null && out.some((i) => i.model_id === current)) {
            expect(out[pageOfModel(out, current) * 12 + (out.findIndex((i) => i.model_id === current) % 12)]!.model_id).toBe(current);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
