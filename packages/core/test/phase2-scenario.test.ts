import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SHIPPED_PHASE } from "../src/config/defaults";
import { ActionRunner } from "../src/flows/action-runner";
import type { FlowResult } from "../src/flows/action-runner";
import { createPromptSendFlows } from "../src/flows/send-prompt";
import { KeyRegistry } from "../src/key-registry";
import { createSilentLogger } from "../src/logger";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, DRAWER_IDS, posIndex, posOfIndex } from "../src/layout/types";
import type { Pos } from "../src/layout/types";
import { Renderer } from "../src/renderer";
import { resolveView } from "../src/router/view";
import { sceneFrame } from "../src/scene/library";
import type { SceneLibrary } from "../src/scene/library";
import { createSceneScheduler } from "../src/scene/scheduler";
import { DeckStore } from "../src/store";
import type { RunEffect, StoreSnapshot } from "../src/store";
import { PromptGuard } from "../src/work/prompt-guard";
import { FakeAutomation } from "./fakes/fake-automation";

/**
 * Task 24.2: the R9.9 example in Phase 2, with store, router, view, renderer,
 * scene scheduler and action runner wired as in the plugin. The deck, the clock
 * and the OS automation are fakes; no real keystroke or clipboard is touched.
 */
const PHASE = SHIPPED_PHASE;
const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const BACK: Pos = { row: 0, col: 0 };
const indexIn = (page: readonly { id: string }[], id: string): number => {
  const i = page.findIndex((k) => k.id === id);
  if (i < 0) throw new Error(`no key ${id}`);
  return i;
};
const SESSIONS = indexIn(LAYOUT.home, "home.sessions");
const STOP = indexIn(LAYOUT.home, "home.stop");
const LIVE = new Set([SESSIONS, STOP]);

const COUNTS = { normal: 3, worried: 2, onfire: 4 } as const;
const library: SceneLibrary = {
  frameCount: (m) => COUNTS[m],
  tile: (m, r, c, f) => `tile:${m}:${sceneFrame(f, COUNTS[m])}:${r}:${c}`,
  preload: () => {},
};

function setup() {
  let now = 1_000;
  const automation = new FakeAutomation();
  const logger = createSilentLogger();
  const guard = new PromptGuard({ now: () => now, logger });
  const runner = new ActionRunner({
    flows: createPromptSendFlows(automation, { ensure: async () => void (await automation.activateKiro()) }),
    promptGuard: guard,
    notify: async () => {},
    logger,
  });

  // Fake deck: the last image drawn at each position.
  const deckImages = new Map<number, string>();
  const writes: string[] = [];
  const setImage = (pos: Pos, image: string): Promise<void> => {
    deckImages.set(posIndex(pos), image);
    writes.push(image);
    return Promise.resolve();
  };
  const keyRegistry = new KeyRegistry();
  for (let i = 0; i < 15; i += 1) keyRegistry.register(`k${i}`, posOfIndex(i));

  let tick: (() => void) | undefined;
  const effects: RunEffect[] = [];
  const runs: Promise<FlowResult>[] = [];
  let lastEpoch = 0;
  let renderer: Renderer | undefined;
  const store: DeckStore = new DeckStore({
    registry: new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS }),
    phase: PHASE,
    now: () => now,
    onEffect: (effect) => {
      effects.push(effect);
      runs.push(runner.run(effect.action));
    },
    // Same wiring as plugin.ts: redraw on every screen change.
    onChange: (snapshot) => {
      if (snapshot.epoch !== lastEpoch) {
        lastEpoch = snapshot.epoch;
        renderer?.applyView(snapshot.router);
      }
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
    clock: { setInterval: (fn) => ((tick = fn), 1), clearInterval: () => (tick = undefined) },
    library,
    deck: { setImage },
    getView: () => renderer!.getView(),
    getMood: () => store.getSnapshot().mood,
    logger,
  });
  renderer.attachScheduler(scheduler);
  renderer.applyView(store.getSnapshot().router);

  /** The hook server path: Kiro's UserPromptSubmit or Stop hook. */
  const hook = (type: "SUBMIT" | "STOP_HOOK") => {
    if (type === "SUBMIT") runner.onSubmit();
    store.hookEvent({ type, id: "sess_a" });
  };
  // Let the previous batch of deck writes settle first; the scheduler skips a tick while one is pending (R14.8).
  const fire = async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
    now += 66;
    tick?.();
  };
  return { store, automation, effects, runs, deckImages, writes, scheduler, hook, fire };
}

/** R5.11: exactly one valid screen, and the drawer (depth at most one) agrees with the work flag. */
function expectValid(s: StoreSnapshot): void {
  expect(["idle", "working"]).toContain(s.router.mode);
  expect(s.router.drawer === null || DRAWER_IDS.includes(s.router.drawer)).toBe(true);
  expect(Object.keys(s.router).sort()).toEqual(["drawer", "mode"]);
  expect(s.workActive).toBe(s.router.mode === "working");
}

function expectHome(deckImages: Map<number, string>): void {
  for (let i = 0; i < 15; i += 1) {
    const key = LAYOUT.home[i]!;
    expect(deckImages.get(i)).toMatch(new RegExp(`^img:${key.id}:`));
  }
}

describe("Phase 2 working-screen scenario (R9.9)", () => {
  /** **Validates: Requirements 9.9, 5.11** */
  it("Git, Review Changes, SUBMIT, scene with Sessions and Stop live, Sessions, BACK, STOP_HOOK, home", async () => {
    expect(PHASE).toBe(2);
    const t = setup();
    const snap = () => t.store.getSnapshot();
    expectHome(t.deckImages);
    expectValid(snap());

    // Open Git from home.
    t.store.press(posOfIndex(indexIn(LAYOUT.home, "home.git")));
    expect(snap().router).toEqual({ mode: "idle", drawer: "git" });
    expectValid(snap());
    LAYOUT.drawers.git.forEach((k, i) => expect(t.deckImages.get(i)).toBe(`img:${k.id}:true`));
    expect(t.scheduler.isRunning()).toBe(false);

    // Review Changes runs the prompt flow through the mocked automation; the drawer stays open (R5.10).
    t.store.press(posOfIndex(indexIn(LAYOUT.drawers.git, "git.review-changes")));
    expect(t.effects).toEqual([{ type: "RUN", action: "git.review-changes" }]);
    await expect(Promise.all(t.runs)).resolves.toEqual([{ feedback: "ok" }]);
    expect(t.automation.methodNames).toContain("pasteboard.writeText");
    expect(snap().router).toEqual({ mode: "idle", drawer: "git" });
    const automationCalls = t.automation.calls.length;

    // Kiro's hook reports SUBMIT: the Git drawer closes and the scene starts.
    t.hook("SUBMIT");
    expect(snap().router).toEqual({ mode: "working", drawer: null });
    expectValid(snap());
    expect(t.scheduler.isRunning()).toBe(true);
    await t.fire();
    for (let i = 0; i < 15; i += 1) {
      const image = t.deckImages.get(i)!;
      if (LIVE.has(i)) expect(image).toBe(`img:${LAYOUT.home[i]!.id}:true`);
      else expect(image).toMatch(/^tile:normal:\d:/);
    }
    // No Git key is left on the deck.
    expect([...t.deckImages.values()].some((img) => img.startsWith("img:git."))).toBe(false);

    // Every non-live press does nothing: no effect, no automation call, same screen.
    const epoch = snap().epoch;
    for (let i = 0; i < 15; i += 1) {
      if (LIVE.has(i)) continue;
      expect(t.store.press(posOfIndex(i))).toBeUndefined();
    }
    expect(t.effects).toHaveLength(1);
    expect(t.automation.calls).toHaveLength(automationCalls);
    expect(snap().router).toEqual({ mode: "working", drawer: null });
    expect(snap().epoch).toBe(epoch);

    // Sessions opens its drawer over the working screen; the scene is suspended.
    t.store.press(posOfIndex(SESSIONS));
    expect(snap().router).toEqual({ mode: "working", drawer: "sessions" });
    expectValid(snap());
    expect(t.scheduler.isRunning()).toBe(false);
    const opened = t.writes.length;
    await t.fire();
    expect(t.writes.length).toBe(opened); // no tile after the drawer opened
    LAYOUT.drawers.sessions.forEach((k, i) => expect(t.deckImages.get(i)).toMatch(new RegExp(`^img:${k.id}:`)));
    expect([...t.deckImages.values()].some((img) => img.startsWith("tile:"))).toBe(false);

    // BACK returns to the working screen and the scene resumes.
    t.store.press(BACK);
    expect(snap().router).toEqual({ mode: "working", drawer: null });
    expectValid(snap());
    expect(t.scheduler.isRunning()).toBe(true);
    for (let i = 0; i < 15; i += 1) {
      const image = t.deckImages.get(i)!;
      if (LIVE.has(i)) expect(image).toBe(`img:${LAYOUT.home[i]!.id}:true`);
      else expect(image).toMatch(/^tile:normal:0:/);
    }
    await t.fire();
    expect(t.deckImages.get(posIndex({ row: 1, col: 1 }))).toMatch(/^tile:normal:1:/);
    expect(t.effects).toHaveLength(1);
    expect(t.automation.calls).toHaveLength(automationCalls);

    // Kiro's Stop hook: the scene stops and every home key is restored.
    t.hook("STOP_HOOK");
    expect(snap().router).toEqual({ mode: "idle", drawer: null });
    expectValid(snap());
    expect(t.scheduler.isRunning()).toBe(false);
    const stopped = t.writes.length;
    await t.fire();
    expect(t.writes.length).toBe(stopped);
    expectHome(t.deckImages);
    expect(resolveView(snap().router, LAYOUT, PHASE).every((c) => c.kind === "key" && c.page === "home")).toBe(true);
  });
});
