import type { ChatFocusStrategy } from "../automation/chat-focus";
import { withClipboard } from "../automation/clipboard-session";
import type { AutomationPort, Pasteboard } from "../automation/port";
import type { Shortcut } from "../automation/shortcut";
import type { ActionFlow, FlowResult } from "./action-runner";

export type StructAutomation = Pick<AutomationPort, "isKiroFrontmost" | "notify" | "pressShortcut"> & {
  readonly pasteboard: Pasteboard;
};

export type StructFocus = Pick<ChatFocusStrategy, "ensure">;

export const STRUCT_REWRITE_INSTRUCTION =
  "Rewrite the following rough chat input into a clear, structured prompt. Preserve the original intent and all important details. Return only the rewritten prompt:\n\n";

const SELECT_ALL: Shortcut = { key: "a", modifiers: ["cmd"] };
const COPY: Shortcut = { key: "c", modifiers: ["cmd"] };
const PASTE: Shortcut = { key: "v", modifiers: ["cmd"] };
const RETURN: Shortcut = { key: "return", modifiers: [] };

/** Build the fixed Struct instruction without logging or otherwise exposing the input. */
export function buildStructInstruction(text: string): string {
  return `${STRUCT_REWRITE_INSTRUCTION}${JSON.stringify(text)}`;
}

/** Rewrite the current Kiro chat input and submit the resulting prompt. */
export function createStructFlow(
  automation: StructAutomation,
  focus: StructFocus,
): ActionFlow {
  return {
    submitsPrompt: true,
    run: async (): Promise<FlowResult> => {
      if (!(await automation.isKiroFrontmost())) {
        await automation.notify("Struct", "Switch to Kiro first");
        return { feedback: "alert" };
      }

      return withClipboard(automation, async () => {
        await focus.ensure();
        await automation.pressShortcut(SELECT_ALL);
        await automation.pressShortcut(COPY);
        const text = await automation.pasteboard.readText();

        if (text.trim() === "") {
          return { feedback: "alert" };
        }

        await automation.pasteboard.writeText(buildStructInstruction(text));
        await automation.pressShortcut(PASTE);
        await automation.pressShortcut(RETURN);
        return { feedback: "ok" };
      });
    },
  };
}
