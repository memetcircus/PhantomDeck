import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ACTION_IDS,
  DEFAULT_THRESHOLDS,
  DeckStore,
  DrawerRegistry,
  LAYOUT,
  createSceneScheduler,
  loadConfig,
} from "@phantomdeck/core";
import type { HealthPoller, Logger, Mood, Pos, PollTimer, SceneLibrary, SceneScheduler } from "@phantomdeck/core";
import { createHealthWiring, createNodeHealthFs, createNodeTimer, defaultSessionsRoot } from "../src/health-wiring";

const HERE = dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = join(HERE, "../../../assets/icons");
const SESSION = "sess_abc";

/** Manual clock implementing the timer port. */
class FakeTimer implements PollTimer {
  now = 0;
  private next = 1;
  private tasks = new Map<number, { at: number; fn: () => void; every?: number }>();
  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.next++;
    this.tasks.set(id, { at: this.now + ms, fn });
    return id;
  }
  setInterval(fn: () => void, ms: number): unknown {
    const id = this.next++;
    this.tasks.set(id, { at: this.now + ms, fn, every: ms });
    return id;
  }
  clearTimeout(h: unknown): void {
    this.tasks.delete(h as number);
  }
  clearInterval(h: unknown): void {
    this.tasks.delete(h as number);
  }
  get active(): number {
    return this.tasks.size;
  }
  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      let pick: [number, { at: number; fn: () => void; every?: number }] | null = null;
      for (const e of this.tasks) if (e[1].at <= end && (!pick || e[1].at < pick[1].at)) pick = e;
      if (!pick) break;
      const [id, t] = pick;
      this.now = t.at;
      if (t.every !== undefined) t.at += t.every;
      else this.tasks.delete(id);
      t.fn();
    }
    this.now = end;
  }
}

const line = (payload: object): string => JSON.stringify({ payload }) + "\n";
const usage = (pct: number): string => line({ key: "contextUsage", value: { usagePercentage: pct } });
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

let root: string;
let file: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "phantomdeck-health-"));
  mkdirSync(join(root, "ws1", SESSION), { recursive: true });
  file = join(root, "ws1", SESSION, "messages.jsonl");
  writeFileSync(file, "");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function recordingLogger(): { logger: Logger; debug: string[]; all: string[] } {
  const debug: string[] = [];
  const all: string[] = [];
  const rec = (level: string) => (m: string) => {
    all.push(`${level}:${m}`);
    if (level === "debug") debug.push(m);
  };
  return {
    logger: { debug: rec("debug"), info: rec("info"), warn: rec("warn"), error: rec("error") },
    debug,
    all,
  };
}

interface Rig {
  store: DeckStore;
  timer: FakeTimer;
  poller: HealthPoller;
  moods: Mood[];
  scheduler: SceneScheduler;
  images: string[];
  log: ReturnType<typeof recordingLogger>;
}

/** Real DeckStore, real temp-dir file system, fake clock, scheduler over a fake library and deck. */
function rig(thresholds = DEFAULT_THRESHOLDS): Rig {
  const timer = new FakeTimer();
  const log = recordingLogger();
  const moods: Mood[] = [];
  const images: string[] = [];
  let poller: HealthPoller | undefined;
  let scheduler: SceneScheduler | undefined;
  const store: DeckStore = new DeckStore({
    registry: new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS }),
    phase: 1,
    now: () => timer.now,
    onEffect: () => {},
    onChange: (s) => {
      if (moods.at(-1) !== s.mood) moods.push(s.mood);
      if (s.workActive && !scheduler?.isRunning()) scheduler?.start();
      if (!s.workActive) scheduler?.stop();
      poller?.onSnapshot(s);
    },
  });
  poller = createHealthWiring({
    store,
    fs: createNodeHealthFs(),
    root,
    timer,
    now: () => timer.now,
    thresholds,
    logger: log.logger,
  });
  const library: SceneLibrary = {
    frameCount: () => 4,
    tile: (m, r, c, f) => `tile:${m}:${f % 4}:${r}:${c}`,
    preload: () => {},
  };
  const cells: Pos[] = [];
  for (const row of [0, 1, 2] as const) for (const col of [0, 1, 2, 3, 4] as const) cells.push({ row, col });
  scheduler = createSceneScheduler({
    clock: { setInterval: (fn, ms) => timer.setInterval(fn, ms), clearInterval: (h) => timer.clearInterval(h) },
    library,
    deck: {
      setImage: (_pos, image) => {
        images.push(image);
        return Promise.resolve();
      },
    },
    getView: () => ({ epoch: store.getSnapshot().epoch, sceneCells: cells }),
    getMood: () => store.getSnapshot().mood,
    logger: log.logger,
    intervalMs: 100,
  });
  return { store, timer, poller, moods, scheduler, images, log };
}

describe("node health fs", () => {
  it("stat, listDir and a partial read work on a real directory; failures give null", () => {
    const fs = createNodeHealthFs();
    writeFileSync(file, "abcdef");
    expect(fs.stat(file)?.size).toBe(6);
    expect(fs.stat(join(root, "ws1"))).toBeNull(); // a directory is not a session file
    expect(fs.stat(join(root, "missing"))).toBeNull();
    expect(fs.listDir(root)).toEqual(["ws1"]);
    expect(fs.listDir(join(root, "missing"))).toBeNull();
    expect(Buffer.from(fs.read(file, 2, 3)).toString()).toBe("cde");
    expect(fs.read(file, 4, 100).length).toBe(2);
  });

  it("the default sessions root is under the home directory, not a fixed path", () => {
    expect(defaultSessionsRoot().endsWith(join(".kiro", "sessions"))).toBe(true);
  });

  it("the node timer unrefs its interval", () => {
    const timer = createNodeTimer();
    const h = timer.setInterval(() => {}, 1000) as NodeJS.Timeout;
    expect(h.hasRef()).toBe(false);
    timer.clearInterval(h);
  });
});

describe("health wiring", () => {
  /** **Validates: Requirements 11.7** */
  it("idle never polls; polling starts on work start and stops on work end", () => {
    const t = rig();
    appendFileSync(file, usage(10));
    t.timer.advance(60_000);
    expect(t.timer.active).toBe(0);

    t.store.hookEvent({ type: "SUBMIT", id: SESSION });
    expect(t.timer.active).toBeGreaterThan(0);
    t.store.hookEvent({ type: "STOP_HOOK", id: SESSION });
    expect(t.timer.active).toBe(0);
  });

  /** **Validates: Requirements 9.7, 11.7, 12.7** */
  it("reads once right after work start, polls every 3000 ms and moves the mood from normal to worried to onfire", () => {
    const t = rig();
    appendFileSync(file, usage(10));
    t.store.hookEvent({ type: "SUBMIT", id: SESSION });
    t.timer.advance(0);
    expect(t.store.getSnapshot().mood).toBe("normal");

    appendFileSync(file, usage(65));
    t.timer.advance(2999);
    expect(t.store.getSnapshot().mood).toBe("normal");
    t.timer.advance(1);
    expect(t.store.getSnapshot().mood).toBe("worried");

    appendFileSync(file, usage(80));
    t.timer.advance(3000);
    expect(t.store.getSnapshot().mood).toBe("onfire");

    t.store.hookEvent({ type: "STOP_HOOK", id: SESSION });
    expect(t.store.getSnapshot().mood).toBe("normal"); // the idle deck is never tinted (R12.7)
    expect(t.moods).toEqual(["normal", "worried", "onfire", "normal"]);
  });

  /** **Validates: Requirements 12.6** */
  it("uses the thresholds it is given, so a lowered config value changes the mood", () => {
    const t = rig({ ...DEFAULT_THRESHOLDS, ctxWorried: 10, ctxOnfire: 20 });
    appendFileSync(file, usage(15));
    t.store.hookEvent({ type: "SUBMIT", id: SESSION });
    t.timer.advance(0);
    expect(t.store.getSnapshot().mood).toBe("worried");
    appendFileSync(file, usage(25));
    t.timer.advance(3000);
    expect(t.store.getSnapshot().mood).toBe("onfire");
  });

  /** **Validates: Requirements 11.7** */
  it("file growth sends ACTIVITY, which keeps a long run past the inactivity timeout", () => {
    const t = rig();
    appendFileSync(file, usage(10));
    t.store.hookEvent({ type: "SUBMIT", id: SESSION });
    t.timer.advance(0);
    // Default timeout is 10 minutes. Keep the file growing every poll for 15 minutes.
    for (let i = 0; i < 300; i += 1) {
      appendFileSync(file, usage(10));
      t.timer.advance(3000);
      t.store.tick();
    }
    expect(t.store.getSnapshot().workActive).toBe(true);
    // Without growth the session expires.
    t.timer.advance(11 * 60_000);
    t.store.tick();
    expect(t.store.getSnapshot().workActive).toBe(false);
  });

  /** **Validates: Requirements 11.8** */
  it("logs only counts at debug level, once per change, and never file contents", () => {
    const t = rig();
    writeFileSync(file, line({ type: "user", images: [1, 2, 3], text: "SECRET-PROMPT" }) + usage(62));
    t.store.hookEvent({ type: "SUBMIT", id: SESSION });
    t.timer.advance(0);
    t.timer.advance(9000); // steady values: no further health line
    expect(t.log.debug.filter((m) => m.startsWith("health:"))).toEqual([
      "health: usage=62 media=3 mood=worried",
    ]);
    expect(t.log.all.join("\n")).not.toContain("SECRET-PROMPT");
    expect(t.log.all.join("\n")).not.toContain(root);
  });

  /** **Validates: Requirements 12.7, 14.5** */
  it("a mood change mid-scene keeps writing a full tile set every tick with no blank", async () => {
    const t = rig();
    appendFileSync(file, usage(10));
    t.store.hookEvent({ type: "SUBMIT", id: SESSION }); // starts the scheduler: first tick is synchronous
    const ticks: string[][] = [];
    let seen = 0;
    const collect = (): void => {
      ticks.push(t.images.slice(seen));
      seen = t.images.length;
    };
    collect();
    await flush(); // the writes of the first tick settle, so the next tick is not skipped (R14.8)
    const step = async (ms: number): Promise<void> => {
      for (let done = 0; done < ms; done += 100) {
        t.timer.advance(100);
        await flush();
        collect();
      }
    };
    await step(2900);
    appendFileSync(file, usage(65));
    await step(3000);
    appendFileSync(file, usage(80));
    await step(3000);

    expect(ticks.map((b) => b.length)).toEqual(ticks.map(() => 15));
    expect(t.images.every((img) => img.startsWith("tile:") && img.length > 5)).toBe(true);
    const order = ticks.map((batch) => (batch[0] as string).split(":")[1]);
    expect(order[0]).toBe("normal");
    expect(order).toContain("worried");
    expect(order.at(-1)).toBe("onfire");
    const firstWorried = order.indexOf("worried");
    const firstOnfire = order.indexOf("onfire");
    expect(firstWorried).toBeLessThan(firstOnfire);
    // Each tick belongs to exactly one mood (no mixed batches).
    for (const batch of ticks) expect(new Set(batch.map((i) => i.split(":")[1])).size).toBe(1);
  });
});

describe("plugin entry", () => {
  it("passes the loaded config thresholds to the health wiring, not the constants", () => {
    const source = readFileSync(join(HERE, "../src/plugin.ts"), "utf8");
    expect(source).toContain("thresholds: config.thresholds");
    expect(source).not.toMatch(/thresholds:\s*DEFAULT_THRESHOLDS/);
  });

  it("a config file with a lowered threshold reaches config.thresholds and invalid fields fall back one by one", () => {
    const path = join(root, "config.json");
    writeFileSync(path, JSON.stringify({ thresholds: { ctxWorried: 5, ctxOnfire: "x", mediaWorried: 2 } }));
    const { config, fellBack } = loadConfig(path);
    expect(config.thresholds).toEqual({ ...DEFAULT_THRESHOLDS, ctxWorried: 5, mediaWorried: 2 });
    expect(fellBack).toEqual(["thresholds.ctxOnfire"]);
  });
});
