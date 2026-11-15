import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ContributionHost } from "../src/contrib/host";
import type { DrawerNav, KeyEffect } from "../src/contrib/host";
import type { FlowResult } from "../src/flows/action-runner";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import type { DrawerContribution } from "../src/layout/drawer-registry";
import { ACTION_IDS, back, custom, empty, posOfIndex } from "../src/layout/types";
import type { KeyDef, Pos } from "../src/layout/types";
import type { Logger } from "../src/logger";
import { DeckStore } from "../src/store";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const DRAWER = "kiro-cli" as const;
const KEY_ID = "kiro-cli.custom";
const EFFECT: KeyEffect = { type: "KEY", drawer: DRAWER, sub: null, keyId: KEY_ID };

const page = (): KeyDef[] => {
  const p: KeyDef[] = [back(DRAWER), custom(KEY_ID, "Custom", { phase: 2 })];
  while (p.length < 15) p.push(empty(`${DRAWER}.empty-${p.length}`));
  return p;
};

const OPENER: Pos = posOfIndex(LAYOUT.home.findIndex((k) => k.id === "home.kiro-cli"));

function recordingLogger(): Logger & { warns: string[] } {
  const warns: string[] = [];
  return { warns, debug: () => {}, info: () => {}, warn: (m: string) => warns.push(m), error: () => {} };
}

function setup(onPress: DrawerContribution["onPress"]) {
  const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
  registry.contributeDrawer({ drawer: DRAWER, page: page(), onPress });
  const store = new DeckStore({ registry, phase: 2, now: () => 0, onEffect: () => {} });
  const logger = recordingLogger();
  const host = new ContributionHost({ registry, store, logger });
  store.press(OPENER);
  expect(store.getSnapshot().router.drawer).toBe(DRAWER);
  return { registry, store, host, logger };
}

/** **Validates: Requirements 31.2, 31.4, 1.1** (design X1, X4) */
describe("ContributionHost.press", () => {
  it("reaches the handler with the key id and returns its result", async () => {
    const calls: string[] = [];
    const { host } = setup((keyId) => {
      calls.push(keyId);
      return { feedback: "ok" };
    });
    await expect(host.press(EFFECT)).resolves.toEqual({ feedback: "ok" });
    expect(calls).toEqual([KEY_ID]);
  });

  it("DeckStore.press returns the KEY effect of a custom key and keeps it out of onEffect", () => {
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    registry.contributeDrawer({ drawer: DRAWER, page: page(), onPress: () => ({ feedback: "ok" }) });
    const effects: unknown[] = [];
    const store = new DeckStore({ registry, phase: 2, now: () => 0, onEffect: (e) => effects.push(e) });
    store.press(OPENER);
    expect(store.press(posOfIndex(1))).toEqual(EFFECT);
    expect(effects).toEqual([]);
  });

  it("nav.close dispatches CLOSE_DRAWER and shows the parent screen", async () => {
    const { host, store } = setup((_id, nav) => {
      nav.close();
      return { feedback: "ok" };
    });
    await host.press(EFFECT);
    expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: null });
  });

  it("ignores a nav call from an older view", async () => {
    let nav: DrawerNav | undefined;
    let release: (r: FlowResult) => void = () => {};
    const { host, store } = setup((_id, n) => {
      nav = n;
      return new Promise<FlowResult>((resolve) => (release = resolve));
    });
    const pending = host.press(EFFECT);
    // Work starts (drawer closes), work ends, and the user opens the drawer again.
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
    store.press(OPENER);
    expect(store.getSnapshot().router.drawer).toBe(DRAWER);
    nav?.close();
    release({ feedback: "ok" });
    await pending;
    expect(store.getSnapshot().router.drawer).toBe(DRAWER);
  });

  it("a throwing handler gives alert with one warning", async () => {
    const { host, logger } = setup(() => {
      throw new Error("boom");
    });
    await expect(host.press(EFFECT)).resolves.toEqual({ feedback: "alert" });
    expect(logger.warns).toHaveLength(1);
  });

  it("a rejecting handler gives alert with one warning", async () => {
    const { host, logger } = setup(() => Promise.reject(new Error("boom")));
    await expect(host.press(EFFECT)).resolves.toEqual({ feedback: "alert" });
    expect(logger.warns).toHaveLength(1);
  });
});

describe("DrawerRegistry.contributeDrawer", () => {
  it("registers the page and the contribution", () => {
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    expect(registry.contribution(DRAWER)).toBeUndefined();
    const c: DrawerContribution = { drawer: DRAWER, page: page(), onPress: () => ({ feedback: "ok" }) };
    registry.contributeDrawer(c);
    expect(registry.contribution(DRAWER)).toBe(c);
    expect(registry.freeze().drawers[DRAWER][1]?.id).toBe(KEY_ID);
  });

  it("contribute(id, page) still works and registers no handler", () => {
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    registry.contribute(DRAWER, page());
    expect(registry.contribution(DRAWER)).toBeUndefined();
    expect(registry.freeze().drawers[DRAWER][1]?.id).toBe(KEY_ID);
  });
});
