/**
 * Model_Drawer paging (R19.2 to R19.4, R19.6, R19.7, R19.11; design "Model
 * drawer and catalogue"). Pure, no I/O.
 */
import type { CatalogueItem } from "./catalogue";

/** Model cards per page (R19.2). */
export const MODEL_PAGE_SIZE = 12;

/** Number of pages for `n` models: max(1, ceil(n / 12)) (R19.11). */
export function modelPages(n: number): number {
  const count = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return Math.max(1, Math.ceil(count / MODEL_PAGE_SIZE));
}

/** Clamp a page index into `0 .. modelPages(n) - 1`. */
export function clampPage(page: number, n: number): number {
  const last = modelPages(n) - 1;
  if (!Number.isFinite(page) || page < 0) return 0;
  return Math.min(Math.floor(page), last);
}

/** The page that holds `currentId`, or 0 when it is absent (R19.6, R19.7). */
export function pageOfModel(items: readonly CatalogueItem[], currentId: string | null): number {
  if (currentId === null) return 0;
  const i = items.findIndex((item) => item.model_id === currentId);
  return i < 0 ? 0 : Math.floor(i / MODEL_PAGE_SIZE);
}

/** The 12 card slots of `page`, in catalogue order, padded with null. */
export function pageSlots<T>(items: readonly T[], page: number): (T | null)[] {
  const start = clampPage(page, items.length) * MODEL_PAGE_SIZE;
  return Array.from({ length: MODEL_PAGE_SIZE }, (_, i) => items[start + i] ?? null);
}

/** Up (-1) or Down (+1): the next page, or the same page when there is none (R19.3, R19.4). */
export function stepPage(page: number, n: number, dir: -1 | 1): number {
  return clampPage(clampPage(page, n) + dir, n);
}

/** Whether Up (-1) or Down (+1) has a page to move to; false renders the key dimmed (R19.4). */
export function canStep(page: number, n: number, dir: -1 | 1): boolean {
  return stepPage(page, n, dir) !== clampPage(page, n);
}
