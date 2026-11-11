import { describe, expect, it, vi } from "vitest";
import { createScreenshotFlow } from "../src/flows/screenshot";
import { FakeAutomation } from "./fakes/fake-automation";

describe("Screenshot flow", () => {
  it("converts, pastes a file reference, waits, removes its temp directory, and restores the clipboard", async () => {
    const automation = new FakeAutomation({
      regionResult: "/Desktop/截图.heic",
      clipboardText: "clipboard before",
    });
    const focus = { ensure: vi.fn(async () => {}) };
    const moved: string[][] = [];
    const result = await createScreenshotFlow(automation, focus, {
      cleanupDelayMs: 37,
      fileSystem: {
        move: async (source, destination) => {
          moved.push([source, destination]);
        },
      },
    }).run();

    expect(result).toEqual({ feedback: "ok" });
    expect(moved).toEqual([["/Desktop/截图.heic", "/fake/tmp/0/截图.heic"]]);
    expect(automation.calls.find((call) => call.method === "toJpeg")).toEqual({
      method: "toJpeg",
      args: ["/fake/tmp/0/截图.heic", "/fake/tmp/0/screenshot.jpg", 1920, 80],
    });
    expect(focus.ensure).toHaveBeenCalledOnce();
    expect(automation.calls.find((call) => call.method === "pasteboard.writeFileRefs")).toEqual({
      method: "pasteboard.writeFileRefs",
      args: [["/fake/tmp/0/screenshot.jpg"]],
    });
    expect(automation.calls.find((call) => call.method === "pressShortcut")?.args[0]).toEqual({
      key: "v",
      modifiers: ["cmd"],
    });
    expect(automation.calls).toContainEqual({ method: "delay", args: [37] });
    expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
    expect(automation.clipboardText).toBe("clipboard before");
  });

  it("cancels without creating a temp directory or touching the clipboard", async () => {
    const automation = new FakeAutomation({
      regionResult: "cancelled",
      clipboardText: "clipboard before",
    });
    const focus = { ensure: vi.fn(async () => {}) };

    const result = await createScreenshotFlow(automation, focus).run();

    expect(result).toEqual({ feedback: "alert" });
    expect(automation.tempDirs).toHaveLength(0);
    expect(automation.clipboardText).toBe("clipboard before");
    expect(focus.ensure).not.toHaveBeenCalled();
    expect(automation.methodNames).toEqual(["captureRegion"]);
  });
});
