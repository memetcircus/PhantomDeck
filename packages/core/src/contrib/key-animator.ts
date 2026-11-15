/**
 * Key animator for contributed keys (X2, R31.1, R10.8).
 * Plays frame functions on single keys with an injected interval clock.
 * - One interval per distinct `intervalMs`, shared by every key that uses it.
 * - One tick counter per key, reset by `play`.
 * - A frame is written only if it differs from the last frame written to that key.
 * - A tick of an interval is skipped while the writes of its previous tick are pending (never queued).
 * - `stopAll()` clears every interval at once. After it, no further write is issued.
 * The caller's `write` is responsible for the view epoch check before it touches the deck.
 */
import type { Logger } from "../logger";
import type { SchedulerClock } from "../scene/scheduler";

export interface KeyAnimation {
  intervalMs: number;
  frame(tick: number): string;
}

export interface KeyAnimatorOptions {
  clock: SchedulerClock;
  write(keyId: string, image: string): Promise<void> | void;
  logger?: Pick<Logger, "warn">;
}

export interface KeyAnimator {
  /** Starts (or restarts) `anim` on `keyId` with tick 0 and writes the first frame now. */
  play(keyId: string, anim: KeyAnimation): void;
  /** Stops the animation of one key. The key keeps its last image. */
  stop(keyId: string): void;
  /** Stops every animation and clears every interval. */
  stopAll(): void;
  isPlaying(keyId: string): boolean;
}

interface Track {
  anim: KeyAnimation;
  tick: number;
}

interface Group {
  ms: number;
  handle: unknown;
  keys: Map<string, Track>;
  inflight: number;
}

export function createKeyAnimator(opts: KeyAnimatorOptions): KeyAnimator {
  const { clock, write, logger } = opts;
  const groups = new Map<number, Group>();
  const keyGroup = new Map<string, number>();
  const lastWritten = new Map<string, string>();

  const isActive = (g: Group, keyId: string, t: Track): boolean => groups.get(g.ms) === g && g.keys.get(keyId) === t;

  /** Advances one key by one tick and writes its frame if it changed. */
  const step = (g: Group, keyId: string, t: Track): void => {
    let image: string;
    try {
      image = t.anim.frame(t.tick);
    } catch (err) {
      t.tick += 1;
      logger?.warn(`key animation frame failed for ${keyId}: ${String(err)}`);
      return;
    }
    t.tick += 1;
    if (!isActive(g, keyId, t)) return; // stopped from inside the frame function
    if (lastWritten.get(keyId) === image) return;
    lastWritten.set(keyId, image);
    g.inflight += 1;
    const settle = (): void => {
      g.inflight -= 1;
    };
    const fail = (): void => {
      if (lastWritten.get(keyId) === image) lastWritten.delete(keyId);
      settle();
    };
    try {
      Promise.resolve(write(keyId, image)).then(settle, fail);
    } catch {
      fail();
    }
  };

  const tickGroup = (g: Group): void => {
    if (groups.get(g.ms) !== g || g.inflight > 0) return; // stopped, or previous writes pending
    for (const [keyId, t] of [...g.keys]) {
      if (groups.get(g.ms) !== g) break; // stopAll from inside a frame function
      if (g.keys.get(keyId) !== t) continue;
      step(g, keyId, t);
    }
  };

  const stop = (keyId: string): void => {
    const ms = keyGroup.get(keyId);
    lastWritten.delete(keyId);
    if (ms === undefined) return;
    keyGroup.delete(keyId);
    const g = groups.get(ms);
    if (!g) return;
    g.keys.delete(keyId);
    if (g.keys.size === 0) {
      groups.delete(ms);
      clock.clearInterval(g.handle);
    }
  };

  return {
    play(keyId, anim) {
      if (!(Number.isFinite(anim.intervalMs) && anim.intervalMs > 0)) {
        logger?.warn(`key animation for ${keyId} has an invalid interval`);
        return;
      }
      stop(keyId);
      let g = groups.get(anim.intervalMs);
      if (!g) {
        const created: Group = { ms: anim.intervalMs, handle: undefined, keys: new Map(), inflight: 0 };
        groups.set(anim.intervalMs, created);
        created.handle = clock.setInterval(() => tickGroup(created), anim.intervalMs);
        g = created;
      }
      const t: Track = { anim, tick: 0 };
      g.keys.set(keyId, t);
      keyGroup.set(keyId, anim.intervalMs);
      step(g, keyId, t);
    },
    stop,
    stopAll() {
      for (const g of groups.values()) clock.clearInterval(g.handle);
      groups.clear();
      keyGroup.clear();
      lastWritten.clear();
    },
    isPlaying: (keyId) => keyGroup.has(keyId),
  };
}
