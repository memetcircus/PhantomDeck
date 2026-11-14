import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gaugeSvg } from "../src/images/gauge";
import { KeyRegistry } from "../src/key-registry";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, posOfIndex } from "../src/layout/types";
import type { PollTimer } from "../src/health/poller";
import { Renderer } from "../src/renderer";
import type { SceneLibrary } from "../src/scene/library";
import { DeckStore } from "../src/store";
import {
  buildModelFrames,
  createModelFrameCache,
  createModelMarquee,
  MARQUEE_FONT_SIZE,
  MARQUEE_HOLD_FRAMES,
  WINDOW_LEFT,
  WINDOW_RIGHT,
} from "../src/stats/marquee";
import type { MarqueeFrames, ModelMarquee } from "../src/stats/marquee";
import { createStatsFrameLoader, statsKeySvg, UNKNOWN_STATS } from "../src/stats/stats";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const LONG = "Claude Opus 5.5 Extended";
const FRAME_URI = "data:image/png;base64,AAAA";

/** Timer over vitest fake timers that counts live intervals. */
function fakeTimer(): PollTimer & { live: () => number } {
  const live = new Set<unknown>();
  return {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
    setInterval: (fn, ms) => {
      const h = setInterval(fn, ms);
      live.add(h);
      return h;
    },
    clearInterval: (h) => {
      live.delete(h);
      clearInterval(h as NodeJS.Timeout);
    },
    live: () => live.size,
  };
}

describe("buildModelFrames", () => {
  it("a label that fits is one static centered frame", () => {
    const f = buildModelFrames("Model", "GPT-5", FRAME_URI);
    expect(f.animated).toBe(false);
    expect(f.frames).toHaveLength(1);
    expect(f.frames[0]).toContain(">GPT-5<");
    expect(f.frames[0]).toContain('text-anchor="middle"');
  });
  it("unknown or blank draws -- and never an empty key", () => {
    for (const label of [null, undefined, "", "   "]) {
      const f = buildModelFrames("Model", label);
      expect(f.animated).toBe(false);
      expect(f.frames[0]).toContain(">--<");
    }
  });
  it("a long label scrolls: rests first, then moves left, with two copies and a loop gap", () => {
    const f = buildModelFrames("Model", LONG, FRAME_URI);
    expect(f.animated).toBe(true);
    expect(f.frames.length).toBeGreaterThan(MARQUEE_HOLD_FRAMES + 10);
    expect(new Set(f.frames.slice(0, MARQUEE_HOLD_FRAMES)).size).toBe(1);
    expect(f.frames[MARQUEE_HOLD_FRAMES]).not.toBe(f.frames[0]);
    const xs = (svg: string) => [...svg.matchAll(/<text x="(-?[\d.]+)"[^>]*text-anchor="start"/g)].map((m) => Number(m[1]));
    const first = xs(f.frames[0]!);
    const next = xs(f.frames[MARQUEE_HOLD_FRAMES]!);
    expect(first.length).toBeGreaterThan(0);
    expect(first[0]).toBe(WINDOW_LEFT);
    expect(next.length).toBeGreaterThan(0);
    // Every frame keeps the static title and the bone frame; no clip-path is used.
    for (const svg of f.frames) {
      expect(svg).toContain(">MODEL<");
      expect(svg).toContain("<image");
      expect(svg).not.toContain("clip-path");
    }
  });
  it("text is pure white with no outline, and the frame is drawn on top of the value text", () => {
    for (const svg of [...buildModelFrames("Model", LONG, FRAME_URI).frames, ...buildModelFrames("Model", "GPT-5", FRAME_URI).frames]) {
      for (const t of svg.match(/<text [^>]*>/g) ?? []) {
        expect(t).toContain('fill="#ffffff"');
        expect(t).not.toMatch(/stroke|paint-order|filter/);
      }
      expect(svg).not.toMatch(/<g |filter/);
      expect(svg.lastIndexOf("<image")).toBeGreaterThan(svg.lastIndexOf("<text"));
    }
  });
  it("no scroll frame draws a character outside the inner window", () => {
    const charW = 0.58 * MARQUEE_FONT_SIZE;
    for (const svg of buildModelFrames("Model", LONG, FRAME_URI).frames) {
      for (const m of svg.matchAll(/<text x="(-?[\d.]+)"[^>]*text-anchor="start"[^>]*>([^<]*)</g)) {
        const x = Number(m[1]);
        expect(x).toBeGreaterThanOrEqual(WINDOW_LEFT - 0.1);
        expect(x + m[2]!.length * charW).toBeLessThanOrEqual(WINDOW_RIGHT + 0.5);
      }
    }
  });
  it("is well formed and has no tspan", () => {
    for (const svg of [...buildModelFrames("Model", LONG).frames, ...buildModelFrames("Model", "Claude Opus 5.5").frames]) {
      expect(svg).not.toContain("<tspan");
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg.endsWith("</svg>")).toBe(true);
    }
  });
  it("the cache rebuilds only when the label changes", () => {
    const frameUri = vi.fn(() => FRAME_URI);
    const cache = createModelFrameCache("Model", frameUri);
    const a = cache.get(LONG);
    expect(cache.get(LONG)).toBe(a);
    expect(frameUri).toHaveBeenCalledTimes(1);
    expect(cache.get("Other label that is long too")).not.toBe(a);
  });
});

describe("Model key image", () => {
  it("is never empty: a known model, a long model and an unknown model all draw text", () => {
    for (const model of ["Claude Opus 5.5", "claude-opus-5.5", LONG, null]) {
      const svg = statsKeySvg("stats.model", { ...UNKNOWN_STATS, model });
      expect(/<text [^>]*>[^<]+<\/text>/.test(svg.replace(/<text [^>]*>MODEL<\/text>/, ""))).toBe(true);
    }
    expect(statsKeySvg("stats.model", UNKNOWN_STATS)).toContain(">--<");
  });
  it("every Stats key shows the bone frame when one is loaded", () => {
    for (const id of ["stats.context", "stats.media", "stats.credits", "stats.model"] as const) {
      expect(statsKeySvg(id, UNKNOWN_STATS, undefined, { frameUri: () => FRAME_URI })).toContain(`href="${FRAME_URI}"`);
      expect(statsKeySvg(id, UNKNOWN_STATS)).not.toContain("<image");
    }
  });
  it("gauge text stays inside the frame's inner area", () => {
    const svg = gaugeSvg("Context", "100%", 1);
    expect(svg).toContain('x="24"'); // bar starts inside the bones
  });
  it("the frame loader reads once, caches a failure and falls back to undefined", () => {
    const ok = vi.fn(() => new Uint8Array([1, 2, 3]));
    const load = createStatsFrameLoader(ok, "/x/stats-frame.png");
    expect(load()).toBe("data:image/png;base64,AQID");
    load();
    expect(ok).toHaveBeenCalledTimes(1);
    const bad = vi.fn(() => {
      throw new Error("missing");
    });
    const loadBad = createStatsFrameLoader(bad, "/x");
    expect(loadBad()).toBeUndefined();
    loadBad();
    expect(bad).toHaveBeenCalledTimes(1);
  });
});

describe("model marquee timer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function rig(model: string | null) {
    const timer = fakeTimer();
    const drawn: Array<{ row: number; col: number; svg: string }> = [];
    const library: SceneLibrary = { frameCount: () => 1, tile: () => "tile", preload: () => {} };
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    const keys = new KeyRegistry();
    let marquee: ModelMarquee | undefined;
    let renderer: Renderer | undefined;
    const store = new DeckStore({
      registry,
      phase: 2,
      now: () => 1000,
      onEffect: () => {},
      onChange: (s) => {
        renderer?.applyView(s.router);
        marquee?.sync();
      },
    });
    renderer = new Renderer({
      deck: { setImage: () => Promise.resolve(), setTitle: () => Promise.resolve() },
      registry: keys,
      layout: LAYOUT,
      phase: 2,
      library,
      getMood: () => "normal",
      imageFor: () => ({ image: "img", title: "" }),
    });
    const frames: MarqueeFrames = buildModelFrames("Model", model, FRAME_URI);
    marquee = createModelMarquee({
      timer,
      target: () => {
        const { router } = store.getSnapshot();
        return router.mode === "idle" && router.drawer === "stats" ? renderer?.statsModelPos() : undefined;
      },
      frames: () => frames,
      draw: (pos, svg) => drawn.push({ row: pos.row, col: pos.col, svg }),
      intervalMs: 100,
    });
    for (let i = 0; i < 15; i += 1) {
      keys.register(`k${i}`, posOfIndex(i));
      store.keyAppeared(posOfIndex(i));
    }
    const open = () => store.press({ row: 0, col: 3 }); // home.stats
    return { store, timer, drawn, marquee, keys, open, frames, renderer };
  }
  const homeStats = () => {
    const i = LAYOUT.home.findIndex((k) => k.id === "home.stats");
    return posOfIndex(i);
  };

  it("frames advance each tick on the Model key and loop", () => {
    const { store, timer, drawn, frames } = rig(LONG);
    store.press(homeStats());
    expect(store.getSnapshot().router.drawer).toBe("stats");
    expect(timer.live()).toBe(1);
    const n = frames.frames.length;
    vi.advanceTimersByTime(100 * (n + 2));
    expect(drawn.length).toBe(n + 2);
    expect(drawn[0]!.svg).toBe(frames.frames[1]);
    expect(drawn.every((d) => d.row === 0 && d.col === 4)).toBe(true);
    // Looped back past the last frame to frame 0 and on.
    expect(drawn[n - 1]!.svg).toBe(frames.frames[0]);
  });
  it("a label that fits never starts a timer", () => {
    const { store, timer, drawn } = rig("GPT-5");
    store.press(homeStats());
    vi.advanceTimersByTime(2000);
    expect(timer.live()).toBe(0);
    expect(drawn).toEqual([]);
  });
  it("stops on BACK and never draws after", () => {
    const { store, timer, drawn } = rig(LONG);
    store.press(homeStats());
    vi.advanceTimersByTime(300);
    const count = drawn.length;
    store.press({ row: 0, col: 0 });
    expect(timer.live()).toBe(0);
    vi.advanceTimersByTime(2000);
    expect(drawn.length).toBe(count);
  });
  it("stops on a lost key", () => {
    const { store, timer, drawn } = rig(LONG);
    store.press(homeStats());
    vi.advanceTimersByTime(300);
    const count = drawn.length;
    store.keyLost({ row: 1, col: 1 });
    expect(store.getSnapshot().router.drawer).toBeNull();
    expect(timer.live()).toBe(0);
    vi.advanceTimersByTime(2000);
    expect(drawn.length).toBe(count);
  });
  it("stops when the Model key itself disappears, even if the router did not notice", () => {
    const { store, timer, drawn, keys } = rig(LONG);
    store.press(homeStats());
    vi.advanceTimersByTime(300);
    const count = drawn.length;
    keys.unregister("k4"); // registry only, no store event
    vi.advanceTimersByTime(100);
    expect(timer.live()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(drawn.length).toBe(count);
  });
  it("stops when work starts (force-close) and does not draw over the working screen", () => {
    const { store, timer, drawn } = rig(LONG);
    store.press(homeStats());
    vi.advanceTimersByTime(300);
    const count = drawn.length;
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    expect(store.getSnapshot().router).toEqual({ mode: "working", drawer: null });
    expect(timer.live()).toBe(0);
    vi.advanceTimersByTime(2000);
    expect(drawn.length).toBe(count);
  });
  it("never leaks a timer over repeated open and close", () => {
    const { store, timer } = rig(LONG);
    for (let i = 0; i < 20; i += 1) {
      store.press(homeStats());
      store.press(homeStats()); // ignored while open
      expect(timer.live()).toBe(1);
      store.press({ row: 0, col: 0 });
      expect(timer.live()).toBe(0);
    }
  });
});
