import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createChatFocusStrategy } from "../src/automation/chat-focus";
import { SNIPPETS } from "../src/catalogue/prompts";
import {
  createSnippetPasteFlow,
  createSnippetPasteFlows,
  type SnippetPasteActionId,
} from "../src/flows/paste-snippet";
import { FakeAutomation } from "./fakes/fake-automation";

const SNIPPET_IDS = Object.keys(SNIPPETS) as SnippetPasteActionId[];
const FOCUS_VALUES = ["cmdL", "assumeFocused", "cmdShiftL"] as const;

const focusShortcut = {
  cmdL: { key: "l", modifiers: ["cmd"] },
  assumeFocused: undefined,
  cmdShiftL: { key: "l", modifiers: ["cmd", "shift"] },
} as const;

describe("snippet paste flows", () => {
  // **Validates: Requirements 15.2, 16.1, 16.7**
  it.each(FOCUS_VALUES)("uses focus and pastes every snippet without submitting under %s", async (chatFocus) => {
    const automation = new FakeAutomation({ clipboardText: "clipboard before" });
    const focus = createChatFocusStrategy(automation, { chatFocus });
    const flows = createSnippetPasteFlows(automation, focus);

    for (const id of SNIPPET_IDS) {
      automation.calls.length = 0;
      automation.clipboardText = "clipboard before";

      const flow = flows.get(id);
      expect(flow).toBeDefined();
      expect(flow?.submitsPrompt).toBe(false);
      await flow?.run();

      const expectedMethods = ["pasteboard.snapshot", "activateKiro"];
      if (focusShortcut[chatFocus] !== undefined) expectedMethods.push("pressShortcut");
      expectedMethods.push("pasteboard.writeText", "pressShortcut", "pasteboard.restore");
      expect(automation.methodNames).toEqual(expectedMethods);

      const writes = automation.calls.filter((call) => call.method === "pasteboard.writeText");
      expect(writes).toEqual([
        { method: "pasteboard.writeText", args: [` ${SNIPPETS[id]!.text}`] },
      ]);
      expect((writes[0]?.args[0] as string).startsWith(" ")).toBe(true);
      const shortcuts = automation.calls
        .filter((call) => call.method === "pressShortcut")
        .map((call) => call.args[0]);
      const expectedShortcuts = [
        ...(focusShortcut[chatFocus] === undefined ? [] : [focusShortcut[chatFocus]]),
        { key: "v", modifiers: ["cmd"] },
      ];
      expect(shortcuts).toEqual(expectedShortcuts);
      expect(shortcuts.some((shortcut) => (shortcut as { key: string }).key === "return")).toBe(false);
      expect(automation.clipboardText).toBe("clipboard before");
    }
  });

  it("restores the clipboard when pasting fails", async () => {
    const automation = new FakeAutomation({ clipboardText: "before" });
    const focus = createChatFocusStrategy(automation, { chatFocus: "assumeFocused" });
    const originalPressShortcut = automation.pressShortcut.bind(automation);
    automation.pressShortcut = async (shortcut) => {
      if (shortcut.key === "v") throw new Error("paste failed");
      await originalPressShortcut(shortcut);
    };

    const flow = createSnippetPasteFlow(SNIPPETS["snippet.be-honest"], automation, focus);
    await expect(flow.run()).rejects.toThrow("paste failed");

    expect(automation.clipboardText).toBe("before");
    expect(automation.methodNames).toEqual([
      "pasteboard.snapshot",
      "activateKiro",
      "pasteboard.writeText",
      "pasteboard.restore",
    ]);
  });

  it("does not construct a focus or Return shortcut", () => {
    const source = readFileSync(new URL("../src/flows/paste-snippet.ts", import.meta.url), "utf8");

    expect(source).not.toMatch(/cmdL|cmdShiftL/);
    expect(source).not.toMatch(/key:\s*["']l["']/);
    expect(source).not.toMatch(/key:\s*["']return["']/);
  });
});
