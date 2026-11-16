import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ContributionHost,
  DeckStore,
  LAYOUT,
  SHIPPED_PHASE,
  createKeyImageResolver,
  createSilentLogger,
  isKeyAvailable,
} from "@phantomdeck/core";
import type { Logger } from "@phantomdeck/core";
import { CLI_DRAWER, CLI_DRAWER_PAGE } from "@phantomdeck/cli-drawer";
import type { CliDrawerDeps } from "@phantomdeck/cli-drawer";
import { createCliPorts, createPluginDrawers, installPluginCliDrawer, lateStore, pluginLayout } from "../src/cli-wiring";
import { buildKeyIcons, buildPlaceholderTiles } from "../scripts/build-assets";

const HERE = dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = join(HERE, "../../../assets/icons");
const SRC_DIR = join(HERE, "../src");

const tmpDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tmpDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

function deps(registry = createPluginDrawers(ICONS_DIR), logger: Logger = createSilentLogger()) {
  let storeRef: DeckStore | undefined;
  const host = new ContributionHost({ registry, store: lateStore(() => storeRef), logger });
  const d: CliDrawerDeps = {
    registry,
    host,
    notify: vi.fn(async () => {}),
    resolveTool: (name) => ({ status: "missing", name }),
    logger,
    timer: { setTimeout: vi.fn(), clearTimeout: vi.fn(), setInterval: vi.fn(), clearInterval: vi.fn() },
    now: () => 0,
  };
  return { d, setStore: (s: DeckStore) => (storeRef = s) };
}

describe("Kiro CLI drawer wiring in the plugin (phantomdeck-cli R1.1, R1.3, X9)", () => {
  it("the contribution replaces the core stub before the store exists, and the store routes the frozen layout", () => {
    const { d, setStore } = deps();
    expect(LAYOUT.drawers[CLI_DRAWER].some((k) => k.id === "kiro-cli.stub")).toBe(true);
    const handle = installPluginCliDrawer(d);
    expect(d.registry.contribution(CLI_DRAWER)).toBeDefined();
    const store = new DeckStore({ registry: d.registry, phase: SHIPPED_PHASE, now: () => 0, onEffect: () => {}, onChange: () => {} });
    setStore(store);
    const page = d.registry.freeze().drawers[CLI_DRAWER];
    expect(page.map((k) => k.id)).toEqual(CLI_DRAWER_PAGE.map((k) => k.id));
    expect(page.some((k) => k.id === "kiro-cli.stub")).toBe(false);
    expect(() => d.registry.contributeDrawer(d.registry.contribution(CLI_DRAWER)!)).toThrow(/frozen/);
    expect(() => {
      handle.start();
      handle.stop();
    }).not.toThrow();
  });

  it("the late store forwards to the store once it exists", () => {
    let ref: { getSnapshot(): { epoch: number }; closeDrawer(): void } | undefined;
    const late = lateStore(() => ref);
    expect(() => late.getSnapshot()).toThrow(/not created/);
    const closeDrawer = vi.fn();
    ref = { getSnapshot: () => ({ epoch: 7 }), closeDrawer };
    expect(late.getSnapshot().epoch).toBe(7);
    late.closeDrawer(CLI_DRAWER);
    expect(closeDrawer).toHaveBeenCalledWith(CLI_DRAWER);
  });

  it("a refused contribution is logged and the stub drawer stays", () => {
    const registry = createPluginDrawers(ICONS_DIR);
    registry.freeze();
    const logger = { ...createSilentLogger(), error: vi.fn() };
    const { d } = deps(registry, logger);
    const handle = installPluginCliDrawer(d);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(registry.freeze().drawers[CLI_DRAWER].some((k) => k.id === "kiro-cli.stub")).toBe(true);
    expect(() => handle.start()).not.toThrow();
  });

  it("plugin.ts installs the drawer before the store and starts it after", () => {
    const src = readFileSync(join(SRC_DIR, "plugin.ts"), "utf8");
    const install = src.indexOf("installPluginCliDrawer({");
    const store = src.indexOf("new DeckStore(");
    const start = src.indexOf("cliDrawer.start()");
    expect(install).toBeGreaterThan(0);
    expect(install).toBeLessThan(store);
    expect(store).toBeLessThan(start);
    expect(src).toContain("cliDrawer.stop()");
    expect(src).toContain("ports: createCliPorts(logger)");
  });

  it("createCliPorts builds the terminal, folder and settings ports without running anything", () => {
    const ports = createCliPorts(createSilentLogger());
    expect(typeof ports.terminal.openWindow).toBe("function");
    expect(typeof ports.folder.chooseFolder).toBe("function");
    expect(typeof ports.settings.saveLastFolder).toBe("function");
  });

  it("no plugin source imports the scripts folder, so no script code reaches the bundle", () => {
    for (const f of readdirSync(SRC_DIR).filter((n) => n.endsWith(".ts"))) {
      expect(readFileSync(join(SRC_DIR, f), "utf8")).not.toMatch(/from\s+["'][^"']*scripts\//);
    }
  });

  it("every key of the frozen plugin layout resolves to a generated PNG file", async () => {
    const out = await mkdtemp(join(tmpdir(), "phantomdeck-test-"));
    tmpDirs.push(out);
    const { layout } = pluginLayout(ICONS_DIR);
    expect(layout.drawers[CLI_DRAWER].map((k) => k.id)).toEqual(CLI_DRAWER_PAGE.map((k) => k.id));
    await buildKeyIcons({ layout, iconsDir: ICONS_DIR, outDir: out });
    await buildPlaceholderTiles({ layout, iconsDir: ICONS_DIR, outDir: out });
    const resolve = createKeyImageResolver({ keysDir: out, readFile: (p) => readFileSync(p) });
    for (const page of [layout.home, ...Object.values(layout.drawers)]) {
      for (const key of page) {
        // The renderer's availability rule, at Phase 1 (later keys dimmed) and at the shipped phase.
        for (const phase of [1, SHIPPED_PHASE]) {
          const available = isKeyAvailable(key, phase);
          expect(resolve(key, available).image, `${key.id} phase=${phase}`).toMatch(/^data:image\/png;base64,/);
        }
      }
    }
  });
});
