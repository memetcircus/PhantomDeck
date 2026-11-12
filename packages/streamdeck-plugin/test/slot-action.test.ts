import { describe, expect, it, vi } from "vitest";
import { DeckStore, DrawerRegistry, KeyRegistry, LAYOUT, posOfIndex } from "@phantomdeck/core";
import type { FlowResult, Pos } from "@phantomdeck/core";
import { PluginDeckPort } from "../src/deck-port";
import { SlotAction, toPos } from "../src/slot-action";
import type { SlotEvent } from "../src/slot-action";
import type { KeyDownEvent, WillAppearEvent, WillDisappearEvent } from "@elgato/streamdeck";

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
