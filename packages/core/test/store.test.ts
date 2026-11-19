import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LAYOUT } from "../src/layout/deck-layout";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, back, custom, posOfIndex } from "../src/layout/types";
import type { DrawerId, Pos } from "../src/layout/types";
import { DeckStore } from "../src/store";
import type { RunEffect, StoreSnapshot } from "../src/store";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");

function posOf(id: string): Pos {
  const i = LAYOUT.home.findIndex((k) => k.id === id);
  if (i < 0) throw new Error(`no home key ${id}`);
  return posOfIndex(i);
}

function setup(configure?: (r: DrawerRegistry) => void, phase = 1) {
  let t = 1000;
  const effects: RunEffect[] = [];
  const changes: StoreSnapshot[] = [];
  const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
  configure?.(registry);
  const store = new DeckStore({
    registry,
    phase,
    now: () => t,
    onEffect: (e) => effects.push(e),
    onChange: (s) => changes.push(s),
  });
  return { store, effects, changes, advance: (ms: number) => (t += ms) };
}

const BACK: Pos = { row: 0, col: 0 };

describe("DeckStore", () => {
  /** **Validates: Requirements 7.1, 8.9** */
  it("duplicate SUBMIT emits one WORK_START", () => {
    const { store, changes } = setup();
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    const epoch = store.getSnapshot().epoch;
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    const snap = store.getSnapshot();
    expect(snap.router).toEqual({ mode: "working", drawer: null });
    expect(snap.epoch).toBe(epoch);
    expect(changes.filter((c) => c.epoch === epoch)).toHaveLength(2); // refresh notified, no extra screen change
  });

  /** **Validates: Requirements 7.5, 5.5** */
  it("Stop key emits WORK_END and suppresses SUBMIT for the window", () => {
    const { store, advance } = setup();
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    store.stopKey();
    expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: null });
    advance(1000);
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    expect(store.getSnapshot().workActive).toBe(false);
    advance(5000);
    store.hookEvent({ type: "SUBMIT", id: "sess_a" });
    expect(store.getSnapshot().workActive).toBe(true);
  });

  /** **Validates: Requirements 7.3, 5.6** */
  it("STOP_HOOK for the last session ends work; tick expires a silent session", () => {
    const { store, advance } = setup();
    store.hookEvent({ type: "SUBMIT", id: "a" });
    store.hookEvent({ type: "SUBMIT", id: "b" });
    store.hookEvent({ type: "STOP_HOOK", id: "a" });
    expect(store.getSnapshot().workActive).toBe(true);
    advance(600_000);
    store.tick();
    expect(store.getSnapshot().workActive).toBe(false);
    expect(store.getSnapshot().router.mode).toBe("idle");
  });

  /** **Validates: Requirements 4.6** */
  it("keyLost closes an open drawer and keeps working", () => {
    const { store } = setup();
    store.keyAppeared(BACK);
    store.press(posOf("home.snippets"));
    expect(store.getSnapshot().router.drawer).toBe("snippets");
    store.hookEvent({ type: "SUBMIT", id: "a" }); // work override closes the drawer
    expect(store.getSnapshot().router).toEqual({ mode: "working", drawer: null });

    const idle = setup();
    idle.store.keyAppeared(BACK);
    idle.store.press(posOf("home.snippets"));
    idle.store.keyLost(BACK);
    expect(idle.store.getSnapshot().router).toEqual({ mode: "idle", drawer: null });

    // Working with Sessions-style drawer is not reachable in phase 1, so check work survives KEYS_LOST.
    store.keyLost(BACK);
    expect(store.getSnapshot().workActive).toBe(true);
    expect(store.getSnapshot().router.mode).toBe("working");
  });

  /** **Validates: Requirements 4.9** */
  it("an auto-close predicate closes only its own drawer", () => {
    let fire = false;
    const { store } = setup((r) => {
      r.setAutoClose("ops" as DrawerId, () => fire);
      r.setAutoClose("snippets" as DrawerId, () => false);
    });
    fire = true;
    store.press(posOf("home.snippets"));
    store.keyAppeared({ row: 1, col: 1 });
    expect(store.getSnapshot().router.drawer).toBe("snippets");
    store.press(BACK);
    store.press(posOf("home.ops"));
    expect(store.getSnapshot().router.drawer).toBeNull();
    fire = false;
    store.press(posOf("home.ops"));
    expect(store.getSnapshot().router.drawer).toBe("ops");
    fire = true;
    store.keyAppeared({ row: 2, col: 2 });
    expect(store.getSnapshot().router.drawer).toBeNull();
  });

  /** **Validates: Requirements 5.5** */
  it("passes RUN effects to the handler", () => {
    const { store, effects } = setup();
    store.press(posOf("home.stop"));
    expect(effects).toEqual([{ type: "RUN", action: "stop" }]);
  });
});
describe("DeckStore opener press hook", () => {
  const contribute = (onOpenerPress?: () => "handled" | "default") => (r: DrawerRegistry) =>
    r.contributeDrawer({
      drawer: "crew",
      page: [{ ...back("crew"), availableFrom: 2 }, ...Array.from({ length: 14 }, (_, i) => custom(`crew.k${i}`, `K${i}`, { phase: 2 }))],
      onPress: () => ({ feedback: "ignored" }),
      ...(onOpenerPress === undefined ? {} : { onOpenerPress }),
    });
  it("a handled opener press does not open the drawer", () => {
    const calls: string[] = [];
    const { store } = setup(contribute(() => (calls.push("x"), "handled")), 2);
    store.press({ row: 2, col: 0 });
    expect(calls).toEqual(["x"]);
    expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: null });
  });
  it("a default answer, or no hook, opens the drawer", () => {
    const a = setup(contribute(() => "default"), 2);
    a.store.press({ row: 2, col: 0 });
    expect(a.store.getSnapshot().router.drawer).toBe("crew");
    const b = setup(contribute(), 2);
    b.store.press({ row: 2, col: 0 });
    expect(b.store.getSnapshot().router.drawer).toBe("crew");
  });
  it("is asked only for a press that would open the drawer", () => {
    const calls: string[] = [];
    const { store } = setup(contribute(() => (calls.push("x"), "default")), 2);
    store.press({ row: 0, col: 1 });
    store.press({ row: 2, col: 0 });
    store.press({ row: 2, col: 0 }); // inside the drawer: the same cell is a custom key
    expect(calls).toEqual(["x"]);
  });
});
