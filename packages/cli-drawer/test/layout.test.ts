import { describe, expect, it } from "vitest";
import {
  DrawerRegistry,
  LAYOUT,
  PAGE_SIZE,
  posIndex,
  posOfIndex,
  route,
  tileSvg,
  validateLayout,
  type KeyDef,
  type KeyEffect,
  type Pos,
  type RouterState,
} from "@phantomdeck/core";
import { CLI_DRAWER_PAGE, CLI_KEY, SLOT_KEY_IDS, createCliDrawer, installCliDrawer } from "../src/index";
import { scanCliReferences } from "../../core/test/helpers/hygiene-scan";
import { cliDeps, REGISTRY_OPTIONS } from "./helpers/deps";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const at = (row: 0 | 1 | 2, col: 0 | 1 | 2 | 3 | 4): KeyDef => CLI_DRAWER_PAGE[posIndex({ row, col } as Pos)]!;

describe("Kiro_CLI_Drawer page (R8, R25.1)", () => {
  it("has 15 keys and every position matches the R8.1 table", () => {
    expect(CLI_DRAWER_PAGE).toHaveLength(PAGE_SIZE);
    expect(CLI_DRAWER_PAGE.map((k) => k.id)).toEqual([
      "kiro-cli.back",
      "cli.new-session",
      "cli.slot-1",
      "cli.slot-2",
      "cli.slot-3",
      "cli.voice",
      "cli.model",
      "cli.slot-4",
      "cli.slot-5",
      "cli.slot-6",
      "cli.compact",
      "cli.tangent",
      "cli.slot-7",
      "cli.slot-8",
      "cli.slot-9",
    ]);
    expect(at(0, 0).kind).toBe("back");
    expect(at(0, 1).id).toBe(CLI_KEY.newSession);
    expect(at(1, 0).id).toBe(CLI_KEY.voice);
    expect(at(1, 1).id).toBe(CLI_KEY.model);
    expect(at(2, 0).id).toBe(CLI_KEY.compact);
    expect(at(2, 1).id).toBe(CLI_KEY.tangent);
  });

  it("has nine Session_Slots in order session 1 to 9 (R8.2)", () => {
    const slotPositions: Array<[0 | 1 | 2, 0 | 1 | 2 | 3 | 4]> = [
      [0, 2], [0, 3], [0, 4], [1, 2], [1, 3], [1, 4], [2, 2], [2, 3], [2, 4],
    ];
    expect(slotPositions.map(([r, c]) => at(r, c).id)).toEqual(SLOT_KEY_IDS);
    expect(SLOT_KEY_IDS).toHaveLength(9);
  });

  it("uses art new_session and voice, placeholders for Model, Compact, Tangent (R8.4, R8.5)", () => {
    expect(at(0, 1).art).toBe("new_session");
    expect(at(1, 0).art).toBe("voice");
    for (const key of [at(1, 1), at(2, 0), at(2, 1)]) expect(key.art).toBeUndefined();
    expect([at(1, 1).label, at(2, 0).label, at(2, 1).label]).toEqual(["Model", "Compact", "Tangent"]);
  });

  it("every non-BACK key is custom and every key ships in phase 2", () => {
    for (const key of CLI_DRAWER_PAGE.slice(1)) expect(key.kind).toBe("custom");
    for (const key of CLI_DRAWER_PAGE) expect(key.availableFrom).toBe(2);
  });

  it("has no approve, deny or cancel key (R2.4)", () => {
    for (const key of CLI_DRAWER_PAGE) {
      expect(`${key.id} ${key.label}`).not.toMatch(/approve|deny|cancel|stop/i);
    }
  });
});

describe("Kiro_CLI_Drawer contribution (R1.1, R1.5)", () => {
  it("passes core validation: contributed layout has no problem", () => {
    const registry = new DrawerRegistry(LAYOUT, REGISTRY_OPTIONS);
    expect(() => registry.contributeDrawer(createCliDrawer())).not.toThrow();
    expect(validateLayout(registry.freeze(), { ...REGISTRY_OPTIONS, contributedDrawers: ["kiro-cli"] })).toEqual([]);
  });

  it("installCliDrawer contributes synchronously; the frozen layout holds the page and refuses later changes", () => {
    const deps = cliDeps();
    installCliDrawer(deps);
    expect(deps.registry.contribution("kiro-cli")?.page).toBe(CLI_DRAWER_PAGE);
    const frozen = deps.registry.freeze();
    expect(frozen.drawers["kiro-cli"].map((k) => k.id)).toEqual(CLI_DRAWER_PAGE.map((k) => k.id));
    expect(Object.isFrozen(frozen.drawers["kiro-cli"])).toBe(true);
    expect(() => deps.registry.contributeDrawer(createCliDrawer())).toThrow(/frozen/);
  });

  it("BACK returns to home; a custom key press yields a KEY effect that onPress ignores", async () => {
    const deps = cliDeps();
    installCliDrawer(deps);
    const layout = deps.registry.freeze();
    const open: RouterState = { mode: "idle", drawer: "kiro-cli" };
    const [backed] = route(open, { type: "PRESS", pos: { row: 0, col: 0 } }, layout, 2);
    expect(backed).toEqual({ mode: "idle", drawer: null });
    for (const [index, key] of CLI_DRAWER_PAGE.entries()) {
      if (index === 0) continue;
      const [state, effect] = route(open, { type: "PRESS", pos: posOfIndex(index) }, layout, 2);
      expect(state.drawer).toBe("kiro-cli");
      expect(effect).toEqual({ type: "KEY", drawer: "kiro-cli", sub: null, keyId: key.id });
      expect(await deps.host.press(effect as KeyEffect)).toEqual({ feedback: "ignored" });
    }
  });

  it("imageFor draws slots as the empty tile and leaves the other keys to art or placeholder", () => {
    const drawer = createCliDrawer();
    const empty = `data:image/svg+xml;base64,${Buffer.from(tileSvg("empty", ""), "utf8").toString("base64")}`;
    for (const id of SLOT_KEY_IDS) expect(drawer.imageFor?.(id)).toBe(empty);
    for (const id of Object.values(CLI_KEY)) expect(drawer.imageFor?.(id)).toBeUndefined();
  });

  it("scanCliReferences stays clean for packages/core/src (R1.3)", () => {
    expect(scanCliReferences(repoRoot)).toEqual([]);
  });
});
