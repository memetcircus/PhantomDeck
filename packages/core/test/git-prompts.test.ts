import { describe, expect, it } from "vitest";
import { createChatFocusStrategy } from "../src/automation/chat-focus";
import { PROMPTS } from "../src/catalogue/prompts";
import { ACTION_IDS } from "../src/layout/types";
import { LAYOUT } from "../src/layout/deck-layout";
import { createPromptSendFlow } from "../src/flows/send-prompt";
import { FakeAutomation } from "./fakes/fake-automation";
const GIT_READ_ONLY = ["git.status", "git.diff", "git.log"] as const;
describe("read-only Git prompts", () => {
  it("have catalogue text that is read-only and never mentions the active file", () => {
    for (const id of GIT_READ_ONLY) {
      const entry = PROMPTS[id];
      expect(entry.fileContext).toBe(false);
      expect(entry.text).toMatch(/Do not change anything\.$/);
      expect(entry.text).not.toMatch(/\b(this file|open file|active file|editor)\b/i);
    }
    expect(PROMPTS["git.status"].text).toMatch(/status/i);
    expect(PROMPTS["git.diff"].text).toMatch(/diff/i);
    expect(PROMPTS["git.log"].text).toMatch(/history/i);
  });
  it.each(GIT_READ_ONLY)("%s: activation-only focus, exact text, paste, Return, clipboard restored", async (id) => {
    const automation = new FakeAutomation({ clipboardText: "before" });
    const focus = createChatFocusStrategy(automation, { chatFocus: "assumeFocused" });
    const flow = createPromptSendFlow(PROMPTS[id], automation, focus);
    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });
    expect(automation.methodNames).toEqual([
      "pasteboard.snapshot", "activateKiro", "pasteboard.writeText", "pressShortcut", "pressShortcut", "pasteboard.restore",
    ]);
    expect(automation.calls[2]?.args).toEqual([PROMPTS[id].text]);
    expect(automation.calls[3]?.args).toEqual([{ key: "v", modifiers: ["cmd"] }]);
    expect(automation.calls[4]?.args).toEqual([{ key: "return", modifiers: [] }]);
    expect(automation.clipboardText).toBe("before");
  });
  it("restores the clipboard and sends no keystroke when Kiro is not running", async () => {
    const automation = new FakeAutomation({ clipboardText: "before", kiroRunning: false });
    const focus = createChatFocusStrategy(automation, { chatFocus: "assumeFocused" });
    await expect(createPromptSendFlow(PROMPTS["git.log"], automation, focus).run()).rejects.toThrow();
    expect(automation.methodNames).not.toContain("pressShortcut");
    expect(automation.clipboardText).toBe("before");
  });
});
describe("Git drawer contents", () => {
  const labels = LAYOUT.drawers.git.map((k) => k.label);
  it("keeps the existing entries and adds the four read-only ones", () => {
    expect(labels.slice(0, 9)).toEqual([
      "Back", "Commit", "Review Changes", "PR Description", "Resolve Conflicts",
      "Git Status", "Git Diff", "Git Log", "Open Repo",
    ]);
  });
  it("has no mutating Git action anywhere", () => {
    const forbidden = /pull|push|discard|stash|checkout|switch|branch|reset|merge|rebase/i;
    for (const id of ACTION_IDS.filter((a) => a.startsWith("git."))) expect(id).not.toMatch(forbidden);
    for (const label of labels) expect(label).not.toMatch(forbidden);
  });
});
