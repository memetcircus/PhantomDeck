import { ChatFocusStrategy, type ChatFocusStrategy as ChatFocusStrategyType } from "../automation/chat-focus";
import type { AutomationPort } from "../automation/port";
import { parseShortcut, type Shortcut } from "../automation/shortcut";
import type { ActionFlow, FlowResult } from "./action-runner";

export type VoiceAutomation = Pick<AutomationPort, "notify" | "pressShortcut" | "hasAudioInput" | "activateKiro">;
export type VoiceFocus = Pick<ChatFocusStrategyType, "ensure">;

export interface VoiceFlowOptions {
  readonly automation: VoiceAutomation;
  readonly dictationShortcut?: string;
  /** Focuses the current Kiro chat session before dictation. */
  readonly focus?: VoiceFocus;
}

export const VOICE_SETUP_NOTIFICATION_TITLE = "Voice setup";
export const VOICE_SETUP_NOTIFICATION_MESSAGE =
  "PhantomDeck uses Control+Option+D. Set the same shortcut once in macOS Keyboard > Dictation settings.";
export const VOICE_NO_MICROPHONE_NOTIFICATION_TITLE = "Voice";
export const VOICE_NO_MICROPHONE_NOTIFICATION_MESSAGE =
  "No microphone was found. Connect a microphone and try again.";

type VoiceConfig = Pick<VoiceFlowOptions, "dictationShortcut">;

/**
 * Create the Voice flow. It activates Kiro, focuses the current chat session,
 * and sends the configured dictation shortcut without touching the clipboard.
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
  const focus = "automation" in optionsOrAutomation && optionsOrAutomation.focus !== undefined
    ? optionsOrAutomation.focus
    : new ChatFocusStrategy(automation, { chatFocus: "cmdL" });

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

      await focus.ensure();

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
