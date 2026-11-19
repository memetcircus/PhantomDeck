import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_PHASE } from "../src/config/defaults";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, isKeyAvailable, posIndex, posOfIndex } from "../src/layout/types";
import type { KeyDef } from "../src/layout/types";
import { validateLayout } from "../src/layout/validate";
import { DeckStore } from "../src/store";
import type { RunEffect } from "../src/store";
import { scanCliReferences } from "./helpers/hygiene-scan";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const options = { iconsDir: ICONS_DIR, flowIds: ACTION_IDS };
const repoRoot = resolve(__dirname, "../../..");

describe("Feature: crew-sessions-drawer, layout and Crew key (R1.1, R1.2)", () => {
  /** **Validates: Requirements 1.1** */
  it("places Term to Chat at (1,0) and the Crew opener at (2,0); Struct leaves home", () => {
    expect(LAYOUT.home[posIndex({ row: 1, col: 0 })]).toMatchObject({
      id: "home.term-to-chat",
      kind: "action",
      action: "term-to-chat",
    });
    const crew = LAYOUT.home[posIndex({ row: 2, col: 0 })] as KeyDef;
    expect(crew).toMatchObject({ id: "home.crew", kind: "opener", opens: "crew", art: "kiro_crew" });
    expect(isKeyAvailable(crew, SHIPPED_PHASE)).toBe(true);
    expect(LAYOUT.home.some((k) => k.kind === "action" && k.action === "struct")).toBe(false);
  });

  /** **Validates: Requirements 1.1** */
  it("pins Struct at Snippets index 14 (row 2, col 4) with action id struct, apart from the snippet keys", () => {
    const page = LAYOUT.drawers.snippets;
    expect(page[14]).toMatchObject({ id: "snippets.struct", kind: "action", action: "struct", art: "struct" });
    expect(posOfIndex(14)).toEqual({ row: 2, col: 4 });
    expect(page.slice(1, 7).every((k) => k.kind === "action" && (k.action ?? "").startsWith("snippet."))).toBe(true);
    expect(page.slice(7, 14).every((k) => k.kind === "empty" && k.label === "")).toBe(true);
  });

  /** **Validates: Requirements 1.2** */
  it("validates against assets/icons with kiro_crew art present", () => {
    expect(existsSync(join(ICONS_DIR, "kiro_crew.png"))).toBe(true);
    expect(validateLayout(LAYOUT, options)).toEqual([]);
  });

  it("the crew stub drawer is BACK, one placeholder and empties; the opener opens it and BACK closes it", () => {
    const page = LAYOUT.drawers.crew;
    expect(page).toHaveLength(15);
    expect(page[0]).toMatchObject({ kind: "back" });
    expect(page[1]).toMatchObject({ id: "crew.stub", kind: "empty", label: "Kiro Crew" });

    const effects: RunEffect[] = [];
    const store = new DeckStore({
      registry: new DrawerRegistry(LAYOUT, options),
      phase: SHIPPED_PHASE,
      now: () => 1000,
      onEffect: (e) => effects.push(e),
    });
    store.press({ row: 2, col: 0 });
    expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: "crew" });
    for (let i = 1; i < 15; i += 1) store.press(posOfIndex(i));
    expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: "crew" });
    store.press({ row: 0, col: 0 });
    expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: null });
    expect(effects).toEqual([]);
  });
});

describe("core has no Crew Gateway code", () => {
  let fixture: string | undefined;
  afterEach(() => {
    if (fixture) rmSync(fixture, { recursive: true, force: true });
    fixture = undefined;
  });

  it("no source file in core references kirocrew, the Gateway port or /api/chat", () => {
    expect(scanCliReferences(repoRoot).filter((v) => v.rule === "crew")).toEqual([]);
  });

  it("flags kirocrew, 5476 and /api/chat in a planted core module", () => {
    fixture = mkdtempSync(join(tmpdir(), "pd-crew-scan-"));
    const file = join(fixture, "packages", "core", "src", "planted.ts");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      ['const bin = "kirocrew";', 'const base = "http://localhost:5476";', 'fetch("/api/chat/slots");', 'const drawer = "crew";'].join("\n"),
    );
    const found = scanCliReferences(fixture).map(({ line, rule }) => `${line}:${rule}`);
    expect(found).toEqual(["1:crew", "2:crew", "3:crew"]);
  });
});
