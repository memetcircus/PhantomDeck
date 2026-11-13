import type { ChatFocusStrategy } from "../automation/chat-focus";
import type { AutomationPort } from "../automation/port";
import { SESSIONS_SHORTCUTS, SESSIONS_SHORTCUT_IDS } from "../catalogue/shortcuts";
import type { SessionsActionId, ShortcutDef } from "../catalogue/shortcuts";
import type { ActionFlow, FlowResult } from "./action-runner";

export type SessionShortcutAutomation = Pick<AutomationPort, "pressShortcut">;

/**
 * Sessions drawer key (R25): focus Kiro's chat through the injected configured
 * focus strategy, then press the verified binding once. Kiro's session bindings
 * only apply when the chat has focus; from a file editor they would hit editor
 * tabs. The flow never builds Cmd+L or Cmd+Shift+L itself (R15.6): only the
 * strategy sends them. A failed activation throws before any keystroke.
 */
export function createSessionShortcutFlow(
  def: ShortcutDef,
  automation: SessionShortcutAutomation,
  focus: Pick<ChatFocusStrategy, "ensure">,
): ActionFlow {
  return {
    submitsPrompt: false,
    run: async (): Promise<FlowResult> => {
      await focus.ensure();
      await automation.pressShortcut({ key: def.candidate.key, modifiers: [...def.candidate.modifiers] });
      return { feedback: "ok" };
    },
  };
}

/** Flows for the verified Sessions shortcuts only; unverified keys get none (R25.4). */
export function createSessionShortcutFlows(
  automation: SessionShortcutAutomation,
  focus: Pick<ChatFocusStrategy, "ensure">,
  catalogue: Readonly<Record<SessionsActionId, ShortcutDef>> = SESSIONS_SHORTCUTS,
): Array<[SessionsActionId, ActionFlow]> {
  return SESSIONS_SHORTCUT_IDS.filter((id) => catalogue[id].verified).map((id) => [
    id,
    createSessionShortcutFlow(catalogue[id], automation, focus),
  ]);
}
