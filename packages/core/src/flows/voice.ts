import type { AutomationPort } from "../automation/port";
import { parseShortcut, type Shortcut } from "../automation/shortcut";
import type { ActionFlow, FlowResult } from "./action-runner";

export type VoiceAutomation = Pick<AutomationPort, "notify" | "pressShortcut">;

export interface VoiceFlowOptions {
  readonly automation: VoiceAutomation;
  readonly dictationShortcut?: string;
}

export const VOICE_SETUP_NOTIFICATION_TITLE = "Voice setup";
export const VOICE_SETUP_NOTIFICATION_MESSAGE =
  "Assign a Dictation shortcut in macOS Keyboard settings, then enter it in PhantomDeck.";

type VoiceConfig = Pick<VoiceFlowOptions, "dictationShortcut">;

/**
 * Create the Voice flow. It sends the configured shortcut to the current
 * frontmost application and does not activate Kiro or touch the clipboard.
 */
export function createVoiceFlow(options: VoiceFlowOptions): ActionFlow;
export function createVoiceFlow(automation: VoiceAutomation, dictationShortcut?: string): ActionFlow;
export function createVoiceFlow(automation: VoiceAutomation, config: VoiceConfig): ActionFlow;
export function createVoiceFlow(
  optionsOrAutomation: VoiceFlowOptions | VoiceAutomation,
  shortcutOrConfig?: string | VoiceConfig,
): ActionFlow {
  const automation = "automation" in optionsOrAutomation
    ? optionsOrAutomation.automation
    : optionsOrAutomation;
  const configuredShortcut = "automation" in optionsOrAutomation
    ? optionsOrAutomation.dictationShortcut
    : typeof shortcutOrConfig === "string"
      ? shortcutOrConfig
      : shortcutOrConfig?.dictationShortcut;

  const parsed = configuredShortcut === undefined
    ? undefined
    : parseShortcut(configuredShortcut);
  const shortcut: Shortcut | undefined = parsed?.ok === true ? parsed.shortcut : undefined;

  return {
    submitsPrompt: false,
    run: async (): Promise<FlowResult> => {
      if (shortcut === undefined) {
        await automation.notify(
          VOICE_SETUP_NOTIFICATION_TITLE,
          VOICE_SETUP_NOTIFICATION_MESSAGE,
        );
        return { feedback: "alert" };
      }

      await automation.pressShortcut(shortcut);
      return { feedback: "ok" };
    },
  };
}
