import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ContributionHost } from "../src/contrib/host";
import type { ContributionHostStore, OpenerSurface } from "../src/contrib/host";
import { KeyRegistry } from "../src/key-registry";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, back, custom, empty, posIndex, posOfIndex } from "../src/layout/types";
import type { DrawerId, KeyDef, Pos } from "../src/layout/types";
import { createSilentLogger } from "../src/logger";
import { Renderer } from "../src/renderer";
import { route } from "../src/router/router";
import { INITIAL_ROUTER_STATE } from "../src/router/types";
import type { RouterState } from "../src/router/types";
import { resolveView } from "../src/router/view";
import { createSceneScheduler } from "../src/scene/scheduler";
import type { SceneLibrary } from "../src/scene/library";
import { DeckStore } from "../src/store";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const PHASE = 2;
const DRAWER = "kiro-cli" as const;
const OPENER_INDEX = LAYOUT.home.findIndex((k) => k.id === "home.kiro-cli");
const OPENER: Pos = posOfIndex(OPENER_INDEX);
const BACK: Pos = { row: 0, col: 0 };
const library: SceneLibrary = { frameCount: () => 1, tile: (_m, r, c) => `tile:${r}:${c}`, preload: () => {} };
const WORKING: RouterState = { mode: "working", drawer: null };
const ALERTING: RouterState = { mode: "working", drawer: null, alerts: [DRAWER] };

/** Home positions that are key cells of `state`. */
function keyCells(state: RouterState): number[] {
  return resolveView(state, LAYOUT, PHASE).flatMap((c, i) => (c.kind === "key" ? [i] : []));
}

describe("router alerts (X5)", () => {
  it("ALERT adds and removes a drawer, sorted and unique, and changes nothing else", () => {
    let s: RouterState = INITIAL_ROUTER_STATE;
    [s] = route(s, { type: "ALERT", drawer: "stats", on: true }, LAYOUT, PHASE);
    [s] = route(s, { type: "ALERT", drawer: DRAWER, on: true }, LAYOUT, PHASE);
    [s] = route(s, { type: "ALERT", drawer: DRAWER, on: true }, LAYOUT, PHASE);
    expect(s).toEqual({ mode: "idle", drawer: null, alerts: [DRAWER, "stats"] });
    [s] = route(s, { type: "ALERT", drawer: "stats", on: false }, LAYOUT, PHASE);
    [s] = route(s, { type: "ALERT", drawer: DRAWER, on: false }, LAYOUT, PHASE);
    expect(s).toEqual(INITIAL_ROUTER_STATE);
  });

  it("ignores an unknown drawer and returns the same state for no change", () => {
    const [s] = route(INITIAL_ROUTER_STATE, { type: "ALERT", drawer: "nope" as DrawerId, on: true }, LAYOUT, PHASE);
    expect(s).toBe(INITIAL_ROUTER_STATE);
    const [t] = route(ALERTING, { type: "ALERT", drawer: DRAWER, on: true }, LAYOUT, PHASE);
    expect(t).toBe(ALERTING);
  });

  it("alert on shows the opener at its home position on the working screen; alert off returns it to a scene cell", () => {
    expect(keyCells(WORKING)).not.toContain(OPENER_INDEX);
    expect(keyCells(ALERTING)).toEqual([...keyCells(WORKING), OPENER_INDEX].sort((a, b) => a - b));
    const cells = resolveView(ALERTING, LAYOUT, PHASE);
    expect(cells[OPENER_INDEX]).toEqual({ kind: "key", key: LAYOUT.home[OPENER_INDEX], page: "home" });
    const [off] = route(ALERTING, { type: "ALERT", drawer: DRAWER, on: false }, LAYOUT, PHASE);
    expect(resolveView(off, LAYOUT, PHASE)[OPENER_INDEX]).toEqual({ kind: "scene" });
  });

  it("an unavailable opener stays a scene cell while its drawer alerts", () => {
    expect(resolveView(ALERTING, LAYOUT, 1)[OPENER_INDEX]).toEqual({ kind: "scene" });
    expect(route(ALERTING, { type: "PRESS", pos: OPENER }, LAYOUT, 1)[0]).toBe(ALERTING);
  });

  it("idle views are unchanged by alerts", () => {
    const idle: RouterState = { mode: "idle", drawer: null, alerts: [DRAWER] };
    expect(resolveView(idle, LAYOUT, PHASE)).toEqual(resolveView(INITIAL_ROUTER_STATE, LAYOUT, PHASE));
  });

  it("a press opens the drawer and BACK returns to the alerting working screen", () => {
    expect(route(WORKING, { type: "PRESS", pos: OPENER }, LAYOUT, PHASE)[0]).toBe(WORKING);
    const [open] = route(ALERTING, { type: "PRESS", pos: OPENER }, LAYOUT, PHASE);
    expect(open).toEqual({ mode: "working", drawer: DRAWER, alerts: [DRAWER] });
    const [back] = route(open, { type: "PRESS", pos: BACK }, LAYOUT, PHASE);
    expect(back).toEqual(ALERTING);
  });

  it("WORK_END and WORK_START keep alerts; an open drawer stays open when its alert ends", () => {
    const [idle] = route(ALERTING, { type: "WORK_END" }, LAYOUT, PHASE);
    expect(idle).toEqual({ mode: "idle", drawer: null, alerts: [DRAWER] });
    const [working] = route(idle, { type: "WORK_START" }, LAYOUT, PHASE);
    expect(working).toEqual(ALERTING);
    const open: RouterState = { mode: "working", drawer: DRAWER, alerts: [DRAWER] };
    const [after] = route(open, { type: "ALERT", drawer: DRAWER, on: false }, LAYOUT, PHASE);
    expect(after).toEqual({ mode: "working", drawer: DRAWER });
  });
});

describe("ContributionHost.setAlert (X5)", () => {
  it("dispatches once per change", () => {
    const calls: string[] = [];
    const store: ContributionHostStore = {
      getSnapshot: () => ({ epoch: 0 }),
      closeDrawer: () => {},
      setAlert: (d, on) => calls.push(`${d}:${on}`),
    };
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    const host = new ContributionHost({ registry, store });
    host.setAlert(DRAWER, false);
    host.setAlert(DRAWER, true);
    host.setAlert(DRAWER, true);
    host.setAlert(DRAWER, false);
    host.setAlert(DRAWER, false);
    expect(calls).toEqual([`${DRAWER}:true`, `${DRAWER}:false`]);
  });

  it("works with a store that has no setAlert", () => {
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    const host = new ContributionHost({ registry, store: { getSnapshot: () => ({ epoch: 0 }), closeDrawer: () => {} } });
    expect(() => host.setAlert(DRAWER, true)).not.toThrow();
  });
});

function page(): KeyDef[] {
  const p: KeyDef[] = [back(DRAWER), custom("kiro-cli.a", "A", { phase: 2 })];
  while (p.length < 15) p.push(empty(`${DRAWER}.empty-${p.length}`));
  return p;
}

/** Store, renderer, scheduler and host wired like plugin.ts, with every call logged in order. */
function setup() {
  const events: string[] = [];
  const surfaces: OpenerSurface[] = [];
  const drawers = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
  drawers.contributeDrawer({
    drawer: DRAWER,
    page: page(),
    onPress: () => ({ feedback: "ok" }),
    onShow: () => events.push("onShow"),
    onHide: () => events.push("onHide"),
    onOpenerShow: (surface) => {
      events.push("onOpenerShow");
      surfaces.push(surface);
    },
    onOpenerHide: () => events.push("onOpenerHide"),
  });
  const layout = drawers.freeze();
  const keys = new KeyRegistry();
  const keyTicks: (() => void)[] = [];
  const setImage = (pos: Pos, image: string): Promise<void> => {
    events.push(`img:${posIndex(pos)}:${image}`);
    return Promise.resolve();
  };
  const renderer = new Renderer({
    deck: { setImage, setTitle: () => Promise.resolve() },
    registry: keys,
    layout,
    phase: PHASE,
    library,
    getMood: () => "normal",
    imageFor: (key, available) => ({ image: `${key.id}:${available}`, title: "" }),
    contribution: (id) => drawers.contribution(id),
    keyClock: {
      setInterval: (fn) => {
        keyTicks.push(fn);
        return keyTicks.length - 1;
      },
      clearInterval: (h) => {
        events.push("key.clear");
        keyTicks[h as number] = () => {};
      },
    },
    logger: createSilentLogger(),
  });
  renderer.attachScheduler(
    createSceneScheduler({
      clock: { setInterval: () => 1, clearInterval: () => {} },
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
  const host = new ContributionHost({ registry: drawers, store, logger: createSilentLogger() });
  for (let i = 0; i < 15; i += 1) {
    keys.register(`k${i}`, posOfIndex(i));
    store.keyAppeared(posOfIndex(i));
  }
  renderer.applyView(store.getSnapshot().router);
  const tick = (): void => {
    for (const fn of [...keyTicks]) fn();
  };
  return { events, surfaces, store, host, renderer, tick };
}

const pulse = { intervalMs: 150, frame: (t: number) => `pulse:${t}` };
const openerImg = (image: string): string => `img:${OPENER_INDEX}:${image}`;

describe("opener surface (X3) and the alerting working screen", () => {
  it("opener hooks fire on home and on the alerting working screen and not elsewhere", () => {
    const { events, store, host } = setup();
    expect(events.filter((e) => e.startsWith("onOpener"))).toEqual(["onOpenerShow"]);
    events.length = 0;
    store.hookEvent({ type: "SUBMIT", id: "sess_1" }); // working, no alert
    expect(events.filter((e) => e.startsWith("onOpener"))).toEqual(["onOpenerHide"]);
    events.length = 0;
    host.setAlert(DRAWER, true);
    expect(events.filter((e) => e.startsWith("onOpener"))).toEqual(["onOpenerShow"]);
    expect(events).toContain(openerImg("home.kiro-cli:true"));
    events.length = 0;
    store.press(OPENER); // the drawer opens
    expect(store.getSnapshot().router.drawer).toBe(DRAWER);
    expect(events.filter((e) => e.startsWith("on"))).toEqual(["onOpenerHide", "onShow"]);
    events.length = 0;
    store.press(BACK);
    expect(store.getSnapshot().router).toEqual(ALERTING);
    expect(events.filter((e) => e.startsWith("on"))).toEqual(["onHide", "onOpenerShow"]);
    events.length = 0;
    host.setAlert(DRAWER, false);
    expect(events.filter((e) => e.startsWith("onOpener"))).toEqual(["onOpenerHide"]);
    expect(events.some((e) => e.startsWith(`img:${OPENER_INDEX}:`))).toBe(false);
  });

  it("an alert change off the working screen does not redraw the view", () => {
    const { events, host, store } = setup();
    events.length = 0;
    const epoch = store.getSnapshot().epoch;
    host.setAlert(DRAWER, true);
    expect(store.getSnapshot().epoch).toBe(epoch);
    expect(events).toEqual([]);
  });

  it("the opener animation stops before the next view draws, and the press works during it", async () => {
    const { events, surfaces, store, tick, renderer } = setup();
    surfaces[0]!.play(pulse);
    await Promise.resolve(); // the first frame's write settles before the next tick
    tick();
    expect(events).toContain(openerImg("pulse:0"));
    expect(events).toContain(openerImg("pulse:1"));
    const live = surfaces[0]!;
    events.length = 0;
    store.press(OPENER);
    expect(store.getSnapshot().router.drawer).toBe(DRAWER);
    const firstDraw = events.findIndex((e) => e.startsWith("img:"));
    expect(events.indexOf("key.clear")).toBeLessThan(firstDraw);
    expect(events.indexOf("onOpenerHide")).toBeLessThan(firstDraw);
    expect(live.isLive()).toBe(false);
    events.length = 0;
    tick();
    live.play(pulse);
    live.stop();
    expect(events).toEqual([]);
    expect(renderer.keyAnimator.isPlaying("home.kiro-cli")).toBe(false);
  });

  it("stop() redraws the opener's normal image", () => {
    const { events, surfaces } = setup();
    surfaces[0]!.play(pulse);
    events.length = 0;
    surfaces[0]!.stop();
    expect(events.filter((e) => e.startsWith("img:"))).toEqual([openerImg("home.kiro-cli:true")]);
  });
});
