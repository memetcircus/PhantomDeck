import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SHIPPED_PHASE } from "../src/config/defaults";
import { KeyRegistry } from "../src/key-registry";
import { createSilentLogger } from "../src/logger";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, DRAWER_IDS, isKeyAvailable, posIndex, posOfIndex } from "../src/layout/types";
import type { DrawerId, KeyDef, Layout, Pos } from "../src/layout/types";
import { SESSIONS_SHORTCUT_IDS } from "../src/catalogue/shortcuts";
import { unverifiedSessionsLayout } from "./helpers/unverified-sessions-layout";
import { Renderer } from "../src/renderer";
import { route } from "../src/router/router";
import type { RouterState } from "../src/router/types";
import { resolveView } from "../src/router/view";
import { sceneFrame } from "../src/scene/library";
import type { SceneLibrary } from "../src/scene/library";
import { createSceneScheduler } from "../src/scene/scheduler";
import { DeckStore } from "../src/store";
import type { RunEffect } from "../src/store";

/** Task 24.1: the Sessions opener ships in Phase 2. */
const PHASE = SHIPPED_PHASE;
const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const BACK: Pos = { row: 0, col: 0 };
const WORKING: RouterState = { mode: "working", drawer: null };
const IN_SESSIONS: RouterState = { mode: "working", drawer: "sessions" };

const homeIndex = (id: string): number => LAYOUT.home.findIndex((k) => k.id === id);
const SESSIONS = posOfIndex(homeIndex("home.sessions"));
const STOP = posOfIndex(homeIndex("home.stop"));

function storeSetup(layout: Layout = LAYOUT) {
  const effects: RunEffect[] = [];
  const registry = new DrawerRegistry(layout, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
  const store = new DeckStore({ registry, phase: PHASE, now: () => 1000, onEffect: (e) => effects.push(e) });
  return { store, effects };
}

describe("Sessions opener in Phase 2 (task 24.1)", () => {
  it("ships Phase 2", () => {
    expect(PHASE).toBe(2);
  });

  /** **Validates: Requirements 5.7, 5.8** RT-4 with the phase 2 layout */
  it("RT-4 phase 2: while working only Sessions and Stop act; every other press is ignored", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 14 }), (index) => {
        const pos = posOfIndex(index);
        const [next, effect] = route(WORKING, { type: "PRESS", pos }, LAYOUT, PHASE);
        if (index === posIndex(SESSIONS)) expect([next, effect]).toEqual([IN_SESSIONS, null]);
        else if (index === posIndex(STOP)) expect([next, effect]).toEqual([WORKING, { type: "RUN", action: "stop" }]);
        else expect([next, effect]).toEqual([WORKING, null]);
      }),
    );
  });

  /** **Validates: Requirements 9.3** RT-8 with the phase 2 layout */
  it("RT-8 phase 2: the working screen shows exactly Sessions and Stop as keys", () => {
    const view = resolveView(WORKING, LAYOUT, PHASE);
    const keys = view.flatMap((c, i) => (c.kind === "key" ? [[i, c.key.id]] : []));
    expect(keys).toEqual([
      [posIndex(SESSIONS), "home.sessions"],
      [posIndex(STOP), "home.stop"],
    ]);
    expect(resolveView(IN_SESSIONS, LAYOUT, PHASE).every((c) => c.kind === "key" && c.page === "sessions")).toBe(true);
  });

  /** **Validates: Requirements 5.8, 5.9, 5.11** RT-6 for the Sessions path */
  it("RT-6 Sessions path: any drawer, work, Sessions, BACK, work end, through the store", () => {
    const openers = LAYOUT.home
      .map((k, i) => ({ k, i }))
      .filter(({ k }) => k.kind === "opener" && isKeyAvailable(k, PHASE));
    fc.assert(
      fc.property(fc.constantFrom(...openers), fc.boolean(), ({ k, i }, openFirst) => {
        const { store, effects } = storeSetup();
        if (openFirst) {
          store.press(posOfIndex(i));
          expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: k.opens });
        }
        store.hookEvent({ type: "SUBMIT", id: "sess_a" });
        expect(store.getSnapshot().router).toEqual(WORKING);
        store.press(SESSIONS);
        expect(store.getSnapshot().router).toEqual(IN_SESSIONS);
        store.press(BACK);
        expect(store.getSnapshot().router).toEqual(WORKING);
        store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
        expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: null });
        expect(effects).toEqual([]);
      }),
    );
  });

  /** **Validates: Requirements 5.5** RT-7 for the Sessions path */
  it("RT-7 Sessions path: a repeated SUBMIT keeps the Sessions drawer open", () => {
    const { store } = storeSetup();
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    store.press(SESSIONS);
    const epoch = store.getSnapshot().epoch;
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    store.hookEvent({ type: "SUBMIT", id: "sess_b" });
    expect(store.getSnapshot().router).toEqual(IN_SESSIONS);
    expect(store.getSnapshot().epoch).toBe(epoch);
  });

  /** **Validates: Requirements 5.6, 9.5** */
  it("WORK_END while the Sessions drawer is open lands on home", () => {
    const { store } = storeSetup();
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    store.press(SESSIONS);
    expect(store.getSnapshot().router).toEqual(IN_SESSIONS);
    store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
    expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: null });
  });
});

const VERIFIED: readonly string[] = [
  "sessions.new",
  "sessions.previous-tab",
  "sessions.next-tab",
  "sessions.close",
  "sessions.find-in-chat",
];

describe("Phase 2 keys that are not verified or wired stay inert (R25.2 to R25.4)", () => {
  const pages: Array<[DrawerId | "home", readonly KeyDef[]]> = [
    ["home", LAYOUT.home],
    ...DRAWER_IDS.map((d): [DrawerId, readonly KeyDef[]] => [d, LAYOUT.drawers[d]]),
  ];

  it("marks every unverified Sessions shortcut and every Stats key inert, and nothing else", () => {
    const inert = pages.flatMap(([, page]) => page.filter((k) => k.inert === true).map((k) => k.id));
    // Every Sessions shortcut is verified and live (tasks 26.2 to 26.6); only the Stats keys stay inert.
    expect(inert).toEqual([
      "stats.context",
      "stats.media",
      "stats.credits",
      "stats.model",
    ]);
    for (const id of inert) {
      const key = pages.flatMap(([, p]) => p).find((k) => k.id === id)!;
      expect(isKeyAvailable(key, PHASE)).toBe(false);
    }
  });

  it("a pressed unverified Sessions shortcut, Stats key or the Kiro CLI stub runs no action, from home or from work", () => {
    for (const working of [false, true]) {
      const { store, effects } = storeSetup();
      if (working) store.hookEvent({ type: "SUBMIT", id: "sess_a" });
      for (const [drawer, opener] of [
        ["sessions", "home.sessions"],
        ["stats", "home.stats"],
        ["kiro-cli", "home.kiro-cli"],
      ] as const) {
        if (working && drawer !== "sessions") continue; // only Sessions opens from the working screen
        store.press(posOfIndex(homeIndex(opener)));
        expect(store.getSnapshot().router.drawer).toBe(drawer);
        for (let i = 1; i < 15; i += 1) {
          const id = LAYOUT.drawers[drawer][i]!.id;
          if (VERIFIED.includes(id)) continue; // verified, tasks 26.2 to 26.6
          expect(store.press(posOfIndex(i))).toBeUndefined();
        }
        expect(store.getSnapshot().router.drawer).toBe(drawer);
        store.press(BACK);
      }
      expect(effects).toEqual([]);
    }
  });

  it("with every Sessions shortcut overridden to unverified, a press on any of them runs no action, from home or from work", () => {
    const layout = unverifiedSessionsLayout();
    for (const working of [false, true]) {
      const { store, effects } = storeSetup(layout);
      if (working) store.hookEvent({ type: "SUBMIT", id: "sess_a" });
      store.press(SESSIONS);
      expect(store.getSnapshot().router.drawer).toBe("sessions");
      for (const id of SESSIONS_SHORTCUT_IDS) {
        const index = layout.drawers.sessions.findIndex((k) => k.id === id);
        expect(index).toBeGreaterThan(0);
        expect(store.press(posOfIndex(index))).toBeUndefined();
      }
      expect(store.getSnapshot().router.drawer).toBe("sessions");
      expect(effects).toEqual([]);
    }
  });
});

describe("scene scheduler and the Sessions drawer (R14.11)", () => {
  const COUNTS = { normal: 3, worried: 2, onfire: 4 } as const;
  const library: SceneLibrary = {
    frameCount: (m) => COUNTS[m],
    tile: (m, r, c, f) => `tile:${m}:${sceneFrame(f, COUNTS[m])}:${r}:${c}`,
    preload: () => {},
  };

  function rendererSetup(layout: Layout = LAYOUT) {
    const registry = new KeyRegistry();
    const images: { pos: Pos; image: string }[] = [];
    let tick: (() => void) | undefined;
    const setImage = (pos: Pos, image: string) => {
      images.push({ pos, image });
      return Promise.resolve();
    };
    const renderer: Renderer = new Renderer({
      deck: { setImage, setTitle: () => Promise.resolve() },
      registry,
      layout,
      phase: PHASE,
      library,
      getMood: () => "normal",
      imageFor: (key, available) => ({ image: `img:${key.id}:${available}`, title: "" }),
    });
    const scheduler = createSceneScheduler({
      clock: { setInterval: (fn) => ((tick = fn), 1), clearInterval: () => (tick = undefined) },
      library,
      deck: { setImage },
      getView: () => renderer.getView(),
      getMood: () => "normal",
      logger: createSilentLogger(),
    });
    renderer.attachScheduler(scheduler);
    for (let i = 0; i < 15; i += 1) registry.register(`k${i}`, posOfIndex(i));
    return { renderer, scheduler, images, fire: () => tick?.() };
  }

  /** **Validates: Requirements 9.3, 14.11** */
  it("suspends while the Sessions drawer is open and resumes on BACK", async () => {
    // Every shipped Sessions shortcut is verified (task 26.6); Close Session is
    // overridden to unverified so the placeholder path is still drawn and checked.
    const t = rendererSetup(unverifiedSessionsLayout(["sessions.close"]));
    t.renderer.applyView(WORKING);
    expect(t.scheduler.isRunning()).toBe(true);
    // The Live Sessions key is drawn as an available key on the working screen.
    expect(t.images.some((c) => c.image === "img:home.sessions:true")).toBe(true);
    t.fire();

    t.renderer.applyView(IN_SESSIONS);
    expect(t.scheduler.isRunning()).toBe(false);
    const opened = t.images.length;
    t.fire();
    t.scheduler.tick();
    await Promise.resolve();
    const drawn = t.images.slice(opened);
    expect(drawn.some((c) => c.image.startsWith("tile:"))).toBe(false);
    // Inert shortcut keys draw their unavailable placeholder; verified ones draw as available.
    expect(t.images.some((c) => c.image === "img:sessions.close:false")).toBe(true);
    expect(t.images.some((c) => c.image === "img:sessions.close:true")).toBe(false);
    expect(t.images.some((c) => c.image === "img:sessions.new:true")).toBe(true);
    expect(t.images.some((c) => c.image === "img:sessions.back:true")).toBe(true);

    const resumed = t.images.length;
    t.renderer.applyView(WORKING); // BACK; start() issues the first tick at once
    expect(t.scheduler.isRunning()).toBe(true);
    const afterBack = t.images.slice(resumed);
    const sceneTiles = afterBack.filter((c) => c.image.startsWith("tile:"));
    expect(sceneTiles).toHaveLength(13); // every position except Sessions and Stop
    expect(sceneTiles.every((c) => c.image.startsWith("tile:normal:0:"))).toBe(true); // restarts at position 0
  });
});
