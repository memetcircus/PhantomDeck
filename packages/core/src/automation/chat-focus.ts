import { DEFAULTS, type ChatFocusStrategyName, type PhantomDeckConfig } from "../config/defaults";
import { KiroNotRunning } from "./osa-error";
import type { AutomationPort } from "./port";
import type { Shortcut } from "./shortcut";

/** The subset of automation needed to activate Kiro and focus its chat input. */
export type ChatFocusAutomation = Pick<AutomationPort, "activateKiro" | "pressShortcut">;
export type ChatFocusConfig = Pick<PhantomDeckConfig, "chatFocus">;

const CMD_L: Shortcut = { key: "l", modifiers: ["cmd"] };
const CMD_SHIFT_L: Shortcut = { key: "l", modifiers: ["cmd", "shift"] };

/**
 * Ensures that Kiro's chat input is ready for a flow to paste into it.
 *
 * The strategy is selected from PhantomDeckConfig.chatFocus. Every strategy
 * activates Kiro first, and a failed activation never sends a keystroke.
 */
export class ChatFocusStrategy {
  private readonly shortcut: Shortcut | undefined;

  constructor(
    private readonly automation: ChatFocusAutomation,
    config: ChatFocusConfig = DEFAULTS,
  ) {
    this.shortcut = shortcutFor(config.chatFocus);
  }

  async ensure(): Promise<void> {
    const activated = await this.automation.activateKiro();
    if (activated !== "ok") throw new KiroNotRunning();
    if (this.shortcut === undefined) return;
    await this.automation.pressShortcut({
      key: this.shortcut.key,
      modifiers: [...this.shortcut.modifiers],
    });
  }
}

/** Construct a focus strategy selected by the existing config field. */
export function createChatFocusStrategy(
  automation: ChatFocusAutomation,
  config: ChatFocusConfig = DEFAULTS,
): ChatFocusStrategy {
  return new ChatFocusStrategy(automation, config);
}

/**
 * Creates the focus policy for media attachments. Kiro activation restores the
 * chat surface without invoking the focus shortcut that can attach the editor's
 * active file as context.
 */
export function createMediaChatFocusStrategy(
  automation: ChatFocusAutomation,
): ChatFocusStrategy {
  return new ChatFocusStrategy(automation, { chatFocus: "assumeFocused" });
}


function shortcutFor(strategy: ChatFocusStrategyName): Shortcut | undefined {
  switch (strategy) {
    case "assumeFocused":
      return undefined;
    case "cmdShiftL":
      return CMD_SHIFT_L;
    case "cmdL":
    default:
      return CMD_L;
  }
}
