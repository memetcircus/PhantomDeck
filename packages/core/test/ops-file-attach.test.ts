import { describe, expect, it } from "vitest";
import { createFileAttachChatFocusStrategy, createChatFocusStrategy } from "../src/automation/chat-focus";
import { KiroNotRunning } from "../src/automation/osa-error";
import { PROMPTS } from "../src/catalogue/prompts";
import { createPromptSendFlow } from "../src/flows/send-prompt";
import { FakeAutomation } from "./fakes/fake-automation";

const OPS_IDS = Object.keys(PROMPTS).filter((id) => id.startsWith("ops.")) as Array<keyof typeof PROMPTS>;

/** Calls without delays, as a compact sequence. */
function sequence(automation: FakeAutomation): string[] {
  return automation.calls
    .filter((c) => c.method !== "delay")
    .map((c) => {
      if (c.method !== "pressShortcut") return c.method;
      const s = c.args[0] as { key: string; modifiers: string[] };
      return `${[...s.modifiers].join("+")}${s.modifiers.length ? "+" : ""}${s.key}`;
    });
}

describe("file-attach focus for Ops keys", () => {
  it("has nine Ops prompts", () => expect(OPS_IDS).toHaveLength(9));

  it.each(OPS_IDS)("%s sends activate, Cmd+1, Cmd+A, Cmd+L, paste, Return", async (id) => {
    const automation = new FakeAutomation({ clipboardText: "before" });
    const flow = createPromptSendFlow(PROMPTS[id], automation, createFileAttachChatFocusStrategy(automation));
    await flow.run();
    expect(sequence(automation)).toEqual([
      "pasteboard.snapshot",
      "activateKiro",
      "cmd+1",
      "cmd+a",
      "cmd+l",
      "pasteboard.writeText",
      "cmd+v",
      "return",
      "pasteboard.restore",
    ]);
    expect(automation.clipboardText).toBe("before");
  });

  it("waits between keystrokes", async () => {
    const automation = new FakeAutomation();
    await createFileAttachChatFocusStrategy(automation).ensure();
    const methods = automation.calls.map((c) => c.method);
    expect(methods).toEqual([
      "activateKiro", "pressShortcut", "delay", "pressShortcut", "delay", "pressShortcut",
    ]);
  });

  it("never sends Cmd+Shift+L", async () => {
    const automation = new FakeAutomation();
    await createFileAttachChatFocusStrategy(automation).ensure();
    expect(sequence(automation).some((s) => s.includes("shift"))).toBe(false);
  });

  it("sends nothing when Kiro is not running", async () => {
    const automation = new FakeAutomation({ kiroRunning: false });
    await expect(createFileAttachChatFocusStrategy(automation).ensure()).rejects.toBeInstanceOf(KiroNotRunning);
    expect(automation.calls.filter((c) => c.method === "pressShortcut")).toEqual([]);
  });

  it.each(["cmdL", "assumeFocused", "cmdShiftL"] as const)(
    "other prompt flows under %s never send Cmd+1 or Cmd+A",
    async (chatFocus) => {
      const automation = new FakeAutomation();
      const flow = createPromptSendFlow(PROMPTS.go, automation, createChatFocusStrategy(automation, { chatFocus }));
      await flow.run();
      expect(sequence(automation).filter((s) => s === "cmd+1" || s === "cmd+a")).toEqual([]);
    },
  );
});
