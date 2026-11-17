import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { KeySurface } from "../src/contrib/host";
import { KeyRegistry } from "../src/key-registry";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import type { DrawerContribution } from "../src/layout/drawer-registry";
import { ACTION_IDS, back, custom, empty, posIndex, posOfIndex } from "../src/layout/types";
import type { KeyDef, Pos } from "../src/layout/types";
import { createSilentLogger } from "../src/logger";
import { Renderer } from "../src/renderer";
import type { RendererOptions } from "../src/renderer";
import { createSceneScheduler } from "../src/scene/scheduler";
import type { SceneLibrary } from "../src/scene/library";
import { DeckStore } from "../src/store";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const PHASE = 2;
const DRAWER = "kiro-cli" as const;
const KEY_A = "kiro-cli.a";
const KEY_B = "kiro-cli.b";
const OPENER: Pos = posOfIndex(LAYOUT.home.findIndex((k) => k.id === "home.kiro-cli"));
const BACK: Pos = { row: 0, col: 0 };
const library: SceneLibrary = { frameCount: () => 1, tile: (_m, r, c) => `tile:${r}:${c}`, preload: () => {} };

/** BACK, custom A at index 1, custom B (with art) at index 2, empties elsewhere. */
function page(): KeyDef[] {
  const p: KeyDef[] = [back(DRAWER), custom(KEY_A, "A", { phase: 2 }), custom(KEY_B, "B", { phase: 2, art: "go" })];
  while (p.length < 15) p.push(empty(`${DRAWER}.empty-${p.length}`));
  return p;
}

interface Hooks {
  imageFor?: DrawerContribution["imageFor"];
  onShow?: (surface: KeySurface) => void;
  /** Contribute the sub-page `SUB` (X6). */
  withSub?: boolean;
}

const SUB = "model";
const SUB_KEY = "kiro-cli.sub-a";
/** Sub-page `SUB`: its own BACK, custom key at index 1, empties elsewhere. */
function subPage(): KeyDef[] {
  const p: KeyDef[] = [{ ...back(DRAWER), id: `${DRAWER}.${SUB}.back` }, custom(SUB_KEY, "Sub A", { phase: 2 })];
  while (p.length < 15) p.push(empty(`${DRAWER}.${SUB}.empty-${p.length}`));
  return p;
}

/** Store, renderer and scheduler wired the way plugin.ts wires them, with every call logged in order. */
function setup(hooks: Hooks | null, withLookup = true) {
  const events: string[] = [];
  const surfaces: KeySurface[] = [];
  const drawers = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
  if (hooks !== null) {
    drawers.contributeDrawer({
      drawer: DRAWER,
      page: page(),
      ...(hooks.withSub === true ? { subPages: { [SUB]: subPage() } } : {}),
      onPress: () => ({ feedback: "ok" }),
      onShow: (view, surface) => {
        events.push(`onShow:${String(view.sub)}`);
        surfaces.push(surface);
        hooks.onShow?.(surface);
      },
      onHide: () => events.push("onHide"),
      imageFor: hooks.imageFor,
    });
  }
  const layout = drawers.freeze();
  const keys = new KeyRegistry();
  const keyTicks: (() => void)[] = [];
  let sceneTick: (() => void) | undefined;
  const setImage = (pos: Pos, image: string): Promise<void> => {
    events.push(`img:${posIndex(pos)}:${image}`);
    return Promise.resolve();
  };
  const options: RendererOptions = {
    deck: { setImage, setTitle: () => Promise.resolve() },
    registry: keys,
    layout,
    phase: PHASE,
    library,
    getMood: () => "normal",
    imageFor: (key, available) => ({ image: `${key.id}:${available}:${key.art ?? "noart"}`, title: "" }),
    keyClock: {
      setInterval: (fn) => {
        events.push("key.start");
        keyTicks.push(fn);
        return keyTicks.length - 1;
      },
      clearInterval: (h) => {
        events.push("key.clear");
        keyTicks[h as number] = () => {};
      },
    },
    logger: createSilentLogger(),
  };
  if (withLookup) options.contribution = (id) => drawers.contribution(id);
  const renderer = new Renderer(options);
  renderer.attachScheduler(
    createSceneScheduler({
      clock: {
        setInterval: (fn) => {
          events.push("scene.start");
          sceneTick = fn;
          return 1;
        },
        clearInterval: () => {
          events.push("scene.stop");
          sceneTick = undefined;
        },
      },
      library,
      deck: { setImage },
      getView: () => renderer.getView(),
      getMood: () => "normal",
      logger: createSilentLogger(),
    }),
  );
  let lastEpoch = 0;
  const store = new DeckStore({
    registry: drawers,
    phase: PHASE,
    now: () => 0,
    onEffect: () => {},
    onChange: (snapshot) => {
      if (snapshot.epoch === lastEpoch) return;
      lastEpoch = snapshot.epoch;
      renderer.applyView(snapshot.router);
    },
  });
  for (let i = 0; i < 15; i += 1) {
    keys.register(`k${i}`, posOfIndex(i));
    store.keyAppeared(posOfIndex(i));
  }
  renderer.applyView(store.getSnapshot().router);
  const tickKeys = () => keyTicks.forEach((fn) => fn());
  return { events, surfaces, store, renderer, keys, tickKeys, tickScene: () => sceneTick?.() };
}

const firstImage = (events: string[]) => events.findIndex((e) => e.startsWith("img:"));
const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const anim = { intervalMs: 100, frame: (t: number) => `frame${t}` };

/** **Validates: Requirements 31.1, 10.8, 25.4, 31.9** (design X2, X7) */
describe("Renderer with a contributed drawer", () => {
  it("drawer open: draws key cells (imageFor, then art, then placeholder) before onShow", () => {
    const t = setup({
      imageFor: (id) => {
        if (id === KEY_A) return "cli:A";
        throw new Error("boom");
      },
    });
    t.events.length = 0;
    t.store.press(OPENER);
    expect(t.events.at(-1)).toBe("onShow:null");
    expect(t.events.filter((e) => e.startsWith("img:"))).toHaveLength(15);
    expect(t.events).toContain("img:1:cli:A");
    expect(t.events).toContain(`img:2:${KEY_B}:true:noart`); // throwing imageFor: placeholder, not art
    expect(t.events).not.toContain("onHide");
  });

  it("an imageFor that returns undefined falls back to the key art", () => {
    const t = setup({ imageFor: () => undefined });
    t.store.press(OPENER);
    expect(t.events).toContain(`img:2:${KEY_B}:true:go`);
  });

  it("BACK: stops the key animator, then onHide, then draws home; no write after the view ended", async () => {
    const t = setup({ onShow: (s) => s.play(KEY_A, anim) });
    t.store.press(OPENER);
    expect(t.events).toContain("img:1:frame0");
    await flush(); // the animator skips a tick while the previous write is pending
    t.tickKeys();
    expect(t.events).toContain("img:1:frame1");
    const surface = t.surfaces[0]!;
    t.events.length = 0;
    t.store.press(BACK);
    expect(t.events.slice(0, 2)).toEqual(["key.clear", "onHide"]);
    expect(firstImage(t.events)).toBe(2);
    expect(t.events).not.toContain("onShow:null");
    expect(surface.isLive()).toBe(false);
    const after = t.events.length;
    t.tickKeys();
    surface.setImage(KEY_A, "late");
    surface.play(KEY_A, anim);
    surface.stop();
    await flush();
    expect(t.events.length).toBe(after);
  });

  it("KEYS_LOST: key animator stop and onHide come before the home redraw", () => {
    const t = setup({ onShow: (s) => s.play(KEY_A, anim) });
    t.store.press(OPENER);
    t.events.length = 0;
    t.keys.unregister("k14");
    t.store.keyLost(posOfIndex(14));
    expect(t.store.getSnapshot().router.drawer).toBeNull();
    expect(t.events.slice(0, 2)).toEqual(["key.clear", "onHide"]);
    expect(firstImage(t.events)).toBe(2);
    expect(t.events.some((e) => e.startsWith("img:14:"))).toBe(false);
  });

  it("WORK_START: key animator stop, onHide, key cells, then the scene starts; no onShow", () => {
    const t = setup({ onShow: (s) => s.play(KEY_A, anim) });
    t.store.press(OPENER);
    t.events.length = 0;
    t.store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    expect(t.store.getSnapshot().router).toEqual({ mode: "working", drawer: null });
    expect(t.events.slice(0, 2)).toEqual(["key.clear", "onHide"]);
    const start = t.events.indexOf("scene.start");
    expect(start).toBeGreaterThan(firstImage(t.events));
    expect(t.events.slice(0, start).some((e) => e.includes("tile:"))).toBe(false);
    expect(t.events).not.toContain("onShow:null");
    t.tickKeys();
    expect(t.events.some((e) => e.includes("frame"))).toBe(false);
  });

  it("drops surface writes for keys not on the shown page or not custom", () => {
    const t = setup({});
    t.store.press(OPENER);
    const surface = t.surfaces[0]!;
    t.events.length = 0;
    surface.setImage("home.stop", "x");
    surface.setImage(`${DRAWER}.back`, "x");
    surface.play(`${DRAWER}.empty-5`, anim);
    expect(t.events).toEqual([]);
    surface.setImage(KEY_A, "now");
    expect(t.events).toEqual(["img:1:now"]);
  });

  it("surface.stop(keyId) stops one key and keeps the others playing", async () => {
    const t = setup({
      onShow: (s) => {
        s.play(KEY_A, anim);
        s.play(KEY_B, { intervalMs: 100, frame: (n) => `b${n}` });
      },
    });
    t.store.press(OPENER);
    t.surfaces[0]!.stop(KEY_A);
    await flush();
    t.events.length = 0;
    t.tickKeys();
    expect(t.events).toEqual(["img:2:b1"]);
  });

  it("a key that appears later draws imageFor(keyId)", () => {
    let current = "cli:A1";
    const t = setup({ imageFor: (id) => (id === KEY_A ? current : undefined) });
    t.store.press(OPENER);
    current = "cli:A2";
    t.events.length = 0;
    t.keys.unregister("k1");
    t.keys.register("k1", posOfIndex(1));
    t.renderer.renderPosition(posOfIndex(1));
    expect(t.events).toEqual(["img:1:cli:A2"]);
  });

  it("a throwing onShow or onHide does not stop the core", () => {
    const t = setup({
      onShow: () => {
        throw new Error("boom");
      },
    });
    t.store.press(OPENER);
    t.events.length = 0;
    t.store.press(BACK);
    expect(t.store.getSnapshot().router.drawer).toBeNull();
    expect(t.events.filter((e) => e.startsWith("img:"))).toHaveLength(15);
  });

  it("with no contribution the call order equals the order without the lookup", () => {
    const run = (withLookup: boolean) => {
      const t = setup(null, withLookup);
      t.store.hookEvent({ type: "SUBMIT", id: "sess_a" });
      t.tickScene();
      t.store.press(OPENER);
      t.store.press(BACK);
      t.store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
      t.store.press({ row: 0, col: 1 });
      t.store.press(BACK);
      return t.events;
    };
    const withLookup = run(true);
    expect(withLookup).toEqual(run(false));
    expect(withLookup.some((e) => e.startsWith("key.") || e.startsWith("on"))).toBe(false);
    expect(withLookup).toContain("scene.start");
    expect(withLookup).toContain("scene.stop");
  });

  it("sub-page open and BACK: animator stop, onHide, sub-page keys, then onShow with the sub id (X6)", async () => {
    const t = setup({ withSub: true, onShow: (s) => s.play(KEY_A, anim), imageFor: (id) => `cli:${id}` });
    t.store.press(OPENER);
    const drawerSurface = t.surfaces[0]!;
    t.events.length = 0;
    t.store.openSub(DRAWER, SUB);
    expect(t.events.slice(0, 2)).toEqual(["key.clear", "onHide"]);
    expect(t.events.filter((e) => e.startsWith("img:"))).toHaveLength(15);
    expect(t.events).toContain(`img:1:cli:${SUB_KEY}`);
    expect(t.events.at(-1)).toBe(`onShow:${SUB}`);
    expect(drawerSurface.isLive()).toBe(false);
    const subSurface = t.surfaces[1]!;
    expect(subSurface.isLive()).toBe(true);
    // The drawer page's key is not on the sub-page: its writes are dropped.
    t.events.length = 0;
    subSurface.setImage(KEY_A, "x");
    drawerSurface.setImage(KEY_A, "late");
    t.tickKeys();
    await flush();
    expect(t.events).toEqual([]);
    subSurface.setImage(SUB_KEY, "now");
    expect(t.events).toEqual(["img:1:now"]);
    // BACK in the sub-page returns to the drawer page: onHide, the drawer keys, then onShow:null.
    t.events.length = 0;
    t.store.press(BACK);
    expect(t.store.getSnapshot().router).toEqual({ mode: "idle", drawer: DRAWER });
    expect(t.events[0]).toBe("onHide");
    expect(t.events.indexOf("onShow:null")).toBeGreaterThan(t.events.indexOf(`img:1:cli:${KEY_A}`));
    expect(t.events.at(-1)).toBe("img:1:frame0"); // the drawer's onShow plays KEY_A again
    expect(subSurface.isLive()).toBe(false);
  });
});
