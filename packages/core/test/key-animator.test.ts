import { describe, expect, it } from "vitest";
import { createKeyAnimator } from "../src/contrib/key-animator";

function setup(opts: { instant?: boolean } = {}) {
  let next = 1;
  const timers = new Map<number, { fn: () => void; ms: number }>();
  const clock = {
    setInterval: (fn: () => void, ms: number) => {
      const id = next++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearInterval: (h: unknown) => void timers.delete(h as number),
  };
  const writes: { keyId: string; image: string }[] = [];
  const resolvers: (() => void)[] = [];
  const write = (keyId: string, image: string): Promise<void> => {
    writes.push({ keyId, image });
    if (opts.instant ?? true) return Promise.resolve();
    return new Promise<void>((res) => resolvers.push(res));
  };
  const animator = createKeyAnimator({ clock, write });
  /** Fires every live interval with the given period once. */
  const fire = (ms: number) => {
    for (const t of [...timers.values()]) if (t.ms === ms) t.fn();
  };
  const flush = () => new Promise<void>((r) => setTimeout(r, 0));
  const images = (keyId: string) => writes.filter((w) => w.keyId === keyId).map((w) => w.image);
  return { animator, timers, writes, resolvers, fire, flush, images };
}

const cycle = (frames: string[], intervalMs = 100) => ({ intervalMs, frame: (t: number) => frames[t % frames.length] as string });

describe("KeyAnimator (R31.1, R10.8)", () => {
  /** **Validates: Requirements 31.1** */
  it("writes the first frame on play and advances one tick per interval", async () => {
    const s = setup();
    s.animator.play("k", cycle(["a", "b", "c"]));
    expect(s.images("k")).toEqual(["a"]);
    for (let i = 0; i < 3; i++) {
      await s.flush();
      s.fire(100);
    }
    expect(s.images("k")).toEqual(["a", "b", "c", "a"]);
  });

  /** **Validates: Requirements 31.1** */
  it("shares one interval per distinct intervalMs and keeps one tick counter per key", async () => {
    const s = setup();
    s.animator.play("a", cycle(["a0", "a1", "a2"], 100));
    s.animator.play("b", cycle(["b0", "b1", "b2"], 100));
    s.animator.play("c", cycle(["c0", "c1"], 500));
    expect([...s.timers.values()].map((t) => t.ms).sort()).toEqual([100, 500]);
    await s.flush();
    s.fire(100);
    await s.flush();
    s.animator.play("b", cycle(["b0", "b1", "b2"], 100)); // restart resets b only
    await s.flush();
    s.fire(100);
    expect(s.images("a")).toEqual(["a0", "a1", "a2"]);
    expect(s.images("b")).toEqual(["b0", "b1", "b0", "b1"]);
    expect(s.images("c")).toEqual(["c0"]);
  });

  /** **Validates: Requirements 31.1** */
  it("does not write a frame identical to the last frame written to that key", async () => {
    const s = setup();
    s.animator.play("k", cycle(["x", "x", "y", "y", "x"]));
    for (let i = 0; i < 4; i++) {
      await s.flush();
      s.fire(100);
    }
    expect(s.images("k")).toEqual(["x", "y", "x"]);
  });

  /** **Validates: Requirements 31.1** */
  it("skips a tick while the previous writes of that interval are pending", async () => {
    const s = setup({ instant: false });
    s.animator.play("k", cycle(["0", "1", "2", "3"]));
    s.fire(100); // first write still pending: skipped, tick not advanced
    s.fire(100);
    expect(s.images("k")).toEqual(["0"]);
    s.resolvers.shift()?.();
    await s.flush();
    s.fire(100);
    expect(s.images("k")).toEqual(["0", "1"]);
  });

  /** **Validates: Requirements 31.1** */
  it("stop(keyId) stops one key, keeps the others and clears an emptied interval", async () => {
    const s = setup();
    s.animator.play("a", cycle(["a0", "a1", "a2"], 100));
    s.animator.play("b", cycle(["b0", "b1", "b2"], 200));
    s.animator.stop("a");
    expect(s.animator.isPlaying("a")).toBe(false);
    expect([...s.timers.values()].map((t) => t.ms)).toEqual([200]);
    await s.flush();
    s.fire(100);
    s.fire(200);
    expect(s.images("a")).toEqual(["a0"]);
    expect(s.images("b")).toEqual(["b0", "b1"]);
  });

  /** **Validates: Requirements 10.8, 31.1** */
  it("stopAll() clears every interval at once and no write follows, even from a stale timer callback", async () => {
    const s = setup({ instant: false });
    s.animator.play("a", cycle(["a0", "a1"], 100));
    s.animator.play("b", cycle(["b0", "b1"], 500));
    const callbacks = [...s.timers.values()].map((t) => t.fn);
    s.animator.stopAll();
    expect(s.timers.size).toBe(0);
    const before = s.writes.length;
    for (const r of s.resolvers) r(); // late completions of earlier writes
    await s.flush();
    for (const fn of callbacks) fn(); // a callback the clock already queued
    expect(s.writes.length).toBe(before);
    expect(s.animator.isPlaying("a") || s.animator.isPlaying("b")).toBe(false);
  });

  it("writes the first frame again after a stop, because the key may have been redrawn", () => {
    const s = setup();
    s.animator.play("k", cycle(["x"]));
    s.animator.stopAll();
    s.animator.play("k", cycle(["x"]));
    expect(s.images("k")).toEqual(["x", "x"]);
  });

  it("stopAll() from inside a frame function prevents the remaining writes of that tick", async () => {
    const s = setup();
    let stopNow = false;
    s.animator.play("a", { intervalMs: 100, frame: (t) => (stopNow ? (s.animator.stopAll(), `a${t}`) : `a${t}`) });
    s.animator.play("b", cycle(["b0", "b1"], 100));
    await s.flush();
    stopNow = true;
    s.fire(100);
    expect(s.images("a")).toEqual(["a0"]);
    expect(s.images("b")).toEqual(["b0"]);
  });

  it("a throwing frame function skips that key only", async () => {
    const s = setup();
    s.animator.play("bad", { intervalMs: 100, frame: () => { throw new Error("boom"); } });
    s.animator.play("good", cycle(["g0", "g1"]));
    await s.flush();
    s.fire(100);
    expect(s.images("bad")).toEqual([]);
    expect(s.images("good")).toEqual(["g0", "g1"]);
  });
});
