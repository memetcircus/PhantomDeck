import { join } from "node:path";
import { withClipboard } from "../automation/clipboard-session";
import type { ChatFocusStrategy } from "../automation/chat-focus";
import type { AutomationPort, Pasteboard } from "../automation/port";
import type { Shortcut } from "../automation/shortcut";
import type { ActionFlow, FlowResult } from "./action-runner";

const PASTE: Shortcut = { key: "v", modifiers: ["cmd"] };
export const SCREENSHOT_CLEANUP_DELAY_MS = 30_000;

export type ScreenshotAutomation = Pick<AutomationPort, "captureRegion" | "toJpeg" | "pressShortcut" | "delay" | "tempDir"> & {
  readonly pasteboard: Pasteboard;
};

export type ScreenshotFocus = Pick<ChatFocusStrategy, "ensure">;

export interface ScreenshotFlowOptions {
  readonly cleanupDelayMs?: number;
}

/**
 * Captures one region and attaches it to the current Kiro chat as a file
 * reference. The private temporary directory covers capture, cancellation,
 * attachment and failures.
 */
export function createScreenshotFlow(
  automation: ScreenshotAutomation,
  focus: ScreenshotFocus,
  options: ScreenshotFlowOptions = {},
): ActionFlow {
  const cleanupDelayMs = options.cleanupDelayMs ?? SCREENSHOT_CLEANUP_DELAY_MS;

  return {
    submitsPrompt: false,
    run: async (): Promise<FlowResult> => {
      const temp = await automation.tempDir();
      try {
        const outputPath = join(temp.path, "screenshot.png");
        const captured = await automation.captureRegion(outputPath);
        if (captured === "cancelled") return { feedback: "alert" };

        const jpegPath = join(temp.path, "screenshot.jpg");
        await automation.toJpeg(captured, jpegPath, 1920, 80);

        await withClipboard(automation, async () => {
          await automation.pasteboard.writeFileRefs([jpegPath]);
          await focus.ensure();
          await automation.pressShortcut(PASTE);
          await automation.delay(cleanupDelayMs);
        });
        return { feedback: "ok" };
      } finally {
        await temp.dispose();
      }
    },
  };
}
