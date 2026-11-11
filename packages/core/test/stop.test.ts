import { describe, expect, it } from "vitest";
import { createStopFlow, createStopHandlers } from "../src/flows/stop";
import { FakeAutomation } from "./fakes/fake-automation";

function store(workActive: boolean) {
  let stopCalls = 0;
  return {
    value: {
      getSnapshot: () => ({ workActive }),
      stopKey: () => {
        stopCalls += 1;
      },
    },
    stopCalls: () => stopCalls,
  };
}

describe("Stop flow", () => {
  /** **Validates: Requirements 24.1, 24.4** */
  it("releases a working IDE through STOP_KEY without sending a keystroke", async () => {
    const automation = new FakeAutomation();
    const working = store(true);
    const flow = createStopFlow({
      store: working.value,
      handlers: createStopHandlers(working.value),
    });

    await expect(flow.run()).resolves.toEqual({ feedback: "ignored" });
    expect(working.stopCalls()).toBe(1);
    expect(automation.calls.filter((call) => call.method === "pressShortcut")).toEqual([]);
  });

  /** **Validates: Requirements 24.3** */
  it("alerts on an idle press and does not invoke a handler", async () => {
    const working = store(false);
    let handlerCalls = 0;
    const flow = createStopFlow({
      store: working.value,
      handlers: { ide: () => { handlerCalls += 1; } },
    });

    await expect(flow.run()).resolves.toEqual({ feedback: "alert" });
    expect(handlerCalls).toBe(0);
    expect(working.stopCalls()).toBe(0);
  });

  it("runs the accepted IDE animation callback exactly once before the IDE handler", async () => {
    const events: string[] = [];
    const working = store(true);
    const flow = createStopFlow({
      store: working.value,
      handlers: {
        ide: () => {
          events.push("ide-handler");
        },
      },
      onAcceptedStop: () => {
        events.push("animation");
      },
    });

    await expect(flow.run()).resolves.toEqual({ feedback: "ignored" });
    expect(events).toEqual(["animation", "ide-handler"]);
  });

  it("runs the accepted CLI animation callback exactly once before asynchronous cancellation", async () => {
    const events: string[] = [];
    const working = store(true);
    const flow = createStopFlow({
      store: working.value,
      source: "cli",
      handlers: {
        cli: async () => {
          events.push("session/cancel-start");
          await Promise.resolve();
          events.push("session/cancel-end");
        },
      },
      onAcceptedStop: () => {
        events.push("animation");
      },
    });

    await expect(flow.run()).resolves.toEqual({ feedback: "ignored" });
    expect(events).toEqual(["animation", "session/cancel-start", "session/cancel-end"]);
  });

  it("does not run the animation callback for an idle or handler-less Stop", async () => {
    let animationCalls = 0;
    const idleFlow = createStopFlow({
      store: store(false).value,
      handlers: { ide: () => undefined },
      onAcceptedStop: () => {
        animationCalls += 1;
      },
    });
    const missingHandlerFlow = createStopFlow({
      store: store(true).value,
      source: "cli",
      handlers: { ide: () => undefined },
      onAcceptedStop: () => {
        animationCalls += 1;
      },
    });

    await expect(idleFlow.run()).resolves.toEqual({ feedback: "alert" });
    await expect(missingHandlerFlow.run()).resolves.toEqual({ feedback: "ignored" });
    expect(animationCalls).toBe(0);
  });
});
