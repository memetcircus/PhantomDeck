import { describe, expect, it } from "vitest";
import { createSilentLogger, type AutomationPort } from "@phantomdeck/core";
import { createAskKiroComposition } from "../src/ask-kiro-composition";
import { FakeAutomation } from "../../core/test/fakes/fake-automation";

function keys(a: FakeAutomation): string[] {
  return a.calls
    .filter((c) => c.method === "pressShortcut")
    .map((c) => {
      const s = c.args[0] as { key: string; modifiers: string[] };
      return [...s.modifiers, s.key].join("+");
    });
}

describe("Ops composition", () => {
  it.each(["cmdL", "assumeFocused", "cmdShiftL"] as const)(
    "Ops attach the active file reference and others keep their sequence under %s",
    async (chatFocus) => {
      const automation = new FakeAutomation();
      const { catalogue } = createAskKiroComposition({
        automation: automation as unknown as AutomationPort,
        activeFile: async () => "/Users/me/project/a.ts",
        config: { chatFocus } as never,
        logger: createSilentLogger(),
      });
      await catalogue.get("ops.explain")!.run();
      // Ops follow the configured chat focus and never press Cmd+1 or Cmd+A.
      const focusKey = { cmdL: ["cmd+l"], assumeFocused: [], cmdShiftL: ["cmd+shift+l"] }[chatFocus];
      expect(keys(automation)).toEqual([...focusKey, "cmd+v", "return"]);
      const text = automation.calls.find((c) => c.method === "pasteboard.writeText")!.args[0] as string;
      expect(text.startsWith("#[[file:/Users/me/project/a.ts]] ")).toBe(true);
      automation.calls.length = 0;
      await catalogue.get("go")!.run();
      expect(keys(automation)).toEqual(["cmd+v", "return"]);
    },
  );
  it("an Ops key with no active file sends nothing and alerts", async () => {
    const automation = new FakeAutomation();
    const { catalogue } = createAskKiroComposition({
      automation: automation as unknown as AutomationPort,
      config: { chatFocus: "cmdL" } as never,
      logger: createSilentLogger(),
    });
    expect(await catalogue.get("ops.explain")!.run()).toEqual({ feedback: "alert" });
    expect(keys(automation)).toEqual([]);
  });
});
