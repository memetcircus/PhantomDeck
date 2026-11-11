import type { AutomationPort } from "../automation/port";
import type { Shortcut } from "../automation/shortcut";
import type { ActionFlow, FlowResult } from "./action-runner";

export type TermToChatAutomation = Pick<AutomationPort, "pressShortcut">;

/** The Kiro command that inserts the selected terminal text into chat. */
export const TERM_TO_CHAT_SHORTCUT: Shortcut = {
  key: "r",
  modifiers: ["shift", "cmd"],
};

/**
 * Create the Term to Chat flow. Kiro owns the terminal selection and inserts it
 * into the chat input, so this flow must not focus the chat or touch the clipboard.
 */
export function createTermToChatFlow(automation: TermToChatAutomation): ActionFlow {
  return {
    submitsPrompt: false,
    run: async (): Promise<FlowResult> => {
      await automation.pressShortcut(TERM_TO_CHAT_SHORTCUT);
      return { feedback: "ok" };
    },
  };
}
