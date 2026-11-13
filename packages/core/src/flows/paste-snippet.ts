import type { AutomationPort, Pasteboard } from "../automation/port";
import { withClipboard } from "../automation/clipboard-session";
import type { ChatFocusStrategy } from "../automation/chat-focus";
import type { Shortcut } from "../automation/shortcut";
import { SNIPPETS, type PromptDef } from "../catalogue/prompts";
import type { ActionFlow, FlowResult } from "./action-runner";

export type SnippetPasteAutomation = Pick<AutomationPort, "pressShortcut"> & {
  readonly pasteboard: Pasteboard;
};

export type SnippetPasteFocus = Pick<ChatFocusStrategy, "ensure">;
export type SnippetPasteActionId = keyof typeof SNIPPETS;

const PASTE: Shortcut = { key: "v", modifiers: ["cmd"] };

/**
 * Create a flow that inserts a snippet into Kiro without submitting it.
 *
 * ChatFocusStrategy owns Kiro activation and the configured focus shortcut.
 * The snippet flow only adds the leading space (unless
 * `options.leadingSpace` is false, as for the Bugfix Spec template), pastes,
 * and restores the user's clipboard through the clipboard session.
 */
export interface SnippetPasteOptions {
  /** Prefix the text with one space. Defaults to true. */
  readonly leadingSpace?: boolean;
}
export function createSnippetPasteFlow(
  snippet: PromptDef,
  automation: SnippetPasteAutomation,
  focus: SnippetPasteFocus,
  options: SnippetPasteOptions = {},
): ActionFlow {
  const text = options.leadingSpace === false ? snippet.text : ` ${snippet.text}`;
  return {
    submitsPrompt: false,
    run: async (): Promise<FlowResult> => {
      await withClipboard(automation, async () => {
        await focus.ensure();
        await automation.pasteboard.writeText(text);
        await automation.pressShortcut(PASTE);
      });
      return { feedback: "ok" };
    },
  };
}

/** Create all non-submitting snippet flows from the shared catalogue. */
export function createSnippetPasteFlows(
  automation: SnippetPasteAutomation,
  focus: SnippetPasteFocus,
  catalogue: Readonly<Record<SnippetPasteActionId, PromptDef>> = SNIPPETS,
): ReadonlyMap<SnippetPasteActionId, ActionFlow> {
  return new Map<SnippetPasteActionId, ActionFlow>(
    Object.entries(catalogue).map(([id, snippet]) => [
      id as SnippetPasteActionId,
      createSnippetPasteFlow(snippet, automation, focus),
    ]),
  );
}
