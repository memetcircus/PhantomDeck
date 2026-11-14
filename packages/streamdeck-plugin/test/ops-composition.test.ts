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
    "Ops attach the whole file and others keep their sequence under %s",
    async (chatFocus) => {
      const automation = new FakeAutomation();
      const { catalogue } = createAskKiroComposition({
        automation: automation as unknown as AutomationPort,
        config: { chatFocus } as never,
        logger: createSilentLogger(),
      });
      await catalogue.get("ops.explain")!.run();
      expect(keys(automation)).toEqual(["cmd+1", "cmd+a", "cmd+l", "cmd+v", "return"]);
      automation.calls.length = 0;
      await catalogue.get("go")!.run();
      expect(keys(automation)).toEqual(["cmd+v", "return"]);
    },
  );
});
