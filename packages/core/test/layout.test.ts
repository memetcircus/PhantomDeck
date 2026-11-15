import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { action, back, custom, DRAWER_IDS, empty, opener, posIndex, posOfIndex } from "../src/layout/types";
import type { DrawerId, KeyDef, Layout } from "../src/layout/types";
import { assertValidLayout, validateLayout } from "../src/layout/validate";

let iconsDir: string;
beforeAll(() => {
  iconsDir = mkdtempSync(join(tmpdir(), "pd-icons-"));
  writeFileSync(join(iconsDir, "back.png"), "");
  writeFileSync(join(iconsDir, "stop.png"), "");
});
afterAll(() => rmSync(iconsDir, { recursive: true, force: true }));

const FLOWS = ["screenshot", "stop", "snippet.be-honest"];

const pad = (prefix: string, keys: KeyDef[]): KeyDef[] => {
  const out = [...keys];
  while (out.length < 15) out.push(empty(`${prefix}.empty-${out.length}`));
  return out;
};

/** Small valid layout: every drawer is BACK plus empties; home has one opener, one action and Stop/Sessions. */
function validLayout(): Layout {
  const drawers = {} as Record<DrawerId, KeyDef[]>;
  for (const d of DRAWER_IDS) drawers[d] = pad(d, [back(d)]);
  drawers.snippets = pad("snippets", [back("snippets"), action("snippets.honest", "Be Honest", "snippet.be-honest")]);
  const home = pad("home", [
    action("home.screenshot", "Screenshot", "screenshot"),
    opener("home.snippets", "Snippets", "snippets"),
    opener("home.sessions", "Sessions", "sessions", { phase: 2, excludeFromAnimation: true }),
  ]);
  home[14] = action("home.stop", "Stop", "stop", { art: "stop", excludeFromAnimation: true });
  return { home, drawers };
}

const at = (page: readonly KeyDef[], i: number): KeyDef => page[i] as KeyDef;

const check = (layout: Layout) => validateLayout(layout, { iconsDir, flowIds: FLOWS });
const rules = (layout: Layout) => check(layout).map((p) => p.rule);

describe("builders and positions", () => {
  it("maps positions to tile indexes and back", () => {
    expect(posIndex({ row: 2, col: 4 })).toBe(14);
    expect(posOfIndex(7)).toEqual({ row: 1, col: 2 });
  });
  it("builds keys with defaults", () => {
    expect(back("ops")).toMatchObject({ id: "ops.back", kind: "back", art: "back", availableFrom: 1 });
    expect(empty("x")).toMatchObject({ kind: "empty", availableFrom: 1 });
    expect(opener("o", "O", "git", { phase: 2 })).toMatchObject({ opens: "git", availableFrom: 2 });
    expect(action("a", "A", "stop").excludeFromAnimation).toBeUndefined();
  });
});

describe("validateLayout examples", () => {
  it("accepts a valid layout", () => {
    expect(check(validLayout())).toEqual([]);
    expect(() => assertValidLayout(validLayout(), { iconsDir, flowIds: FLOWS })).not.toThrow();
  });

  it("rejects a page without 15 entries and names the page", () => {
    const l = validLayout();
    l.drawers.git = l.drawers.git.slice(0, 14);
    expect(check(l)).toContainEqual(expect.objectContaining({ rule: "page-size", id: "drawer:git" }));
  });

  it("rejects a duplicate id and names it", () => {
    const l = validLayout();
    const home = [...l.home];
    home[5] = { ...at(home, 5), id: "home.screenshot" };
    expect(check({ ...l, home })).toContainEqual(expect.objectContaining({ rule: "duplicate-id", id: "home.screenshot" }));
  });

  it("rejects a drawer without BACK at index 0", () => {
    const l = validLayout();
    l.drawers.rec = [empty("rec.x"), ...l.drawers.rec.slice(1)];
    expect(check(l)).toContainEqual(expect.objectContaining({ rule: "back-position", id: "rec.x" }));
  });

  it("rejects BACK anywhere but index 0 of a drawer, including on home", () => {
    const l = validLayout();
    const drawer = [...l.drawers.rec];
    drawer[3] = { ...back("rec"), id: "rec.back2" };
    expect(check({ ...l, drawers: { ...l.drawers, rec: drawer } })).toContainEqual(
      expect.objectContaining({ rule: "back-position", id: "rec.back2" }),
    );
    const home = [...l.home];
    home[6] = { ...back("rec"), id: "home.back" };
    expect(check({ ...l, home })).toContainEqual(expect.objectContaining({ rule: "back-position", id: "home.back" }));
  });

  it("rejects an opener to an unknown drawer", () => {
    const l = validLayout();
    const home = [...l.home];
    home[6] = { ...opener("home.bad", "Bad", "git"), opens: "nope" as DrawerId };
    expect(check({ ...l, home })).toContainEqual(expect.objectContaining({ rule: "unknown-opens", id: "home.bad" }));
  });

  it("rejects missing art", () => {
    const l = validLayout();
    const home = [...l.home];
    home[6] = action("home.ghost", "Ghost", "screenshot", { art: "no_such_icon" });
    expect(check({ ...l, home })).toContainEqual(expect.objectContaining({ rule: "missing-art", id: "home.ghost" }));
  });

  it("rejects an action without a flow id", () => {
    const l = validLayout();
    const home = [...l.home];
    home[6] = action("home.voice", "Voice", "voice");
    expect(check({ ...l, home })).toContainEqual(expect.objectContaining({ rule: "no-flow", id: "home.voice" }));
  });

  it("requires exactly two excludeFromAnimation keys", () => {
    const l = validLayout();
    const none = [...l.home];
    none[14] = action("home.stop", "Stop", "stop", { art: "stop" });
    expect(rules({ ...l, home: none })).toContain("exclude-count");
    const three = [...l.home];
    three[6] = action("home.extra", "Extra", "screenshot", { excludeFromAnimation: true });
    expect(rules({ ...l, home: three })).toContain("exclude-count");
  });

  it("rejects an out-of-range phase", () => {
    const l = validLayout();
    const home = [...l.home];
    home[6] = { ...action("home.p3", "P3", "screenshot"), availableFrom: 3 as 1 };
    expect(check({ ...l, home })).toContainEqual(expect.objectContaining({ rule: "bad-phase", id: "home.p3" }));
  });

  it("assertValidLayout throws and includes the offending id", () => {
    const l = validLayout();
    const home = [...l.home];
    home[6] = action("home.voice", "Voice", "voice");
    expect(() => assertValidLayout({ ...l, home }, { iconsDir, flowIds: FLOWS })).toThrow(/home\.voice/);
  });
});

describe("custom keys (phantomdeck-cli X1)", () => {
  /** **Validates: Requirements 31.2, 31.9** */
  it("a custom key in the core layout fails validation", () => {
    const l = validLayout();
    const home = [...l.home];
    home[5] = custom("home.custom", "Custom");
    const snippets = [...l.drawers.snippets];
    snippets[5] = custom("snippets.custom", "Custom");
    const problems = check({ home, drawers: { ...l.drawers, snippets } }).filter((p) => p.rule === "custom-placement");
    expect(problems.map((p) => p.id)).toEqual(["home.custom", "snippets.custom"]);
  });
  it("a custom key in a contributed drawer page is valid", () => {
    const l = validLayout();
    const snippets = [...l.drawers.snippets];
    snippets[5] = custom("snippets.custom", "Custom");
    const layout = { home: l.home, drawers: { ...l.drawers, snippets } };
    expect(validateLayout(layout, { iconsDir, flowIds: FLOWS, contributedDrawers: ["snippets"] })).toEqual([]);
  });
});

describe("LY-2: broken layouts always fail and name the key", () => {
  /**
   * **Validates: Requirements 1.3, 1.4, 1.7**
   */
  const drawerArb = fc.constantFrom(...DRAWER_IDS);
  const indexArb = fc.integer({ min: 1, max: 14 });

  it("deleting a key fails and names the page", () => {
    fc.assert(
      fc.property(drawerArb, fc.integer({ min: 0, max: 14 }), (d, i) => {
        const l = validLayout();
        l.drawers[d] = l.drawers[d].filter((_, n) => n !== i);
        expect(check(l)).toContainEqual(expect.objectContaining({ rule: "page-size", id: `drawer:${d}` }));
      }),
    );
  });

  it("duplicating an id fails and names the id", () => {
    fc.assert(
      fc.property(drawerArb, indexArb, indexArb, (d, i, j) => {
        fc.pre(i !== j);
        const l = validLayout();
        const page = [...l.drawers[d]];
        page[j] = { ...at(page, j), id: at(page, i).id };
        l.drawers[d] = page;
        expect(check(l)).toContainEqual(expect.objectContaining({ rule: "duplicate-id", id: at(page, i).id }));
      }),
    );
  });

  it("moving BACK away from index 0 fails and names the key", () => {
    fc.assert(
      fc.property(drawerArb, indexArb, (d, i) => {
        const l = validLayout();
        const page = [...l.drawers[d]];
        const first = at(page, 0);
        page[0] = at(page, i);
        page[i] = first;
        l.drawers[d] = page;
        const problems = check(l);
        expect(problems).toContainEqual(expect.objectContaining({ rule: "back-position", id: `${d}.back` }));
      }),
    );
  });

  it("replacing BACK with a non-back key fails and names that key", () => {
    fc.assert(
      fc.property(drawerArb, (d) => {
        const l = validLayout();
        l.drawers[d] = [empty(`${d}.replacement`), ...l.drawers[d].slice(1)];
        expect(check(l)).toContainEqual(expect.objectContaining({ rule: "back-position", id: `${d}.replacement` }));
      }),
    );
  });
});
