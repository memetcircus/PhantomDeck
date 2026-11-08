/**
 * Health polling wired to the DeckStore (R9.7, R11.7, R12.7).
 * Polls only while the store reports `workActive`. The first read is scheduled
 * with a zero-delay timer so it never blocks the first scene frame. Growth of
 * the session file is reported as an `ACTIVITY` hook event. The mood applies
 * only while working and returns to `normal` when work ends.
 * No file contents are logged. Session ids are logged at debug level only.
 */
import { DEFAULT_THRESHOLDS, type Thresholds } from "../config/defaults";
import type { Logger } from "../logger";
import type { HookEvent, Mood, StoreSnapshot } from "../store";
import { moodFromHealth } from "./mood";
import type { FileStat, HealthReader } from "./reader";
import type { SessionLocator } from "./locator";

export const DEFAULT_POLL_INTERVAL_MS = 3000;

/** Timer port. Tests inject a fake clock. */
export interface PollTimer {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

/** The part of DeckStore the poller uses. */
export interface PollerStore {
  getSnapshot(): StoreSnapshot;
  hookEvent(event: HookEvent): void;
  setMood(mood: Mood): void;
}

export interface HealthPollerOptions {
  store: PollerStore;
  locator: SessionLocator;
  reader: HealthReader;
  /** Stat port, used only to detect file growth. */
  stat: (path: string) => FileStat | null;
  timer: PollTimer;
  intervalMs?: number;
  thresholds?: Readonly<Thresholds>;
  logger?: Logger;
}

export interface HealthPoller {
  /** Call from the store's `onChange` with the new snapshot. */
  onSnapshot(snapshot: StoreSnapshot): void;
  /** Stop all timers. */
  dispose(): void;
}

export function createHealthPoller(opts: HealthPollerOptions): HealthPoller {
  const { store, locator, reader, stat, timer, logger } = opts;
  const intervalMs = opts.intervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const thresholds = opts.thresholds ?? DEFAULT_THRESHOLDS;
  let interval: unknown = null;
  let first: unknown = null;
  let polling = false;
  /** Last seen size per file path, for growth detection. */
  const sizes = new Map<string, number>();

  /** Last logged line, so a steady value is logged once instead of every 3 s. Numbers only, no contents. */
  let lastLogged = "";
  function logHealth(health: { usage: number | null; media: number } | null, m: Mood): void {
    if (!logger || health === null) return;
    const line = `health: usage=${health.usage ?? "unknown"} media=${health.media} mood=${m}`;
    if (line === lastLogged) return;
    lastLogged = line;
    logger.debug(line);
  }

  function poll(): void {
    const snap = store.getSnapshot();
    if (!snap.workActive) return;
    const id = snap.healthSession;
    const located = id === null ? locator.locate() : locator.locate(id);
    if (located.kind !== "found") {
      store.setMood("normal");
      return;
    }
    const path = located.path;
    const st = stat(path);
    const prev = sizes.get(path);
    if (st) sizes.set(path, st.size);
    const grew = st !== null && prev !== undefined && st.size > prev;
    const health = reader.read(path);
    const next = moodFromHealth(health, thresholds);
    logHealth(health, next);
    store.setMood(next);
    if (grew && id !== null) {
      logger?.debug("health poll: session file grew");
      store.hookEvent({ type: "ACTIVITY", id });
    }
  }

  function start(): void {
    polling = true;
    first = timer.setTimeout(() => {
      first = null;
      poll();
    }, 0);
    interval = timer.setInterval(poll, intervalMs);
  }

  function stop(): void {
    polling = false;
    if (first !== null) timer.clearTimeout(first);
    if (interval !== null) timer.clearInterval(interval);
    first = null;
    interval = null;
    sizes.clear();
    lastLogged = "";
  }

  return {
    onSnapshot(snapshot: StoreSnapshot): void {
      if (snapshot.workActive && !polling) {
        start();
      } else if (!snapshot.workActive && polling) {
        stop();
        store.setMood("normal");
      }
    },
    dispose: stop,
  };
}
