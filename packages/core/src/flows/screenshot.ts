import { copyFile, rename, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { withClipboard } from "../automation/clipboard-session";
import type { ChatFocusStrategy } from "../automation/chat-focus";
import type { AutomationPort, Pasteboard, TempDir } from "../automation/port";
import type { Shortcut } from "../automation/shortcut";
import type { ActionFlow, FlowResult } from "./action-runner";

const PASTE: Shortcut = { key: "v", modifiers: ["cmd"] };
export const SCREENSHOT_CLEANUP_DELAY_MS = 30_000;

export type ScreenshotAutomation = Pick<AutomationPort, "captureRegion" | "toJpeg" | "pressShortcut" | "delay" | "tempDir"> & {
  readonly pasteboard: Pasteboard;
};

export type ScreenshotFocus = Pick<ChatFocusStrategy, "ensure">;

export interface ScreenshotFileSystem {
  move(source: string, destination: string): Promise<void>;
}

export interface ScreenshotFlowOptions {
  readonly cleanupDelayMs?: number;
  readonly fileSystem?: ScreenshotFileSystem;
}

const nodeFileSystem: ScreenshotFileSystem = {
  async move(source, destination): Promise<void> {
    try {
      await rename(source, destination);
    } catch (error) {
      if (!isCrossDeviceError(error)) throw error;
      await copyFile(source, destination);
      await unlink(source);
    }
  },
};

/**
 * Captures one region and attaches it to the current Kiro chat as a file
 * reference. Cancellation returns alert feedback without opening the clipboard
 * transaction or creating a temporary directory.
 */
export function createScreenshotFlow(
  automation: ScreenshotAutomation,
  focus: ScreenshotFocus,
  options: ScreenshotFlowOptions = {},
): ActionFlow {
  const cleanupDelayMs = options.cleanupDelayMs ?? SCREENSHOT_CLEANUP_DELAY_MS;
  const fileSystem = options.fileSystem ?? nodeFileSystem;

  return {
    submitsPrompt: false,
    run: async (): Promise<FlowResult> => {
      const captured = await automation.captureRegion();
      if (captured === "cancelled") return { feedback: "alert" };

      const temp = await automation.tempDir();
      try {
        const sourceName = basename(captured) || "screenshot.png";
        const sourcePath = join(temp.path, sourceName);
        const jpegPath = join(temp.path, "screenshot.jpg");
        await fileSystem.move(captured, sourcePath);
        await automation.toJpeg(sourcePath, jpegPath, 1920, 80);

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

function isCrossDeviceError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "EXDEV";
}
