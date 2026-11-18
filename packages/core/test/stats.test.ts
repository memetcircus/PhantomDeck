import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { FocusSignal } from "../src/stats/focus-signal";
import { DEFAULT_THRESHOLDS } from "../src/config/defaults";
import { GAUGE_COLORS } from "../src/images/gauge";
import { createKeyImageResolver } from "../src/images/key-image";
import { KeyRegistry } from "../src/key-registry";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, isKeyAvailable, posOfIndex } from "../src/layout/types";
import type { KeyDef, Pos } from "../src/layout/types";
import type { LocateResult, SessionLocator } from "../src/health/locator";
import type { PollTimer } from "../src/health/poller";
import type { HealthReader, SessionHealth } from "../src/health/reader";
import { Renderer } from "../src/renderer";
import type { SceneLibrary } from "../src/scene/library";
import { DeckStore } from "../src/store";
import {
  createStatsController,
  createStatsFlows,
  formatContext,
  formatCredits,
  statsImageFor,
  statsKeySvg,
  statsSessionId,
  STATS_ACTION_IDS,
  UNKNOWN_STATS,
} from "../src/stats/stats";
import type { StatsValues } from "../src/stats/stats";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const PHASE = 2;
const ROOT = "/r";
const pathOf = (id: string) => `${ROOT}/ws/${id}/messages.jsonl`;
const jsonOf = (id: string) => `${ROOT}/ws/${id}/session.json`;

/** Locator over a fixed set of session dirs; `locate()` returns `newest`. Records each call. */
class FakeLocator implements SessionLocator {
  calls: Array<string | undefined> = [];
  /** Activity time per session id, for `newestSession()`. */
  activity = new Map<string, number>();
  constructor(
    public known: Set<string>,
    public newest: string | null,
  ) {}
  newestSession(): { dirName: string; path: string; activityMs: number } | null {
    this.calls.push(undefined);
    return this.newest === null ? null : { dirName: this.newest, path: pathOf(this.newest), activityMs: this.activity.get(this.newest) ?? 0 };
  }
  locate(sessionId?: string): LocateResult {
    this.calls.push(sessionId);
    const id = sessionId ?? this.newest;
    return id !== null && this.known.has(id) ? { kind: "found", path: pathOf(id) } : { kind: "unknown" };
  }
}

/** Reader over in-memory values keyed per path. */
class FakeReader implements HealthReader {
  health = new Map<string, SessionHealth>();
  models = new Map<string, string>();
  read(path: string): SessionHealth | null {
    return this.health.get(path) ?? null;
  }
  model(path: string): string | null {
    return this.models.get(path) ?? null;
  }
}

class FakeTimer implements PollTimer {
  intervals = new Map<number, { fn: () => void; ms: number }>();
  private next = 1;
  setTimeout(): unknown {
    throw new Error("not used");
  }
  clearTimeout(): void {}
  setInterval(fn: () => void, ms: number): unknown {
    const h = this.next++;
    this.intervals.set(h, { fn, ms });
    return h;
  }
  clearInterval(h: unknown): void {
    this.intervals.delete(h as number);
  }
  tick(): void {
    for (const { fn } of [...this.intervals.values()]) fn();
  }
}

const homePos = (id: string): Pos => posOfIndex(LAYOUT.home.findIndex((k) => k.id === id));
const BACK: Pos = { row: 0, col: 0 };

function setup(opts: { known?: string[]; newest?: string | null; focus?: FocusSignal } = {}) {
  const locator = new FakeLocator(new Set(opts.known ?? ["sess_a", "sess_b", "sess_new"]), opts.newest ?? "sess_new");
  const reader = new FakeReader();
  const timer = new FakeTimer();
  const clock = { t: 1000 };
  const pushed: StatsValues[] = [];
  const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
  let controller: ReturnType<typeof createStatsController> | undefined;
  const store = new DeckStore({
    registry,
    phase: PHASE,
    now: () => clock.t,
    onEffect: () => {},
    onChange: (s) => controller?.onSnapshot(s),
  });
  controller = createStatsController({
    source: store,
    locator,
    reader,
    timer,
    intervalMs: 3000,
    ...(opts.focus ? { focus: opts.focus } : {}),
    onValues: (v) => pushed.push({ ...v }),
  });
  const stats = controller;
  const setHealth = (id: string, h: SessionHealth, model?: string) => {
    reader.health.set(pathOf(id), h);
    if (model !== undefined) reader.models.set(jsonOf(id), model);
  };
  const open = () => store.press(homePos("home.stats"));
  return { store, stats, locator, reader, timer, pushed, setHealth, open, clock };
}

describe("Stats layout (R26.1, R26.7)", () => {
  it("has Context %, Media count, Credits this session and Model at row 0 cols 1-4 after BACK, all live in phase 2", () => {
    const page = LAYOUT.drawers.stats;
    expect(page[0]!.kind).toBe("back");
    expect(page.slice(1, 5).map((k) => [k.kind, k.action])).toEqual(STATS_ACTION_IDS.map((id) => ["stat", id]));
    for (const k of page.slice(1, 5)) expect(isKeyAvailable(k, PHASE)).toBe(true);
    expect(page.slice(5).every((k) => k.kind === "empty")).toBe(true);
  });
  it("has no remaining-credits key", () => {
    const all = [...LAYOUT.home, ...Object.values(LAYOUT.drawers).flat()];
    expect(all.filter((k) => /remain|balance|left/i.test(`${k.id} ${k.label} ${k.action ?? ""}`))).toEqual([]);
  });
});

describe("Stats formatting (owner decisions, spike 27.3)", () => {
  it("credits: two decimals below 10, whole numbers from 10 up, unknown is null", () => {
    expect(formatCredits(0.4187)).toBe("0.42");
    expect(formatCredits(0)).toBe("0.00");
    expect(formatCredits(9.994)).toBe("9.99");
    expect(formatCredits(9.996)).toBe("10");
    expect(formatCredits(51.31)).toBe("51");
    expect(formatCredits(94.85)).toBe("95");
    expect(formatCredits(null)).toBeNull();
    expect(formatCredits(Number.NaN)).toBeNull();
  });
  it("context: whole percent", () => {
    expect(formatContext(3.19)).toBe("3%");
    expect(formatContext(null)).toBeNull();
  });
});

describe("statsKeySvg (R26.2, R26.5)", () => {
  const fill = (svg: string) => /class="gauge-fill"[^>]*fill="([^"]+)"/.exec(svg)?.[1];
  const v = (p: Partial<StatsValues>): StatsValues => ({ ...UNKNOWN_STATS, ...p });
  it("context bar follows the context thresholds and media bar the media thresholds", () => {
    // 55 is past mediaWorried (50) but below ctxWorried (60).
    expect(fill(statsKeySvg("stats.context", v({ context: 55 })))).toBe(GAUGE_COLORS.lavender);
    expect(fill(statsKeySvg("stats.media", v({ media: 55 })))).toBe(GAUGE_COLORS.orange);
    expect(fill(statsKeySvg("stats.context", v({ context: 80 })))).toBe(GAUGE_COLORS.red);
    expect(fill(statsKeySvg("stats.media", v({ media: 70 })))).toBe(GAUGE_COLORS.red);
    const lowered = { ...DEFAULT_THRESHOLDS, ctxWorried: 10 };
    expect(fill(statsKeySvg("stats.context", v({ context: 20 }), lowered))).toBe(GAUGE_COLORS.orange);
  });
  it("credits and model have no bar", () => {
    expect(statsKeySvg("stats.credits", v({ credits: 0.42 }))).not.toContain("gauge-fill");
    expect(statsKeySvg("stats.model", v({ model: "Claude Opus 5.5" }))).not.toContain("gauge-fill");
    expect(statsKeySvg("stats.credits", v({ credits: 0.42 }))).toContain(">0.42<");
  });
  it("unknown values draw -- with no bar", () => {
    for (const id of STATS_ACTION_IDS) {
      const svg = statsKeySvg(id, UNKNOWN_STATS);
      expect(svg).toContain(">--<");
      expect(svg).not.toContain("gauge-fill");
    }
  });
  it("uses the system UI font for runtime SVG text", () => {
    expect(statsKeySvg("stats.media", v({ media: 3 }))).toContain('font-family="system-ui, -apple-system, sans-serif"');
  });
});

describe("Stats controller (R26.6, R26.8, R26.9)", () => {
  it("reads once when the drawer opens and updates the values on each poll tick", () => {
    const { stats, timer, pushed, setHealth, open } = setup();
    setHealth("sess_new", { usage: 10, media: 1, credits: 0.5 }, "Model A");
    open();
    expect(stats.isPolling()).toBe(true);
    expect([...timer.intervals.values()].map((i) => i.ms)).toEqual([3000]);
    expect(stats.values()).toEqual({ context: 10, media: 1, credits: 0.5, model: "Model A" });
    setHealth("sess_new", { usage: 42, media: 2, credits: 1.25 });
    timer.tick();
    expect(stats.values()).toEqual({ context: 42, media: 2, credits: 1.25, model: "Model A" });
    expect(pushed).toHaveLength(2);
    timer.tick(); // unchanged: no redraw
    expect(pushed).toHaveLength(2);
  });
  it("a Stats key press refreshes at once, without waiting for the tick", async () => {
    const { store, stats, setHealth, open } = setup();
    setHealth("sess_new", { usage: 10, media: 0, credits: null });
    open();
    setHealth("sess_new", { usage: 77, media: 0, credits: 3 });
    const effect = store.press({ row: 0, col: 1 });
    expect(effect).toEqual({ type: "RUN", action: "stats.context" });
    const flow = createStatsFlows(stats).get("stats.context")!;
    expect(await flow.run()).toEqual({ feedback: "ignored" });
    expect(stats.values().context).toBe(77);
    expect(stats.values().credits).toBe(3);
    expect([...createStatsFlows(stats).keys()]).toEqual([...STATS_ACTION_IDS]);
  });
  it("selects the working hook session, else the last hook session while it is the most recent, else the newest by activity", () => {
    const { store, stats, locator, setHealth, open } = setup();
    setHealth("sess_new", { usage: 1, media: 0, credits: null });
    setHealth("sess_a", { usage: 2, media: 0, credits: null });
    setHealth("sess_b", { usage: 3, media: 0, credits: null });
    // No hook session yet: newest by mtime.
    open();
    expect(locator.calls.at(-1)).toBeUndefined();
    expect(stats.values().context).toBe(1);
    store.press(BACK);
    // sess_a worked and stopped: last hook session.
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
    open();
    expect(locator.calls.at(-1)).toBe("sess_a");
    expect(stats.values().context).toBe(2);
    // sess_b is working: health session wins over the last hook session.
    store.hookEvent({ type: "SUBMIT", id: "sess_b" });
    store.hookEvent({ type: "STOP_HOOK", id: "sess_a" }); // a later hook event from another session
    stats.refresh();
    expect(locator.calls.at(-1)).toBe("sess_b");
    expect(stats.values().context).toBe(3);
  });
  it("when idle, a session created after the last hook wins; a later hook on the old session wins again (fix)", () => {
    const { store, stats, locator, timer, clock, reader, setHealth, open } = setup({ newest: "sess_new" });
    setHealth("sess_a", { usage: 40, media: 2, credits: 3 }, "Model A");
    reader.models.set(jsonOf("sess_new"), "Model N"); // new session: session.json only, no messages.jsonl
    clock.t = 1000;
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
    locator.activity.set("sess_new", 900); // older than the last hook: the old session stays
    open();
    expect(stats.values().context).toBe(40);
    // The owner opens a new session: no hook, but its directory is newer than the last hook.
    locator.activity.set("sess_new", 2000);
    timer.tick(); // the poll picks it up without reopening the drawer
    expect(stats.values()).toEqual({ context: null, media: null, credits: null, model: "Model N" });
    // The old session gets a newer hook: it wins again.
    clock.t = 3000;
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
    // (0,0) is BACK only inside a drawer; on home it is the Kiro CLI opener.
    if (store.getSnapshot().router.drawer !== null) store.press(BACK);
    open();
    expect(stats.values().context).toBe(40);
  });
  it("a working session wins over a newer idle session", () => {
    const { store, stats, locator, setHealth, open } = setup();
    setHealth("sess_a", { usage: 40, media: 0, credits: null });
    setHealth("sess_new", { usage: 1, media: 0, credits: null });
    locator.activity.set("sess_new", 99999);
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    stats.refresh();
    open(); // the working screen replaces the drawer, so read directly
    stats.refresh();
    expect(stats.values().context).toBe(40);
  });
  it("a new session before its first turn has no messages.jsonl: context, media and credits unknown, model from session.json", () => {
    const { stats, setHealth, reader, open } = setup();
    reader.models.set(jsonOf("sess_new"), "Claude Opus 5.5");
    void setHealth;
    open();
    expect(stats.values()).toEqual({ context: null, media: null, credits: null, model: "Claude Opus 5.5" });
  });
  it("a hook session that is not found draws unknown, never another session's values", () => {
    const { store, stats, setHealth, open } = setup({ known: ["sess_new"] });
    setHealth("sess_new", { usage: 50, media: 4, credits: 9 }, "Other");
    store.hookEvent({ type: "SUBMIT", id: "sess_gone" });
    store.hookEvent({ type: "STOP_HOOK", id: "sess_gone" });
    open();
    expect(stats.values()).toEqual(UNKNOWN_STATS);
  });
  it("credits stay unknown before the first usage_summary, model unknown without session.json", () => {
    const { stats, setHealth, open } = setup();
    setHealth("sess_new", { usage: 5, media: 0, credits: null });
    open();
    expect(stats.values()).toEqual({ context: 5, media: 0, credits: null, model: null });
  });
  it("stops polling when the drawer closes by BACK, by a lost key and by a working-screen force-close", () => {
    const { store, stats, timer, open } = setup();
    open();
    store.press(BACK);
    expect(stats.isPolling()).toBe(false);
    expect(timer.intervals.size).toBe(0);
    open();
    store.keyAppeared({ row: 1, col: 1 });
    store.keyLost({ row: 1, col: 1 });
    expect(store.getSnapshot().router.drawer).toBeNull();
    expect(timer.intervals.size).toBe(0);
    open();
    expect(timer.intervals.size).toBe(1);
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    expect(store.getSnapshot().router).toEqual({ mode: "working", drawer: null });
    expect(stats.isPolling()).toBe(false);
    expect(timer.intervals.size).toBe(0);
  });
  it("opening and closing many times never leaks a timer", () => {
    const { store, timer, open } = setup();
    for (let i = 0; i < 20; i += 1) {
      open();
      open(); // a second press on a drawer key is ignored, not a second interval
      expect(timer.intervals.size).toBe(1);
      store.press(BACK);
    }
    expect(timer.intervals.size).toBe(0);
  });
  it("never polls while the drawer is closed", () => {
    const { stats, locator, timer } = setup();
    timer.tick();
    expect(stats.isPolling()).toBe(false);
    expect(locator.calls).toEqual([]);
  });
});

describe("Stats keys on the deck", () => {
  const library: SceneLibrary = { frameCount: () => 1, tile: () => "tile", preload: () => {} };
  it("the resolver draws the gauge SVG for stat keys and the renderer redraws only them", () => {
    const { store, stats, setHealth, open } = setup();
    const imageFor = createKeyImageResolver({
      keysDir: "/none",
      readFile: () => {
        throw new Error("missing");
      },
      statImage: statsImageFor(() => stats.values()),
    });
    const keys = new KeyRegistry();
    for (let i = 0; i < 15; i += 1) keys.register(`k${i}`, posOfIndex(i));
    const writes: Array<[number, string]> = [];
    const titles: string[] = [];
    const renderer = new Renderer({
      deck: {
        setImage: (pos, image) => (writes.push([pos.row * 5 + pos.col, image]), Promise.resolve()),
        setTitle: (_p, t) => (titles.push(t), Promise.resolve()),
      },
      registry: keys,
      layout: LAYOUT,
      phase: PHASE,
      library,
      getMood: () => "normal",
      imageFor,
    });
    const decode = (uri: string) => Buffer.from(uri.split(",")[1]!, "base64").toString("utf8");
    setHealth("sess_new", { usage: 12, media: 0, credits: 0.4187 }, "Claude Opus 5.5");
    open();
    renderer.applyView(store.getSnapshot().router);
    const credits = writes.find(([i]) => i === 3)!;
    expect(decode(credits[1])).toContain(">0.42<");
    expect(titles.every((t) => t === "")).toBe(true);
    writes.length = 0;
    setHealth("sess_new", { usage: 12, media: 0, credits: 51.31 });
    stats.refresh();
    renderer.redrawStats();
    expect(writes.map(([i]) => i)).toEqual([1, 2, 3, 4]);
    expect(decode(writes.find(([i]) => i === 3)![1])).toContain(">51<");
  });
  it("without statImage a stat key keeps its placeholder", () => {
    const imageFor = createKeyImageResolver({ keysDir: "/none", readFile: () => new Uint8Array([1]) });
    const key: KeyDef = LAYOUT.drawers.stats[1]!;
    expect(imageFor(key, true).image.startsWith("data:image/png")).toBe(true);
  });
});

/** Kiro 1.4.178: a new session is not on disk until its first prompt, so the deck's New Session key blanks the stats. */
describe("pending new session (deck New Session key)", () => {
  const BLANK = { context: null, media: null, credits: null, model: null };
  function seeded() {
    const s = setup({ newest: "sess_new" });
    s.setHealth("sess_a", { usage: 40, media: 2, credits: 3 }, "Model A");
    s.setHealth("sess_b", { usage: 70, media: 1, credits: 5 }, "Model B");
    s.locator.activity.set("sess_new", 500);
    s.store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    s.store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
    s.clock.t = 2000;
    return s;
  }
  it("all four stats are unknown after the press, until the next hook or a newer session", () => {
    const { store, stats, open } = seeded();
    store.markNewSession();
    open();
    expect(stats.values()).toEqual(BLANK);
  });
  it("the next SUBMIT for any session shows that session's values", () => {
    const { store, stats, setHealth, open } = seeded();
    store.markNewSession();
    store.hookEvent({ type: "SUBMIT", id: "sess_b" });
    store.hookEvent({ type: "STOP_HOOK", id: "sess_b" });
    open();
    expect(stats.values()).toEqual({ context: 70, media: 1, credits: 5, model: "Model B" });
    void setHealth;
  });
  it("a session newer than the press on disk is shown; an older one is not", () => {
    const { store, stats, locator, timer, reader, open } = seeded();
    reader.models.set(jsonOf("sess_new"), "Model N");
    store.markNewSession();
    open();
    expect(stats.values()).toEqual(BLANK);
    locator.activity.set("sess_new", 2500);
    timer.tick();
    expect(stats.values()).toEqual({ context: null, media: null, credits: null, model: "Model N" });
  });
  it("a working session still wins", () => {
    const { store, stats, open } = seeded();
    store.markNewSession();
    store.hookEvent({ type: "SUBMIT", id: "sess_b" });
    open();
    stats.refresh();
    expect(stats.values().context).toBe(70);
  });
  it("does not touch the mood or the work state", () => {
    const { store } = seeded();
    const before = store.getSnapshot();
    store.markNewSession();
    expect(store.getSnapshot()).toEqual(before);
  });
});

/** Focus signal with a settable value. `poll` reports a change once per new value and records every call. */
class FakeFocus implements FocusSignal {
  value: string | null = null;
  polls: Array<string | null> = [];
  private last: string | null = null;
  current(): string | null {
    return this.last;
  }
  async poll(cwd: string | null): Promise<boolean> {
    this.polls.push(cwd);
    const changed = this.value !== this.last;
    this.last = this.value;
    return changed;
  }
}
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe("focused session tab", () => {
  const BLANK = { context: null, media: null, credits: null, model: null };
  function focusSetup(focusValue: string | null, known?: string[]) {
    const focus = new FakeFocus();
    focus.value = focusValue;
    const s = setup({ focus, ...(known ? { known } : {}) });
    s.setHealth("sess_a", { usage: 40, media: 2, credits: 3 }, "Model A");
    s.setHealth("sess_b", { usage: 70, media: 1, credits: 5 }, "Model B");
    s.store.hookEvent({ type: "SUBMIT", id: "sess_a", cwd: "/w/proj" });
    s.store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
    return { ...s, focus };
  }
  it("shows the focused session while idle, over the last hook session", async () => {
    const { stats, open, focus } = focusSetup("sess_b");
    open();
    await flush();
    expect(stats.values()).toEqual({ context: 70, media: 1, credits: 5, model: "Model B" });
    expect(focus.polls[0]).toBe("/w/proj");
  });
  it("follows a tab switch on the next focus tick without reopening the drawer", async () => {
    const { stats, open, focus, timer } = focusSetup("sess_a");
    open();
    await flush();
    expect(stats.values().context).toBe(40);
    focus.value = "sess_b";
    timer.tick();
    await flush();
    expect(stats.values().context).toBe(70);
  });
  it("shows -- for a focused session that has no folder yet, even when a newer session exists", async () => {
    const { stats, open } = focusSetup("sess_fresh");
    open();
    await flush();
    expect(stats.values()).toEqual(BLANK);
  });
  it("a working session beats the focused one", async () => {
    const { store, stats, open } = focusSetup("sess_a");
    store.hookEvent({ type: "SUBMIT", id: "sess_b" });
    open();
    stats.refresh();
    expect(stats.values().context).toBe(70);
  });
  it("the focused session beats the deck New Session marker", async () => {
    const { store, stats, open } = focusSetup("sess_b");
    store.markNewSession();
    open();
    await flush();
    expect(stats.values().context).toBe(70);
  });
  it("without a usable focus the older rule applies", async () => {
    const { store, stats, open } = focusSetup(null);
    store.markNewSession();
    open();
    await flush();
    expect(stats.values()).toEqual(BLANK);
  });
  it("ignores an invalid focused id", () => {
    const source = {
      getSnapshot: () => ({ healthSession: null }),
      lastHookSession: () => "sess_a",
      lastHookAt: () => 1,
    };
    expect(statsSessionId(source, () => null, "../../etc")).toBe("sess_a");
    expect(statsSessionId(source, () => null, "")).toBe("sess_a");
    expect(statsSessionId(source, () => null, "sess_x")).toBe("sess_x");
  });
  it("does not poll while the drawer is closed and leaves no timers after it closes", async () => {
    const { store, open, focus, timer } = focusSetup("sess_a");
    timer.tick();
    await flush();
    expect(focus.polls).toEqual([]);
    open();
    await flush();
    expect(timer.intervals.size).toBe(2);
    store.press(BACK);
    expect(timer.intervals.size).toBe(0);
    const n = focus.polls.length;
    timer.tick();
    await flush();
    expect(focus.polls.length).toBe(n);
  });
  it("drops a focus result that arrives after the drawer closed", async () => {
    const { store, stats, open, focus } = focusSetup("sess_a");
    open();
    await flush();
    focus.value = "sess_b";
    const before = stats.values();
    store.press(BACK);
    await flush();
    expect(stats.values()).toEqual(before);
  });
});
