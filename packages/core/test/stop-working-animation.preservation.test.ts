import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { KeyRegistry } from "../src/key-registry";
import { ACTION_IDS, posIndex, posOfIndex } from "../src/layout/types";
import type { Pos } from "../src/layout/types";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { LAYOUT } from "../src/layout/deck-layout";
import { createSilentLogger } from "../src/logger";
import { Renderer } from "../src/renderer";
import { route } from "../src/router/router";
import type { RouterState } from "../src/router/types";
import { sceneFrame } from "../src/scene/library";
import type { SceneLibrary } from "../src/scene/library";
import { createSceneScheduler } from "../src/scene/scheduler";
import { createStopFlow, createStopHandlers } from "../src/flows/stop";
import { DeckStore } from "../src/store";
import type { Mood, RunEffect, StoreSnapshot } from "../src/store";

/** **Property 2: Preservation** - Non-buggy Stop and working-state behavior. */

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const IDLE: RouterState = { mode: "idle", drawer: null };
const WORKING: RouterState = { mode: "working", drawer: null };
const MOODS: Mood[] = ["normal", "worried", "onfire"];
const COUNTS: Record<Mood, number> = { normal: 5, worried: 4, onfire: 6 };

const sceneLibrary = (missing: (mood: Mood) => boolean = () => false): SceneLibrary => ({
  frameCount: (mood) => COUNTS[mood],
  tile: (mood, row, col, frame) => missing(mood)
    ? undefined
    : `tile:${mood}:${sceneFrame(frame, COUNTS[mood])}:${row}:${col}`,
  preload: () => {},
});

function allKeys(registry: KeyRegistry): void {
  for (let index = 0; index < 15; index += 1) {
    registry.register(`key-${index}`, posOfIndex(index));
  }
}

function createRenderedStore(timeoutMs = 100): {
  store: DeckStore;
  renderer: Renderer;
  scheduler: ReturnType<typeof createSceneScheduler>;
  calls: { pos: Pos; image: string }[];
  effects: RunEffect[];
  advance(ms: number): void;
} {
  let now = 1000;
  let store!: DeckStore;
  let renderer!: Renderer;
  const calls: { pos: Pos; image: string }[] = [];
  const effects: RunEffect[] = [];
  const keyRegistry = new KeyRegistry();
  allKeys(keyRegistry);
  const drawerRegistry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });

  store = new DeckStore({
    registry: drawerRegistry,
    phase: 1,
    now: () => now,
    work: { inactivityTimeoutMs: timeoutMs },
    onEffect: (effect) => effects.push(effect),
    onChange: (snapshot: StoreSnapshot) => renderer.applyView(snapshot.router),
  });

  renderer = new Renderer({
    deck: {
      setImage: (pos, image) => {
        calls.push({ pos, image });
        return Promise.resolve();
      },
      setTitle: () => Promise.resolve(),
    },
    registry: keyRegistry,
    layout: LAYOUT,
    phase: 1,
    library: sceneLibrary(),
    getMood: () => store.getSnapshot().mood,
    imageFor: (key, available) => ({ image: `resting:${key.id}:${available}`, title: "" }),
  });

  const scheduler = createSceneScheduler({
    clock: { setInterval: () => 1, clearInterval: () => {} },
    library: sceneLibrary(),
    deck: { setImage: (pos, image) => {
      calls.push({ pos, image });
      return Promise.resolve();
    } },
    getView: () => renderer.getView(),
    getMood: () => store.getSnapshot().mood,
    logger: createSilentLogger(),
  });
  renderer.attachScheduler(scheduler);

  return {
    store,
    renderer,
    scheduler,
    calls,
    effects,
    advance: (ms) => { now += ms; },
  };
}

type SchedulerFixture = ReturnType<typeof createSchedulerFixture>;

function createSchedulerFixture(options: {
  cells?: Pos[];
  library?: SceneLibrary;
  setImage?: (pos: Pos, image: string) => Promise<void>;
} = {}) {
  const view = { epoch: 0, sceneCells: options.cells ?? [] as Pos[] };
  const mood = { value: "normal" as Mood };
  const calls: { pos: Pos; image: string; epoch: number }[] = [];
  const warnings: string[] = [];
  let intervalCallback: (() => void) | undefined;
  const library = options.library ?? sceneLibrary();
  const deck = {
    setImage: options.setImage ?? ((pos: Pos, image: string) => {
      calls.push({ pos, image, epoch: view.epoch });
      return Promise.resolve();
    }),
  };
  const scheduler = createSceneScheduler({
    clock: {
      setInterval: (callback) => {
        intervalCallback = callback;
        return 1;
      },
      clearInterval: () => {
        intervalCallback = undefined;
      },
    },
    library,
    deck,
    getView: () => view,
    getMood: () => mood.value,
    logger: {
      debug: () => {},
      info: () => {},
      warn: (message) => warnings.push(message),
      error: () => {},
    },
  });
  return {
    view,
    mood,
    calls,
    warnings,
    scheduler,
    fire: () => intervalCallback?.(),
  };
}

const cellArbitrary = fc.record({
  row: fc.integer({ min: -1, max: 3 }),
  col: fc.integer({ min: -1, max: 5 }),
}) as fc.Arbitrary<Pos>;

type SchedulerStep =
  | { type: "start" }
  | { type: "tick" }
  | { type: "resolve-pending" }
  | { type: "mood"; mood: Mood }
  | { type: "view"; cells: Pos[]; epoch: number }
  | { type: "live-key"; index: number };

const schedulerStepArbitrary: fc.Arbitrary<SchedulerStep> = fc.oneof(
  fc.constant({ type: "start" as const }),
  fc.constant({ type: "tick" as const }),
  fc.constant({ type: "resolve-pending" as const }),
  fc.constantFrom(...MOODS).map((mood) => ({ type: "mood" as const, mood })),
  fc.record({
    cells: fc.array(cellArbitrary, { maxLength: 8 }),
    epoch: fc.integer({ min: 0, max: 20 }),
  }).map(({ cells, epoch }) => ({ type: "view" as const, cells, epoch })),
  fc.integer({ min: 0, max: 14 }).map((index) => ({ type: "live-key" as const, index })),
);

function distinctGridCells(cells: readonly Pos[]): Pos[] {
  const seen = new Set<number>();
  return cells.filter((pos) => {
    if (!Number.isInteger(pos.row) || !Number.isInteger(pos.col)
      || pos.row < 0 || pos.row > 2 || pos.col < 0 || pos.col > 4) return false;
    const index = posIndex(pos);
    if (seen.has(index)) return false;
    seen.add(index);
    return true;
  });
}

describe("Stop working animation preservation baseline", () => {
  it("preserves hook-driven start and agent-stop restoration without a key Stop", () => {
    const t = createRenderedStore();

    t.store.hookEvent({ type: "SUBMIT", id: "sess_hook" });

    expect(t.store.getSnapshot().router).toEqual(WORKING);
    expect(t.scheduler.isRunning()).toBe(true);
    expect(t.calls.filter((call) => call.image.startsWith("tile:"))).toHaveLength(14);

    const callsBeforeEnd = t.calls.length;
    t.store.hookEvent({ type: "STOP_HOOK", id: "sess_hook" });

    expect(t.store.getSnapshot().router).toEqual(IDLE);
    expect(t.scheduler.isRunning()).toBe(false);
    expect(t.calls.slice(callsBeforeEnd).filter((call) => call.image.startsWith("resting:"))).toHaveLength(15);
  });

  it("preserves timeout-driven end behavior and home restoration without a key Stop", () => {
    const t = createRenderedStore(100);
    t.store.hookEvent({ type: "SUBMIT", id: "sess_timeout" });
    expect(t.scheduler.isRunning()).toBe(true);

    const callsBeforeEnd = t.calls.length;
    t.advance(100);
    t.store.tick();

    expect(t.store.getSnapshot().router).toEqual(IDLE);
    expect(t.scheduler.isRunning()).toBe(false);
    expect(t.calls.slice(callsBeforeEnd).filter((call) => call.image.startsWith("resting:"))).toHaveLength(15);
  });

  /** **Validates: Requirements 3.1, 3.2, 3.3** */
  it("preserves live-key routing for every phase and grid position", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(1, 2),
        fc.integer({ min: 0, max: 14 }),
        (phase, index) => {
          const state: RouterState = { mode: "working", drawer: null };
          const key = LAYOUT.home[index];
          const [next, effect] = route(state, { type: "PRESS", pos: posOfIndex(index) }, LAYOUT, phase);

          if (key?.id === "home.stop") {
            expect(next).toEqual(state);
            expect(effect).toEqual({ type: "RUN", action: "stop" });
          } else if (key?.id === "home.sessions" && phase === 2) {
            expect(next).toEqual({ mode: "working", drawer: "sessions" });
            expect(effect).toBeNull();
          } else {
            expect(next).toEqual(state);
            expect(effect).toBeNull();
          }
        },
      ),
    );
  });

  it("preserves IDE Stop as one STOP_KEY release with no cancellation shortcut", async () => {
    const events: string[] = [];
    const store = {
      getSnapshot: () => ({ workActive: true }),
      stopKey: () => { events.push("STOP_KEY"); },
    };
    const flow = createStopFlow({ store, handlers: createStopHandlers(store) });

    await expect(flow.run()).resolves.toEqual({ feedback: "ignored" });
    expect(events).toEqual(["STOP_KEY"]);
  });

  it("preserves CLI Stop as one configured session/cancel operation", async () => {
    const events: string[] = [];
    const store = {
      getSnapshot: () => ({ workActive: true }),
      stopKey: () => { events.push("unexpected-IDE-STOP_KEY"); },
    };
    const flow = createStopFlow({
      store,
      source: "cli",
      handlers: {
        cli: async () => { events.push("session/cancel"); },
      },
    });

    await expect(flow.run()).resolves.toEqual({ feedback: "ignored" });
    expect(events).toEqual(["session/cancel"]);
  });

  it("preserves idle Stop feedback without a handler or scheduler start", async () => {
    const events: string[] = [];
    const flow = createStopFlow({
      store: {
        getSnapshot: () => ({ workActive: false }),
        stopKey: () => { events.push("STOP_KEY"); },
      },
      handlers: {
        ide: () => { events.push("ide-handler"); },
        cli: () => { events.push("cli-handler"); },
      },
    });

    await expect(flow.run()).resolves.toEqual({ feedback: "alert" });
    expect(events).toEqual([]);
  });

  /** **Validates: Requirements 14.2, 14.5, 14.8, 14.9** */
  it("preserves scheduler outcomes across generated pre-boundary event interleavings", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(schedulerStepArbitrary, { maxLength: 30 }),
        async (steps) => {
          const t = createSchedulerFixture({ cells: [{ row: 0, col: 0 }, { row: 1, col: 1 }] });
          let running = false;
          let frame = 0;

          for (const step of steps) {
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
            const beforeCalls = t.calls.length;
            let expectedTickFrame: number | undefined;

            switch (step.type) {
              case "start":
                if (!running) {
                  running = true;
                  expectedTickFrame = 0;
                  frame = 1;
                }
                t.scheduler.start();
                break;
              case "tick":
                if (running) {
                  expectedTickFrame = frame;
                  frame += 1;
                }
                t.scheduler.tick();
                break;
              case "resolve-pending":
                break;
              case "mood":
                t.mood.value = step.mood;
                break;
              case "view":
                t.view.epoch = step.epoch;
                t.view.sceneCells = step.cells;
                break;
              case "live-key":
                // A live-key event is routed outside the scheduler and must not alter it.
                break;
            }

            await new Promise<void>((resolve) => setTimeout(resolve, 0));
            if (expectedTickFrame !== undefined) {
              const expectedCells = distinctGridCells(t.view.sceneCells);
              const batch = t.calls.slice(beforeCalls);
              expect(batch).toHaveLength(expectedCells.length);
              expect(batch.map((call) => call.image)).toEqual(expectedCells.map((pos) =>
                `tile:${t.mood.value}:${sceneFrame(expectedTickFrame, COUNTS[t.mood.value])}:${pos.row}:${pos.col}`));
            } else {
              expect(t.calls.slice(beforeCalls)).toHaveLength(0);
            }
            expect(t.scheduler.frame()).toBe(frame);
            expect(t.scheduler.isRunning()).toBe(running);
          }
        },
      ),
      { numRuns: 40 },
    );
  });

  it("preserves one missing-tile warning per mood while retaining current images", async () => {
    const t = createSchedulerFixture({
      cells: [{ row: 0, col: 0 }],
      library: sceneLibrary((mood) => mood === "normal"),
    });

    t.scheduler.start();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    t.fire();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    t.mood.value = "worried";
    t.fire();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    t.mood.value = "normal";
    t.fire();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]?.image).toBe("tile:worried:2:0:0");
    expect(t.warnings).toHaveLength(1);
  });

  it("preserves attempts on other cells after one synchronous deck write fails", () => {
    const attempted: Pos[] = [];
    const t = createSchedulerFixture({
      cells: [{ row: 0, col: 0 }, { row: 0, col: 1 }, { row: 0, col: 2 }],
      setImage: (pos) => {
        attempted.push(pos);
        if (pos.col === 0) throw new Error("injected deck failure");
        return Promise.resolve();
      },
    });

    t.scheduler.start();

    expect(attempted).toEqual([
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 0, col: 2 },
    ]);
    expect(t.scheduler.frame()).toBe(1);
  });
});
