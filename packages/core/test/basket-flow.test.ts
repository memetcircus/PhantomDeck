import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createBasketFlow,
  type BasketOutcome,
} from "../src/flows/basket";
import { FakeAutomation } from "./fakes/fake-automation";

function focusStub() {
  let calls = 0;
  return {
    focus: {
      ensure: async () => {
        calls += 1;
      },
    },
    calls: () => calls,
  };
}

describe("basket flow", () => {
  // **Validates: Requirements 17.1, 17.5, 17.9**
  it("conserves items across generated add and flush sequences", async () => {
    const commandArbitrary = fc.oneof(
      fc.constantFrom("alpha", "beta", "gamma", "delta").map((text) => ({ kind: "add" as const, text })),
      fc.constant({ kind: "flush" as const }),
    );

    await fc.assert(
      fc.asyncProperty(fc.array(commandArbitrary, { maxLength: 30 }), async (commands) => {
        const automation = new FakeAutomation({ clipboardText: "original" });
        const flow = createBasketFlow(automation, focusStub().focus);
        let added = 0;
        let flushed = 0;

        for (const command of commands) {
          automation.selectedText = command.kind === "add" ? command.text : "";
          const queuedBefore = flow.items.length;
          const outcome = await flow.press();
          if (command.kind === "add") {
            expect(outcome).toMatchObject({ kind: "added", feedback: "ok" });
            added += 1;
          } else if (queuedBefore === 0) {
            expect(outcome).toEqual({ kind: "empty", feedback: "alert" });
          } else {
            expect(outcome).toEqual({ kind: "flushed", count: queuedBefore, feedback: "ok" });
            flushed += queuedBefore;
          }
          expect(automation.clipboardText).toBe("original");
        }

        expect(added).toBe(flushed + flow.items.length);
      }),
    );
  });

  // **Validates: Requirements 17.1, 17.5, 17.9**
  it("flushes in add order and restores that order when paste fails", async () => {
    const automation = new FakeAutomation({ clipboardText: "original", selectedText: " first " });
    const focus = focusStub();
    const flow = createBasketFlow(automation, focus.focus);

    await flow.press();
    automation.selectedText = "second";
    await flow.press();
    expect(flow.items).toEqual(["first", "second"]);

    automation.selectedText = "";
    const originalPressShortcut = automation.pressShortcut.bind(automation);
    automation.pressShortcut = async (shortcut) => {
      if (shortcut.key === "v") throw new Error("paste failed");
      await originalPressShortcut(shortcut);
    };

    await expect(flow.press()).rejects.toThrow("paste failed");
    expect(flow.items).toEqual(["first", "second"]);
    expect(automation.clipboardText).toBe("original");

    automation.pressShortcut = originalPressShortcut;
    const outcome = await flow.press();
    expect(outcome).toEqual({ kind: "flushed", count: 2, feedback: "ok" });
    const writes = automation.calls
      .filter((call) => call.method === "pasteboard.writeText")
      .map((call) => call.args[0]);
    expect(writes.at(-1)).toBe("first\n\nsecond");
    expect(flow.items).toEqual([]);
    expect(focus.calls()).toBe(2);
  });

  // **Validates: Requirements 17.1, 17.9**
  it("restores the complete clipboard exactly once per press", async () => {
    const automation = new FakeAutomation({ clipboardText: "before", selectedText: "selected" });
    const flow = createBasketFlow(automation, focusStub().focus);

    const outcomes: BasketOutcome[] = [];
    outcomes.push(await flow.press());
    automation.selectedText = "";
    outcomes.push(await flow.press());
    automation.selectedText = "another";
    outcomes.push(await flow.press());

    expect(outcomes).toEqual([
      { kind: "added", count: 1, feedback: "ok" },
      { kind: "flushed", count: 1, feedback: "ok" },
      { kind: "added", count: 1, feedback: "ok" },
    ]);
    expect(automation.clipboardText).toBe("before");
    expect(automation.methodNames.filter((method) => method === "pasteboard.snapshot")).toHaveLength(3);
    expect(automation.methodNames.filter((method) => method === "pasteboard.restore")).toHaveLength(3);
  });

  // **Validates: Requirements 17.7**
  it("returns busy for a second press without touching the clipboard", async () => {
    const automation = new FakeAutomation({ clipboardText: "before", selectedText: "selected" });
    let release!: () => void;
    let started!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const startedPromise = new Promise<void>((resolve) => {
      started = resolve;
    });
    automation.delay = async (ms) => {
      if (ms === 150) {
        started();
        await held;
      }
    };

    const flow = createBasketFlow(automation, focusStub().focus);
    const first = flow.press();
    await startedPromise;
    const callsBeforeSecond = automation.calls.length;
    expect(await flow.press()).toEqual({ kind: "busy", feedback: "alert" });
    expect(automation.calls).toHaveLength(callsBeforeSecond);

    release();
    await expect(first).resolves.toEqual({ kind: "added", count: 1, feedback: "ok" });
  });

  it("does not log basket text", async () => {
    const entries: unknown[][] = [];
    const logger = {
      debug: (...args: unknown[]) => entries.push(args),
      info: (...args: unknown[]) => entries.push(args),
      warn: (...args: unknown[]) => entries.push(args),
      error: (...args: unknown[]) => entries.push(args),
    };
    const automation = new FakeAutomation({ clipboardText: "before", selectedText: "private selection" });
    const flow = createBasketFlow({ automation, focus: focusStub().focus, logger });

    await flow.press();

    expect(JSON.stringify(entries)).not.toContain("private selection");
    expect(JSON.stringify(entries)).toContain('"length":17');
  });

  // **Validates: Requirements 17.2, 17.3, 17.4, 17.5, 17.6**
  it("reports exact notifications and feedback for every basket outcome", async () => {
    const automation = new FakeAutomation({ clipboardText: "original", selectedText: "first" });
    const flow = createBasketFlow(automation, focusStub().focus);

    await expect(flow.press()).resolves.toEqual({ kind: "added", count: 1, feedback: "ok" });
    expect(automation.calls.at(-1)).toEqual({
      method: "notify",
      args: ["Ask Kiro", "Added to basket (1)"],
    });

    automation.selectedText = "";
    automation.kiroFrontmost = false;
    await expect(flow.press()).resolves.toEqual({ kind: "not-foreground", feedback: "alert" });
    expect(automation.calls.at(-1)).toEqual({
      method: "notify",
      args: ["Ask Kiro", "Switch to Kiro first"],
    });

    automation.kiroFrontmost = true;
    await expect(flow.press()).resolves.toEqual({ kind: "flushed", count: 1, feedback: "ok" });
    expect(automation.calls.at(-1)).toEqual({
      method: "notify",
      args: ["Ask Kiro", "Flushed 1 item(s)"],
    });

    await expect(flow.press()).resolves.toEqual({ kind: "empty", feedback: "alert" });
    expect(automation.calls.at(-1)).toEqual({
      method: "notify",
      args: ["Ask Kiro", "Nothing selected"],
    });
  });
});
