import { describe, expect, it, vi } from "vitest";
import { KeyRegistry } from "@phantomdeck/core";
import type { FlowResult, Pos } from "@phantomdeck/core";
import { PluginDeckPort } from "../src/deck-port";
import { SlotAction, type SlotEvent } from "../src/slot-action";
import { PhoneRecGesture } from "../src/phone-rec-gesture";

class FakeTimer {
  callback?: () => void;
  delay?: number;
  setTimeout(callback: () => void, delay: number): number {
    this.callback = callback;
    this.delay = delay;
    return 1;
  }
  clearTimeout(): void {
    this.callback = undefined;
  }
  fire(): void {
    this.callback?.();
  }
}

const pos: Pos = { row: 0, col: 1 };
const result: FlowResult = { feedback: "ok" };

function setup() {
  const timer = new FakeTimer();
  const calls: string[] = [];
  const feedback: Array<[FlowResult, Pos]> = [];
  const gesture = new PhoneRecGesture({
    timer,
    capture: async () => { calls.push("capture"); return result; },
    setup: async () => { calls.push("setup"); return result; },
    onResult: (flowResult, flowPos) => feedback.push([flowResult, flowPos]),
  });
  return { timer, calls, feedback, gesture };
}

describe("PhoneRecGesture", () => {
  it("runs normal Phone Rec exactly once on a short release", async () => {
    const { timer, calls, feedback, gesture } = setup();
    gesture.start(pos);
    expect(timer.delay).toBe(750);
    gesture.release(pos);
    await Promise.resolve();
    expect(calls).toEqual(["capture"]);
    expect(feedback).toEqual([[result, pos]]);
  });

  it("runs QR setup and never capture after the hold threshold", async () => {
    const { timer, calls, feedback, gesture } = setup();
    gesture.start(pos);
    timer.fire();
    await Promise.resolve();
    gesture.release(pos);
    await Promise.resolve();
    expect(calls).toEqual(["setup"]);
    expect(feedback).toEqual([[result, pos]]);
  });

  it("cancels both outcomes when the key disappears", async () => {
    const { timer, calls, gesture } = setup();
    gesture.start(pos);
    gesture.cancel(pos);
    timer.fire();
    await Promise.resolve();
    expect(calls).toEqual([]);
  });
});

describe("Phone Rec gesture wiring", () => {
  it("defers the existing rec.phone action on key down and runs it on short release", async () => {
    const timer = new FakeTimer();
    const runner = { run: vi.fn(async (actionId: string): Promise<FlowResult> => {
      return actionId === "rec.phone" ? result : { feedback: "ignored" };
    }) };
    const store = {
      keyAppeared: vi.fn(),
      keyLost: vi.fn(),
      press: vi.fn(() => ({ type: "RUN" as const, action: "rec.phone" as const })),
    };
    const registry = new KeyRegistry();
    const action = {
      id: "phone-key",
      setImage: async () => {},
      setTitle: async () => {},
      showOk: async () => {},
      showAlert: async () => {},
    };
    const event = {
      action,
      payload: { coordinates: { row: pos.row, column: pos.col } },
    } as unknown as SlotEvent;
    const gesture = new PhoneRecGesture({
      timer,
      capture: () => runner.run("rec.phone"),
      setup: () => runner.run("rec.phone-setup"),
      onResult: () => {},
    });
    const slot = new SlotAction({
      store,
      registry,
      deck: new PluginDeckPort(registry),
      runner,
      phoneGesture: gesture,
    });

    slot.onWillAppear(event as never);
    slot.onKeyDown(event as never);
    expect(runner.run).not.toHaveBeenCalled();
    slot.onKeyUp(event as never);
    await Promise.resolve();
    expect(runner.run).toHaveBeenCalledWith("rec.phone");
    expect(runner.run).toHaveBeenCalledTimes(1);
  });
});
