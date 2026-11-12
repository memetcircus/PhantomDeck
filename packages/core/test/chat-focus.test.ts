import { describe, expect, it } from "vitest";
import {
  ChatFocusStrategy,
  createChatFocusStrategy,
  createMediaChatFocusStrategy,
} from "../src/automation/chat-focus";
import { KiroNotRunning } from "../src/automation/osa-error";
import { FakeAutomation } from "./fakes/fake-automation";

describe("ChatFocusStrategy", () => {
  it("uses Cmd+L by default", async () => {
    const automation = new FakeAutomation();

    await new ChatFocusStrategy(automation).ensure();

    expect(automation.calls).toEqual([
      { method: "activateKiro", args: [] },
      { method: "pressShortcut", args: [{ key: "l", modifiers: ["cmd"] }] },
    ]);
  });

  it.each([
    ["cmdL", { key: "l", modifiers: ["cmd"] }],
    ["cmdShiftL", { key: "l", modifiers: ["cmd", "shift"] }],
  ] as const)("selects %s from config", async (chatFocus, shortcut) => {
    const automation = new FakeAutomation();
    const focus = createChatFocusStrategy(automation, { chatFocus });

    await focus.ensure();

    expect(automation.calls).toEqual([
      { method: "activateKiro", args: [] },
      { method: "pressShortcut", args: [shortcut] },
    ]);
  });

  it("assumeFocused activates Kiro without sending a keystroke", async () => {
    const automation = new FakeAutomation();

    await createChatFocusStrategy(automation, { chatFocus: "assumeFocused" }).ensure();

    expect(automation.calls).toEqual([{ method: "activateKiro", args: [] }]);
  });

  it("media focus activates Kiro without sending a focus shortcut", async () => {
    const automation = new FakeAutomation();

    await createMediaChatFocusStrategy(automation).ensure();

    expect(automation.calls).toEqual([{ method: "activateKiro", args: [] }]);
  });

  it.each(["cmdL", "assumeFocused", "cmdShiftL"] as const)(
    "returns KiroNotRunning without a keystroke when %s cannot activate Kiro",
    async (chatFocus) => {
      const automation = new FakeAutomation({ kiroRunning: false });

      await expect(
        createChatFocusStrategy(automation, { chatFocus }).ensure(),
      ).rejects.toBeInstanceOf(KiroNotRunning);
      expect(automation.calls).toEqual([{ method: "activateKiro", args: [] }]);
    },
  );
});
