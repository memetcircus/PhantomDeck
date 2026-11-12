import { describe, expect, it, vi } from "vitest";
import { createMediaChatFocusStrategy } from "../src/automation/chat-focus";
import { ActionRunner } from "../src/flows/action-runner";
import { PermissionError } from "../src/automation/osa-error";
import { createScreenRecordFlow } from "../src/flows/screen-rec";
import { createSilentLogger } from "../src/logger";
import { FakeAutomation } from "./fakes/fake-automation";

describe("Screen Rec flow", () => {
  it.each([
    ["quick", 5, 500],
    ["long", 10, 800],
  ] as const)("captures %s frames at the specified interval before converting", async (mode, count, interval) => {
    const automation = new FakeAutomation({ screenRecordMode: mode, clipboardText: "clipboard before" });
    const focus = createMediaChatFocusStrategy(automation);
    const cleanup: Array<{ callback: () => void; delayMs: number }> = [];

    const result = await createScreenRecordFlow(automation, focus, {
      pasteDelayMs: 1,
      scheduleCleanup: (callback, delayMs) => cleanup.push({ callback, delayMs }),
    }).run();

    expect(result).toEqual({ feedback: "ok" });
    expect(automation.calls.filter((call) => call.method === "captureFrame")).toHaveLength(count);
    expect(automation.calls.filter((call) => call.method === "delay").map((call) => call.args[0])).toEqual([
      ...Array.from({ length: count - 1 }, () => interval),
      ...Array.from({ length: count }, () => 1),
    ]);
    const firstConversion = automation.methodNames.indexOf("toJpeg");
    const lastCapture = automation.methodNames.lastIndexOf("captureFrame");
    expect(lastCapture).toBeLessThan(firstConversion);
    expect(automation.calls.filter((call) => call.method === "toJpeg")).toHaveLength(count);
    expect(automation.calls.filter((call) => call.method === "pasteboard.writeFileRefs").map((call) => call.args[0])).toEqual(
      Array.from({ length: count }, (_, index) => [`/fake/tmp/0/frame-${String(index + 1).padStart(2, "0")}.jpg`]),
    );
    expect(automation.calls).toContainEqual({ method: "activateKiro", args: [] });
    expect(automation.calls.filter((call) => call.method === "pressShortcut")).toHaveLength(count);
    expect(automation.calls.filter((call) => call.method === "pasteboard.restore")).toHaveLength(1);
    expect(automation.tempDirs[0]).toMatchObject({ disposed: false });
    expect(cleanup).toEqual([{ callback: expect.any(Function), delayMs: 30_000 }]);

    cleanup[0]!.callback();
    await Promise.resolve();
    expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
  });

  it("cancels without creating a temp directory, changing the clipboard, or focusing chat", async () => {
    const automation = new FakeAutomation({ screenRecordMode: "cancelled", clipboardText: "clipboard before" });
    const focus = { ensure: vi.fn(async () => {}) };

    await expect(createScreenRecordFlow(automation, focus).run()).resolves.toEqual({ feedback: "ignored" });

    expect(automation.methodNames).toEqual(["chooseScreenRecordMode"]);
    expect(focus.ensure).not.toHaveBeenCalled();
    expect(automation.clipboardText).toBe("clipboard before");
    expect(automation.tempDirs).toHaveLength(0);
  });

  it("restores the clipboard once and disposes the temp directory on capture failure", async () => {
    const automation = new FakeAutomation({ screenRecordMode: "quick", clipboardText: "clipboard before" });
    automation.captureFrame = async () => {
      throw new PermissionError("screen-recording");
    };
    const focus = { ensure: vi.fn(async () => {}) };

    await expect(createScreenRecordFlow(automation, focus).run()).rejects.toBeInstanceOf(PermissionError);

    expect(automation.calls.filter((call) => call.method === "pasteboard.snapshot")).toHaveLength(0);
    expect(automation.calls.filter((call) => call.method === "pasteboard.restore")).toHaveLength(0);
    expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
    expect(automation.clipboardText).toBe("clipboard before");
  });

  it("lets ActionRunner classify missing Screen Recording permission and notify with its name", async () => {
    const automation = new FakeAutomation({ screenRecordMode: "quick" });
    automation.captureFrame = async () => {
      throw new PermissionError("screen-recording");
    };
    const focus = { ensure: vi.fn(async () => {}) };
    const notifications: Array<{ title: string; message: string }> = [];
    const runner = new ActionRunner({
      flows: new Map([["rec.screen", createScreenRecordFlow(automation, focus)]]),
      automation: {
        notify: async (title, message) => {
          notifications.push({ title, message });
        },
      },
      logger: createSilentLogger(),
    });

    await expect(runner.run("rec.screen")).resolves.toEqual({ feedback: "alert" });
    expect(notifications).toEqual([
      { title: "Permission required", message: "macOS screen-recording permission is missing" },
    ]);
  });
});
