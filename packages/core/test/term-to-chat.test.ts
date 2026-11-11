import { describe, expect, it } from "vitest";
import { createTermToChatFlow, TERM_TO_CHAT_SHORTCUT } from "../src/flows/term-to-chat";
import { FakeAutomation } from "./fakes/fake-automation";

describe("Term to Chat flow", () => {
  /** **Validates: Requirements 22.1, 22.3** */
  it("sends Cmd+Shift+R exactly once without touching the pasteboard", async () => {
    const automation = new FakeAutomation();
    const flow = createTermToChatFlow(automation);

    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });

    expect(automation.calls).toEqual([
      { method: "pressShortcut", args: [TERM_TO_CHAT_SHORTCUT] },
    ]);
    expect(automation.methodNames.some((method) => method.startsWith("pasteboard."))).toBe(false);
  });
});
