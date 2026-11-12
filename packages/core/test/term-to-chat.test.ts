import { describe, expect, it } from "vitest";
import {
  createTermToChatFlow,
  removeTermToChatInstruction,
  TERM_TO_CHAT_SHORTCUT,
} from "../src/flows/term-to-chat";
import { FakeAutomation } from "./fakes/fake-automation";

describe("Term to Chat flow", () => {
  it("removes Kiro's explanatory phrase while preserving the terminal block", () => {
    expect(
      removeTermToChatInstruction("Help me with this terminal output #[[terminal]]\n$ npm test"),
    ).toBe("#[[terminal]]\n$ npm test");
  });

  it("leaves input unchanged when the expected terminal block is absent", () => {
    const input = "Help me with this terminal output\nordinary chat text";
    expect(removeTermToChatInstruction(input)).toBeUndefined();
  });

  /** **Validates: Requirements 22.1, 22.3** */
  it("alerts and leaves the input unchanged when Kiro did not insert its terminal block", async () => {
    const automation = new FakeAutomation({ selectedText: "ordinary chat text" });
    const flow = createTermToChatFlow(automation);

    await expect(flow.run()).resolves.toEqual({ feedback: "alert" });

    expect(automation.calls.some(({ method }) => method === "pasteboard.writeText")).toBe(false);
    expect(automation.calls.find(({ method }) => method === "notify")).toEqual({
      method: "notify",
      args: ["Term to Chat", "Kiro terminal text was not found"],
    });
  });

  it("sends Cmd+Shift+R and replaces the input without submitting", async () => {
    const automation = new FakeAutomation({
      selectedText: "Help me with this terminal output #[[terminal]]\n$ npm test",
    });
    const flow = createTermToChatFlow(automation);

    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });

    expect(automation.calls.map(({ method }) => method)).toEqual([
      "pasteboard.snapshot",
      "pressShortcut",
      "delay",
      "pressShortcut",
      "pressShortcut",
      "pasteboard.readText",
      "pasteboard.writeText",
      "pressShortcut",
      "pasteboard.restore",
    ]);
    expect(automation.calls[1]?.args).toEqual([TERM_TO_CHAT_SHORTCUT]);
    expect(automation.calls.find((call) => call.method === "pasteboard.writeText")?.args).toEqual([
      "#[[terminal]]\n$ npm test",
    ]);
    expect(automation.clipboardText).toBe("");
    expect(automation.methodNames.some((method) => method === "pressShortcut" &&
      automation.calls.find((call) => call.method === method)?.args[0] === "return")).toBe(false);
  });
});
