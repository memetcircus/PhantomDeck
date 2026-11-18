import type { AutomationPort, Pasteboard } from "../automation/port";
import { withClipboard } from "../automation/clipboard-session";
import { KiroNotRunning } from "../automation/osa-error";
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

/** Reads the path of the file in Kiro's active editor, or null when there is none. */
export type ActiveFileReader = () => Promise<string | null>;
export const OPS_NO_FILE_TITLE = "Kiro Ops";
export const OPS_NO_FILE_MESSAGE = "Open a saved file in the Kiro editor first. Nothing was sent.";
/** Longest path accepted into a `#[[file:...]]` reference. */
export const OPS_MAX_PATH_LENGTH = 4096;
/**
 * The `#[[file:<path>]]` context reference for an absolute path, or null when the path cannot be
 * written safely: not absolute, too long, a control character, or `]]`, which would end the reference.
 */
export function fileContextReference(path: string): string | null {
  if (!path.startsWith("/") || path.length > OPS_MAX_PATH_LENGTH) return null;
  if (/[\u0000-\u001f\u007f]/.test(path) || path.includes("]]")) return null;
  return `#[[file:${path}]]`;
}
/**
 * Flow for one Kiro Ops prompt: attaches the file of Kiro's active editor as a `#[[file:<path>]]`
 * reference in the pasted text, the same form Kiro records for a file chip. No editor keystroke
 * (no Cmd+1 or Cmd+A) and no selection. With no usable path the flow sends nothing, notifies and
 * returns `alert`, so a prompt never goes out without its file.
 */
export function createOpsFilePromptFlow(
  prompt: PromptDef,
  automation: PromptSendAutomation & Pick<AutomationPort, "activateKiro" | "notify">,
  focus: PromptSendFocus,
  activeFile: ActiveFileReader,
): ActionFlow {
  return {
    submitsPrompt: true,
    run: async (): Promise<FlowResult> => {
      const path = await activeFile().catch(() => null);
      const reference = path === null ? null : fileContextReference(path);
      if (reference === null) {
        if ((await automation.activateKiro()) !== "ok") throw new KiroNotRunning();
        await automation.notify(OPS_NO_FILE_TITLE, OPS_NO_FILE_MESSAGE);
        return { feedback: "alert" };
      }
      await withClipboard(automation, async () => {
        await focus.ensure();
        await automation.pasteboard.writeText(`${reference} ${prompt.text}`);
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
