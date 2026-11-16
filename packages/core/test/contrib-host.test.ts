import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ContributionHost } from "../src/contrib/host";
import type { DrawerNav, KeyEffect } from "../src/contrib/host";
import type { FlowResult } from "../src/flows/action-runner";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import type { DrawerContribution } from "../src/layout/drawer-registry";
import { ACTION_IDS, back, custom, empty, posOfIndex } from "../src/layout/types";
import type { KeyDef, Pos } from "../src/layout/types";
import type { Logger } from "../src/logger";
import { DeckStore } from "../src/store";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
const DRAWER = "kiro-cli" as const;
const KEY_ID = "kiro-cli.custom";
const EFFECT: KeyEffect = { type: "KEY", drawer: DRAWER, sub: null, keyId: KEY_ID };

const page = (): KeyDef[] => {
  const p: KeyDef[] = [back(DRAWER), custom(KEY_ID, "Custom", { phase: 2 })];
  while (p.length < 15) p.push(empty(`${DRAWER}.empty-${p.length}`));
  return p;
};

const OPENER: Pos = posOfIndex(LAYOUT.home.findIndex((k) => k.id === "home.kiro-cli"));

function recordingLogger(): Logger & { warns: string[] } {
  const warns: string[] = [];
  return { warns, debug: () => {}, info: () => {}, warn: (m: string) => warns.push(m), error: () => {} };
}

function setup(onPress: DrawerContribution["onPress"]) {
  const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
  registry.contributeDrawer({ drawer: DRAWER, page: page(), onPress });
  const store = new DeckStore({ registry, phase: 2, now: () => 0, onEffect: () => {} });
  const logger = recordingLogger();
  const host = new ContributionHost({ registry, store, logger });
  store.press(OPENER);
  expect(store.getSnapshot().router.drawer).toBe(DRAWER);
  return { registry, store, host, logger };
}

/** **Validates: Requirements 31.2, 31.4, 1.1** (design X1, X4) */
describe("ContributionHost.press", () => {
  it("reaches the handler with the key id and returns its result", async () => {
    const calls: string[] = [];
    const { host } = setup((keyId) => {
      calls.push(keyId);
      return { feedback: "ok" };
    });
    await expect(host.press(EFFECT)).resolves.toEqual({ feedback: "ok" });
    expect(calls).toEqual([KEY_ID]);
  });

  it("DeckStore.press returns the KEY effect of a custom key and keeps it out of onEffect", () => {
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    registry.contributeDrawer({ drawer: DRAWER, page: page(), onPress: () => ({ feedback: "ok" }) });
    const effects: unknown[] = [];
    const store = new DeckStore({ registry, phase: 2, now: () => 0, onEffect: (e) => effects.push(e) });
    store.press(OPENER);
    expect(store.press(posOfIndex(1))).toEqual(EFFECT);
    expect(effects).toEqual([]);
  });

  it("nav.close dispatches CLOSE_DRAWER and shows the parent screen", async () => {
    const { host, store } = setup((_id, nav) => {
      nav.close();
      return { feedback: "ok" };
    });
    await host.press(EFFECT);
    expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: null });
  });

  it("ignores a nav call from an older view", async () => {
    let nav: DrawerNav | undefined;
    let release: (r: FlowResult) => void = () => {};
    const { host, store } = setup((_id, n) => {
      nav = n;
      return new Promise<FlowResult>((resolve) => (release = resolve));
    });
    const pending = host.press(EFFECT);
    // Work starts (drawer closes), work ends, and the user opens the drawer again.
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    store.hookEvent({ type: "STOP_HOOK", id: "sess_a" });
    store.press(OPENER);
    expect(store.getSnapshot().router.drawer).toBe(DRAWER);
    nav?.close();
    release({ feedback: "ok" });
    await pending;
    expect(store.getSnapshot().router.drawer).toBe(DRAWER);
  });

  it("a throwing handler gives alert with one warning", async () => {
    const { host, logger } = setup(() => {
      throw new Error("boom");
    });
    await expect(host.press(EFFECT)).resolves.toEqual({ feedback: "alert" });
    expect(logger.warns).toHaveLength(1);
  });

  it("a rejecting handler gives alert with one warning", async () => {
    const { host, logger } = setup(() => Promise.reject(new Error("boom")));
    await expect(host.press(EFFECT)).resolves.toEqual({ feedback: "alert" });
    expect(logger.warns).toHaveLength(1);
  });
});

describe("DrawerRegistry.contributeDrawer", () => {
  it("registers the page and the contribution", () => {
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    expect(registry.contribution(DRAWER)).toBeUndefined();
    const c: DrawerContribution = { drawer: DRAWER, page: page(), onPress: () => ({ feedback: "ok" }) };
    registry.contributeDrawer(c);
    expect(registry.contribution(DRAWER)).toBe(c);
    expect(registry.freeze().drawers[DRAWER][1]?.id).toBe(KEY_ID);
  });

  it("contribute(id, page) still works and registers no handler", () => {
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    registry.contribute(DRAWER, page());
    expect(registry.contribution(DRAWER)).toBeUndefined();
    expect(registry.freeze().drawers[DRAWER][1]?.id).toBe(KEY_ID);
  });
});

/** Fake one-shot timer and clock for the hold gesture. `advance` fires due timers in order. */
function fakeClock() {
  let now = 0;
  let next = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    timer: {
      setTimeout: (fn: () => void, ms: number) => {
        const id = next++;
        pending.set(id, { at: now + ms, fn });
        return id;
      },
      clearTimeout: (handle: unknown) => void pending.delete(handle as number),
    },
    /** Move the clock; with `fire: false` the timers stay pending (a late timer). */
    advance(ms: number, fire = true) {
      now += ms;
      if (!fire) return;
      for (const [id, t] of [...pending].sort((a, b) => a[1].at - b[1].at)) {
        if (t.at > now) continue;
        pending.delete(id);
        t.fn();
      }
    },
    pendingCount: () => pending.size,
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const POS: Pos = posOfIndex(1);

function holdSetup(overrides: Partial<DrawerContribution> = {}, holdMs: number | undefined = 1000) {
  const calls: string[] = [];
  const feedback: FlowResult[] = [];
  const clock = fakeClock();
  const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
  registry.contributeDrawer({
    drawer: DRAWER,
    page: page(),
    onPress: (id) => {
      calls.push(`press ${id}`);
      return { feedback: "ok" };
    },
    holdMsFor: () => holdMs,
    onHold: () => {
      calls.push(`hold ${clock.now()}`);
      return { feedback: "ignored" };
    },
    onRelease: (_id, _nav, info) => {
      calls.push(`release ${info.heldMs} ${info.held}`);
      return { feedback: "ok" };
    },
    ...overrides,
  });
  const store = new DeckStore({ registry, phase: 2, now: () => 0, onEffect: () => {} });
  const logger = recordingLogger();
  const host = new ContributionHost({ registry, store, logger, timer: clock.timer, now: clock.now });
  store.press(OPENER);
  for (let i = 0; i < 15; i += 1) store.keyAppeared(posOfIndex(i));
  const down = () => host.keyDown(EFFECT, POS, (r) => feedback.push(r));
  return { host, store, clock, calls, feedback, logger, down };
}

/** **Validates: Requirements 31.9, 31.10, 32.15** (design X10) */
describe("ContributionHost hold gesture", () => {
  it("a key-up at 999 ms gives one onRelease with held false and no onHold", async () => {
    const { host, clock, calls, feedback, down } = holdSetup();
    down();
    clock.advance(999);
    host.keyUp(POS);
    await flush();
    expect(calls).toEqual(["release 999 false"]);
    expect(feedback).toEqual([{ feedback: "ok" }]);
    expect(clock.pendingCount()).toBe(0);
  });

  it("a key held to 1000 ms gives onHold at 1000 ms and onRelease with held true at key-up", async () => {
    const { host, clock, calls, feedback, down } = holdSetup();
    down();
    clock.advance(1000);
    await flush();
    expect(calls).toEqual(["hold 1000"]);
    clock.advance(500);
    host.keyUp(POS);
    await flush();
    expect(calls).toEqual(["hold 1000", "release 1500 true"]);
    expect(feedback).toEqual([{ feedback: "ignored" }, { feedback: "ok" }]);
  });

  it("a late timer with a key-up after 1000 ms gives onHold then onRelease", async () => {
    const { host, clock, calls, down } = holdSetup();
    down();
    clock.advance(1200, false);
    host.keyUp(POS);
    await flush();
    expect(calls).toEqual(["hold 1200", "release 1200 true"]);
    expect(clock.pendingCount()).toBe(0);
  });

  it("onRelease waits for a running onHold", async () => {
    let finish: (r: FlowResult) => void = () => {};
    const order: string[] = [];
    const { host, clock, down } = holdSetup({
      onHold: () => {
        order.push("hold start");
        return new Promise<FlowResult>((resolve) => (finish = resolve));
      },
      onRelease: () => {
        order.push("release");
        return { feedback: "ok" };
      },
    });
    down();
    clock.advance(1000);
    host.keyUp(POS);
    await flush();
    expect(order).toEqual(["hold start"]);
    order.push("hold end");
    finish({ feedback: "ignored" });
    await flush();
    expect(order).toEqual(["hold start", "hold end", "release"]);
  });

  const drops: [string, (s: ReturnType<typeof holdSetup>) => void][] = [
    ["WORK_START", ({ store }) => store.hookEvent({ type: "SUBMIT", id: "sess_a" })],
    ["KEYS_LOST", ({ store }) => store.keyLost(posOfIndex(14))],
    ["a drawer close", ({ store }) => store.closeDrawer(DRAWER)],
    ["cancel", ({ host }) => host.cancel(POS)],
  ];
  for (const [name, drop] of drops) {
    it(`${name} during the hold gives no callback and the later key-up does nothing`, async () => {
      const s = holdSetup();
      s.down();
      s.clock.advance(500);
      drop(s);
      s.clock.advance(1000);
      s.host.keyUp(POS);
      await flush();
      expect(s.calls).toEqual([]);
      expect(s.feedback).toEqual([]);
    });
  }

  it("a second key-down replaces the gesture", async () => {
    const { host, clock, calls, down } = holdSetup();
    down();
    clock.advance(800);
    down();
    clock.advance(800);
    await flush();
    expect(calls).toEqual([]);
    expect(clock.pendingCount()).toBe(1);
    host.keyUp(POS);
    await flush();
    expect(calls).toEqual(["release 800 false"]);
  });

  for (const [name, ms] of [
    ["no threshold", undefined],
    ["zero", 0],
    ["a fraction", 1.5],
    ["over 10 000", 10_001],
  ] as const) {
    it(`a key with ${name} gets onPress at key-down and nothing at key-up`, async () => {
      const { host, clock, calls, feedback, down } = holdSetup({ holdMsFor: () => ms });
      down();
      await flush();
      expect(calls).toEqual([`press ${KEY_ID}`]);
      expect(clock.pendingCount()).toBe(0);
      clock.advance(2000);
      host.keyUp(POS);
      await flush();
      expect(calls).toEqual([`press ${KEY_ID}`]);
      expect(feedback).toEqual([{ feedback: "ok" }]);
    });
  }

  it("a contribution without holdMsFor gets onPress at key-down", async () => {
    const { host, calls, feedback } = holdSetup({ holdMsFor: undefined });
    host.keyDown(EFFECT, POS, (r) => feedback.push(r));
    await flush();
    host.keyUp(POS);
    await flush();
    expect(calls).toEqual([`press ${KEY_ID}`]);
  });

  it("a throwing onHold gives alert with one warning, and the release still runs", async () => {
    const { host, clock, calls, feedback, logger, down } = holdSetup({
      onHold: () => {
        throw new Error("boom");
      },
    });
    down();
    clock.advance(1000);
    await flush();
    expect(feedback).toEqual([{ feedback: "alert" }]);
    expect(logger.warns).toHaveLength(1);
    host.keyUp(POS);
    await flush();
    expect(calls).toEqual(["release 1000 true"]);
  });

  it("a throwing onRelease gives alert with one warning", async () => {
    const { host, clock, feedback, logger, down } = holdSetup({
      onRelease: () => Promise.reject(new Error("boom")),
    });
    down();
    clock.advance(10);
    host.keyUp(POS);
    await flush();
    expect(feedback).toEqual([{ feedback: "alert" }]);
    expect(logger.warns).toHaveLength(1);
  });

  it("nav of onRelease is bound to the key-down epoch", async () => {
    const { host, store, clock, down } = holdSetup({
      onRelease: (_id, nav) => {
        nav.close();
        return { feedback: "ok" };
      },
    });
    down();
    clock.advance(10);
    host.keyUp(POS);
    await flush();
    expect(store.getSnapshot().router.drawer).toBeNull();
  });
});
