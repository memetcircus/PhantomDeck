import { describe, expect, it } from "vitest";
import { createChatFocusStrategy } from "../src/automation/chat-focus";
import {
  buildStructInstruction,
  createStructFlow,
  STRUCT_REWRITE_INSTRUCTION,
} from "../src/flows/struct";
import { FakeAutomation } from "./fakes/fake-automation";

describe("Struct flow", () => {
  it("selects, copies, rewrites, pastes, submits, and restores the clipboard", async () => {
    const automation = new FakeAutomation({
      clipboardText: "clipboard before",
      selectedText: "rough request",
    });
    const focus = createChatFocusStrategy(automation, { chatFocus: "assumeFocused" });

    const result = await createStructFlow(automation, focus).run();

    expect(result).toEqual({ feedback: "ok" });
    expect(automation.methodNames).toEqual([
      "isKiroFrontmost",
      "pasteboard.snapshot",
      "activateKiro",
      "pressShortcut",
      "pressShortcut",
      "pasteboard.readText",
      "pasteboard.writeText",
      "pressShortcut",
      "pressShortcut",
      "pasteboard.restore",
    ]);
    expect(automation.calls.filter((call) => call.method === "pressShortcut").map((call) => call.args[0])).toEqual([
      { key: "a", modifiers: ["cmd"] },
      { key: "c", modifiers: ["cmd"] },
      { key: "v", modifiers: ["cmd"] },
      { key: "return", modifiers: [] },
    ]);
    expect(automation.calls.find((call) => call.method === "pasteboard.writeText")).toEqual({
      method: "pasteboard.writeText",
      args: [buildStructInstruction("rough request")],
    });
    expect(automation.clipboardText).toBe("clipboard before");
  });

  it("marks the rewritten prompt as submitted for the prompt guard", async () => {
    const automation = new FakeAutomation({ selectedText: "rough request" });
    const focus = createChatFocusStrategy(automation, { chatFocus: "assumeFocused" });

    expect(createStructFlow(automation, focus).submitsPrompt).toBe(true);
  });

  it("returns alert for empty input without pasting", async () => {
    const automation = new FakeAutomation({ clipboardText: "clipboard before", selectedText: "   " });
    const focus = createChatFocusStrategy(automation, { chatFocus: "assumeFocused" });

    const result = await createStructFlow(automation, focus).run();

    expect(result).toEqual({ feedback: "alert" });
    expect(automation.methodNames).toEqual([
      "isKiroFrontmost",
      "pasteboard.snapshot",
      "activateKiro",
      "pressShortcut",
      "pressShortcut",
      "pasteboard.readText",
      "pasteboard.restore",
    ]);
    expect(automation.calls.some((call) => call.method === "pasteboard.writeText")).toBe(false);
    expect(automation.clipboardText).toBe("clipboard before");
  });

  it("notifies when Kiro is not frontmost and sends no keystroke", async () => {
    const automation = new FakeAutomation({ clipboardText: "clipboard before", kiroFrontmost: false });
    const focus = createChatFocusStrategy(automation, { chatFocus: "assumeFocused" });

    const result = await createStructFlow(automation, focus).run();

    expect(result).toEqual({ feedback: "alert" });
    expect(automation.methodNames).toEqual(["isKiroFrontmost", "notify"]);
    expect(automation.calls.at(-1)).toEqual({
      method: "notify",
      args: ["Struct", "Switch to Kiro first"],
    });
    expect(automation.clipboardText).toBe("clipboard before");
  });

  it("restores the clipboard when a rewrite fails after paste preparation", async () => {
    const automation = new FakeAutomation({ clipboardText: "clipboard before", selectedText: "rough request" });
    const focus = createChatFocusStrategy(automation, { chatFocus: "assumeFocused" });
    const originalPressShortcut = automation.pressShortcut.bind(automation);
    automation.pressShortcut = async (shortcut) => {
      if (shortcut.key === "v") throw new Error("paste failed");
      await originalPressShortcut(shortcut);
    };

    await expect(createStructFlow(automation, focus).run()).rejects.toThrow("paste failed");

    expect(automation.clipboardText).toBe("clipboard before");
    expect(automation.methodNames.at(-1)).toBe("pasteboard.restore");
  });

  it("quotes the copied text in the fixed rewrite instruction", () => {
    expect(buildStructInstruction("line \"one\"\nline two")).toBe(
      `${STRUCT_REWRITE_INSTRUCTION}\"line \\\"one\\\"\\nline two\"`,
    );
  });
});
