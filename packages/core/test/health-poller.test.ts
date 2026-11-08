import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS } from "../src/layout/types";
import { createSessionLocator } from "../src/health/locator";
import { createHealthPoller, type PollTimer } from "../src/health/poller";
import { createHealthReader } from "../src/health/reader";
import { DeckStore } from "../src/store";
import type { Logger } from "../src/logger";
import type { Mood, StoreSnapshot } from "../src/store";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const FILE = "/sessions/ws1/sess_a/messages.jsonl";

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

function line(payload: object): string {
  return JSON.stringify({ payload }) + "\n";
}
const usage = (pct: number): string => line({ key: "contextUsage", value: { usagePercentage: pct } });

function setup(logger?: Logger) {
  const timer = new FakeTimer();
  let content = "";
  let exists = true;
  let reads = 0;
  const enc = new TextEncoder();
  const fs = {
    listDir: (p: string): string[] | null =>
      p === "/sessions" ? ["ws1"] : p === "/sessions/ws1" ? ["sess_a"] : null,
    stat: (p: string) => (p === FILE && exists ? { mtimeMs: content.length, size: enc.encode(content).length } : null),
    read: (_p: string, offset: number, length: number): Uint8Array => {
      reads++;
      return enc.encode(content).subarray(offset, offset + length);
    },
  };
  const snaps: StoreSnapshot[] = [];
  const moods: Mood[] = [];
  let poller: ReturnType<typeof createHealthPoller> | null = null;
  const store = new DeckStore({
    registry: new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS }),
    phase: 1,
    now: () => timer.now,
    onEffect: () => {},
    onChange: (s) => {
      snaps.push(s);
      if (moods.at(-1) !== s.mood) moods.push(s.mood);
      poller?.onSnapshot(s);
    },
  });
  poller = createHealthPoller({
    store,
    locator: createSessionLocator({ fs, root: "/sessions", now: () => timer.now }),
    reader: createHealthReader(fs),
    stat: fs.stat,
    timer,
    logger,
  });
  return {
    store,
    timer,
    snaps,
    moods,
    get reads() {
      return reads;
    },
    append: (s: string) => (content += s),
    remove: () => (exists = false),
  };
}

describe("health poller", () => {
  /** **Validates: Requirements 11.7** */
  it("idle never polls", () => {
    const t = setup();
    t.timer.advance(60_000);
    expect(t.timer.active).toBe(0);
    expect(t.reads).toBe(0);
  });

  /** **Validates: Requirements 9.7, 11.7** */
  it("reads once after start without blocking, polls every 3000 ms, stops on work end", () => {
    const t = setup();
    t.append(usage(10));
    t.store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    expect(t.reads).toBe(0); // the first read is not synchronous with WORK_START
    expect(t.store.getSnapshot().workActive).toBe(true);
    t.timer.advance(0);
    expect(t.reads).toBe(1);
    t.append(usage(11));
    t.timer.advance(2999);
    expect(t.reads).toBe(1);
    t.timer.advance(1);
    expect(t.reads).toBe(2);
    t.store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
    expect(t.timer.active).toBe(0);
    const before = t.reads;
    t.append(usage(90));
    t.timer.advance(30_000);
    expect(t.reads).toBe(before);
  });

  /** **Validates: Requirements 12.7** */
  it("context changes move the mood to worried then onfire, and work end resets it", () => {
    const t = setup();
    t.append(usage(10));
    t.store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    t.timer.advance(0);
    expect(t.store.getSnapshot().mood).toBe("normal");
    t.append(usage(65));
    t.timer.advance(3000);
    expect(t.store.getSnapshot().mood).toBe("worried");
    t.append(usage(80));
    t.timer.advance(3000);
    expect(t.store.getSnapshot().mood).toBe("onfire");
    t.store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
    expect(t.store.getSnapshot().mood).toBe("normal");
    expect(t.moods).toEqual(["normal", "worried", "onfire", "normal"]);
  });

  /** **Validates: Requirements 11.7** */
  it("sends ACTIVITY only when the file grows, which extends the work deadline", () => {
    const t = setup();
    t.append(usage(10));
    t.store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    t.timer.advance(0);
    const count = t.snaps.length;
    t.timer.advance(3000); // no growth: only the mood check, which is unchanged
    expect(t.snaps.length).toBe(count);
    t.append(usage(11));
    t.timer.advance(3000);
    expect(t.snaps.length).toBeGreaterThan(count); // ACTIVITY notified
    expect(t.store.getSnapshot().workActive).toBe(true);
  });

  /** **Validates: Requirements 11.8** */
  it("logs usage, media and mood at debug level once per change, and nothing else", () => {
    const lines: string[] = [];
    const rec = (level: string) => (m: string) => void lines.push(`${level}:${m}`);
    const t = setup({ debug: rec("debug"), info: rec("info"), warn: rec("warn"), error: rec("error") });
    t.append(line({ type: "user", images: [1, 2], text: "SECRET" }) + usage(62));
    t.store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    t.timer.advance(0);
    t.timer.advance(6000); // unchanged values add no line
    t.append(usage(80));
    t.timer.advance(3000);
    expect(lines.filter((l) => l.includes("health:"))).toEqual([
      "debug:health: usage=62 media=2 mood=worried",
      "debug:health: usage=80 media=2 mood=onfire",
    ]);
    expect(lines.join("\n")).not.toContain("SECRET");
    expect(lines.every((l) => l.startsWith("debug:"))).toBe(true);
  });

  it("unknown or missing file gives normal and does not throw", () => {
    const t = setup();
    t.append(usage(80));
    t.remove();
    t.store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    t.timer.advance(3000);
    expect(t.store.getSnapshot().mood).toBe("normal");
  });
});
