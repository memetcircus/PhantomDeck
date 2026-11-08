import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { createSceneScheduler } from "../src/scene/scheduler";
import type { SceneLibrary } from "../src/scene/library";
import { sceneFrame } from "../src/scene/library";
import type { Logger } from "../src/logger";
import type { Pos } from "../src/layout/types";
import type { Mood } from "../src/store";

const MOODS: Mood[] = ["normal", "worried", "onfire"];

function fakeLibrary(n: Record<Mood, number>, missing: (m: Mood) => boolean = () => false): SceneLibrary {
  return {
    frameCount: (m) => n[m],
    tile: (m, r, c, f) => (missing(m) ? undefined : `tile:${m}:${sceneFrame(f, n[m])}:${r}:${c}`),
    preload: () => {},
  };
}

function setup(opts: {
  cells: Pos[];
  library: SceneLibrary;
  instant?: boolean;
  mood?: { value: Mood };
}) {
  const view = { epoch: 0, sceneCells: opts.cells };
  const mood = opts.mood ?? { value: "normal" as Mood };
  const calls: { pos: Pos; image: string; epoch: number }[] = [];
  const resolvers: (() => void)[] = [];
  const warns: string[] = [];
  const logger: Logger = {
    debug() {},
    info() {},
    warn: (m) => void warns.push(m),
    error() {},
  };
  const deck = {
    setImage(pos: Pos, image: string): Promise<void> {
      calls.push({ pos, image, epoch: view.epoch });
      if (opts.instant ?? true) return Promise.resolve();
      return new Promise<void>((res) => resolvers.push(res));
    },
  };
  let cb: (() => void) | undefined;
  const clock = {
    setInterval: (fn: () => void) => ((cb = fn), 1),
    clearInterval: () => {
      cb = undefined;
    },
  };
  const scheduler = createSceneScheduler({
    clock,
    library: opts.library,
    deck,
    getView: () => view,
    getMood: () => mood.value,
    logger,
  });
  return { scheduler, view, mood, calls, resolvers, warns, fire: () => cb?.() };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

const cellArb = fc.record({
  row: fc.integer({ min: -1, max: 3 }),
  col: fc.integer({ min: -1, max: 5 }),
}) as fc.Arbitrary<Pos>;

describe("scene scheduler", () => {
  // Validates: Requirements 14.2
  it("SC-2: one image per distinct on-grid scene cell per tick, none off-grid", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(cellArb, { maxLength: 20 }), fc.integer({ min: 1, max: 4 }), async (cells, ticks) => {
        const t = setup({ cells, library: fakeLibrary({ normal: 3, worried: 2, onfire: 4 }) });
        t.scheduler.start();
        for (let i = 1; i < ticks; i += 1) {
          await flush();
          t.fire();
        }
        const onGrid = new Set(
          cells.filter((p) => p.row >= 0 && p.row <= 2 && p.col >= 0 && p.col <= 4).map((p) => p.row * 5 + p.col),
        );
        expect(t.calls.length).toBe(onGrid.size * ticks);
        for (const c of t.calls) {
          expect(onGrid.has(c.pos.row * 5 + c.pos.col)).toBe(true);
        }
      }),
    );
  });

  // Validates: Requirements 14.5
  it("SC-5: any interleaving of ticks and mood changes issues only tiles of some mood", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.oneof(fc.constant("tick" as const), fc.constantFrom(...MOODS)), { maxLength: 30 }),
        async (steps) => {
          const t = setup({
            cells: [{ row: 0, col: 1 }, { row: 2, col: 4 }],
            library: fakeLibrary({ normal: 6, worried: 5, onfire: 6 }),
          });
          t.scheduler.start();
          let expectedFrame = 1;
          for (const s of steps) {
            if (s === "tick") {
              await flush();
              t.fire();
              expectedFrame += 1;
            } else t.mood.value = s;
          }
          await flush();
          expect(t.scheduler.frame()).toBe(expectedFrame); // same counter across mood changes
          for (const c of t.calls) expect(c.image).toMatch(/^tile:(normal|worried|onfire):\d+:\d:\d$/);
        },
      ),
    );
  });

  // Validates: Requirements 14.5
  it("uses the new mood from the next tick with the continuing frame counter", async () => {
    const t = setup({ cells: [{ row: 0, col: 0 }], library: fakeLibrary({ normal: 6, worried: 5, onfire: 6 }) });
    t.scheduler.start(); // frame 0
    await flush();
    t.fire(); // frame 1
    await flush();
    t.mood.value = "worried";
    t.fire(); // frame 2
    expect(t.calls.map((c) => c.image)).toEqual(["tile:normal:0:0:0", "tile:normal:1:0:0", "tile:worried:2:0:0"]);
  });

  // Validates: Requirements 14.5
  it("a mood change issues no blank image, even when the new mood has a missing tile", async () => {
    const t = setup({
      cells: [{ row: 0, col: 0 }],
      library: fakeLibrary({ normal: 6, worried: 5, onfire: 6 }, (m) => m === "worried"),
    });
    t.scheduler.start();
    await flush();
    t.mood.value = "worried";
    t.fire();
    await flush();
    t.mood.value = "onfire";
    t.fire();
    await flush();
    expect(t.calls.map((c) => c.image)).toEqual(["tile:normal:0:0:0", "tile:onfire:2:0:0"]);
    expect(t.calls.every((c) => c.image.length > 0)).toBe(true);
    expect(t.scheduler.frame()).toBe(3);
  });
  // Validates: Requirements 14.8
  it("SC-6: a tick issues nothing while earlier writes are pending, and does not advance", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 10 }), async (skips) => {
        const t = setup({
          cells: [{ row: 0, col: 0 }, { row: 1, col: 1 }],
          library: fakeLibrary({ normal: 3, worried: 3, onfire: 3 }),
          instant: false,
        });
        t.scheduler.start();
        expect(t.calls.length).toBe(2);
        for (let i = 0; i < skips; i += 1) t.fire();
        expect(t.calls.length).toBe(2);
        expect(t.scheduler.frame()).toBe(1);
        t.resolvers.splice(0).forEach((r) => r());
        await flush();
        t.fire();
        expect(t.calls.length).toBe(4);
      }),
    );
  });

  // Validates: Requirements 14.6
  it("a missing tile issues no image (key keeps its image) and logs once per mood", async () => {
    const t = setup({
      cells: [{ row: 0, col: 0 }, { row: 0, col: 1 }],
      library: fakeLibrary({ normal: 2, worried: 2, onfire: 2 }, (m) => m === "normal"),
    });
    t.scheduler.start();
    for (let i = 0; i < 5; i += 1) {
      await flush();
      t.fire();
    }
    expect(t.calls.length).toBe(0);
    expect(t.warns.length).toBe(1);
  });

  // Validates: Requirements 14.9
  it("checks the epoch before each setImage and issues nothing after the view changes or the scene stops", async () => {
    const t = setup({
      cells: [{ row: 0, col: 0 }, { row: 0, col: 1 }, { row: 0, col: 2 }],
      library: fakeLibrary({ normal: 3, worried: 3, onfire: 3 }),
    });
    t.scheduler.start();
    await flush();
    expect(t.calls.length).toBe(3);
    // View change between ticks: the next tick reads the new epoch and still draws (new view).
    t.view.epoch += 1;
    t.view.sceneCells = [];
    t.fire();
    expect(t.calls.length).toBe(3);
    // Stop: no tick sets an image afterwards.
    t.view.sceneCells = [{ row: 0, col: 0 }];
    t.scheduler.stop();
    t.fire();
    t.scheduler.tick();
    expect(t.calls.length).toBe(3);
  });

  // Validates: Requirements 14.9
  it("aborts the loop when the epoch changes mid-tick", () => {
    const view = { epoch: 0, sceneCells: [{ row: 0, col: 0 }, { row: 0, col: 1 }, { row: 0, col: 2 }] as Pos[] };
    const issued: Pos[] = [];
    const s = createSceneScheduler({
      clock: { setInterval: () => 1, clearInterval: () => {} },
      library: fakeLibrary({ normal: 1, worried: 1, onfire: 1 }),
      deck: {
        setImage: (pos) => {
          issued.push(pos);
          view.epoch += 1; // the view changes right after the first write
          return Promise.resolve();
        },
      },
      getView: () => view,
      getMood: () => "normal",
      logger: { debug() {}, info() {}, warn() {}, error() {} },
    });
    s.start();
    expect(issued.length).toBe(1);
  });

  // Validates: Requirements 14.1, 14.11
  it("every start, including a restart after a stop, draws loop position 0 first; a mood change keeps the counter", async () => {
    const t = setup({ cells: [{ row: 0, col: 0 }], library: fakeLibrary({ normal: 6, worried: 5, onfire: 6 }) });
    t.scheduler.start();
    await flush();
    expect(t.calls.at(-1)!.image).toBe("tile:normal:0:0:0");
    t.fire();
    await flush();
    t.mood.value = "worried";
    t.fire();
    await flush();
    expect(t.scheduler.frame()).toBe(3);
    t.scheduler.stop(); // drawer opens
    t.scheduler.start(); // BACK
    await flush();
    expect(t.calls.at(-1)!.image).toBe("tile:worried:0:0:0");
    expect(t.scheduler.frame()).toBe(1);
  });
});
