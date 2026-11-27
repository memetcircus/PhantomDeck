import { describe, expect, it, vi } from "vitest";
import {
  ActionRunner,
  buildStructInstruction,
  DeckStore,
  DrawerRegistry,
  LAYOUT,
  PermissionError,
  createSilentLogger,
  type AutomationPort,
  type FlowResult,
  type PasteboardSnapshot,
  type Pos,
  type RunEffect,
} from "@phantomdeck/core";
import { KeyRegistry } from "@phantomdeck/core";
import { PluginDeckPort } from "../src/deck-port";
import { createAskKiroComposition } from "../src/ask-kiro-composition";
import { SlotAction } from "../src/slot-action";
import type { SlotEvent } from "../src/slot-action";

const config = { chatFocus: "assumeFocused" as const };
const logger = createSilentLogger();
const askKiroPosition: Pos = { row: 1, col: 4 };
const voicePosition: Pos = { row: 0, col: 1 };

interface AutomationFixture {
  automation: AutomationPort;
  selectedText: string;
  kiroFrontmost: boolean;
  kiroRunning: boolean;
  clipboardText: string;
  hasAudioInput: boolean;
  notifications: Array<{ title: string; message: string }>;
}

function automationFixture(): AutomationFixture {
  const fixture = {} as AutomationFixture;
  fixture.selectedText = "";
  fixture.kiroFrontmost = true;
  fixture.kiroRunning = true;
  fixture.hasAudioInput = true;
  fixture.clipboardText = "original clipboard";
  fixture.notifications = [];
  const pasteboard: AutomationPort["pasteboard"] = {
    snapshot: async (): Promise<PasteboardSnapshot> => ({
      kind: "pasteboard-snapshot",
      data: fixture.clipboardText,
    }),
    restore: async (snapshot) => {
      fixture.clipboardText = String(snapshot.data);
    },
    writeText: async (text) => {
      fixture.clipboardText = text;
    },
    readText: async () => fixture.clipboardText,
    writeFileRefs: async () => {},
  };
  fixture.automation = {
    pasteboard,
    pressShortcut: async (shortcut) => {
      if (shortcut.key === "c") fixture.clipboardText = fixture.selectedText;
    },
    activateKiro: async () => fixture.kiroRunning ? "ok" : "not-running",
    isKiroFrontmost: async () => fixture.kiroFrontmost,
    hasAudioInput: async () => fixture.hasAudioInput,
    notify: async (title, message) => {
      fixture.notifications.push({ title, message });
    },
    captureRegion: async (_outputPath: string) => "cancelled",
    chooseScreenRecordMode: async () => "cancelled" as const,
    captureFrame: async () => {},
    toJpeg: async () => {},
    extractFrames: async () => [],
    tempDir: async () => ({ path: "/tmp/phantomdeck-test", dispose: async () => {} }),
    delay: async () => {},
  };
  return fixture;
}

function slotEvent(
  id: string,
  coordinates?: { row: number; column: number },
  feedback: { ok: number; alert: number } = { ok: 0, alert: 0 },
): SlotEvent {
  return {
    action: {
      id,
      setImage: async () => {},
      setTitle: async () => {},
      showOk: async () => {
        feedback.ok += 1;
      },
      showAlert: async () => {
        feedback.alert += 1;
      },
    },
    payload: coordinates === undefined ? {} : { coordinates },
  };
}

function createStore(onEffect: (effect: RunEffect) => void = () => {}): DeckStore {
  return new DeckStore({
    registry: new DrawerRegistry(LAYOUT, { iconsDir: ".", flowIds: [] }),
    phase: 1,
    now: () => 0,
    onEffect,
  });
}

function createSlot(
  store: DeckStore,
  runner: { run(actionId: string): Promise<FlowResult> },
): SlotAction {
  const registry = new KeyRegistry();
  return new SlotAction({
    store,
    registry,
    deck: new PluginDeckPort(registry),
    runner,
  });
}

async function settleAction(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

describe("live Ask Kiro integration", () => {
  it("registers one ask-kiro Basket and invokes that same Basket once", async () => {
    const fixture = automationFixture();
    const composition = createAskKiroComposition({
      automation: fixture.automation,
      config,
      logger,
    });
    const basketPress = vi.spyOn(composition.basket, "press");

    expect(composition.catalogue.get("ask-kiro")).toBe(composition.basket);

    await composition.runner.run("ask-kiro");
    expect(basketPress).toHaveBeenCalledTimes(1);
  });

  it("flushes the basket without the chat focus key, so the editor selection is not attached as a chip", async () => {
    const fixture = automationFixture();
    const pressShortcut = vi.spyOn(fixture.automation, "pressShortcut");
    const activateKiro = vi.spyOn(fixture.automation, "activateKiro");
    const composition = createAskKiroComposition({
      automation: fixture.automation,
      config: { ...config, chatFocus: "cmdL" },
      logger,
    });
    fixture.selectedText = "first selection";
    await composition.runner.run("ask-kiro");
    fixture.selectedText = "";
    pressShortcut.mockClear();
    await composition.runner.run("ask-kiro");
    expect(activateKiro).toHaveBeenCalled();
    expect(pressShortcut.mock.calls.map(([shortcut]) => shortcut)).toEqual([
      { key: "c", modifiers: ["cmd"] },
      { key: "v", modifiers: ["cmd"] },
    ]);
    expect(composition.basket.items).toEqual([]);
  });

  it("routes the physical Struct key to the registered Struct flow", async () => {
    const fixture = automationFixture();
    fixture.selectedText = "rough request";
    const pressShortcut = vi.spyOn(fixture.automation, "pressShortcut");
    const writeText = vi.spyOn(fixture.automation.pasteboard, "writeText");
    const composition = createAskKiroComposition({
      automation: fixture.automation,
      config: { ...config, chatFocus: "cmdL" },
      logger,
    });
    const feedback = { ok: 0, alert: 0 };
    const store = createStore();
    const runner = {
      run: vi.fn((actionId: string) => composition.runner.run(actionId)),
    };
    const slot = createSlot(store, runner);

    // Struct lives in the Snippets drawer at row 2, col 4 (crew-sessions-drawer R1.1).
    store.press({ row: 0, col: 2 });
    expect(store.getSnapshot().router).toEqual({ mode: "idle", drawer: "snippets" });
    slot.onWillAppear(slotEvent("struct", { row: 2, column: 4 }, feedback) as never);
    slot.onKeyDown(slotEvent("struct", { row: 2, column: 4 }, feedback) as never);
    await settleAction();

    expect(composition.catalogue.get("struct")).toBeDefined();
    expect(runner.run).toHaveBeenCalledWith("struct");
    expect(feedback).toEqual({ ok: 1, alert: 0 });
    expect(pressShortcut).toHaveBeenCalledTimes(4);
    expect(pressShortcut.mock.calls.map(([shortcut]) => shortcut)).toEqual([
      { key: "a", modifiers: ["cmd"] },
      { key: "c", modifiers: ["cmd"] },
      { key: "v", modifiers: ["cmd"] },
      { key: "return", modifiers: [] },
    ]);
    expect(writeText).toHaveBeenCalledWith(buildStructInstruction("rough request"));
    expect(fixture.clipboardText).toBe("original clipboard");
  });

  it("runs the live Voice flow with the configured dictation shortcut", async () => {
    const fixture = automationFixture();
    const pressShortcut = vi.spyOn(fixture.automation, "pressShortcut");
    const activateKiro = vi.spyOn(fixture.automation, "activateKiro");
    const composition = createAskKiroComposition({
      automation: fixture.automation,
      config: { ...config, chatFocus: "cmdL", dictationShortcut: "ctrl+opt+d" },
      logger,
    });

    expect(composition.catalogue.get("voice")).toBeDefined();
    await expect(composition.runner.run("voice")).resolves.toEqual({ feedback: "ok" });
    expect(pressShortcut).toHaveBeenCalledTimes(1);
    expect(pressShortcut).toHaveBeenCalledWith({ key: "d", modifiers: ["ctrl", "opt"] });
    expect(activateKiro.mock.invocationCallOrder[0]).toBeLessThan(pressShortcut.mock.invocationCallOrder[0] ?? Infinity);
    expect(fixture.notifications).toEqual([]);
    expect(fixture.clipboardText).toBe("original clipboard");
  });

  it("uses the live Kiro-not-running notification path without dictation", async () => {
    const fixture = automationFixture();
    fixture.kiroRunning = false;
    const pressShortcut = vi.spyOn(fixture.automation, "pressShortcut");
    const composition = createAskKiroComposition({
      automation: fixture.automation,
      config: { ...config, dictationShortcut: "ctrl+opt+d" },
      logger,
    });

    await expect(composition.runner.run("voice")).resolves.toEqual({ feedback: "alert" });
    expect(pressShortcut).not.toHaveBeenCalled();
    expect(fixture.notifications).toEqual([{
      title: "Kiro unavailable",
      message: "Kiro is not running",
    }]);
  });

  it("preserves the live Voice microphone gate without sending dictation", async () => {
    const fixture = automationFixture();
    fixture.hasAudioInput = false;
    const pressShortcut = vi.spyOn(fixture.automation, "pressShortcut");
    const activateKiro = vi.spyOn(fixture.automation, "activateKiro");
    const composition = createAskKiroComposition({
      automation: fixture.automation,
      config: { ...config, chatFocus: "cmdL", dictationShortcut: "ctrl+opt+d" },
      logger,
    });

    await expect(composition.runner.run("voice")).resolves.toEqual({ feedback: "alert" });
    expect(activateKiro).toHaveBeenCalledTimes(1);
    expect(pressShortcut).not.toHaveBeenCalled();
    expect(fixture.notifications).toEqual([{
      title: "Voice",
      message: "No microphone was found. Connect a microphone and try again.",
    }]);
  });

  it("runs the live Voice setup alert without a configured shortcut", async () => {
    const fixture = automationFixture();
    const pressShortcut = vi.spyOn(fixture.automation, "pressShortcut");
    const composition = createAskKiroComposition({
      automation: fixture.automation,
      config,
      logger,
    });

    expect(composition.catalogue.get("voice")).toBeDefined();
    await expect(composition.runner.run("voice")).resolves.toEqual({ feedback: "alert" });
    expect(pressShortcut).not.toHaveBeenCalled();
    expect(fixture.notifications).toEqual([{
      title: "Voice setup",
      message: "PhantomDeck uses Control+Option+D. Set the same shortcut once in macOS Keyboard > Dictation settings.",
    }]);
  });

  it("presses the store once, sends one effect to one runner, and calls Basket once", async () => {
    const fixture = automationFixture();
    fixture.selectedText = "selected text";
    const composition = createAskKiroComposition({
      automation: fixture.automation,
      config,
      logger,
    });
    const basketPress = vi.spyOn(composition.basket, "press");
    const effects: RunEffect[] = [];
    const store = createStore((effect) => effects.push(effect));
    const press = vi.spyOn(store, "press");
    const feedback = { ok: 0, alert: 0 };
    const runner = {
      run: vi.fn((actionId: string) => composition.runner.run(actionId)),
    };
    const slot = createSlot(store, runner);
    slot.onWillAppear(slotEvent("ask", { row: 1, column: 4 }, feedback) as never);
    slot.onKeyDown(slotEvent("ask", { row: 1, column: 4 }, feedback) as never);

    await settleAction();

    expect(runner.run).toHaveBeenCalledTimes(1);
    expect(runner.run).toHaveBeenCalledWith("ask-kiro");
    expect(press).toHaveBeenCalledTimes(1);
    expect(basketPress).toHaveBeenCalledTimes(1);
    expect(effects).toEqual([{ type: "RUN", action: "ask-kiro" }]);
    expect(feedback.ok).toBe(1);
  });

  it("emits each Requirement 17 notification exactly once", async () => {
    const fixture = automationFixture();
    const composition = createAskKiroComposition({
      automation: fixture.automation,
      config,
      logger,
    });

    fixture.selectedText = "first selection";
    await composition.runner.run("ask-kiro");
    fixture.selectedText = "";
    fixture.kiroFrontmost = false;
    await composition.runner.run("ask-kiro");
    fixture.kiroFrontmost = true;
    await composition.runner.run("ask-kiro");
    await composition.runner.run("ask-kiro");

    expect(fixture.notifications).toEqual([
      { title: "Ask Kiro", message: "Added to basket (1)" },
      { title: "Ask Kiro", message: "Switch to Kiro first" },
      { title: "Ask Kiro", message: "Flushed 1 item(s)" },
      { title: "Ask Kiro", message: "Nothing selected" },
    ]);
  });

  it.each([
    ["ok", "showOk"],
    ["alert", "showAlert"],
    ["ignored", undefined],
  ] as const)("maps %s to the specified key feedback", async (feedbackResult, expected) => {
    const feedback = { ok: 0, alert: 0 };
    const runner = { run: vi.fn(async () => ({ feedback: feedbackResult as FlowResult["feedback"] })) };
    const store = createStore();
    const slot = createSlot(store, runner);
    slot.onWillAppear(slotEvent("ask", { row: 1, column: 4 }, feedback) as never);
    slot.onKeyDown(slotEvent("ask", { row: 1, column: 4 }, feedback) as never);
    await settleAction();

    expect(feedback).toEqual(
      expected === "showOk" ? { ok: 1, alert: 0 } : expected === "showAlert" ? { ok: 0, alert: 1 } : { ok: 0, alert: 0 },
    );
  });

  it("returns one alert and emits at most one failure notification for a Basket error", async () => {
    const fixture = automationFixture();
    const basket = {
      run: vi.fn(async () => {
        throw new PermissionError("accessibility");
      }),
    };
    const runner = new ActionRunner({
      flows: new Map([["ask-kiro", basket]]),
      automation: fixture.automation,
      logger,
    });
    const feedback = { ok: 0, alert: 0 };
    let observedResult: FlowResult | undefined;
    const runnerBoundary = {
      run: vi.fn(async (actionId: string) => {
        observedResult = await runner.run(actionId);
        return observedResult;
      }),
    };
    const store = createStore();
    const slot = createSlot(store, runnerBoundary);
    slot.onWillAppear(slotEvent("ask", { row: 1, column: 4 }, feedback) as never);
    slot.onKeyDown(slotEvent("ask", { row: 1, column: 4 }, feedback) as never);
    await settleAction();

    expect(runnerBoundary.run).toHaveBeenCalledTimes(1);
    expect(basket.run).toHaveBeenCalledTimes(1);
    expect(observedResult).toEqual({ feedback: "alert" });
    expect(fixture.notifications).toHaveLength(1);
    expect(feedback).toEqual({ ok: 0, alert: 1 });
  });

  it("does not run an action for invalid coordinates or an effect-free press", () => {
    const runner = { run: vi.fn(async () => ({ feedback: "ok" as const })) };
    const effects: RunEffect[] = [];
    const store = createStore((effect) => effects.push(effect));
    const feedback = { ok: 0, alert: 0 };
    const slot = createSlot(store, runner);
    const press = vi.spyOn(store, "press");

    slot.onKeyDown(slotEvent("invalid", { row: 3, column: 0 }, feedback) as never);
    store.hookEvent({ type: "SUBMIT", id: "sess_test" });
    slot.onKeyDown(slotEvent("working-non-live", { row: 0, column: 1 }, feedback) as never);

    expect(press).toHaveBeenCalledTimes(1);
    expect(runner.run).not.toHaveBeenCalled();
    expect(effects).toEqual([]);
    expect(feedback).toEqual({ ok: 0, alert: 0 });
  });
});
