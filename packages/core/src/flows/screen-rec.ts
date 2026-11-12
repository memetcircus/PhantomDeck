/*
 * Attribution: adapted from kirocan-streamdeck (Apache-2.0, Copyright 2026 Mehmet Akif Acar).
 * Source: packages/core/src/kiro-automation.ts, screenRecordToChat. Modified for PhantomDeck. See NOTICE.
 */
import { join } from "node:path";
import { withClipboard } from "../automation/clipboard-session";
import type { ChatFocusStrategy } from "../automation/chat-focus";
import type { AutomationPort, Pasteboard } from "../automation/port";
import type { Shortcut } from "../automation/shortcut";
import type { ActionFlow, FlowResult } from "./action-runner";

const PASTE: Shortcut = { key: "v", modifiers: ["cmd"] };
export const SCREEN_RECORD_CLEANUP_DELAY_MS = 30_000;
export const SCREEN_RECORD_PASTE_DELAY_MS = 250;
export const SCREEN_RECORD_MODES = {
  quick: { frameCount: 5, intervalMs: 500 },
  long: { frameCount: 10, intervalMs: 800 },
} as const;

export type ScreenRecordAutomation = Pick<
  AutomationPort,
  | "chooseScreenRecordMode"
  | "captureFrame"
  | "toJpeg"
  | "pressShortcut"
  | "delay"
  | "tempDir"
> & {
  readonly pasteboard: Pasteboard;
};

export type ScreenRecordFocus = Pick<ChatFocusStrategy, "ensure">;

export interface ScreenRecordFlowOptions {
  readonly cleanupDelayMs?: number;
  readonly pasteDelayMs?: number;
  readonly scheduleCleanup?: (callback: () => void, delayMs: number) => unknown;
}

/**
 * Captures a short sequence of screen frames and attaches them to Kiro chat.
 * Capture and conversion are deliberately separate so capture timing is not
 * affected by image conversion.
 */
export function createScreenRecordFlow(
  automation: ScreenRecordAutomation,
  focus: ScreenRecordFocus,
  options: ScreenRecordFlowOptions = {},
): ActionFlow {
  const cleanupDelayMs = options.cleanupDelayMs ?? SCREEN_RECORD_CLEANUP_DELAY_MS;
  const pasteDelayMs = options.pasteDelayMs ?? SCREEN_RECORD_PASTE_DELAY_MS;
  const scheduleCleanup = options.scheduleCleanup ?? ((callback, delayMs) => setTimeout(callback, delayMs));

  return {
    submitsPrompt: false,
    run: async (): Promise<FlowResult> => {
      const choice = await automation.chooseScreenRecordMode();
      if (choice === "cancelled") return { feedback: "ignored" };

      const mode = SCREEN_RECORD_MODES[choice];
      if (mode === undefined) throw new Error("Unknown screen recording mode");

      const temp = await automation.tempDir();
      let cleanupScheduled = false;
      try {
        const pngs: string[] = [];
        for (let index = 1; index <= mode.frameCount; index += 1) {
          if (index > 1) await automation.delay(mode.intervalMs);
          const pngPath = join(temp.path, `frame-${String(index).padStart(2, "0")}.png`);
          await automation.captureFrame(pngPath);
          pngs.push(pngPath);
        }

        const jpegs: string[] = [];
        for (const pngPath of pngs) {
          const jpegPath = pngPath.replace(/\.png$/, ".jpg");
          await automation.toJpeg(pngPath, jpegPath, 1280, 70);
          jpegs.push(jpegPath);
        }

        await withClipboard(automation, async () => {
          await focus.ensure();
          for (const jpegPath of jpegs) {
            await automation.pasteboard.writeFileRefs([jpegPath]);
            await automation.pressShortcut(PASTE);
            await automation.delay(pasteDelayMs);
          }
        });

        scheduleCleanup(() => {
          void temp.dispose().catch(() => {});
        }, cleanupDelayMs);
        cleanupScheduled = true;
        return { feedback: "ok" };
      } finally {
        if (!cleanupScheduled) await temp.dispose();
      }
    },
  };
}
