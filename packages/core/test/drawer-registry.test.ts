import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DrawerContributionError, DrawerRegistry } from "../src/layout/drawer-registry";
import { LAYOUT } from "../src/layout/deck-layout";
import { ACTION_IDS, action, back, empty } from "../src/layout/types";
import type { KeyDef } from "../src/layout/types";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const options = { iconsDir: ICONS_DIR, flowIds: ACTION_IDS };

const cliPage = (): KeyDef[] => {
  const page: KeyDef[] = [back("kiro-cli"), action("kiro-cli.run", "Run", "go")];
  while (page.length < 15) page.push(empty(`kiro-cli.empty-${page.length}`));
  return page;
};

describe("DrawerRegistry (R4.10, R27.4)", () => {
  /** **Validates: Requirements 4.10, 27.4** */
  it("a valid contribution replaces the stub", () => {
    const reg = new DrawerRegistry(LAYOUT, options);
    reg.contribute("kiro-cli", cliPage());
    const layout = reg.freeze();
    expect(layout.drawers["kiro-cli"][1]?.id).toBe("kiro-cli.run");
    expect(LAYOUT.drawers["kiro-cli"][1]?.id).toBe("kiro-cli.stub");
  });

  it("rejects a page without BACK at index 0", () => {
    const reg = new DrawerRegistry(LAYOUT, options);
    const page = cliPage();
    [page[0], page[1]] = [page[1] as KeyDef, page[0] as KeyDef];
    expect(() => reg.contribute("kiro-cli", page)).toThrow(DrawerContributionError);
    expect(reg.freeze().drawers["kiro-cli"][1]?.id).toBe("kiro-cli.stub");
  });

  it("rejects a page with the wrong length", () => {
    const reg = new DrawerRegistry(LAYOUT, options);
    expect(() => reg.contribute("kiro-cli", cliPage().slice(0, 10))).toThrow(/page-size/);
  });

  it("rejects an id that duplicates a key in another page", () => {
    const reg = new DrawerRegistry(LAYOUT, options);
    const page = cliPage();
    page[2] = empty("home.stop");
    expect(() => reg.contribute("kiro-cli", page)).toThrow(/duplicate-id/);
  });

  it("freezes the result and refuses later changes", () => {
    const reg = new DrawerRegistry(LAYOUT, options);
    const layout = reg.freeze();
    expect(Object.isFrozen(layout)).toBe(true);
    expect(Object.isFrozen(layout.drawers["kiro-cli"])).toBe(true);
    expect(() => reg.contribute("kiro-cli", cliPage())).toThrow(/frozen/);
    expect(() => reg.setAutoClose("kiro-cli", () => true)).toThrow(/frozen/);
  });
});

describe("DrawerRegistry auto-close (R4.9)", () => {
  /** **Validates: Requirements 4.9** */
  it("registers a predicate and reads it back; none by default", () => {
    const reg = new DrawerRegistry(LAYOUT, options);
    expect(reg.getAutoClose("kiro-cli")).toBeUndefined();
    const predicate = (s: { workActive: boolean }): boolean => s.workActive;
    reg.setAutoClose("kiro-cli", predicate);
    expect(reg.getAutoClose("kiro-cli")).toBe(predicate);
    expect(reg.getAutoClose("git")).toBeUndefined();
  });
});
