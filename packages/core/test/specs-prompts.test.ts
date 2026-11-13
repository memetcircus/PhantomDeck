import { describe, expect, it } from "vitest";
import { createMediaChatFocusStrategy } from "../src/automation/chat-focus";
import { PROMPTS, SNIPPETS } from "../src/catalogue/prompts";
import { LAYOUT } from "../src/layout/deck-layout";
import { ACTION_IDS, posIndex } from "../src/layout/types";
import { createSnippetPasteFlow } from "../src/flows/paste-snippet";
import { createPromptSendFlow } from "../src/flows/send-prompt";
import { FakeAutomation } from "./fakes/fake-automation";

const BUGFIX_TEMPLATE = [
  "Start a bugfix spec for this bug.",
  "Reproduction steps:",
  "Current behavior:",
  "Expected behavior:",
  "Must not change:",
  "Error or logs (optional):",
].join("\n");

const PASTE = { key: "v", modifiers: ["cmd"] };
const RETURN = { key: "return", modifiers: [] };

describe("Specs drawer: Check Done, Bugfix Spec, Generate Spec catalogue", () => {
  /** **Validates: Requirements 15.16, 15.17, 15.18, 15.20** */
  it("holds the exact texts, labels and flags", () => {
    expect(PROMPTS["specs.check-done"]).toEqual({
      id: "specs.check-done",
      label: "Check Done",
      text: "Check which tasks are already complete in the current spec, and mark the completed ones in tasks.md.",
      kind: "prompt",
      verified: false,
      fileContext: false,
    });
    expect(PROMPTS["specs.bugfix"]).toEqual({
      id: "specs.bugfix",
      label: "Bugfix Spec",
      text: BUGFIX_TEMPLATE,
      kind: "snippet",
      verified: false,
      fileContext: false,
    });
    expect(PROMPTS["specs.generate"]).toEqual({
      id: "specs.generate",
      label: "Generate Spec",
      text: "Generate spec",
      kind: "prompt",
      verified: false,
      fileContext: false,
    });
    expect(Object.keys(SNIPPETS)).not.toContain("specs.bugfix");
    for (const id of ["specs.check-done", "specs.bugfix", "specs.generate"]) expect(ACTION_IDS).toContain(id);
  });
});

describe("Specs drawer layout", () => {
  /** **Validates: Requirements 15.15** */
  it.each([
    ["specs.check-done", "Check Done", "check_done", 0],
    ["specs.bugfix", "Bugfix Spec", "bugfix_spec", 1],
    ["specs.generate", "Generate Spec", "generate_spec", 2],
  ] as const)("places %s (%s, art %s) at row 1, column %i", (action, label, art, col) => {
    const key = LAYOUT.drawers.specs[posIndex({ row: 1, col: col as 0 | 1 | 2 })];
    expect(key).toMatchObject({ kind: "action", action, label, art, availableFrom: 1 });
  });
});

describe("Specs drawer flows with activation-only focus", () => {
  /** **Validates: Requirements 15.16, 15.18, 15.19** */
  it.each(["specs.check-done", "specs.generate"] as const)(
    "%s: activation only, exact text, paste, exactly one Return, clipboard restored",
    async (id) => {
      const automation = new FakeAutomation({ clipboardText: "before" });
      const flow = createPromptSendFlow(PROMPTS[id], automation, createMediaChatFocusStrategy(automation));
      expect(flow.submitsPrompt).toBe(true);
      await expect(flow.run()).resolves.toEqual({ feedback: "ok" });
      expect(automation.methodNames).toEqual([
        "pasteboard.snapshot", "activateKiro", "pasteboard.writeText", "pressShortcut", "pressShortcut", "pasteboard.restore",
      ]);
      expect(automation.calls[2]?.args).toEqual([PROMPTS[id].text]);
      const shortcuts = automation.calls.filter((c) => c.method === "pressShortcut").map((c) => c.args[0]);
      expect(shortcuts).toEqual([PASTE, RETURN]);
      expect(automation.clipboardText).toBe("before");
    },
  );

  /** **Validates: Requirements 15.17, 15.19** */
  it("specs.bugfix: activation only, exact template without leading space, no Return, clipboard restored", async () => {
    const automation = new FakeAutomation({ clipboardText: "before" });
    const flow = createSnippetPasteFlow(PROMPTS["specs.bugfix"], automation, createMediaChatFocusStrategy(automation), {
      leadingSpace: false,
    });
    expect(flow.submitsPrompt).toBe(false);
    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });
    expect(automation.methodNames).toEqual([
      "pasteboard.snapshot", "activateKiro", "pasteboard.writeText", "pressShortcut", "pasteboard.restore",
    ]);
    expect(automation.calls[2]?.args).toEqual([BUGFIX_TEMPLATE]);
    const shortcuts = automation.calls.filter((c) => c.method === "pressShortcut").map((c) => c.args[0]);
    expect(shortcuts).toEqual([PASTE]);
    expect(automation.clipboardText).toBe("before");
  });

  it("specs.bugfix: restores the clipboard when the paste fails", async () => {
    const automation = new FakeAutomation({ clipboardText: "before" });
    automation.pressShortcut = async () => {
      throw new Error("paste failed");
    };
    const flow = createSnippetPasteFlow(PROMPTS["specs.bugfix"], automation, createMediaChatFocusStrategy(automation), {
      leadingSpace: false,
    });
    await expect(flow.run()).rejects.toThrow("paste failed");
    expect(automation.clipboardText).toBe("before");
  });
});
