import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CatalogueItem } from "../src/model/catalogue";
import { canStep, MODEL_PAGE_SIZE, modelPages, pageOfModel, pageSlots, stepPage } from "../src/model/paging";

const item = (i: number): CatalogueItem => ({ model_id: `m-${i}`, model_name: `Model ${i}`, rate_multiplier: 1 });
const catalogue = (n: number): CatalogueItem[] => Array.from({ length: n }, (_, i) => item(i));

describe("model paging examples (R19.2, R19.7, R19.11)", () => {
  it("an empty catalogue has one page of empty slots", () => {
    expect(modelPages(0)).toBe(1);
    expect(pageSlots([], 0)).toEqual(Array(12).fill(null));
    expect(canStep(0, 0, -1)).toBe(false);
    expect(canStep(0, 0, 1)).toBe(false);
  });
  it("12 items fill one page; 13 items need two", () => {
    expect(modelPages(12)).toBe(1);
    expect(pageSlots(catalogue(12), 0).every((s) => s !== null)).toBe(true);
    expect(modelPages(13)).toBe(2);
    const second = pageSlots(catalogue(13), 1);
    expect(second[0]).toEqual(item(12));
    expect(second.slice(1)).toEqual(Array(11).fill(null));
    expect(canStep(0, 13, 1)).toBe(true);
    expect(canStep(1, 13, 1)).toBe(false);
  });
  it("a current id not in the list opens page 0; 23 models (the owner's account) give 2 pages", () => {
    expect(pageOfModel(catalogue(23), "nope")).toBe(0);
    expect(pageOfModel(catalogue(23), null)).toBe(0);
    expect(pageOfModel(catalogue(23), "m-20")).toBe(1);
    expect(modelPages(23)).toBe(2);
  });
});

describe("Model drawer paging", () => {
  // Feature: phantomdeck-cli, Property 15: Model drawer paging
  // **Validates: Requirements 19.2, 19.3, 19.4, 19.6, 19.7, 19.11**
  it("pages, membership, opening page, highlight and Up/Down bounds", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 60 }),
        fc.option(fc.integer({ min: -5, max: 70 }), { nil: null }),
        fc.array(fc.constantFrom<-1 | 1>(-1, 1), { maxLength: 20 }),
        (n, currentIndex, steps) => {
          const items = catalogue(n);
          const currentId = currentIndex === null ? null : `m-${currentIndex}`;
          const pages = modelPages(n);
          expect(pages).toBe(Math.max(1, Math.ceil(n / MODEL_PAGE_SIZE)));
          // Every model on exactly one page, in catalogue order, 12 per page.
          const shown = Array.from({ length: pages }, (_, p) => pageSlots(items, p)).flat();
          expect(shown.filter((s) => s !== null)).toEqual(items);
          for (let p = 0; p < pages; p++) expect(pageSlots(items, p)).toHaveLength(MODEL_PAGE_SIZE);
          // Opening page holds the current model, or page 0 when absent; exactly that card is highlighted.
          const open = pageOfModel(items, currentId);
          const present = currentIndex !== null && currentIndex >= 0 && currentIndex < n;
          expect(open).toBe(present ? Math.floor(currentIndex! / MODEL_PAGE_SIZE) : 0);
          const highlighted = pageSlots(items, open).filter((s) => s !== null && s.model_id === currentId);
          expect(highlighted).toHaveLength(present ? 1 : 0);
          // Up and Down stay in range; Up is inert on the first page, Down on the last.
          let page = open;
          for (const dir of steps) {
            const next = stepPage(page, n, dir);
            expect(next).toBeGreaterThanOrEqual(0);
            expect(next).toBeLessThan(pages);
            if (dir === -1 && page === 0) expect(next).toBe(0);
            if (dir === 1 && page === pages - 1) expect(next).toBe(pages - 1);
            if (canStep(page, n, dir)) expect(next).toBe(page + dir);
            else expect(next).toBe(page);
            page = next;
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
