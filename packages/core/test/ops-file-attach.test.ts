import { describe, expect, it } from "vitest";
import { createChatFocusStrategy } from "../src/automation/chat-focus";
import { KiroNotRunning } from "../src/automation/osa-error";
import { PROMPTS } from "../src/catalogue/prompts";
import {
  createOpsFilePromptFlow,
  createPromptSendFlow,
  fileContextReference,
  OPS_NO_FILE_MESSAGE,
  OPS_NO_FILE_TITLE,
} from "../src/flows/send-prompt";
import { FakeAutomation } from "./fakes/fake-automation";

const OPS_IDS = Object.keys(PROMPTS).filter((id) => id.startsWith("ops.")) as Array<keyof typeof PROMPTS>;
const FILE = "/Users/me/My Project/src/app.ts";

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

function written(automation: FakeAutomation): string[] {
  return automation.calls.filter((c) => c.method === "pasteboard.writeText").map((c) => c.args[0] as string);
}

describe("fileContextReference", () => {
  it("wraps an absolute path", () => expect(fileContextReference(FILE)).toBe(`#[[file:${FILE}]]`));
  it.each(["", "relative/a.ts", "/a]]b.ts", "/a\nb.ts", "/a\u0000b", `/${"x".repeat(5000)}`])("refuses %j", (p) =>
    expect(fileContextReference(p)).toBeNull(),
  );
});

describe("Kiro Ops flows attach the active editor file", () => {
  it("has nine Ops prompts", () => expect(OPS_IDS).toHaveLength(9));

  it.each(OPS_IDS)("%s pastes the file reference and the prompt after the chat focus, then Return", async (id) => {
    const automation = new FakeAutomation({ clipboardText: "before" });
    const flow = createOpsFilePromptFlow(PROMPTS[id], automation, createChatFocusStrategy(automation), async () => FILE);
    expect(await flow.run()).toEqual({ feedback: "ok" });
    expect(sequence(automation)).toEqual([
      "pasteboard.snapshot",
      "activateKiro",
      "cmd+l",
      "pasteboard.writeText",
      "cmd+v",
      "return",
      "pasteboard.restore",
    ]);
    expect(written(automation)).toEqual([`#[[file:${FILE}]] ${PROMPTS[id].text}`]);
    expect(automation.clipboardText).toBe("before");
  });

  it.each([
    ["no active file", async (): Promise<string | null> => null],
    ["an unusable path", async (): Promise<string | null> => "/a]]b.ts"],
    ["a failing reader", async (): Promise<string | null> => Promise.reject(new Error("osa"))],
  ] as const)("with %s sends nothing, notifies and alerts", async (_name, reader) => {
    const automation = new FakeAutomation();
    const flow = createOpsFilePromptFlow(PROMPTS["ops.explain"], automation, createChatFocusStrategy(automation), reader);
    expect(await flow.run()).toEqual({ feedback: "alert" });
    expect(automation.calls.filter((c) => c.method === "pressShortcut")).toEqual([]);
    expect(written(automation)).toEqual([]);
    expect(automation.calls.filter((c) => c.method === "notify").map((c) => c.args)).toEqual([[OPS_NO_FILE_TITLE, OPS_NO_FILE_MESSAGE]]);
  });

  it("throws KiroNotRunning with no file when Kiro is not running", async () => {
    const automation = new FakeAutomation({ kiroRunning: false });
    const flow = createOpsFilePromptFlow(PROMPTS["ops.explain"], automation, createChatFocusStrategy(automation), async () => null);
    await expect(flow.run()).rejects.toBeInstanceOf(KiroNotRunning);
    expect(automation.calls.filter((c) => c.method === "pressShortcut" || c.method === "notify")).toEqual([]);
  });

  it("never sends Cmd+1, Cmd+A or Cmd+Shift+L", async () => {
    const automation = new FakeAutomation();
    await createOpsFilePromptFlow(PROMPTS["ops.explain"], automation, createChatFocusStrategy(automation), async () => FILE).run();
    expect(sequence(automation).filter((s) => s === "cmd+1" || s === "cmd+a" || s.includes("shift"))).toEqual([]);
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
