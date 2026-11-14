import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_PHASE } from "../src/config/defaults";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerContributionError, DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, isKeyAvailable, posIndex, posOfIndex } from "../src/layout/types";
import type { KeyDef, Layout, Pos } from "../src/layout/types";
import { resolveView } from "../src/router/view";
import { DeckStore } from "../src/store";
import type { RunEffect } from "../src/store";
import { CONTRIBUTED_KEY_ID, contributeCliDrawer, contributedCliPage } from "./fixtures/cli-contribution";
import { scanCliReferences } from "./helpers/hygiene-scan";

const PHASE = SHIPPED_PHASE;
const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const options = { iconsDir: ICONS_DIR, flowIds: ACTION_IDS };
const repoRoot = resolve(__dirname, "../../..");
const BACK: Pos = { row: 0, col: 0 };
const STUB: Pos = { row: 0, col: 1 };
const OPENER: Pos = { row: 2, col: 3 };
const IDLE_HOME = { mode: "idle", drawer: null } as const;
const IDLE_CLI = { mode: "idle", drawer: "kiro-cli" } as const;

function storeSetup(contribute?: (registry: DrawerRegistry) => void) {
  const effects: RunEffect[] = [];
  const registry = new DrawerRegistry(LAYOUT, options);
  contribute?.(registry);
  const store = new DeckStore({ registry, phase: PHASE, now: () => 1000, onEffect: (e) => effects.push(e) });
  return { store, effects, layout: registry.freeze() };
}

describe("Kiro CLI reserved key and stub drawer (R27.1, R27.2)", () => {
  /** **Validates: Requirements 27.1** */
  it("the home opener at (2,3) opens the kiro-cli drawer and is live in the shipped phase", () => {
    const key = LAYOUT.home[posIndex(OPENER)] as KeyDef;
    expect(key).toMatchObject({ id: "home.kiro-cli", kind: "opener", opens: "kiro-cli" });
    expect(isKeyAvailable(key, PHASE)).toBe(true);
  });

  /** **Validates: Requirements 27.2** */
  it("the stub page is BACK at (0,0), one placeholder at (0,1), and empties elsewhere", () => {
    const page = LAYOUT.drawers["kiro-cli"];
    expect(page).toHaveLength(15);
    expect(page[0]).toMatchObject({ kind: "back" });
    expect(page[posIndex(STUB)]).toMatchObject({ id: "kiro-cli.stub", kind: "empty", label: "Kiro CLI" });
    expect(page.slice(2).every((k) => k.kind === "empty" && k.label === "")).toBe(true);
  });

  /** **Validates: Requirements 27.2, 4.7** */
  it("the opener opens the stub, the stub ignores presses, and BACK closes it", () => {
    const { store, effects } = storeSetup();
    expect(store.press(OPENER)).toBeUndefined();
    expect(store.getSnapshot().router).toEqual(IDLE_CLI);
    for (let i = 1; i < 15; i += 1) expect(store.press(posOfIndex(i))).toBeUndefined();
    expect(store.getSnapshot().router).toEqual(IDLE_CLI);
    store.press(BACK);
    expect(store.getSnapshot().router).toEqual(IDLE_HOME);
    expect(effects).toEqual([]);
  });

  /** **Validates: Requirements 4.3, 5.7** */
  it("the open stub shows no scene cell, and the opener is not live on the working screen", () => {
    const view = resolveView(IDLE_CLI, LAYOUT, PHASE);
    expect(view.every((c) => c.kind === "key" && c.page === "kiro-cli")).toBe(true);

    const { store } = storeSetup();
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    store.press(OPENER);
    expect(store.getSnapshot().router).toEqual({ mode: "working", drawer: null });
  });
});

describe("contribution replaces the stub through the registry (R27.4, R4.10)", () => {
  /** **Validates: Requirements 27.4, 4.10** */
  it("a contribution from outside core replaces the stub and its key runs", () => {
    const { store, effects, layout } = storeSetup(contributeCliDrawer);
    expect(layout.drawers["kiro-cli"][posIndex(STUB)]?.id).toBe(CONTRIBUTED_KEY_ID);
    // The shipped layout is untouched.
    expect(LAYOUT.drawers["kiro-cli"][posIndex(STUB)]?.id).toBe("kiro-cli.stub");

    store.press(OPENER);
    expect(store.getSnapshot().router).toEqual(IDLE_CLI);
    expect(store.press(STUB)).toEqual({ type: "RUN", action: "go" });
    expect(store.getSnapshot().router).toEqual(IDLE_CLI);
    store.press(BACK);
    expect(store.getSnapshot().router).toEqual(IDLE_HOME);
    expect(effects).toEqual([{ type: "RUN", action: "go" }]);
  });

  /** **Validates: Requirements 27.4, 4.10** */
  it("an invalid contribution is rejected and the stub stays", () => {
    const noBack = [...contributedCliPage()].reverse();
    const registry = new DrawerRegistry(LAYOUT, options);
    expect(() => contributeCliDrawer(registry, noBack)).toThrow(DrawerContributionError);
    expect(() => contributeCliDrawer(registry, contributedCliPage().slice(0, 14))).toThrow(/page-size/);
    const layout: Layout = registry.freeze();
    expect(layout.drawers["kiro-cli"][posIndex(STUB)]?.id).toBe("kiro-cli.stub");
  });

  it("the contribution leaves Sessions, Stats and the working screen unchanged", () => {
    const base = storeSetup().layout;
    const { layout } = storeSetup(contributeCliDrawer);
    expect(layout.home).toEqual(base.home);
    expect(layout.drawers.sessions).toEqual(base.drawers.sessions);
    expect(layout.drawers.stats).toEqual(base.drawers.stats);
    const working = { mode: "working", drawer: null } as const;
    expect(resolveView(working, layout, PHASE)).toEqual(resolveView(working, base, PHASE));
  });
});

describe("core has no CLI integration (R27.3)", () => {
  let fixture: string | undefined;
  afterEach(() => {
    if (fixture) rmSync(fixture, { recursive: true, force: true });
    fixture = undefined;
  });

  function plant(files: Record<string, string>): string {
    fixture = mkdtempSync(join(tmpdir(), "pd-cli-scan-"));
    for (const [path, content] of Object.entries(files)) {
      const full = join(fixture, "packages", "core", "src", path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
    return fixture;
  }

  /** **Validates: Requirements 27.3** */
  it("no source file in core references ACP, kiro-cli or approval", () => {
    expect(scanCliReferences(repoRoot)).toEqual([]);
  });

  it("flags every pattern in a planted module and allows only the listed literals in their own file", () => {
    const layoutSource = [
      'const drawer = "kiro-cli";', // allowed literal in this file
      'spawn("kiro-cli", []);', // a process launch is flagged even with the allowed literal
      "class AcpClient {}",
      "// waits for approval",
      'send("session/cancel");',
      'reply("request_permission");',
      'const id = "kiro-cli.other";',
    ].join("\n");
    const root = plant({
      "layout/deck-layout.ts": layoutSource,
      "planted.ts": 'const drawer = "kiro-cli";', // the same literal elsewhere is flagged
    });
    const found = scanCliReferences(root).map(
      ({ file, line, rule }) => `${file.endsWith("planted.ts") ? "planted" : "layout"}:${line}:${rule}`,
    );
    expect(found.sort()).toEqual(
      [
        "layout:2:cli-process",
        "layout:3:acp",
        "layout:4:approval",
        "layout:5:acp-method",
        "layout:6:acp-method",
        "layout:7:kiro-cli",
        "planted:1:kiro-cli",
      ].sort(),
    );
  });
});
