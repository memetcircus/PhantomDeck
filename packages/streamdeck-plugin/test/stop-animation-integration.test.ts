import { describe, expect, it } from "vitest";
import {
  KeyRegistry,
  LAYOUT,
  Renderer,
  createSceneScheduler,
  createSilentLogger,
  sceneFrame,
  type Mood,
  type Pos,
  type SceneLibrary,
} from "@phantomdeck/core";
import { createStopComposition } from "../src/stop-composition";

const IDLE = { mode: "idle" as const, drawer: null };
const WORKING = { mode: "working" as const, drawer: null };
const COUNTS: Record<Mood, number> = { normal: 3, worried: 2, onfire: 4 };
const library: SceneLibrary = {
  frameCount: (mood) => COUNTS[mood],
  tile: (mood, row, col, frame) => `scene:${mood}:${sceneFrame(frame, COUNTS[mood])}:${row}:${col}`,
  preload: () => {},
};

interface Fixture {
  renderer: Renderer;
  scheduler: ReturnType<typeof createSceneScheduler>;
  events: string[];
  sceneImagesAfterBoundary(): string[];
  fire(): void;
}

function createFixture(): Fixture {
  const registry = new KeyRegistry();
  const events: string[] = [];
  let intervalCallback: (() => void) | undefined;
  let renderer!: Renderer;
  const setImage = (pos: Pos, image: string): Promise<void> => {
    events.push(`image:${image}:${pos.row}:${pos.col}`);
    return Promise.resolve();
  };
  const scheduler = createSceneScheduler({
    clock: {
      setInterval: (callback) => {
        intervalCallback = callback;
        return 1;
      },
      clearInterval: () => {
        events.push("scheduler.stop");
        intervalCallback = undefined;
      },
    },
    library,
    deck: { setImage },
    getView: () => renderer.getView(),
    getMood: () => "normal",
    logger: createSilentLogger(),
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
  renderer.attachScheduler(scheduler);
  for (let index = 0; index < 15; index += 1) registry.register(`key-${index}`, { row: Math.floor(index / 5) as 0 | 1 | 2, col: (index % 5) as 0 | 1 | 2 | 3 | 4 });
  renderer.applyView(WORKING);

  return {
    renderer,
    scheduler,
    events,
    fire: () => intervalCallback?.(),
    sceneImagesAfterBoundary: () => {
      const boundary = events.indexOf("animation.invalidate");
      return events.slice(boundary + 1).filter((event) => event.startsWith("image:scene:"));
    },
  };
}

describe("Stop animation composition", () => {
  it("invalidates before IDE release, restores home, and emits no post-stop frame", async () => {
    const fixture = createFixture();
    const store = {
      getSnapshot: () => ({ workActive: true }),
      stopKey: () => {
        fixture.renderer.applyView(IDLE);
        fixture.events.push("STOP_KEY");
      },
    };
    const flow = createStopComposition({
      store,
      cancelAnimation: () => {
        fixture.events.push("animation.invalidate");
        fixture.renderer.cancelAnimation();
      },
    });

    await expect(flow.run()).resolves.toEqual({ feedback: "ignored" });
    fixture.fire();

    const animationIndex = fixture.events.indexOf("animation.invalidate");
    const schedulerStopIndex = fixture.events.indexOf("scheduler.stop");
    const restoreIndex = fixture.events.findIndex(
      (event, index) => index > schedulerStopIndex && event.startsWith("image:resting:"),
    );
    const stopKeyIndex = fixture.events.indexOf("STOP_KEY");
    expect(animationIndex).toBeGreaterThanOrEqual(0);
    expect(schedulerStopIndex).toBeGreaterThan(animationIndex);
    expect(restoreIndex).toBeGreaterThan(schedulerStopIndex);
    expect(stopKeyIndex).toBeGreaterThan(restoreIndex);
    expect(fixture.scheduler.isRunning()).toBe(false);
    expect(fixture.sceneImagesAfterBoundary()).toEqual([]);
  });

  it("invalidates immediately before one real CLI session/cancel without IDE release substitution", async () => {
    const fixture = createFixture();
    const events = fixture.events;
    const store = {
      getSnapshot: () => ({ workActive: true }),
      stopKey: () => events.push("unexpected:STOP_KEY"),
    };
    const flow = createStopComposition({
      store,
      source: "cli",
      handlers: {
        cli: async () => {
          events.push(`session/cancel:${fixture.scheduler.isRunning() ? "running" : "stopped"}`);
          await Promise.resolve();
          events.push("session/cancel:complete");
        },
      },
      cancelAnimation: () => {
        events.push("animation.invalidate");
        fixture.renderer.cancelAnimation();
      },
    });

    await expect(flow.run()).resolves.toEqual({ feedback: "ignored" });
    fixture.fire();

    expect(events.filter((event) => event.startsWith("session/cancel:"))).toEqual([
      "session/cancel:stopped",
      "session/cancel:complete",
    ]);
    expect(events).not.toContain("unexpected:STOP_KEY");
    expect(events.indexOf("animation.invalidate")).toBeLessThan(events.indexOf("session/cancel:stopped"));
    expect(fixture.scheduler.isRunning()).toBe(false);
    expect(fixture.sceneImagesAfterBoundary()).toEqual([]);
  });
});
