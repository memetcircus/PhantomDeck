import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ContributionHost } from "../src/contrib/host";
import type { DrawerNav, KeyEffect } from "../src/contrib/host";
import type { FlowResult } from "../src/flows/action-runner";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerContributionError, DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, back, custom, empty, posOfIndex } from "../src/layout/types";
import type { KeyDef, Layout, Page, Pos } from "../src/layout/types";
import { validateLayout } from "../src/layout/validate";
import { route } from "../src/router/router";
import type { RouterState } from "../src/router/types";
import { resolveView } from "../src/router/view";
import { DeckStore } from "../src/store";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const OPTIONS = { iconsDir: ICONS_DIR, flowIds: ACTION_IDS };
const PHASE = 2;
const DRAWER = "kiro-cli" as const;
const SUB = "model";
const PAGE_KEY = "kiro-cli.open-sub";
const SUB_KEY = "kiro-cli.sub-card";
const BACK: Pos = { row: 0, col: 0 };
const OPENER: Pos = posOfIndex(LAYOUT.home.findIndex((k) => k.id === "home.kiro-cli"));

function fill(prefix: string, keys: KeyDef[]): KeyDef[] {
  while (keys.length < 15) keys.push(empty(`${prefix}.empty-${keys.length}`));
  return keys;
}
const drawerPage = (): Page => fill(DRAWER, [back(DRAWER), custom(PAGE_KEY, "Open", { phase: 2 })]);
const subPage = (): Page =>
  fill(`${DRAWER}.${SUB}`, [{ ...back(DRAWER), id: `${DRAWER}.${SUB}.back` }, custom(SUB_KEY, "Card", { phase: 2 })]);

function registryWith(subPages: Record<string, Page> = { [SUB]: subPage() }): DrawerRegistry {
  const registry = new DrawerRegistry(LAYOUT, OPTIONS);
  registry.contributeDrawer({ drawer: DRAWER, page: drawerPage(), subPages, onPress: () => ({ feedback: "ok" }) });
  return registry;
}

const layout: Layout = registryWith().freeze();
const inDrawer: RouterState = { mode: "idle", drawer: DRAWER };
const inSub: RouterState = { mode: "idle", drawer: DRAWER, sub: SUB };

/** **Validates: Requirements 31.6, 31.7, 19.10, 25.1, 25.2** (design X6) */
describe("route: sub-pages", () => {
  it("SUB_OPEN opens a registered sub-page of the open drawer", () => {
    expect(route(inDrawer, { type: "SUB_OPEN", drawer: DRAWER, sub: SUB }, layout, PHASE)).toEqual([inSub, null]);
  });

  it("SUB_OPEN with an unknown id, another drawer or no drawer changes nothing", () => {
    for (const sub of ["nope", "constructor", "toString"]) {
      const [next] = route(inDrawer, { type: "SUB_OPEN", drawer: DRAWER, sub }, layout, PHASE);
      expect(next).toBe(inDrawer);
    }
    const git: RouterState = { mode: "idle", drawer: "git" };
    expect(route(git, { type: "SUB_OPEN", drawer: DRAWER, sub: SUB }, layout, PHASE)[0]).toBe(git);
    const home: RouterState = { mode: "idle", drawer: null };
    expect(route(home, { type: "SUB_OPEN", drawer: DRAWER, sub: SUB }, layout, PHASE)[0]).toBe(home);
  });

  it("BACK in a sub-page clears only sub; a second BACK closes the drawer", () => {
    const [back1] = route(inSub, { type: "PRESS", pos: BACK }, layout, PHASE);
    expect(back1).toEqual(inDrawer);
    expect("sub" in back1).toBe(false);
    expect(route(back1, { type: "PRESS", pos: BACK }, layout, PHASE)[0]).toEqual({ mode: "idle", drawer: null });
  });

  it("SUB_CLOSE returns to the drawer; for another drawer it changes nothing", () => {
    expect(route(inSub, { type: "SUB_CLOSE", drawer: DRAWER }, layout, PHASE)[0]).toEqual(inDrawer);
    expect(route(inSub, { type: "SUB_CLOSE", drawer: "git" }, layout, PHASE)[0]).toBe(inSub);
    expect(route(inDrawer, { type: "SUB_CLOSE", drawer: DRAWER }, layout, PHASE)[0]).toBe(inDrawer);
  });

  it("CLOSE_DRAWER, AUTO_CLOSE and KEYS_LOST in a sub-page clear drawer and sub and keep mode", () => {
    for (const mode of ["idle", "working"] as const) {
      const s: RouterState = { mode, drawer: DRAWER, sub: SUB };
      for (const event of [
        { type: "CLOSE_DRAWER", drawer: DRAWER },
        { type: "AUTO_CLOSE", drawer: DRAWER },
        { type: "KEYS_LOST" },
      ] as const) {
        expect(route(s, event, layout, PHASE)[0]).toEqual({ mode, drawer: null });
      }
    }
  });

  it("WORK_START from idle in a sub-page leaves no drawer and no sub-page; WORK_END too", () => {
    expect(route(inSub, { type: "WORK_START" }, layout, PHASE)[0]).toEqual({ mode: "working", drawer: null });
    const working: RouterState = { mode: "working", drawer: DRAWER, sub: SUB };
    expect(route(working, { type: "WORK_START" }, layout, PHASE)[0]).toBe(working);
    expect(route(working, { type: "WORK_END" }, layout, PHASE)[0]).toEqual({ mode: "idle", drawer: null });
  });

  it("a custom key of the sub-page gives a KEY effect naming the sub-page, with no state change", () => {
    const [next, effect] = route(inSub, { type: "PRESS", pos: posOfIndex(1) }, layout, PHASE);
    expect(next).toBe(inSub);
    expect(effect).toEqual({ type: "KEY", drawer: DRAWER, sub: SUB, keyId: SUB_KEY });
    const [, pageEffect] = route(inDrawer, { type: "PRESS", pos: posOfIndex(1) }, layout, PHASE);
    expect(pageEffect).toEqual({ type: "KEY", drawer: DRAWER, sub: null, keyId: PAGE_KEY });
  });
});

describe("resolveView: sub-pages", () => {
  it("draws every cell from the sub-page with its sub id", () => {
    const cells = resolveView(inSub, layout, PHASE);
    expect(cells).toHaveLength(15);
    expect(cells.map((c) => (c.kind === "key" ? c.key.id : "scene"))).toEqual(subPage().map((k) => k.id));
    expect(cells.every((c) => c.kind === "key" && c.page === DRAWER && c.sub === SUB)).toBe(true);
  });

  it("an unknown sub falls back to the drawer page; a drawer page cell has no sub field", () => {
    const cells = resolveView({ mode: "idle", drawer: DRAWER, sub: "nope" }, layout, PHASE);
    expect(cells).toEqual(resolveView(inDrawer, layout, PHASE));
    expect(cells.every((c) => c.kind === "key" && !("sub" in c))).toBe(true);
  });
});

describe("DrawerRegistry: sub-pages", () => {
  const reject = (subPages: Record<string, Page>): DrawerContributionError => {
    const registry = new DrawerRegistry(LAYOUT, OPTIONS);
    try {
      registry.contributeDrawer({ drawer: DRAWER, page: drawerPage(), subPages, onPress: () => ({ feedback: "ok" }) });
    } catch (err) {
      expect(err).toBeInstanceOf(DrawerContributionError);
      return err as DrawerContributionError;
    }
    throw new Error("expected a rejection");
  };
  const rules = (err: DrawerContributionError) => err.problems.map((p) => p.rule);

  it("freezes the sub-pages into the layout; LAYOUT has none", () => {
    expect(LAYOUT.subPages).toEqual({});
    expect(layout.subPages?.[DRAWER]?.[SUB]?.map((k) => k.id)).toEqual(subPage().map((k) => k.id));
    expect(Object.isFrozen(layout.subPages?.[DRAWER]?.[SUB])).toBe(true);
    expect(new DrawerRegistry(LAYOUT, OPTIONS).freeze().subPages).toEqual({});
  });

  it("rejects a bad sub-page id", () => {
    for (const id of ["Model", "1model", "", "a".repeat(33), "mo del"]) {
      expect(rules(reject({ [id]: subPage() }))).toContain("sub-page");
    }
  });

  it("rejects a sub-page with the wrong size or without BACK at index 0", () => {
    expect(rules(reject({ [SUB]: subPage().slice(0, 14) }))).toContain("page-size");
    const noBack = [...subPage()];
    noBack[0] = empty(`${DRAWER}.${SUB}.not-back`);
    expect(rules(reject({ [SUB]: noBack }))).toContain("back-position");
  });

  it("rejects key ids that are not unique across the layout, sub-pages included", () => {
    const clash = [...subPage()];
    clash[1] = custom(PAGE_KEY, "Clash", { phase: 2 });
    expect(rules(reject({ [SUB]: clash }))).toContain("duplicate-id");
    const twin = subPage();
    expect(rules(reject({ [SUB]: twin, other: twin }))).toContain("duplicate-id");
  });

  it("validateLayout refuses sub-pages of a drawer that is not contributed", () => {
    const problems = validateLayout({ ...LAYOUT, subPages: { git: { [SUB]: subPage() } } }, OPTIONS);
    expect(problems.map((p) => p.rule)).toContain("sub-page");
  });
});

/** **Validates: Requirements 31.6, 19.10** (design X6) */
describe("ContributionHost: DrawerNav.openSub and closeSub", () => {
  const EFFECT: KeyEffect = { type: "KEY", drawer: DRAWER, sub: null, keyId: PAGE_KEY };

  function setup(onPress: (nav: DrawerNav) => Promise<FlowResult> | FlowResult) {
    const registry = new DrawerRegistry(LAYOUT, OPTIONS);
    registry.contributeDrawer({
      drawer: DRAWER,
      page: drawerPage(),
      subPages: { [SUB]: subPage() },
      onPress: (_id, nav) => onPress(nav),
    });
    const store = new DeckStore({ registry, phase: PHASE, now: () => 0, onEffect: () => {} });
    const host = new ContributionHost({ registry, store });
    store.press(OPENER);
    return { store, host };
  }

  it("openSub dispatches SUB_OPEN and closeSub dispatches SUB_CLOSE", async () => {
    let action: "open" | "close" = "open";
    const { store, host } = setup((nav) => {
      if (action === "open") nav.openSub(SUB);
      else nav.closeSub();
      return { feedback: "ok" };
    });
    const before = store.getSnapshot().epoch;
    await host.press(EFFECT);
    expect(store.getSnapshot().router).toEqual(inSub);
    expect(store.getSnapshot().epoch).toBe(before + 1);
    action = "close";
    await host.press({ ...EFFECT, sub: SUB, keyId: SUB_KEY });
    expect(store.getSnapshot().router).toEqual(inDrawer);
  });

  it("openSub with an unknown id leaves the drawer page and the epoch unchanged", async () => {
    const { store, host } = setup((nav) => {
      nav.openSub("nope");
      return { feedback: "ok" };
    });
    const before = store.getSnapshot().epoch;
    await host.press(EFFECT);
    expect(store.getSnapshot().router).toEqual(inDrawer);
    expect(store.getSnapshot().epoch).toBe(before);
  });

  it("a stale openSub from an older view is ignored", async () => {
    let nav: DrawerNav | undefined;
    let release: (r: FlowResult) => void = () => {};
    const { store, host } = setup((n) => {
      nav = n;
      return new Promise<FlowResult>((resolve) => (release = resolve));
    });
    const pending = host.press(EFFECT);
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
    store.press(OPENER);
    nav?.openSub(SUB);
    nav?.closeSub();
    release({ feedback: "ok" });
    await pending;
    expect(store.getSnapshot().router).toEqual(inDrawer);
  });
});
