import { existsSync } from "node:fs";
import { join } from "node:path";
import { DRAWER_IDS, PAGE_SIZE, SUB_PAGE_ID_PATTERN } from "./types";
import type { DrawerId, KeyDef, Layout, Page } from "./types";

export interface LayoutProblem {
  /** Offending key id, or the page name (`home`, `drawer:<id>`) or `layout` for page-level problems. */
  id: string;
  rule:
    | "page-size"
    | "duplicate-id"
    | "back-position"
    | "unknown-opens"
    | "missing-art"
    | "no-flow"
    | "missing-target"
    | "exclude-count"
    | "bad-phase"
    | "custom-placement"
    | "sub-page";
  message: string;
}

export interface ValidateOptions {
  iconsDir: string;
  /** Action ids that have a flow in the catalogue. */
  flowIds: ReadonlySet<string> | readonly string[];
  /** Drawers whose page was contributed. Only these pages (and their sub-pages) may hold `custom` keys. Default: none. */
  contributedDrawers?: ReadonlySet<DrawerId> | readonly DrawerId[];
}

const EXTENSION = ".png";

export function validateLayout(layout: Layout, options: ValidateOptions): LayoutProblem[] {
  const problems: LayoutProblem[] = [];
  const flowIds = new Set(options.flowIds);
  const known = new Set<string>(DRAWER_IDS);

  const contributed = new Set<string>(options.contributedDrawers ?? []);
  const pages: Array<[string, Page, boolean, boolean]> = [["home", layout.home, false, false]];
  for (const [drawerId, page] of Object.entries(layout.drawers)) {
    pages.push([`drawer:${drawerId}`, page, true, contributed.has(drawerId)]);
  }
  // Sub-pages (phantomdeck-cli X6): drawer rules apply (15 entries, BACK at index 0, unique ids).
  for (const [drawerId, subs] of Object.entries(layout.subPages ?? {})) {
    if (subs === undefined) continue;
    const owner = `drawer:${drawerId}`;
    if (!known.has(drawerId)) {
      problems.push({ id: owner, rule: "missing-target", message: `Sub-pages for unknown drawer "${drawerId}"` });
    } else if (!contributed.has(drawerId)) {
      problems.push({ id: owner, rule: "sub-page", message: `Drawer "${drawerId}" has sub-pages but is not contributed` });
    }
    for (const [subId, page] of Object.entries(subs)) {
      const name = `sub:${drawerId}/${subId}`;
      if (!SUB_PAGE_ID_PATTERN.test(subId)) {
        problems.push({ id: name, rule: "sub-page", message: `Sub-page id "${subId}" does not match ${String(SUB_PAGE_ID_PATTERN)}` });
      }
      pages.push([name, page, true, contributed.has(drawerId)]);
    }
  }
  for (const d of DRAWER_IDS) {
    if (!(d in layout.drawers)) {
      problems.push({ id: `drawer:${d}`, rule: "missing-target", message: `Drawer "${d}" is not declared` });
    }
  }

  const seen = new Set<string>();
  let excluded = 0;

  const checkKey = (key: KeyDef, index: number, isDrawer: boolean, isContributed: boolean): void => {
    if (seen.has(key.id)) {
      problems.push({ id: key.id, rule: "duplicate-id", message: `Duplicate key id "${key.id}"` });
    }
    seen.add(key.id);

    if (key.kind === "back" && !(isDrawer && index === 0)) {
      problems.push({ id: key.id, rule: "back-position", message: `BACK key "${key.id}" is only allowed at index 0 of a drawer` });
    }
    if (isDrawer && index === 0 && key.kind !== "back") {
      problems.push({ id: key.id, rule: "back-position", message: `Index 0 of a drawer must be BACK, found "${key.id}"` });
    }
    if (key.kind === "opener" && (key.opens === undefined || !known.has(key.opens) || !(key.opens in layout.drawers))) {
      problems.push({ id: key.id, rule: "unknown-opens", message: `Key "${key.id}" opens unknown drawer "${String(key.opens)}"` });
    }
    if ((key.kind === "action" || key.kind === "stat") && (key.action === undefined || !flowIds.has(key.action))) {
      problems.push({ id: key.id, rule: "no-flow", message: `Key "${key.id}" has no flow for action "${String(key.action)}"` });
    }
    if (key.kind === "custom" && !isContributed) {
      problems.push({ id: key.id, rule: "custom-placement", message: `Custom key "${key.id}" is only allowed in a contributed drawer page` });
    }
    if (key.art !== undefined && !existsSync(join(options.iconsDir, key.art + EXTENSION))) {
      problems.push({ id: key.id, rule: "missing-art", message: `Key "${key.id}" art "${key.art}" not found in icons directory` });
    }
    if (key.availableFrom !== 1 && key.availableFrom !== 2) {
      problems.push({ id: key.id, rule: "bad-phase", message: `Key "${key.id}" has availableFrom ${String(key.availableFrom)}` });
    }
    if (key.excludeFromAnimation) excluded += 1;
  };

  for (const [name, page, isDrawer, isContributed] of pages) {
    if (page.length !== PAGE_SIZE) {
      problems.push({ id: name, rule: "page-size", message: `Page "${name}" has ${page.length} entries, expected ${PAGE_SIZE}` });
    }
    page.forEach((key, index) => checkKey(key, index, isDrawer, isContributed));
  }

  if (excluded !== 2) {
    problems.push({ id: "layout", rule: "exclude-count", message: `Expected exactly 2 excludeFromAnimation keys, found ${excluded}` });
  }
  return problems;
}

/** Throws one error listing every problem. Used by the build and by start-up. */
export function assertValidLayout(layout: Layout, options: ValidateOptions): void {
  const problems = validateLayout(layout, options);
  if (problems.length > 0) {
    throw new Error("Invalid layout:\n" + problems.map((p) => `- [${p.rule}] ${p.id}: ${p.message}`).join("\n"));
  }
}
