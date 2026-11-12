import { withClipboard } from "../automation/clipboard-session";
import type { AutomationPort, Pasteboard } from "../automation/port";
import type { Shortcut } from "../automation/shortcut";
import type { ActionFlow, FlowResult } from "./action-runner";

export type TermToChatAutomation = Pick<AutomationPort, "notify" | "pressShortcut" | "delay"> & {
  readonly pasteboard: Pasteboard;
};

/** The Kiro command that inserts the selected terminal text into chat. */
export const TERM_TO_CHAT_SHORTCUT: Shortcut = {
  key: "r",
  modifiers: ["shift", "cmd"],
};

const SELECT_ALL: Shortcut = { key: "a", modifiers: ["cmd"] };
const COPY: Shortcut = { key: "c", modifiers: ["cmd"] };
const PASTE: Shortcut = { key: "v", modifiers: ["cmd"] };
const KIRO_TERMINAL_PHRASE = "Help me with this terminal output";
const KIRO_TERMINAL_BLOCK = "#[[terminal]]";
const INSERTION_DELAY_MS = 100;

/**
 * Remove only Kiro's generated leading phrase when the terminal block is present.
 * Undefined means the input is not safe to rewrite.
 */
export function removeTermToChatInstruction(input: string): string | undefined {
  if (!input.startsWith(KIRO_TERMINAL_PHRASE)) return undefined;

  const rest = input.slice(KIRO_TERMINAL_PHRASE.length).replace(/^[ \t\r\n]*/, "");
  return rest.startsWith(KIRO_TERMINAL_BLOCK) ? rest : undefined;
}

/**
 * Send Kiro's terminal-to-chat shortcut, then remove its explanatory phrase
 * without submitting the resulting chat input.
 */
export function createTermToChatFlow(automation: TermToChatAutomation): ActionFlow {
  return {
    submitsPrompt: false,
    run: async (): Promise<FlowResult> => withClipboard(automation, async () => {
      await automation.pressShortcut(TERM_TO_CHAT_SHORTCUT);
      await automation.delay(INSERTION_DELAY_MS);
      await automation.pressShortcut(SELECT_ALL);
      await automation.pressShortcut(COPY);

      const currentInput = await automation.pasteboard.readText();
      const cleanedInput = removeTermToChatInstruction(currentInput);
      if (cleanedInput === undefined) {
        await automation.notify("Term to Chat", "Kiro terminal text was not found");
        return { feedback: "alert" };
      }

      await automation.pasteboard.writeText(cleanedInput);
      await automation.pressShortcut(PASTE);
      return { feedback: "ok" };
    }),
  };
}
