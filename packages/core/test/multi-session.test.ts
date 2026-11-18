import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SHIPPED_PHASE } from "../src/config/defaults";
import { createSessionLocator } from "../src/health/locator";
import { createHealthPoller, type PollTimer } from "../src/health/poller";
import { createHealthReader } from "../src/health/reader";
import { AGENT_STOP_PATH, createHookServer, PROMPT_SUBMIT_PATH } from "../src/hooks/server";
import { KeyRegistry } from "../src/key-registry";
import { createSilentLogger } from "../src/logger";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, posIndex, posOfIndex } from "../src/layout/types";
import type { Pos } from "../src/layout/types";
import { Renderer } from "../src/renderer";
import { resolveView } from "../src/router/view";
import { sceneFrame } from "../src/scene/library";
import type { SceneLibrary } from "../src/scene/library";
import { createSceneScheduler } from "../src/scene/scheduler";
import { DeckStore } from "../src/store";
import type { Mood } from "../src/store";

/**
 * Task 25.1: several Kiro sessions at once (R10). The real DeckStore, work
 * tracker, router, view, renderer, scene scheduler and health poller are wired
 * as in plugin.ts. The deck, the clock and the session files are fakes; the
 * timeout is driven by an injected clock, never by real waits.
 */

const PHASE = SHIPPED_PHASE;
const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const TIMEOUT = 600_000; // DEFAULT_INACTIVITY_TIMEOUT_MS, passed explicitly so the test does not drift.
const TICK_MS = 5000; // plugin.ts TICK_INTERVAL_MS
const POLL_MS = 3000;

const indexIn = (page: readonly { id: string }[], id: string): number => {
  const i = page.findIndex((k) => k.id === id);
  if (i < 0) throw new Error(`no key ${id}`);
  return i;
};
const SESSIONS_KEY = indexIn(LAYOUT.home, "home.sessions");
const STOP_KEY = indexIn(LAYOUT.home, "home.stop");
const GIT_KEY = indexIn(LAYOUT.home, "home.git");
const LIVE = new Set([SESSIONS_KEY, STOP_KEY]);

const COUNTS = { normal: 3, worried: 2, onfire: 4 } as const;
const library: SceneLibrary = {
  frameCount: (m) => COUNTS[m],
  tile: (m, r, c, f) => `tile:${m}:${sceneFrame(f, COUNTS[m])}:${r}:${c}`,
  preload: () => {},
};

/** Manual clock implementing the timer port; also the store's clock. */
class FakeTimer implements PollTimer {
  now = 1_000;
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

const usageLine = (pct: number): string =>
  JSON.stringify({ payload: { key: "contextUsage", value: { usagePercentage: pct } } }) + "\n";

type Id = "sess_a" | "sess_b";
const fileOf = (id: Id): string => `/sessions/ws1/${id}/messages.jsonl`;

function setup() {
  const timer = new FakeTimer();
  const logger = createSilentLogger();

  // Fake session store: one workspace with two session directories.
  const enc = new TextEncoder();
  const contents = new Map<string, string>([
    [fileOf("sess_a"), ""],
    [fileOf("sess_b"), ""],
  ]);
  const fs = {
    listDir: (p: string): string[] | null =>
      p === "/sessions" ? ["ws1"] : p === "/sessions/ws1" ? ["sess_a", "sess_b"] : null,
    stat: (p: string) => {
      const c = contents.get(p);
      return c === undefined ? null : { mtimeMs: c.length, size: enc.encode(c).length };
    },
    read: (p: string, offset: number, length: number): Uint8Array =>
      enc.encode(contents.get(p) ?? "").subarray(offset, offset + length),
  };

  // Fake deck: the last image drawn at each position.
  const deckImages = new Map<number, string>();
  const setImage = (pos: Pos, image: string): Promise<void> => {
    deckImages.set(posIndex(pos), image);
    return Promise.resolve();
  };
  const keyRegistry = new KeyRegistry();
  for (let i = 0; i < 15; i += 1) keyRegistry.register(`k${i}`, posOfIndex(i));

  let sceneTick: (() => void) | undefined;
  let lastEpoch = 0;
  const moods: Mood[] = [];
  let renderer: Renderer | undefined;
  let poller: ReturnType<typeof createHealthPoller> | undefined;
  const store: DeckStore = new DeckStore({
    registry: new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS }),
    phase: PHASE,
    now: () => timer.now,
    onEffect: () => {},
    work: { inactivityTimeoutMs: TIMEOUT },
    // Same wiring as plugin.ts: redraw on a screen change, feed the poller every snapshot.
    onChange: (snapshot) => {
      if (snapshot.epoch !== lastEpoch) {
        lastEpoch = snapshot.epoch;
        renderer?.applyView(snapshot.router);
      }
      if (moods.at(-1) !== snapshot.mood) moods.push(snapshot.mood);
      poller?.onSnapshot(snapshot);
    },
  });
  renderer = new Renderer({
    deck: { setImage, setTitle: () => Promise.resolve() },
    registry: keyRegistry,
    layout: LAYOUT,
    phase: PHASE,
    library,
    getMood: () => store.getSnapshot().mood,
    imageFor: (key, available) => ({ image: `img:${key.id}:${available}`, title: "" }),
  });
  const scheduler = createSceneScheduler({
    clock: { setInterval: (fn) => ((sceneTick = fn), 1), clearInterval: () => (sceneTick = undefined) },
    library,
    deck: { setImage },
    getView: () => renderer!.getView(),
    getMood: () => store.getSnapshot().mood,
    logger,
  });
  renderer.attachScheduler(scheduler);
  renderer.applyView(store.getSnapshot().router);
  poller = createHealthPoller({
    store,
    locator: createSessionLocator({ fs, root: "/sessions", now: () => timer.now }),
    reader: createHealthReader(fs),
    stat: fs.stat,
    timer,
    intervalMs: POLL_MS,
    logger,
  });
  // plugin.ts: setInterval(() => store.tick(), TICK_INTERVAL_MS)
  timer.setInterval(() => store.tick(), TICK_MS);

  /** One scene frame, after the previous batch of deck writes settled (R14.8). */
  const fire = async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
    sceneTick?.();
  };
  const hook = (type: "SUBMIT" | "STOP_HOOK", id: Id) => store.hookEvent({ type, id });
  const append = (id: Id, text: string) => contents.set(fileOf(id), contents.get(fileOf(id)) + text);

  return { store, timer, scheduler, deckImages, moods, fire, hook, append };
}

function expectHome(deckImages: Map<number, string>): void {
  for (let i = 0; i < 15; i += 1) {
    expect(deckImages.get(i)).toMatch(new RegExp(`^img:${LAYOUT.home[i]!.id}:`));
  }
}

async function expectScene(t: ReturnType<typeof setup>, mood: Mood): Promise<void> {
  await t.fire();
  for (let i = 0; i < 15; i += 1) {
    const image = t.deckImages.get(i)!;
    if (LIVE.has(i)) expect(image).toBe(`img:${LAYOUT.home[i]!.id}:true`);
    else expect(image).toMatch(new RegExp(`^tile:${mood}:`));
  }
}

describe("multiple sessions (R10)", () => {
  /** **Validates: Requirements 10.2, 10.3** */
  it("WT-5 at store level: STOP_HOOK(A) keeps the working screen, STOP_HOOK(B) returns home", async () => {
    const t = setup();
    const snap = () => t.store.getSnapshot();
    expectHome(t.deckImages);

    t.hook("SUBMIT", "sess_a");
    const startEpoch = snap().epoch;
    expect(snap().router).toEqual({ mode: "working", drawer: null });
    t.hook("SUBMIT", "sess_b");
    expect(snap().epoch).toBe(startEpoch); // no second WORK_START
    await expectScene(t, "normal");

    t.hook("STOP_HOOK", "sess_a");
    expect(snap().workActive).toBe(true);
    expect(snap().router).toEqual({ mode: "working", drawer: null });
    expect(snap().epoch).toBe(startEpoch); // no WORK_END, no redraw
    expect(t.scheduler.isRunning()).toBe(true);
    await expectScene(t, "normal");

    // A repeated or late Stop for A changes nothing (R7.6).
    t.hook("STOP_HOOK", "sess_a");
    expect(snap().router).toEqual({ mode: "working", drawer: null });

    t.hook("STOP_HOOK", "sess_b");
    expect(snap().workActive).toBe(false);
    expect(snap().router).toEqual({ mode: "idle", drawer: null });
    expect(t.scheduler.isRunning()).toBe(false);
    expectHome(t.deckImages);
  });

  /** **Validates: Requirements 10.4** */
  it("mood follows the most recently submitted session that is still working", async () => {
    const t = setup();
    const snap = () => t.store.getSnapshot();
    t.append("sess_a", usageLine(10)); // normal
    t.append("sess_b", usageLine(80)); // onfire

    t.hook("SUBMIT", "sess_a");
    t.timer.advance(0); // first read
    expect(snap().healthSession).toBe("sess_a");
    expect(snap().mood).toBe("normal");

    t.hook("SUBMIT", "sess_b");
    expect(snap().healthSession).toBe("sess_b");
    t.timer.advance(POLL_MS);
    expect(snap().mood).toBe("onfire");
    await expectScene(t, "onfire");

    // A new prompt in A makes A the mood source again.
    t.hook("SUBMIT", "sess_a");
    expect(snap().healthSession).toBe("sess_a");
    t.timer.advance(POLL_MS);
    expect(snap().mood).toBe("normal");

    // A stops: the mood falls back to B, the remaining working session.
    t.hook("STOP_HOOK", "sess_a");
    expect(snap().healthSession).toBe("sess_b");
    t.timer.advance(POLL_MS);
    expect(snap().mood).toBe("onfire");
    await expectScene(t, "onfire");

    // B's health changes; A's file growing has no effect while A is not working.
    t.append("sess_a", usageLine(99));
    t.append("sess_b", usageLine(65));
    t.timer.advance(POLL_MS);
    expect(snap().mood).toBe("worried");

    t.hook("STOP_HOOK", "sess_b");
    expect(snap().mood).toBe("normal"); // mood applies only while working
    expect(t.moods).toEqual(["normal", "onfire", "normal", "onfire", "worried", "normal"]);
  });


  /** **Validates: Requirements 10.6, 10.2** */
  it("the timeout of one session does not end the other", async () => {
    const t = setup();
    const snap = () => t.store.getSnapshot();
    t.append("sess_a", usageLine(80)); // onfire
    t.append("sess_b", usageLine(10)); // normal
    const t0 = t.timer.now;

    t.hook("SUBMIT", "sess_a");
    t.timer.advance(TIMEOUT / 2);
    t.hook("SUBMIT", "sess_b");
    const startEpoch = snap().epoch;

    // A goes silent. B's file keeps growing, which the poller reports as ACTIVITY for B only.
    while (t.timer.now < t0 + TIMEOUT - POLL_MS) {
      t.append("sess_b", usageLine(10));
      t.timer.advance(POLL_MS);
    }
    expect(snap().workActive).toBe(true);

    // The first tick after A's deadline removes A; B still works and the screen does not change.
    t.timer.advance(POLL_MS + TICK_MS);
    expect(snap().workActive).toBe(true);
    expect(snap().router).toEqual({ mode: "working", drawer: null });
    expect(snap().epoch).toBe(startEpoch);
    expect(snap().healthSession).toBe("sess_b");
    // A late Stop for the expired A changes nothing.
    t.hook("STOP_HOOK", "sess_a");
    expect(snap().workActive).toBe(true);
    await expectScene(t, "normal");

    // B goes silent too: it expires one timeout after its last activity, and the deck returns home.
    const lastActivity = t.timer.now;
    t.timer.advance(TIMEOUT - TICK_MS * 2);
    expect(snap().workActive).toBe(true);
    t.timer.advance(TICK_MS * 3);
    expect(t.timer.now - lastActivity).toBeGreaterThan(TIMEOUT);
    expect(snap().workActive).toBe(false);
    expect(snap().router).toEqual({ mode: "idle", drawer: null });
    expect(t.scheduler.isRunning()).toBe(false);
    expectHome(t.deckImages);
  });
});

describe("multiple sessions: store-level property (R10)", () => {
  const IDS = ["a", "b", "c"] as const;
  type Step =
    | { kind: "SUBMIT" | "STOP_HOOK"; id: (typeof IDS)[number] }
    | { kind: "ACTIVITY" } // the poller: activity of the current mood source only
    | { kind: "ADVANCE"; ms: number } // clock moves, then the plugin's tick runs
    | { kind: "OPEN_GIT" }
    | { kind: "BACK" };
  const idArb = fc.constantFrom(...IDS);
  const stepArb: fc.Arbitrary<Step> = fc.oneof(
    { weight: 4, arbitrary: fc.record({ kind: fc.constant("SUBMIT" as const), id: idArb }) },
    { weight: 3, arbitrary: fc.record({ kind: fc.constant("STOP_HOOK" as const), id: idArb }) },
    { weight: 1, arbitrary: fc.constant({ kind: "ACTIVITY" as const }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant("ADVANCE" as const), ms: fc.integer({ min: 0, max: 1000 }) }) },
    { weight: 1, arbitrary: fc.constant({ kind: "OPEN_GIT" as const }) },
    { weight: 1, arbitrary: fc.constant({ kind: "BACK" as const }) },
  );

  /** **Validates: Requirements 10.2, 10.3, 10.4, 10.6** */
  it("the deck is working iff at least one session works; the mood source is the latest submitted working session", () => {
    const T = 1000;
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 60 }), (steps) => {
        let now = 0;
        const store = new DeckStore({
          registry: new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS }),
          phase: PHASE,
          now: () => now,
          onEffect: () => {},
          work: { inactivityTimeoutMs: T },
        });
        // Model: deadline per working session, and the time of each session's last SUBMIT.
        const deadline = new Map<string, number>();
        const submittedAt = new Map<string, number>();
        let seq = 0;
        let drawer: string | null = null;
        const latest = (): string | null => {
          let best: string | null = null;
          for (const id of deadline.keys()) {
            if (best === null || submittedAt.get(id)! > submittedAt.get(best)!) best = id;
          }
          return best;
        };
        for (const step of steps) {
          const wasWorking = deadline.size > 0;
          switch (step.kind) {
            case "SUBMIT":
              store.hookEvent({ type: "SUBMIT", id: step.id });
              deadline.set(step.id, now + T);
              submittedAt.set(step.id, (seq += 1));
              break;
            case "STOP_HOOK":
              store.hookEvent({ type: "STOP_HOOK", id: step.id });
              deadline.delete(step.id);
              break;
            case "ACTIVITY": {
              const id = store.getSnapshot().healthSession;
              if (id === null) break;
              store.hookEvent({ type: "ACTIVITY", id });
              deadline.set(id, now + T);
              break;
            }
            case "ADVANCE":
              now += step.ms;
              store.tick();
              for (const [id, d] of deadline) if (d <= now) deadline.delete(id);
              break;
            case "OPEN_GIT":
              store.press(posOfIndex(GIT_KEY));
              if (!wasWorking && drawer === null) drawer = "git";
              break;
            case "BACK":
              // (0,0) is BACK only inside a drawer; on home it is the Kiro CLI opener.
              if (store.getSnapshot().router.drawer !== null) store.press({ row: 0, col: 0 });
              if (!wasWorking && drawer === "git") drawer = null;
              break;
          }
          const working = deadline.size > 0;
          if (working !== wasWorking) drawer = null; // WORK_START overrides a drawer, WORK_END lands on home
          const s = store.getSnapshot();
          expect(s.workActive).toBe(working);
          expect(s.router).toEqual({ mode: working ? "working" : "idle", drawer });
          expect(s.healthSession).toBe(latest());
          const view = resolveView(s.router, LAYOUT, PHASE);
          if (!working && drawer === null) {
            expect(view.every((c) => c.kind === "key" && c.page === "home")).toBe(true);
          }
        }
      }),
      { numRuns: 300 },
    );
  });
});

/**
 * Task 25.2: several workspaces and sessions at once (Open Question 17, owner decision
 * 2026-11-13). Events reach the store through the real hook server, wired as in plugin.ts.
 * Events from every workspace count; the tracker keys on session_id; cwd is metadata only.
 */
describe("several workspaces at once (task 25.2)", () => {
  const ALPHA = "/work/alpha";
  const BETA = "/work/beta";

  async function withServer(run: (t: ReturnType<typeof setup>, post: (kind: "submit" | "stop", id: Id, cwd: string) => Promise<void>) => Promise<void>): Promise<void> {
    const t = setup();
    const server = createHookServer({
      port: 0,
      logger: createSilentLogger(),
      onSubmit: (id, cwd) => t.store.hookEvent(cwd === undefined ? { type: "SUBMIT", id } : { type: "SUBMIT", id, cwd }),
      onStop: (id) => t.store.hookEvent({ type: "STOP_HOOK", id }),
    });
    expect(await server.start()).toBe(true);
    const port = server.port()!;
    const post = async (kind: "submit" | "stop", id: Id, cwd: string): Promise<void> => {
      const path = kind === "submit" ? PROMPT_SUBMIT_PATH : AGENT_STOP_PATH;
      const res = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: id, hook_event_name: kind, cwd }),
      });
      expect(res.status).toBe(204);
    };
    try {
      await run(t, post);
    } finally {
      await server.stop();
    }
  }

  /** **Validates: Requirements 10.2, 10.3** */
  it("two workspaces working: STOP_HOOK for one keeps the working screen, the second returns home", async () => {
    await withServer(async (t, post) => {
      const snap = () => t.store.getSnapshot();
      // Neither workspace was seen before; its first submit still starts the working screen.
      await post("submit", "sess_a", ALPHA);
      expect(snap().router).toEqual({ mode: "working", drawer: null });
      await post("submit", "sess_b", BETA);
      const startEpoch = snap().epoch;

      await post("stop", "sess_a", ALPHA);
      expect(snap().workActive).toBe(true);
      expect(snap().router).toEqual({ mode: "working", drawer: null });
      expect(snap().epoch).toBe(startEpoch);
      await expectScene(t, "normal");

      await post("stop", "sess_b", BETA);
      expect(snap().router).toEqual({ mode: "idle", drawer: null });
      expectHome(t.deckImages);
    });
  });

  /** **Validates: Requirements 10.2, 10.3** */
  it("the global and the workspace copy of one hook event count once", async () => {
    await withServer(async (t, post) => {
      const snap = () => t.store.getSnapshot();
      // Each submit arrives twice (global hook and workspace hook).
      await post("submit", "sess_a", ALPHA);
      await post("submit", "sess_a", ALPHA);
      await post("submit", "sess_b", BETA);
      await post("submit", "sess_b", BETA);
      const startEpoch = snap().epoch;

      // Both copies of A's Stop: B still works.
      await post("stop", "sess_a", ALPHA);
      await post("stop", "sess_a", ALPHA);
      expect(snap().router).toEqual({ mode: "working", drawer: null });
      expect(snap().epoch).toBe(startEpoch);

      // One copy of B's Stop is enough: the doubled submit was one session, not two.
      await post("stop", "sess_b", BETA);
      expect(snap().router).toEqual({ mode: "idle", drawer: null });
      const homeEpoch = snap().epoch;
      await post("stop", "sess_b", BETA);
      expect(snap().epoch).toBe(homeEpoch);
    });
  });

  /** **Validates: Requirements 10.4** */
  it("mood follows the most recently submitted working session, whatever its workspace", async () => {
    await withServer(async (t, post) => {
      const snap = () => t.store.getSnapshot();
      t.append("sess_a", usageLine(10)); // normal
      t.append("sess_b", usageLine(80)); // onfire

      await post("submit", "sess_a", ALPHA);
      t.timer.advance(0);
      expect(snap().mood).toBe("normal");

      await post("submit", "sess_b", BETA);
      expect(snap().healthSession).toBe("sess_b");
      t.timer.advance(POLL_MS);
      expect(snap().mood).toBe("onfire");
      await expectScene(t, "onfire");

      // A new prompt in the other workspace makes A the mood source again (R10.4).
      await post("submit", "sess_a", ALPHA);
      expect(snap().healthSession).toBe("sess_a");
      t.timer.advance(POLL_MS);
      expect(snap().mood).toBe("normal");

      await post("stop", "sess_a", ALPHA);
      expect(snap().healthSession).toBe("sess_b");
      t.timer.advance(POLL_MS);
      expect(snap().mood).toBe("onfire");
    });
  });

  /** **Validates: Requirements 10.6** */
  it("the timeout of a session in one workspace does not end a session in another", async () => {
    await withServer(async (t, post) => {
      const snap = () => t.store.getSnapshot();
      const t0 = t.timer.now;
      await post("submit", "sess_a", ALPHA);
      t.timer.advance(TIMEOUT / 2);
      await post("submit", "sess_b", BETA);
      const startEpoch = snap().epoch;

      // A's deadline passes; B is half a timeout from its own.
      t.timer.advance(t0 + TIMEOUT + TICK_MS - t.timer.now);
      expect(snap().workActive).toBe(true);
      expect(snap().healthSession).toBe("sess_b");
      expect(snap().router).toEqual({ mode: "working", drawer: null });
      expect(snap().epoch).toBe(startEpoch);

      // B expires one timeout after its submit.
      t.timer.advance(TIMEOUT / 2);
      expect(snap().router).toEqual({ mode: "idle", drawer: null });
      expectHome(t.deckImages);
    });
  });
});
