import { describe, expect, it, vi } from "vitest";
import { createMediaChatFocusStrategy } from "../src/automation/chat-focus";
import { createScreenshotFlow } from "../src/flows/screenshot";
import { createSnippetPasteFlow } from "../src/flows/paste-snippet";
import { SNIPPETS } from "../src/catalogue/prompts";
import { FakeAutomation } from "./fakes/fake-automation";

describe("Screenshot flow", () => {
  it("releases the clipboard flow before screenshot cleanup so a snippet press can complete", async () => {
    const automation = new FakeAutomation({ clipboardText: "clipboard before" });
    const focus = createMediaChatFocusStrategy(automation);
    let releaseCleanup!: () => void;
    let cleanupStarted!: () => void;
    const cleanup = new Promise<void>((resolve) => {
      releaseCleanup = resolve;
    });
    const cleanupObserved = new Promise<void>((resolve) => {
      cleanupStarted = resolve;
    });
    automation.delay = async () => {
      cleanupStarted();
      await cleanup;
    };

    const screenshot = createScreenshotFlow(automation, focus, { cleanupDelayMs: 30_000 });
    const snippet = createSnippetPasteFlow(SNIPPETS["snippet.be-honest"]!, automation, focus);
    const screenshotRun = screenshot.run();
    await cleanupObserved;

    try {
      const snippetRun = await snippet.run();
      expect(snippetRun).toEqual({ feedback: "ok" });
      expect(automation.clipboardText).toBe("clipboard before");
    } finally {
      releaseCleanup();
      await screenshotRun;
    }
    expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
  });

  it("captures to a private path, converts, pastes a file reference, waits, cleans up, and restores the clipboard", async () => {
    const automation = new FakeAutomation({ clipboardText: "clipboard before" });
    const focus = createMediaChatFocusStrategy(automation);

    const result = await createScreenshotFlow(automation, focus, { cleanupDelayMs: 37 }).run();

    expect(result).toEqual({ feedback: "ok" });
    expect(automation.calls.find((call) => call.method === "captureRegion")).toEqual({
      method: "captureRegion",
      args: ["/fake/tmp/0/screenshot.png"],
    });
    expect(automation.calls.find((call) => call.method === "toJpeg")).toEqual({
      method: "toJpeg",
      args: ["/fake/tmp/0/screenshot.png", "/fake/tmp/0/screenshot.jpg", 1920, 80],
    });
    expect(automation.calls).toContainEqual({ method: "activateKiro", args: [] });
    expect(automation.calls.filter((call) => call.method === "pressShortcut")).toEqual([
      { method: "pressShortcut", args: [{ key: "v", modifiers: ["cmd"] }] },
    ]);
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

  it("cancels without touching the clipboard and disposes the private directory", async () => {
    const automation = new FakeAutomation({ regionResult: "cancelled", clipboardText: "clipboard before" });
    const focus = { ensure: vi.fn(async () => {}) };

    const result = await createScreenshotFlow(automation, focus).run();

    expect(result).toEqual({ feedback: "alert" });
    expect(automation.calls).toContainEqual({
      method: "captureRegion",
      args: ["/fake/tmp/0/screenshot.png"],
    });
    expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
    expect(automation.clipboardText).toBe("clipboard before");
    expect(focus.ensure).not.toHaveBeenCalled();
    expect(automation.methodNames).toEqual(["tempDir", "captureRegion", "tempDir.dispose"]);
  });

  it("restores the clipboard and disposes the private directory when pasting fails", async () => {
    const automation = new FakeAutomation({ clipboardText: "clipboard before" });
    automation.pressShortcut = async () => {
      throw new Error("paste failed");
    };
    const focus = { ensure: vi.fn(async () => {}) };

    await expect(createScreenshotFlow(automation, focus).run()).rejects.toThrow("paste failed");

    expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
    expect(automation.clipboardText).toBe("clipboard before");
  });
});
