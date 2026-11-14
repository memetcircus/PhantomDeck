import { DEFAULTS, type ChatFocusStrategyName, type PhantomDeckConfig } from "../config/defaults";
import { KiroNotRunning } from "./osa-error";
import type { AutomationPort } from "./port";
import type { Shortcut } from "./shortcut";

/** The subset of automation needed to activate Kiro and focus its chat input. */
export type ChatFocusAutomation = Pick<AutomationPort, "activateKiro" | "pressShortcut">;
export type ChatFocusConfig = Pick<PhantomDeckConfig, "chatFocus">;

const CMD_L: Shortcut = { key: "l", modifiers: ["cmd"] };
const CMD_SHIFT_L: Shortcut = { key: "l", modifiers: ["cmd", "shift"] };
// Kiro 1.4.178: Cmd+1 moves focus from the chat to the open editor, Cmd+A
// selects the whole file, and Cmd+L then attaches that selection and focuses the chat.
const CMD_1: Shortcut = { key: "1", modifiers: ["cmd"] };
const CMD_A: Shortcut = { key: "a", modifiers: ["cmd"] };
const FILE_ATTACH_DELAY_MS = 150;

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

/**
 * Focus policy for the Ops keys: attach the whole open file, then focus the chat.
 * Sends Cmd+1, Cmd+A and Cmd+L after activating Kiro. It ignores the user's
 * `chatFocus` config on purpose: `assumeFocused` would attach nothing and
 * `cmdShiftL` would open a new session. Used only by the Ops keys.
 */
export function createFileAttachChatFocusStrategy(
  automation: ChatFocusAutomation & Pick<AutomationPort, "delay">,
): Pick<ChatFocusStrategy, "ensure"> {
  return {
    async ensure(): Promise<void> {
      if ((await automation.activateKiro()) !== "ok") throw new KiroNotRunning();
      for (const [i, shortcut] of [CMD_1, CMD_A, CMD_L].entries()) {
        if (i > 0) await automation.delay(FILE_ATTACH_DELAY_MS);
        await automation.pressShortcut({ key: shortcut.key, modifiers: [...shortcut.modifiers] });
      }
    },
  };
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
