import type { AutomationPort } from "../automation/port";
import { parseShortcut, type Shortcut } from "../automation/shortcut";
import type { ActionFlow, FlowResult } from "./action-runner";

export type VoiceAutomation = Pick<AutomationPort, "notify" | "pressShortcut" | "hasAudioInput">;

export interface VoiceFlowOptions {
  readonly automation: VoiceAutomation;
  readonly dictationShortcut?: string;
}

export const VOICE_SETUP_NOTIFICATION_TITLE = "Voice setup";
export const VOICE_SETUP_NOTIFICATION_MESSAGE =
  "PhantomDeck uses Control+Option+D. Set the same shortcut once in macOS Keyboard > Dictation settings.";
export const VOICE_NO_MICROPHONE_NOTIFICATION_TITLE = "Voice";
export const VOICE_NO_MICROPHONE_NOTIFICATION_MESSAGE =
  "No microphone was found. Connect a microphone and try again.";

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

      // Only a confirmed absence blocks Voice. Check failures are treated as available
      // so a transient system_profiler problem cannot prevent the configured shortcut.
      if (!(await automation.hasAudioInput())) {
        await automation.notify(
          VOICE_NO_MICROPHONE_NOTIFICATION_TITLE,
          VOICE_NO_MICROPHONE_NOTIFICATION_MESSAGE,
        );
        return { feedback: "alert" };
      }

      await automation.pressShortcut(shortcut);
      return { feedback: "ok" };
    },
  };
}
