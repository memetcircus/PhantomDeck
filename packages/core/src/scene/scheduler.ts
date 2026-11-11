/**
 * Scene scheduler (R14.2 to R14.6, R14.8, R14.9).
 * Animates the scene cells with `setImage` calls on an injected interval.
 * It never clears a key. It skips a tick while earlier writes are pending.
 * Each start/stop boundary advances a run generation so stale writes and completions cannot affect a later run.
 * Before every `setImage` it checks that the view epoch has not changed.
 */
import type { DeckPort } from "../deck-port";
import type { Pos } from "../layout/types";
import type { Logger } from "../logger";
import type { Mood } from "../store";
import { SCENE_FRAME_INTERVAL_MS } from "./constants";
import { SCENE_COLS, SCENE_ROWS, type SceneLibrary } from "./library";

export const DEFAULT_SCENE_INTERVAL_MS = SCENE_FRAME_INTERVAL_MS;

export interface SchedulerClock {
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface SchedulerView {
  epoch: number;
  sceneCells: readonly Pos[];
}

export interface SceneSchedulerOptions {
  clock: SchedulerClock;
  library: SceneLibrary;
  deck: Pick<DeckPort, "setImage">;
  getView(): SchedulerView;
  getMood(): Mood;
  logger: Logger;
  intervalMs?: number;
}

export interface SceneScheduler {
  /** Resets the frame counter to 0, starts the interval and runs the first tick now. No-op if running. */
  start(): void;
  /** Clears the interval. No further image is issued. */
  stop(): void;
  isRunning(): boolean;
  /** Runs one tick. Exposed for tests and for the first tick after start. */
  tick(): void;
  /** The frame the next tick will draw. */
  frame(): number;
}

const onGrid = (p: Pos): boolean =>
  Number.isInteger(p.row) && Number.isInteger(p.col) && p.row >= 0 && p.row < SCENE_ROWS && p.col >= 0 && p.col < SCENE_COLS;

export function createSceneScheduler(opts: SceneSchedulerOptions): SceneScheduler {
  const { clock, library, deck, getView, getMood, logger } = opts;
  const intervalMs = opts.intervalMs ?? DEFAULT_SCENE_INTERVAL_MS;
  let handle: unknown;
  let running = false;
  let frame = 0;
  let pending = false;
  let generation = 0;
  const loggedMissing = new Set<Mood>();

  const tick = (): void => {
    if (!running || pending) return; // R14.8: skip, never queue
    const tickGeneration = generation;
    const view = getView();
    const epoch = view.epoch;
    const mood = getMood();
    const writes: Promise<void>[] = [];
    const seen = new Set<number>();
    for (const pos of view.sceneCells) {
      if (!onGrid(pos)) continue; // R14.2
      const idx = pos.row * SCENE_COLS + pos.col;
      if (seen.has(idx)) continue;
      seen.add(idx);
      const img = library.tile(mood, pos.row, pos.col, frame);
      if (img === undefined) {
        // R14.6: keep the current image, log once per mood.
        if (!loggedMissing.has(mood)) {
          loggedMissing.add(mood);
          logger.warn(`scene tile missing for mood ${mood}; keeping the current image`);
        }
        continue;
      }
      if (!running || generation !== tickGeneration || getView().epoch !== epoch) break;
      try {
        writes.push(deck.setImage(pos, img).catch(() => undefined));
      } catch {
        // A synchronous failure of one key must not stop the others.
      }
    }
    frame += 1;
    if (writes.length > 0) {
      pending = true;
      const batchGeneration = tickGeneration;
      void Promise.all(writes).then(() => {
        if (running && generation === batchGeneration) pending = false;
      });
    }
  };

  return {
    start() {
      if (running) return;
      running = true;
      generation += 1;
      frame = 0;
      pending = false;
      handle = clock.setInterval(tick, intervalMs);
      tick();
    },
    stop() {
      generation += 1;
      if (!running) return;
      running = false;
      clock.clearInterval(handle);
      handle = undefined;
    },
    isRunning: () => running,
    tick,
    frame: () => frame,
  };
}
