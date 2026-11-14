import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SESSIONS_SHORTCUTS, SESSIONS_SHORTCUT_IDS } from "../src/catalogue/shortcuts";
import { SHIPPED_PHASE } from "../src/config/defaults";
import { ActionRunner } from "../src/flows/action-runner";
import type { ActionFlow } from "../src/flows/action-runner";
import { LAYOUT, sessionsKey } from "../src/layout/deck-layout";
import { createChatFocusStrategy } from "../src/automation/chat-focus";
import { createSessionShortcutFlow, createSessionShortcutFlows } from "../src/flows/session-shortcut";
import { DrawerRegistry } from "../src/layout/drawer-registry";
import { ACTION_IDS, isKeyAvailable, posOfIndex } from "../src/layout/types";
import { DeckStore } from "../src/store";
import { FakeAutomation } from "./fakes/fake-automation";
import { unverifiedCatalogue, unverifiedSessionsLayout } from "./helpers/unverified-sessions-layout";

/** Task 26.1: verification catalogue and inert Sessions keys. */
const CMD_L = { key: "l", modifiers: ["cmd"] };
const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../assets/icons");
/** Verified in docs/kiro-shortcut-verification.md (tasks 26.2 to 26.6). */
const VERIFIED_IDS = [
  "sessions.new",
  "sessions.previous-tab",
  "sessions.next-tab",
  "sessions.close",
  "sessions.find-in-chat",
];
const homeIndex = (id: string): number => LAYOUT.home.findIndex((k) => k.id === id);

describe("Sessions shortcut catalogue (R25.2)", () => {
  // **Validates: Requirements 25.2, 25.3**
  it("marks only the shortcuts with a recorded check verified", () => {
    expect(SESSIONS_SHORTCUT_IDS).toHaveLength(5);
    const verified = SESSIONS_SHORTCUT_IDS.filter((id) => SESSIONS_SHORTCUTS[id].verified);
    expect(verified).toEqual(VERIFIED_IDS);
    // Task 26.6 verified the last one: no Sessions shortcut is left unverified.
    expect(SESSIONS_SHORTCUT_IDS.filter((id) => !SESSIONS_SHORTCUTS[id].verified)).toEqual([]);
  });

  it("lists the candidate bindings from the requirements table", () => {
    const table = Object.fromEntries(
      SESSIONS_SHORTCUT_IDS.map((id) => {
        const d = SESSIONS_SHORTCUTS[id];
        return [id, [d.candidate.modifiers.join("+"), d.candidate.key, d.command]];
      }),
    );
    expect(table).toEqual({
      "sessions.new": ["cmd", "t", "kiroAgent.newSession"],
      "sessions.previous-tab": ["cmd+opt", "left", "kiroAgent.chat.previousSessionTab"],
      "sessions.next-tab": ["cmd+opt", "right", "kiroAgent.chat.nextSessionTab"],
      "sessions.close": ["cmd", "w", "kiroAgent.chat.closeSessionTab"],
      "sessions.find-in-chat": ["cmd", "f", "kiroAgent.chat.openSearch"],
    });
  });

  // **Validates: Requirements 25.1, 25.4**
  it("the Sessions drawer keys are inert exactly when their shortcut is unverified", () => {
    const page = LAYOUT.drawers.sessions;
    expect(page.slice(1, 6).map((k) => k.id)).toEqual([
      "sessions.new",
      "sessions.previous-tab",
      "sessions.next-tab",
      "sessions.close",
      "sessions.find-in-chat",
    ]);
    for (const id of SESSIONS_SHORTCUT_IDS) {
      const key = page.find((k) => k.id === id)!;
      expect(key.inert === true).toBe(!SESSIONS_SHORTCUTS[id].verified);
      expect(isKeyAvailable(key, SHIPPED_PHASE)).toBe(SESSIONS_SHORTCUTS[id].verified);
    }
    // The same derivation with every entry overridden to unverified.
    const overridden = unverifiedSessionsLayout().drawers.sessions;
    for (const id of SESSIONS_SHORTCUT_IDS) {
      const key = overridden.find((k) => k.id === id)!;
      expect(key.inert).toBe(true);
      expect(isKeyAvailable(key, SHIPPED_PHASE)).toBe(false);
    }
  });
});

describe("a pressed unverified Sessions key sends no keystroke (R25.4)", () => {
  // Every shipped entry is verified (task 26.6), so this uses an override where all are unverified.
  const UNVERIFIED_IDS = SESSIONS_SHORTCUT_IDS;
  const layout = unverifiedSessionsLayout(UNVERIFIED_IDS);

  // **Validates: Requirements 25.4**
  it("from home and from the working screen", async () => {
    for (const working of [false, true]) {
      const automation = new FakeAutomation();
      // Flows that would press the candidate binding if a press ever reached them.
      const flows: Record<string, ActionFlow> = Object.fromEntries(
        UNVERIFIED_IDS.map((id) => [
          id,
          {
            run: async () => {
              await automation.pressShortcut(SESSIONS_SHORTCUTS[id].candidate);
              return { feedback: "ok" as const };
            },
          },
        ]),
      );
      const runner = new ActionRunner({ flows });
      const pending: Promise<unknown>[] = [];
      const registry = new DrawerRegistry(layout, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
      const store = new DeckStore({
        registry,
        phase: SHIPPED_PHASE,
        now: () => 1000,
        onEffect: (e) => {
          if (e.type === "RUN") pending.push(runner.run(e.action));
        },
      });
      if (working) store.hookEvent({ type: "SUBMIT", id: "sess_a" });
      store.press(posOfIndex(homeIndex("home.sessions")));
      expect(store.getSnapshot().router.drawer).toBe("sessions");
      for (const id of UNVERIFIED_IDS) {
        const index = LAYOUT.drawers.sessions.findIndex((k) => k.id === id);
        expect(store.press(posOfIndex(index))).toBeUndefined();
      }
      await Promise.all(pending);
      expect(pending).toEqual([]);
      expect(automation.calls).toEqual([]);
      expect(store.getSnapshot().router.drawer).toBe("sessions");
    }
  });
});

/** Task 26.2: Previous Tab, verified with the chat focused on Kiro 1.4.178. */
describe("Previous Tab (R25.2, R25.3, R25.6)", () => {
  const prev = SESSIONS_SHORTCUTS["sessions.previous-tab"];
  const keystrokes = (a: FakeAutomation) => a.calls.filter((c) => c.method === "pressShortcut").map((c) => c.args[0]);

  // **Validates: Requirements 25.2, 25.3**
  it("the flow activates Kiro and sends exactly Cmd+Opt+Left", async () => {
    const automation = new FakeAutomation();
    const flow = createSessionShortcutFlow(prev, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }));
    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });
    expect(automation.methodNames).toEqual(["activateKiro", "pressShortcut", "pressShortcut"]);
    expect(keystrokes(automation)).toEqual([CMD_L, { key: "left", modifiers: ["cmd", "opt"] }]);
  });

  it("sends no keystroke when Kiro is not running", async () => {
    const automation = new FakeAutomation({ kiroRunning: false });
    const flow = createSessionShortcutFlow(prev, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }));
    await expect(flow.run()).rejects.toThrow();
    expect(keystrokes(automation)).toEqual([]);
  });

  // **Validates: Requirements 25.4**
  it("is inert while its entry is verified: false", () => {
    const unverified = { ...SESSIONS_SHORTCUTS, "sessions.previous-tab": { ...prev, verified: false } };
    const key = sessionsKey("sessions.previous-tab", {}, unverified);
    expect(key.inert).toBe(true);
    expect(isKeyAvailable(key, SHIPPED_PHASE)).toBe(false);
    const automation = new FakeAutomation();
    const ids = createSessionShortcutFlows(automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }), unverified).map(
      ([id]) => id,
    );
    expect(ids).not.toContain("sessions.previous-tab");
  });

  it("only verified shortcuts get a flow", () => {
    const automation = new FakeAutomation();
    const ids = createSessionShortcutFlows(automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" })).map(([id]) => id);
    expect(ids).toEqual(VERIFIED_IDS);
  });

  // **Validates: Requirements 25.6**
  it("works on the Sessions drawer opened from home and from the working screen", async () => {
    for (const working of [false, true]) {
      const automation = new FakeAutomation();
      const runner = new ActionRunner({
        flows: Object.fromEntries(createSessionShortcutFlows(automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }))),
      });
      const pending: Promise<unknown>[] = [];
      const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
      const store = new DeckStore({
        registry,
        phase: SHIPPED_PHASE,
        now: () => 1000,
        onEffect: (e) => {
          if (e.type === "RUN") pending.push(runner.run(e.action));
        },
      });
      if (working) store.hookEvent({ type: "SUBMIT", id: "sess_a" });
      store.press(posOfIndex(homeIndex("home.sessions")));
      store.press(posOfIndex(LAYOUT.drawers.sessions.findIndex((k) => k.id === "sessions.previous-tab")));
      await Promise.all(pending);
      expect(pending).toHaveLength(1);
      expect(keystrokes(automation)).toEqual([CMD_L, { key: "left", modifiers: ["cmd", "opt"] }]);
      expect(store.getSnapshot().router.drawer).toBe("sessions");
    }
  });
});

/** Task 26.3: Next Tab, verified with the chat focused on Kiro 1.4.178. */
describe("Next Tab (R25.2, R25.3, R25.6)", () => {
  const next = SESSIONS_SHORTCUTS["sessions.next-tab"];
  const keystrokes = (a: FakeAutomation) => a.calls.filter((c) => c.method === "pressShortcut").map((c) => c.args[0]);

  // **Validates: Requirements 25.2, 25.3**
  it("the flow activates Kiro and sends exactly Cmd+Opt+Right", async () => {
    const automation = new FakeAutomation();
    const flow = createSessionShortcutFlow(next, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }));
    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });
    expect(automation.methodNames).toEqual(["activateKiro", "pressShortcut", "pressShortcut"]);
    expect(keystrokes(automation)).toEqual([CMD_L, { key: "right", modifiers: ["cmd", "opt"] }]);
  });

  it("sends no keystroke when Kiro is not running", async () => {
    const automation = new FakeAutomation({ kiroRunning: false });
    const flow = createSessionShortcutFlow(next, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }));
    await expect(flow.run()).rejects.toThrow();
    expect(keystrokes(automation)).toEqual([]);
  });

  // **Validates: Requirements 25.4**
  it("is inert while its entry is verified: false", () => {
    const unverified = { ...SESSIONS_SHORTCUTS, "sessions.next-tab": { ...next, verified: false } };
    const key = sessionsKey("sessions.next-tab", {}, unverified);
    expect(key.inert).toBe(true);
    expect(isKeyAvailable(key, SHIPPED_PHASE)).toBe(false);
    const automation = new FakeAutomation();
    const ids = createSessionShortcutFlows(automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }), unverified).map(
      ([id]) => id,
    );
    expect(ids).not.toContain("sessions.next-tab");
  });

  // **Validates: Requirements 25.6**
  it("works on the Sessions drawer opened from home and from the working screen", async () => {
    for (const working of [false, true]) {
      const automation = new FakeAutomation();
      const runner = new ActionRunner({
        flows: Object.fromEntries(createSessionShortcutFlows(automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }))),
      });
      const pending: Promise<unknown>[] = [];
      const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
      const store = new DeckStore({
        registry,
        phase: SHIPPED_PHASE,
        now: () => 1000,
        onEffect: (e) => {
          if (e.type === "RUN") pending.push(runner.run(e.action));
        },
      });
      if (working) store.hookEvent({ type: "SUBMIT", id: "sess_a" });
      store.press(posOfIndex(homeIndex("home.sessions")));
      store.press(posOfIndex(LAYOUT.drawers.sessions.findIndex((k) => k.id === "sessions.next-tab")));
      await Promise.all(pending);
      expect(pending).toHaveLength(1);
      expect(keystrokes(automation)).toEqual([CMD_L, { key: "right", modifiers: ["cmd", "opt"] }]);
      expect(store.getSnapshot().router.drawer).toBe("sessions");
    }
  });
});

/** Task 26.4: Find in Chat, verified with the chat focused on Kiro 1.4.178. */
describe("Find in Chat (R25.2, R25.3, R25.6)", () => {
  const find = SESSIONS_SHORTCUTS["sessions.find-in-chat"];
  const keystrokes = (a: FakeAutomation) => a.calls.filter((c) => c.method === "pressShortcut").map((c) => c.args[0]);

  // **Validates: Requirements 25.2, 25.3**
  it("the flow activates Kiro and sends exactly Cmd+F", async () => {
    const automation = new FakeAutomation();
    const flow = createSessionShortcutFlow(find, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }));
    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });
    expect(automation.methodNames).toEqual(["activateKiro", "pressShortcut", "pressShortcut"]);
    expect(keystrokes(automation)).toEqual([CMD_L, { key: "f", modifiers: ["cmd"] }]);
  });

  it("sends no keystroke when Kiro is not running", async () => {
    const automation = new FakeAutomation({ kiroRunning: false });
    const flow = createSessionShortcutFlow(find, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }));
    await expect(flow.run()).rejects.toThrow();
    expect(keystrokes(automation)).toEqual([]);
  });

  // **Validates: Requirements 25.4**
  it("is inert while its entry is verified: false", () => {
    const unverified = { ...SESSIONS_SHORTCUTS, "sessions.find-in-chat": { ...find, verified: false } };
    const key = sessionsKey("sessions.find-in-chat", {}, unverified);
    expect(key.inert).toBe(true);
    expect(isKeyAvailable(key, SHIPPED_PHASE)).toBe(false);
    const automation = new FakeAutomation();
    const ids = createSessionShortcutFlows(automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }), unverified).map(
      ([id]) => id,
    );
    expect(ids).not.toContain("sessions.find-in-chat");
  });

  // **Validates: Requirements 25.6**
  it("works on the Sessions drawer opened from home and from the working screen", async () => {
    for (const working of [false, true]) {
      const automation = new FakeAutomation();
      const runner = new ActionRunner({
        flows: Object.fromEntries(createSessionShortcutFlows(automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }))),
      });
      const pending: Promise<unknown>[] = [];
      const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
      const store = new DeckStore({
        registry,
        phase: SHIPPED_PHASE,
        now: () => 1000,
        onEffect: (e) => {
          if (e.type === "RUN") pending.push(runner.run(e.action));
        },
      });
      if (working) store.hookEvent({ type: "SUBMIT", id: "sess_a" });
      store.press(posOfIndex(homeIndex("home.sessions")));
      store.press(posOfIndex(LAYOUT.drawers.sessions.findIndex((k) => k.id === "sessions.find-in-chat")));
      await Promise.all(pending);
      expect(pending).toHaveLength(1);
      expect(keystrokes(automation)).toEqual([CMD_L, { key: "f", modifiers: ["cmd"] }]);
      expect(store.getSnapshot().router.drawer).toBe("sessions");
    }
  });
});

/** Task 26.5: New Session, verified with the chat focused on Kiro 1.4.178; the owner chose Cmd+T. */
describe("New Session (R25.2, R25.3, R25.5, R25.6)", () => {
  const newSession = SESSIONS_SHORTCUTS["sessions.new"];
  const keystrokes = (a: FakeAutomation) => a.calls.filter((c) => c.method === "pressShortcut").map((c) => c.args[0]);

  // **Validates: Requirements 25.2, 25.3**
  it("the flow activates Kiro and sends exactly Cmd+T", async () => {
    const automation = new FakeAutomation();
    const flow = createSessionShortcutFlow(newSession, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }));
    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });
    expect(automation.methodNames).toEqual(["activateKiro", "pressShortcut", "pressShortcut"]);
    expect(keystrokes(automation)).toEqual([CMD_L, { key: "t", modifiers: ["cmd"] }]);
  });

  // **Validates: Requirements 25.5**
  it("focus comes only from ChatFocusStrategy (Cmd+L, never Cmd+Shift+L) and no file-attaching step is added", async () => {
    const automation = new FakeAutomation();
    const flow = createSessionShortcutFlow(newSession, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }));
    await flow.run();
    expect(keystrokes(automation)).toEqual([CMD_L, { key: "t", modifiers: ["cmd"] }]);
    expect(keystrokes(automation)).not.toContainEqual({ key: "l", modifiers: ["cmd", "shift"] });
    expect(automation.methodNames.filter((m) => m !== "activateKiro" && m !== "pressShortcut")).toEqual([]);
  });

  it("sends no keystroke when Kiro is not running", async () => {
    const automation = new FakeAutomation({ kiroRunning: false });
    const flow = createSessionShortcutFlow(newSession, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }));
    await expect(flow.run()).rejects.toThrow();
    expect(keystrokes(automation)).toEqual([]);
  });

  // **Validates: Requirements 25.4**
  it("is inert while its entry is verified: false", () => {
    const unverified = { ...SESSIONS_SHORTCUTS, "sessions.new": { ...newSession, verified: false } };
    const key = sessionsKey("sessions.new", { art: "new_session" }, unverified);
    expect(key.inert).toBe(true);
    expect(isKeyAvailable(key, SHIPPED_PHASE)).toBe(false);
    const automation = new FakeAutomation();
    const ids = createSessionShortcutFlows(automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }), unverified).map(
      ([id]) => id,
    );
    expect(ids).not.toContain("sessions.new");
  });

  // **Validates: Requirements 25.6**
  it("works on the Sessions drawer opened from home and from the working screen", async () => {
    for (const working of [false, true]) {
      const automation = new FakeAutomation();
      const runner = new ActionRunner({
        flows: Object.fromEntries(createSessionShortcutFlows(automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }))),
      });
      const pending: Promise<unknown>[] = [];
      const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
      const store = new DeckStore({
        registry,
        phase: SHIPPED_PHASE,
        now: () => 1000,
        onEffect: (e) => {
          if (e.type === "RUN") pending.push(runner.run(e.action));
        },
      });
      if (working) store.hookEvent({ type: "SUBMIT", id: "sess_a" });
      store.press(posOfIndex(homeIndex("home.sessions")));
      store.press(posOfIndex(LAYOUT.drawers.sessions.findIndex((k) => k.id === "sessions.new")));
      await Promise.all(pending);
      expect(pending).toHaveLength(1);
      expect(keystrokes(automation)).toEqual([CMD_L, { key: "t", modifiers: ["cmd"] }]);
      expect(store.getSnapshot().router.drawer).toBe("sessions");
    }
  });
});

/**
 * Task 26.6: Close Session, verified with the chat focused on Kiro 1.4.178.
 * Open Question 9: the owner chose a single press, no double-press confirmation.
 */
describe("Close Session (R25.2, R25.3, R25.6)", () => {
  const close = SESSIONS_SHORTCUTS["sessions.close"];
  const keystrokes = (a: FakeAutomation) => a.calls.filter((c) => c.method === "pressShortcut").map((c) => c.args[0]);
  const CMD_W = { key: "w", modifiers: ["cmd"] };

  function deck(automation: FakeAutomation) {
    const runner = new ActionRunner({
      flows: Object.fromEntries(createSessionShortcutFlows(automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }))),
    });
    const pending: Promise<unknown>[] = [];
    const registry = new DrawerRegistry(LAYOUT, { iconsDir: ICONS_DIR, flowIds: ACTION_IDS });
    let now = 1000;
    const store = new DeckStore({
      registry,
      phase: SHIPPED_PHASE,
      now: () => now,
      onEffect: (e) => {
        if (e.type === "RUN") pending.push(runner.run(e.action));
      },
    });
    const closePos = posOfIndex(LAYOUT.drawers.sessions.findIndex((k) => k.id === "sessions.close"));
    return { store, pending, closePos, advance: (ms: number) => (now += ms) };
  }

  // **Validates: Requirements 25.2, 25.3**
  it("the flow activates Kiro and sends Cmd+L through the strategy, then exactly one Cmd+W", async () => {
    const automation = new FakeAutomation();
    const flow = createSessionShortcutFlow(close, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }));
    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });
    expect(automation.methodNames).toEqual(["activateKiro", "pressShortcut", "pressShortcut"]);
    expect(keystrokes(automation)).toEqual([CMD_L, CMD_W]);
  });

  it("sends no keystroke when Kiro is not running", async () => {
    const automation = new FakeAutomation({ kiroRunning: false });
    const flow = createSessionShortcutFlow(close, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }));
    await expect(flow.run()).rejects.toThrow();
    expect(keystrokes(automation)).toEqual([]);
  });

  // **Validates: Requirements 25.4**
  it("is inert while its entry is verified: false", () => {
    const unverified = unverifiedCatalogue(["sessions.close"]);
    const key = sessionsKey("sessions.close", {}, unverified);
    expect(key.inert).toBe(true);
    expect(isKeyAvailable(key, SHIPPED_PHASE)).toBe(false);
    const automation = new FakeAutomation();
    const ids = createSessionShortcutFlows(automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }), unverified).map(
      ([id]) => id,
    );
    expect(ids).not.toContain("sessions.close");
  });

  // **Validates: Requirements 25.6** (single press, Open Question 9)
  it("one press closes on the Sessions drawer opened from home and from the working screen; no confirm window", async () => {
    for (const working of [false, true]) {
      const automation = new FakeAutomation();
      const { store, pending, closePos } = deck(automation);
      if (working) store.hookEvent({ type: "SUBMIT", id: "sess_a" });
      store.press(posOfIndex(homeIndex("home.sessions")));
      store.press(closePos);
      await Promise.all(pending);
      expect(pending).toHaveLength(1);
      expect(automation.methodNames).toEqual(["activateKiro", "pressShortcut", "pressShortcut"]);
      expect(keystrokes(automation)).toEqual([CMD_L, CMD_W]);
      expect(store.getSnapshot().router.drawer).toBe("sessions");
    }
  });

  it("each press sends its own Cmd+W: a second press is not a confirmation step", async () => {
    const automation = new FakeAutomation();
    const { store, pending, closePos, advance } = deck(automation);
    store.press(posOfIndex(homeIndex("home.sessions")));
    store.press(closePos);
    await Promise.all(pending);
    expect(keystrokes(automation)).toEqual([CMD_L, CMD_W]);
    advance(10_000);
    store.press(closePos);
    await Promise.all(pending);
    expect(pending).toHaveLength(2);
    expect(keystrokes(automation)).toEqual([CMD_L, CMD_W, CMD_L, CMD_W]);
  });
});

describe("New Session notifies the stats marker only after the keystroke", () => {
  const def = SESSIONS_SHORTCUTS["sessions.new"];
  it("calls onNewSession after a successful press", async () => {
    const automation = new FakeAutomation();
    let n = 0;
    const flow = createSessionShortcutFlow(def, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }), () => n++);
    await flow.run();
    expect(n).toBe(1);
  });
  it("does not call it when Kiro is not running", async () => {
    const automation = new FakeAutomation({ kiroRunning: false });
    let n = 0;
    const flow = createSessionShortcutFlow(def, automation, createChatFocusStrategy(automation, { chatFocus: "cmdL" }), () => n++);
    await expect(flow.run()).rejects.toThrow();
    expect(n).toBe(0);
  });
  it("other shortcuts never call it", async () => {
    const automation = new FakeAutomation();
    let n = 0;
    const flow = createSessionShortcutFlow(
      SESSIONS_SHORTCUTS["sessions.previous-tab"],
      automation,
      createChatFocusStrategy(automation, { chatFocus: "cmdL" }),
      () => n++,
    );
    await flow.run();
    expect(n).toBe(0);
  });
});
