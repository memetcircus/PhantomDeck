/**
 * Model_Catalogue parsing and formatting (R20.2, R20.3, R20.7; design "Model
 * drawer and catalogue"). Pure, no I/O.
 *
 * The input is the stdout of `kiro-cli chat --list-models -f json`: an object
 * with an array `models`. Each item keeps only `model_id`, `model_name` and
 * `rate_multiplier`. An item without a string `model_id` that matches the
 * Model_Id pattern is skipped (R20.3); a `model_name` that is not a string and
 * a `rate_multiplier` that is not a finite number read as null.
 */
import { isModelId } from "./ids";

export interface CatalogueItem {
  readonly model_id: string;
  readonly model_name: string | null;
  readonly rate_multiplier: number | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** The valid items of `models`, in output order; null when the text is not an object with a `models` array. */
export function parseCatalogue(stdout: string): CatalogueItem[] | null {
  let doc: unknown;
  try {
    doc = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!isObject(doc) || !Array.isArray(doc.models)) return null;
  const items: CatalogueItem[] = [];
  for (const raw of doc.models as unknown[]) {
    if (!isObject(raw) || !isModelId(raw.model_id)) continue;
    const name = raw.model_name;
    const rate = raw.rate_multiplier;
    items.push({
      model_id: raw.model_id,
      model_name: typeof name === "string" ? name : null,
      rate_multiplier: typeof rate === "number" && Number.isFinite(rate) ? rate : null,
    });
  }
  return items;
}

/** The `--list-models` JSON shape of a catalogue (round trip with `parseCatalogue`, R20.7). */
export function formatCatalogue(items: readonly CatalogueItem[]): string {
  return JSON.stringify({
    models: items.map((i) => ({ model_name: i.model_name, model_id: i.model_id, rate_multiplier: i.rate_multiplier })),
  });
}

/** Card name of a model: the trimmed `model_name`, else the `model_id` (design "Card rendering"). */
export function modelShortName(item: CatalogueItem): string {
  const name = typeof item.model_name === "string" ? item.model_name.replace(/\s+/g, " ").trim() : "";
  return name === "" ? item.model_id : name;
}

/** Rate line of a model card: `1.3x`, `0.06x`, `2x`; unknown gives the empty string (R19.5). */
export function formatRate(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return "";
  return `${Number(rate.toFixed(2))}x`;
}

/** `items` without the hidden ids, order kept. The current model stays even when hidden. */
export function dropHidden(
  items: readonly CatalogueItem[],
  hidden: ReadonlySet<string>,
  current: string | null,
): CatalogueItem[] {
  return items.filter((i) => !hidden.has(i.model_id) || i.model_id === current);
}
