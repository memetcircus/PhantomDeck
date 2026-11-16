import { describe, expect, it, vi } from "vitest";
import { DeckStore, DrawerRegistry, KeyRegistry, LAYOUT, posOfIndex } from "@phantomdeck/core";
import type { FlowResult, Pos, PressEffect } from "@phantomdeck/core";
import { PluginDeckPort } from "../src/deck-port";
import { SlotAction, toPos } from "../src/slot-action";
import type { SlotEvent } from "../src/slot-action";
import type { KeyDownEvent, KeyUpEvent, WillAppearEvent, WillDisappearEvent } from "@elgato/streamdeck";
import type { PhoneRecGesture } from "../src/phone-rec-gesture";

function setup() {
  const calls: string[] = [];
  const registry = new KeyRegistry();
  const deck = new PluginDeckPort(registry);
  const store = {
    keyAppeared: (p: Pos) => calls.push(`appeared ${p.row},${p.col}`),
    keyLost: (p: Pos) => calls.push(`lost ${p.row},${p.col}`),
    press: (p: Pos): undefined => {
      calls.push(`press ${p.row},${p.col}`);
      return undefined;
    },
  };
  const images: string[] = [];
  const real = new SlotAction({ store, registry, deck });
  // The fake carries only the fields the slot reads, so it is cast to the SDK event types here.
  const slot = {
    onWillAppear: (e: SlotEvent) => real.onWillAppear(e as unknown as WillAppearEvent),
    onWillDisappear: (e: SlotEvent) => real.onWillDisappear(e as unknown as WillDisappearEvent),
    onKeyDown: (e: SlotEvent) => real.onKeyDown(e as unknown as KeyDownEvent),
  };
  const ev = (id: string, coordinates?: { row: number; column: number }): SlotEvent => ({
    action: {
      id,
      setImage: async (image) => void images.push(`${id}:${image}`),
      setTitle: async () => {},
      showOk: async () => {},
      showAlert: async () => {},
    },
    payload: coordinates === undefined ? {} : { coordinates },
  });
  return { slot, calls, registry, deck, images, ev };
}

describe("SlotAction", () => {
  /** **Validates: Requirements 2.5, 4.7** */
  it("maps coordinates (row, column) to Pos (row, col) on appear, press and disappear", () => {
    const { slot, calls, registry, ev } = setup();
    slot.onWillAppear(ev("a", { row: 1, column: 3 }));
    expect(registry.positions()).toEqual([{ row: 1, col: 3 }]);
    slot.onKeyDown(ev("a", { row: 1, column: 3 }));
    slot.onWillDisappear(ev("a", { row: 1, column: 3 }));
    expect(calls).toEqual(["appeared 1,3", "press 1,3", "lost 1,3"]);
    expect(registry.size).toBe(0);
  });

  /** **Validates: Requirements 4.6** */
  it("ignores events without coordinates (multi-action)", () => {
    const { slot, calls, registry, ev } = setup();
    slot.onWillAppear(ev("m"));
    slot.onKeyDown(ev("m"));
    slot.onWillDisappear(ev("m"));
    expect(calls).toEqual([]);
    expect(registry.size).toBe(0);
  });

  it("ignores coordinates outside the 5x3 grid", () => {
    expect(toPos({ row: 3, column: 0 })).toBeUndefined();
    expect(toPos({ row: 0, column: 5 })).toBeUndefined();
    expect(toPos({ row: -1, column: 0 })).toBeUndefined();
    expect(toPos({ row: 2, column: 4 })).toEqual({ row: 2, col: 4 });
  });

  /** **Validates: Requirements 4.7** */
  it("DeckPort draws on the SDK action of a visible key and ignores hidden positions", async () => {
    const { slot, deck, images, ev } = setup();
    slot.onWillAppear(ev("k", { row: 0, column: 0 }));
    expect(deck.visiblePositions()).toEqual([{ row: 0, col: 0 }]);
    await deck.setImage({ row: 0, col: 0 }, "img");
    await deck.setImage({ row: 2, col: 2 }, "other");
    expect(images).toEqual(["k:img"]);
    slot.onWillDisappear(ev("k", { row: 0, column: 0 }));
    await deck.setImage({ row: 0, col: 0 }, "late");
    expect(images).toEqual(["k:img"]);
  });

  it("does not show feedback for drawer navigation but preserves action feedback", async () => {
    const feedback = { ok: 0, alert: 0 };
    const registry = new KeyRegistry();
    const deck = new PluginDeckPort(registry);
    const store = new DeckStore({
      registry: new DrawerRegistry(LAYOUT, { iconsDir: ".", flowIds: ["snippets.be-honest"] }),
      phase: 1,
      now: () => 0,
      onEffect: () => {},
    });
    const results: FlowResult[] = [{ feedback: "ok" }, { feedback: "alert" }];
    const runner = { run: vi.fn(async (): Promise<FlowResult> => results.shift()!) };
    const slot = new SlotAction({ store, registry, deck, runner });
    function event(id: string, pos: Pos, type: "willAppear"): WillAppearEvent;
    function event(id: string, pos: Pos, type: "keyDown"): KeyDownEvent;
    function event(id: string, pos: Pos, type: "willAppear" | "keyDown"): WillAppearEvent | KeyDownEvent {
      return {
        type,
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
        payload: { coordinates: { row: pos.row, column: pos.col } },
      } as unknown as WillAppearEvent | KeyDownEvent;
    }

    slot.onWillAppear(event("opener", posOfIndex(2), "willAppear"));
    slot.onKeyDown(event("opener", posOfIndex(2), "keyDown"));
    slot.onKeyDown(event("back", posOfIndex(0), "keyDown"));
    expect(runner.run).not.toHaveBeenCalled();
    expect(feedback).toEqual({ ok: 0, alert: 0 });

    slot.onKeyDown(event("opener", posOfIndex(2), "keyDown"));
    slot.onWillAppear(event("action", posOfIndex(1), "willAppear"));
    slot.onKeyDown(event("action", posOfIndex(1), "keyDown"));
    slot.onKeyDown(event("action", posOfIndex(1), "keyDown"));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(runner.run).toHaveBeenCalledTimes(2);
    expect(feedback).toEqual({ ok: 1, alert: 1 });
  });
});

/** **Validates: Requirements 31.2** (design X1) */
describe("SlotAction routes contributed keys to the contribution host", () => {
  const KEY: PressEffect = { type: "KEY", drawer: "kiro-cli", sub: null, keyId: "kiro-cli.custom" };
  const RUN: PressEffect = { type: "RUN", action: "go" };

  function hostSetup(effect: PressEffect, hostResult: FlowResult = { feedback: "ok" }) {
    const feedback: string[] = [];
    const registry = new KeyRegistry();
    const deck = new PluginDeckPort(registry);
    const store = { keyAppeared: () => {}, keyLost: () => {}, press: () => effect };
    const runner = { run: vi.fn(async (): Promise<FlowResult> => ({ feedback: "alert" })) };
    const host = { press: vi.fn(async (): Promise<FlowResult> => hostResult) };
    const slot = new SlotAction({ store, registry, deck, runner, contributions: host });
    const event = {
      action: {
        id: "k",
        setImage: async () => {},
        setTitle: async () => {},
        showOk: async () => void feedback.push("ok"),
        showAlert: async () => void feedback.push("alert"),
      },
      payload: { coordinates: { row: 0, column: 1 } },
    } as unknown as WillAppearEvent & KeyDownEvent;
    slot.onWillAppear(event);
    const press = async () => {
      slot.onKeyDown(event);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    };
    return { press, host, runner, feedback };
  }

  it("a KEY effect calls host.press once and shows its feedback; the runner is not used", async () => {
    const { press, host, runner, feedback } = hostSetup(KEY, { feedback: "alert" });
    await press();
    expect(host.press).toHaveBeenCalledTimes(1);
    expect(host.press).toHaveBeenCalledWith(KEY);
    expect(runner.run).not.toHaveBeenCalled();
    expect(feedback).toEqual(["alert"]);
  });

  it("an ignored KEY result shows no feedback", async () => {
    const { press, host, feedback } = hostSetup(KEY, { feedback: "ignored" });
    await press();
    expect(host.press).toHaveBeenCalledTimes(1);
    expect(feedback).toEqual([]);
  });

  it("a RUN effect runs through the runner as before and never reaches the host", async () => {
    const { press, host, runner, feedback } = hostSetup(RUN);
    await press();
    expect(runner.run).toHaveBeenCalledWith("go");
    expect(host.press).not.toHaveBeenCalled();
    expect(feedback).toEqual(["alert"]);
  });
});

/** **Validates: Requirements 31.10, 32.15** (design X10) */
describe("SlotAction forwards the hold gesture to the contribution host", () => {
  const KEY: PressEffect = { type: "KEY", drawer: "kiro-cli", sub: null, keyId: "kiro-cli.custom" };

  function gestureSetup(effect: PressEffect = KEY) {
    const calls: string[] = [];
    const feedback: string[] = [];
    const registry = new KeyRegistry();
    const deck = new PluginDeckPort(registry);
    const store = { keyAppeared: () => {}, keyLost: () => {}, press: () => effect };
    let hostFeedback: ((r: FlowResult) => void) | undefined;
    const host = {
      press: vi.fn(async (): Promise<FlowResult> => ({ feedback: "ok" })),
      keyDown: vi.fn((e: unknown, p: Pos, fb: (r: FlowResult) => void) => {
        calls.push(`host.keyDown ${p.row},${p.col}`);
        hostFeedback = fb;
      }),
      keyUp: vi.fn((p: Pos) => void calls.push(`host.keyUp ${p.row},${p.col}`)),
      cancel: vi.fn((p: Pos) => void calls.push(`host.cancel ${p.row},${p.col}`)),
    };
    const phoneGesture = {
      start: () => {},
      release: (p: Pos) => void calls.push(`phone.release ${p.row},${p.col}`),
      cancel: (p: Pos) => void calls.push(`phone.cancel ${p.row},${p.col}`),
    } as unknown as PhoneRecGesture;
    const slot = new SlotAction({ store, registry, deck, contributions: host, phoneGesture });
    const event = {
      action: {
        id: "k",
        setImage: async () => {},
        setTitle: async () => {},
        showOk: async () => void feedback.push("ok"),
        showAlert: async () => void feedback.push("alert"),
      },
      payload: { coordinates: { row: 0, column: 1 } },
    } as unknown as WillAppearEvent & KeyDownEvent & KeyUpEvent & WillDisappearEvent;
    slot.onWillAppear(event);
    return { slot, event, host, calls, feedback, give: (r: FlowResult) => hostFeedback?.(r) };
  }

  it("a KEY effect goes to host.keyDown, not host.press, and its feedback reaches the key", async () => {
    const { slot, event, host, feedback, give } = gestureSetup();
    slot.onKeyDown(event);
    expect(host.keyDown).toHaveBeenCalledWith(KEY, { row: 0, col: 1 }, expect.any(Function));
    expect(host.press).not.toHaveBeenCalled();
    give({ feedback: "alert" });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(feedback).toEqual(["alert"]);
  });

  it("key-up goes to the host and then to the phone gesture", () => {
    const { slot, event, calls } = gestureSetup();
    slot.onKeyUp(event);
    expect(calls).toEqual(["host.keyUp 0,1", "phone.release 0,1"]);
  });

  it("a disappearing key cancels its gesture in the host", () => {
    const { slot, event, calls } = gestureSetup();
    slot.onWillDisappear(event);
    expect(calls).toEqual(["host.cancel 0,1", "phone.cancel 0,1"]);
  });
});
