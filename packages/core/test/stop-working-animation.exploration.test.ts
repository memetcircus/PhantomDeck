import { describe, expect, it } from "vitest";
import { KeyRegistry } from "../src/key-registry";
import { LAYOUT } from "../src/layout/deck-layout";
import { posOfIndex, type Pos } from "../src/layout/types";
import { Renderer } from "../src/renderer";
import { createSilentLogger } from "../src/logger";
import type { SceneLibrary } from "../src/scene/library";
import { createSceneScheduler } from "../src/scene/scheduler";
import { sceneFrame } from "../src/scene/library";
import { createStopFlow, createStopHandlers } from "../src/flows/stop";
import type { Mood } from "../src/store";

const IDLE = { mode: "idle" as const, drawer: null };
const WORKING = { mode: "working" as const, drawer: null };
const COUNTS: Record<Mood, number> = { normal: 3, worried: 2, onfire: 4 };

const library: SceneLibrary = {
  frameCount: (mood) => COUNTS[mood],
  tile: (mood, row, col, frame) => `tile:${mood}:${sceneFrame(frame, COUNTS[mood])}:${row}:${col}`,
  preload: () => {},
};

type StopAnimationAttempt = {
  workActive: boolean;
  workingSceneVisible: boolean;
  sceneAnimationRunning: boolean;
  stopPressAccepted: boolean;
  sceneFrameWriteAfterStop: boolean;
  lateFrameCanOverwriteIdleRestore: boolean;
};

function isBugCondition(input: StopAnimationAttempt): boolean {
  return input.workActive
    && input.workingSceneVisible
    && input.sceneAnimationRunning
    && input.stopPressAccepted
    && (input.sceneFrameWriteAfterStop || input.lateFrameCanOverwriteIdleRestore);
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function deferredScheduler(cells: Pos[]) {
  const view = { epoch: 0, sceneCells: cells };
  const calls: { pos: Pos; image: string }[] = [];
  const resolvers: (() => void)[] = [];
  let intervalCallback: (() => void) | undefined;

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
    deck: {
      setImage: (pos, image) => {
        calls.push({ pos, image });
        return new Promise<void>((resolve) => resolvers.push(resolve));
      },
    },
    getView: () => view,
    getMood: () => "normal",
    logger: createSilentLogger(),
  });

  return {
    scheduler,
    view,
    calls,
    resolvers,
    fire: () => intervalCallback?.(),
  };
}

describe("Stop working animation bug-condition exploration", () => {
  it("exposes the late scene write that can overwrite the idle restore after accepted IDE Stop", async () => {
    const registry = new KeyRegistry();
    const requests: { pos: Pos; image: string; resolve: () => void }[] = [];
    const finalImages = new Map<number, string>();
    let renderer!: Renderer;

    const setImage = (pos: Pos, image: string): Promise<void> => new Promise((resolve) => {
      // DeckPort writes take effect when setImage is issued. The deferred promise
      // models transport completion and cannot roll back an already-issued write.
      finalImages.set(pos.row * 5 + pos.col, image);
      const request = {
        pos,
        image,
        resolve,
      };
      requests.push(request);
    });

    renderer = new Renderer({
      deck: {
        setImage,
        setTitle: () => Promise.resolve(),
      },
      registry,
      layout: LAYOUT,
      phase: 1,
      library,
      getMood: () => "normal",
      imageFor: (key, available) => ({ image: `resting:${key.id}:${available}`, title: "" }),
    });

    const scheduler = createSceneScheduler({
      clock: {
        setInterval: () => 1,
        clearInterval: () => {},
      },
      library,
      deck: { setImage },
      getView: () => renderer.getView(),
      getMood: () => "normal",
      logger: createSilentLogger(),
    });
    renderer.attachScheduler(scheduler);
    for (let index = 0; index < 15; index += 1) registry.register(`key-${index}`, posOfIndex(index));

    renderer.applyView(WORKING);
    const sceneAnimationWasRunning = scheduler.isRunning();
    const sceneRequestCount = requests.length;
    expect(sceneRequestCount).toBeGreaterThan(0);
    expect(sceneAnimationWasRunning).toBe(true);
    const sceneRequests = requests.slice(0, sceneRequestCount);

    const workingStore = {
      getSnapshot: () => ({ workActive: true }),
      stopKey: () => renderer.applyView(IDLE),
    };
    const stopFlow = createStopFlow({
      store: workingStore,
      handlers: createStopHandlers(workingStore),
    });

    await stopFlow.run();
    const restoreRequests = requests.slice(sceneRequestCount);
    expect(restoreRequests.some((request) => request.image.startsWith("resting:"))).toBe(true);

    for (const request of restoreRequests) request.resolve();
    for (const request of sceneRequests) request.resolve();
    await flush();

    const stopAttempt: StopAnimationAttempt = {
      workActive: true,
      workingSceneVisible: true,
      sceneAnimationRunning: sceneAnimationWasRunning,
      stopPressAccepted: true,
      sceneFrameWriteAfterStop: false,
      lateFrameCanOverwriteIdleRestore: [...finalImages.values()].some((image) => image.startsWith("tile:")),
    };

    // Expected to fail on the unfixed implementation: a deferred scene tile is final after idle restore.
    expect(isBugCondition(stopAttempt)).toBe(false);
  });

  it("exposes an extra same-tick scene write when the first write invokes the Stop boundary", () => {
    const view = {
      epoch: 0,
      sceneCells: [
        { row: 0, col: 0 },
        { row: 0, col: 1 },
        { row: 0, col: 2 },
      ] as Pos[],
    };
    const issued: Pos[] = [];
    let scheduler!: ReturnType<typeof createSceneScheduler>;

    scheduler = createSceneScheduler({
      clock: { setInterval: () => 1, clearInterval: () => {} },
      library,
      deck: {
        setImage: (pos) => {
          issued.push(pos);
          if (issued.length === 1) scheduler.stop();
          return Promise.resolve();
        },
      },
      getView: () => view,
      getMood: () => "normal",
      logger: createSilentLogger(),
    });

    scheduler.start();

    // Expected to fail on the unfixed implementation: the loop keeps issuing writes after Stop.
    expect(issued).toHaveLength(1);
  });

  it("exposes stale completion clearing pending for a restarted scheduler run", async () => {
    const fixture = deferredScheduler([{ row: 0, col: 0 }]);

    fixture.scheduler.start();
    expect(fixture.calls).toHaveLength(1);
    fixture.scheduler.stop();

    fixture.scheduler.start();
    expect(fixture.calls).toHaveLength(2);
    fixture.resolvers[0]?.();
    await flush();

    fixture.scheduler.tick();

    // Expected to fail on the unfixed implementation: old completion clears the new run's pending flag.
    expect(fixture.calls).toHaveLength(2);
  });

  it("keeps CLI cancellation owned by its configured source handler", async () => {
    const events: string[] = [];
    const store = {
      getSnapshot: () => ({ workActive: true }),
      stopKey: () => events.push("ide-stop-key"),
    };
    const stopFlow = createStopFlow({
      store,
      source: "cli",
      handlers: {
        cli: () => {
          events.push("session/cancel");
        },
      },
    });

    await stopFlow.run();

    expect(events).toEqual(["session/cancel"]);
    expect(events).not.toContain("ide-stop-key");
  });
});
