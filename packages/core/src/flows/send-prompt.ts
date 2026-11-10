import type { AutomationPort, Pasteboard } from "../automation/port";
import { withClipboard } from "../automation/clipboard-session";
import type { ChatFocusStrategy } from "../automation/chat-focus";
import type { Shortcut } from "../automation/shortcut";
import { PROMPTS, type PromptActionId, type PromptDef } from "../catalogue/prompts";
import type { ActionFlow, FlowResult } from "./action-runner";

/** Prompt actions that submit a complete message to Kiro's chat input. */
export type PromptSendActionId = Exclude<PromptActionId, `snippet.${string}`>;

export type PromptSendAutomation = Pick<AutomationPort, "pressShortcut"> & {
  readonly pasteboard: Pasteboard;
};

export type PromptSendFocus = Pick<ChatFocusStrategy, "ensure">;

const PASTE: Shortcut = { key: "v", modifiers: ["cmd"] };
const RETURN: Shortcut = { key: "return", modifiers: [] };

/**
 * Create the flow for one complete prompt.
 *
 * `focus.ensure()` activates Kiro and applies the configured chat-focus
 * strategy. The flow only supplies the prompt text, pastes it, and submits it;
 * it never attaches the active file or constructs a focus shortcut.
 */
export function createPromptSendFlow(
  prompt: PromptDef,
  automation: PromptSendAutomation,
  focus: PromptSendFocus,
): ActionFlow {
  return {
    submitsPrompt: true,
    run: async (): Promise<FlowResult> => {
      await withClipboard(automation, async () => {
        await focus.ensure();
        await automation.pasteboard.writeText(prompt.text);
        await automation.pressShortcut(PASTE);
        await automation.pressShortcut(RETURN);
      });
      return { feedback: "ok" };
    },
  };
}

/** Create all complete-prompt flows used by Ops, Git, Specs and Go!. */
export function createPromptSendFlows(
  automation: PromptSendAutomation,
  focus: PromptSendFocus,
  catalogue: Readonly<Record<PromptSendActionId, PromptDef>> = PROMPTS,
): ReadonlyMap<PromptSendActionId, ActionFlow> {
  return new Map(
    (Object.keys(catalogue) as PromptSendActionId[]).map((id) => [
      id,
      createPromptSendFlow(catalogue[id], automation, focus),
    ]),
  );
}

/** Compatibility alias for callers that use the catalogue's prompt terminology. */
export const createPromptFlows = createPromptSendFlows;
