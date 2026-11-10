import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createChatFocusStrategy } from "../src/automation/chat-focus";
import { PROMPTS, PROMPT_CATALOGUE } from "../src/catalogue/prompts";
import { createPromptSendFlows, type PromptSendActionId } from "../src/flows/send-prompt";
import { FakeAutomation } from "./fakes/fake-automation";

const PROMPT_IDS = Object.keys(PROMPTS) as PromptSendActionId[];
const FOCUS_VALUES = ["cmdL", "assumeFocused", "cmdShiftL"] as const;

const focusShortcut = {
  cmdL: { key: "l", modifiers: ["cmd"] },
  assumeFocused: undefined,
  cmdShiftL: { key: "l", modifiers: ["cmd", "shift"] },
} as const;

describe("prompt send flows", () => {
  // **Validates: Requirements 15.3, 15.4, 15.7, 16.1, 16.7**
  it.each(FOCUS_VALUES)("uses the focus strategy and exact send sequence for every prompt under %s", async (chatFocus) => {
    const automation = new FakeAutomation({ clipboardText: "clipboard before" });
    const focus = createChatFocusStrategy(automation, { chatFocus });
    const flows = createPromptSendFlows(automation, focus);

    for (const id of PROMPT_IDS) {
      automation.calls.length = 0;
      automation.clipboardText = "clipboard before";

      const flow = flows.get(id);
      expect(flow).toBeDefined();
      expect(flow?.submitsPrompt).toBe(true);
      await flow?.run();

      const expectedMethods = ["pasteboard.snapshot", "activateKiro"];
      if (focusShortcut[chatFocus] !== undefined) expectedMethods.push("pressShortcut");
      expectedMethods.push(
        "pasteboard.writeText",
        "pressShortcut",
        "pressShortcut",
        "pasteboard.restore",
      );
      expect(automation.methodNames).toEqual(expectedMethods);

      const writes = automation.calls.filter((call) => call.method === "pasteboard.writeText");
      expect(writes).toEqual([{ method: "pasteboard.writeText", args: [PROMPT_CATALOGUE[id].text] }]);
      const shortcuts = automation.calls
        .filter((call) => call.method === "pressShortcut")
        .map((call) => call.args[0]);
      const expectedShortcuts = [
        ...(focusShortcut[chatFocus] === undefined ? [] : [focusShortcut[chatFocus]]),
        { key: "v", modifiers: ["cmd"] },
        { key: "return", modifiers: [] },
      ];
      expect(shortcuts).toEqual(expectedShortcuts);
      expect(automation.clipboardText).toBe("clipboard before");
    }
  });

  it("keeps Go! literal and marks the Go! flow as a prompt submission", async () => {
    const automation = new FakeAutomation({ clipboardText: "before" });
    const focus = createChatFocusStrategy(automation, { chatFocus: "assumeFocused" });
    const flow = createPromptSendFlows(automation, focus).get("go");

    expect(PROMPT_CATALOGUE.go.text).toBe("Go!");
    expect(flow?.submitsPrompt).toBe(true);
    await flow?.run();

    expect(automation.calls.find((call) => call.method === "pasteboard.writeText")).toEqual({
      method: "pasteboard.writeText",
      args: ["Go!"],
    });
  });

  it("restores the clipboard when a prompt flow fails after pasting", async () => {
    const automation = new FakeAutomation({ clipboardText: "before" });
    const focus = createChatFocusStrategy(automation, { chatFocus: "assumeFocused" });
    const originalPressShortcut = automation.pressShortcut.bind(automation);
    automation.pressShortcut = async (shortcut) => {
      if (shortcut.key === "return") throw new Error("return failed");
      await originalPressShortcut(shortcut);
    };

    const flow = createPromptSendFlows(automation, focus).get("go");
    await expect(flow?.run()).rejects.toThrow("return failed");

    expect(automation.clipboardText).toBe("before");
    expect(automation.methodNames).toEqual([
      "pasteboard.snapshot",
      "activateKiro",
      "pasteboard.writeText",
      "pressShortcut",
      "pasteboard.restore",
    ]);
  });

  it("does not construct a focus shortcut in any prompt flow", () => {
    const source = readFileSync(new URL("../src/flows/send-prompt.ts", import.meta.url), "utf8");

    expect(source).not.toMatch(/cmdL|cmdShiftL/);
    expect(source).not.toMatch(/key:\s*["']l["']/);
  });
});
