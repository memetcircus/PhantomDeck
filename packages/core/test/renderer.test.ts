import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { KeyRegistry } from "../src/key-registry";
import { Renderer } from "../src/renderer";
import { createSceneScheduler } from "../src/scene/scheduler";
import { sceneFrame } from "../src/scene/library";
import type { SceneLibrary } from "../src/scene/library";
import { createSilentLogger } from "../src/logger";
import { LAYOUT } from "../src/layout/deck-layout";
import { DRAWER_IDS, isKeyAvailable, posIndex, posOfIndex } from "../src/layout/types";
import type { Pos } from "../src/layout/types";
import type { RouterState } from "../src/router/types";
import { resolveView } from "../src/router/view";
import type { Mood } from "../src/store";

const PHASE = 1;
const COUNTS: Record<Mood, number> = { normal: 3, worried: 2, onfire: 4 };
const library: SceneLibrary = {
  frameCount: (m) => COUNTS[m],
  tile: (m, r, c, f) => `tile:${m}:${sceneFrame(f, COUNTS[m])}:${r}:${c}`,
  preload: () => {},
};

function setup() {
  const registry = new KeyRegistry();
  const mood = { value: "normal" as Mood };
  const calls: { pos: Pos; image: string; epoch: number }[] = [];
  const titles: string[] = [];
  const events: string[] = [];
  let cb: (() => void) | undefined;
  const renderer: Renderer = new Renderer({
    deck: {
      setImage: (pos, image) => {
        events.push(`image:${image}`);
        calls.push({ pos, image, epoch: renderer.epoch });
        return Promise.resolve();
      },
      setTitle: (_pos, title) => {
        titles.push(title);
        return Promise.resolve();
      },
    },
    registry,
    layout: LAYOUT,
    phase: PHASE,
    library,
    getMood: () => mood.value,
    imageFor: (key, available) => ({ image: `img:${key.id}:${available}`, title: "" }),
  });
  const scheduler = createSceneScheduler({
    clock: {
      setInterval: (fn) => ((cb = fn), 1),
      clearInterval: () => {
        events.push("scheduler.stop");
        cb = undefined;
      },
    },
    library,
    deck: {
      setImage: (pos, image) => {
        events.push(`image:${image}`);
        calls.push({ pos, image, epoch: renderer.epoch });
        return Promise.resolve();
      },
    },
    getView: () => renderer.getView(),
    getMood: () => mood.value,
    logger: createSilentLogger(),
  });
  renderer.attachScheduler(scheduler);
  const registerAll = () => {
    for (let i = 0; i < 15; i += 1) registry.register(`k${i}`, posOfIndex(i));
  };
  return { registry, renderer, scheduler, mood, calls, titles, events, registerAll, fire: () => cb?.() };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const IDLE: RouterState = { mode: "idle", drawer: null };
const WORKING: RouterState = { mode: "working", drawer: null };
const stateArb: fc.Arbitrary<RouterState> = fc.record({
  mode: fc.constantFrom("idle", "working"),
  drawer: fc.constantFrom(null, ...DRAWER_IDS),
}) as fc.Arbitrary<RouterState>;

const resting = (state: RouterState, index: number): string => {
  const cell = resolveView(state, LAYOUT, PHASE)[index];
  if (cell?.kind !== "key") throw new Error("not a key cell");
  return `img:${cell.key.id}:${isKeyAvailable(cell.key, PHASE)}`;
};

describe("renderer", () => {
  it("clears the title of every key cell it draws", () => {
    const t = setup();
    t.registerAll();
    t.renderer.applyView(IDLE);
    expect(t.titles.length).toBe(15);
    expect(t.titles.every((x) => x === "")).toBe(true);
  });

  it("starts the scheduler from scene cells and stops it when they are gone", () => {
    const t = setup();
    t.registerAll();
    t.renderer.applyView(WORKING);
    expect(t.scheduler.isRunning()).toBe(true);
    t.renderer.applyView(IDLE);
    expect(t.scheduler.isRunning()).toBe(false);
  });

  it("stops the scheduler before restoring the first idle key image", () => {
    const t = setup();
    t.registerAll();
    t.renderer.applyView(WORKING);
    t.events.length = 0;

    t.renderer.applyView(IDLE);

    const stopIndex = t.events.indexOf("scheduler.stop");
    const restoreIndex = t.events.findIndex((event) => event.startsWith("image:img:"));
    expect(stopIndex).toBeGreaterThanOrEqual(0);
    expect(restoreIndex).toBeGreaterThan(stopIndex);
  });

  it("cancels the scene run without changing the current view state", () => {
    const t = setup();
    t.registerAll();
    t.renderer.applyView(WORKING);
    const beforeCancel = t.calls.length;

    t.renderer.cancelAnimation();
    t.renderer.renderPosition({ row: 0, col: 0 });
    t.scheduler.tick();

    expect(t.scheduler.isRunning()).toBe(false);
    expect(t.calls).toHaveLength(beforeCancel);
    expect(t.renderer.getView().sceneCells.length).toBeGreaterThan(0);
  });

  it("keeps idle restoration authoritative after deferred old scene writes resolve", async () => {
    const registry = new KeyRegistry();
    const requests: { pos: Pos; image: string; resolve: () => void }[] = [];
    const finalImages = new Map<number, string>();
    let renderer!: Renderer;
    const setImage = (pos: Pos, image: string): Promise<void> => {
      let resolveRequest!: () => void;
      const completion = new Promise<void>((resolve) => {
        resolveRequest = () => {
          finalImages.set(posIndex(pos), image);
          resolve();
        };
      });
      requests.push({ pos, image, resolve: resolveRequest });
      return completion;
    };
    renderer = new Renderer({
      deck: { setImage, setTitle: () => Promise.resolve() },
      registry,
      layout: LAYOUT,
      phase: PHASE,
      library,
      getMood: () => "normal",
      imageFor: (key, available) => ({ image: `img:${key.id}:${available}`, title: "" }),
    });
    const scheduler = createSceneScheduler({
      clock: { setInterval: () => 1, clearInterval: () => {} },
      library,
      deck: { setImage },
      getView: () => renderer.getView(),
      getMood: () => "normal",
      logger: createSilentLogger(),
    });
    renderer.attachScheduler(scheduler);
    for (let index = 0; index < 15; index += 1) registry.register(`key-${index}`, posOfIndex(index));

    renderer.applyView(WORKING);
    const sceneRequests = requests.slice();
    renderer.cancelAnimation();
    renderer.applyView(IDLE);
    const restoreRequests = requests.slice(sceneRequests.length);
    expect(restoreRequests.every((request) => !request.image.startsWith("tile:"))).toBe(true);

    for (const request of sceneRequests) request.resolve();
    for (const request of restoreRequests) request.resolve();
    await flush();

    for (let index = 0; index < 15; index += 1) expect(finalImages.get(index)).toBe(resting(IDLE, index));
    expect(requests.slice(sceneRequests.length).some((request) => request.image.startsWith("tile:"))).toBe(false);
  });

  it("stops the scene before restoring drawer keys", () => {
    const t = setup();
    t.registerAll();
    t.renderer.applyView(WORKING);
    t.events.length = 0;

    t.renderer.applyView({ mode: "working", drawer: "git" });

    const stopIndex = t.events.indexOf("scheduler.stop");
    const firstImageIndex = t.events.findIndex((event) => event.startsWith("image:"));
    expect(stopIndex).toBeGreaterThanOrEqual(0);
    expect(firstImageIndex).toBeGreaterThan(stopIndex);
    expect(t.events.slice(firstImageIndex).some((event) => event.startsWith("image:tile:"))).toBe(false);
  });

  // Validates: Requirements 4.3, 14.9
  it("SC-3: after any run and a re-render, each key shows its Resting image", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(stateArb, { minLength: 1, maxLength: 8 }),
        stateArb.filter((s) => s.mode === "idle" || s.drawer !== null),
        fc.array(fc.constantFrom<Mood>("normal", "worried", "onfire"), { maxLength: 4 }),
        async (states, final, moods) => {
          const t = setup();
          t.registerAll();
          for (const s of states) {
            t.renderer.applyView(s);
            for (const m of moods) {
              t.mood.value = m;
              await flush();
              t.fire();
            }
          }
          t.renderer.applyView(final);
          await flush();
          t.fire();
          const last = new Map<number, string>();
          for (const c of t.calls) last.set(c.pos.row * 5 + c.pos.col, c.image);
          for (let i = 0; i < 15; i += 1) expect(last.get(i)).toBe(resting(final, i));
        },
      ),
    );
  });

  // Validates: Requirements 14.9
  it("SC-4: no image is issued after the stop", async () => {
    const t = setup();
    t.registerAll();
    t.renderer.applyView(WORKING);
    await flush();
    t.renderer.applyView(IDLE);
    const n = t.calls.length;
    await flush();
    t.fire();
    t.scheduler.tick();
    expect(t.calls.length).toBe(n);
    expect(t.calls.every((c) => c.epoch <= t.renderer.epoch)).toBe(true);
  });

  // Validates: Requirements 4.3, 14.9
  it("SC-7: no scene image after a drawer opens over the working screen", async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...DRAWER_IDS), fc.integer({ min: 0, max: 4 }), async (drawer, ticks) => {
        const t = setup();
        t.registerAll();
        t.renderer.applyView(WORKING);
        for (let i = 0; i < ticks; i += 1) {
          await flush();
          t.fire();
        }
        const before = t.calls.length;
        t.renderer.applyView({ mode: "working", drawer });
        await flush();
        t.fire();
        t.scheduler.tick();
        const after = t.calls.slice(before);
        expect(after.some((c) => c.image.startsWith("tile:"))).toBe(false);
        expect(t.scheduler.isRunning()).toBe(false);
      }),
    );
  });

  // Validates: Requirements 4.7, 14.10
  it("SC-8: a key that appears during a scene shows a scene tile", async () => {
    const t = setup();
    const stop = LAYOUT.home.findIndex((k) => k.id === "home.stop");
    for (let i = 0; i < 15; i += 1) if (i !== 3) t.registry.register(`k${i}`, posOfIndex(i));
    t.renderer.applyView(WORKING);
    await flush();
    t.fire();
    const before = t.calls.length;
    t.registry.register("k3", posOfIndex(3));
    t.renderer.renderPosition(posOfIndex(3));
    const drawn = t.calls.slice(before);
    expect(drawn).toHaveLength(1);
    expect(drawn[0]?.image.startsWith("tile:")).toBe(true);
    // The Stop position keeps its key image.
    t.renderer.renderPosition(posOfIndex(stop));
    expect(t.calls[t.calls.length - 1]?.image).toBe(resting(WORKING, stop));
  });

  // Validates: Requirements 4.7, 14.10
  it("SC-8: a key that appears after the scene shows its Resting image", async () => {
    const t = setup();
    for (let i = 0; i < 14; i += 1) t.registry.register(`k${i}`, posOfIndex(i));
    t.renderer.applyView(WORKING);
    await flush();
    t.renderer.applyView(IDLE);
    const before = t.calls.length;
    t.registry.register("k14", posOfIndex(14));
    t.renderer.renderPosition(posOfIndex(14));
    const drawn = t.calls.slice(before);
    expect(drawn).toHaveLength(1);
    expect(drawn[0]?.image).toBe(resting(IDLE, 14));
  });
});
