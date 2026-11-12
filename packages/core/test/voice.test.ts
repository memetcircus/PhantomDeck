import { describe, expect, it } from "vitest";
import { KiroNotRunning } from "../src/automation/osa-error";
import { createChatFocusStrategy } from "../src/automation/chat-focus";
import {
  createVoiceFlow,
  VOICE_NO_MICROPHONE_NOTIFICATION_MESSAGE,
  VOICE_NO_MICROPHONE_NOTIFICATION_TITLE,
  VOICE_SETUP_NOTIFICATION_MESSAGE,
  VOICE_SETUP_NOTIFICATION_TITLE,
} from "../src/flows/voice";
import { FakeAutomation } from "./fakes/fake-automation";

describe("Voice flow", () => {
  /** **Validates: Requirements 23.1, 23.4** */
  it("checks for audio input and sends the configured Dictation shortcut exactly once", async () => {
    const automation = new FakeAutomation();
    const flow = createVoiceFlow(automation, "ctrl+opt+d");

    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });

    expect(automation.calls).toEqual([
      { method: "activateKiro", args: [] },
      { method: "pressShortcut", args: [{ key: "l", modifiers: ["cmd"] }] },
      { method: "hasAudioInput", args: [] },
      {
        method: "pressShortcut",
        args: [{ key: "d", modifiers: ["ctrl", "opt"] }],
      },
    ]);
  });

  it("does not send dictation when Kiro is not running", async () => {
    const automation = new FakeAutomation({ kiroRunning: false });
    const focus = createChatFocusStrategy(automation, { chatFocus: "cmdL" });
    const flow = createVoiceFlow({ automation, focus, dictationShortcut: "ctrl+opt+d" });

    await expect(flow.run()).rejects.toBeInstanceOf(KiroNotRunning);
    expect(automation.calls).toEqual([
      { method: "activateKiro", args: [] },
    ]);
  });

  it("blocks a configured Voice shortcut when the fake reports no audio input", async () => {
    const automation = new FakeAutomation({ audioInput: false });
    const flow = createVoiceFlow(automation, "ctrl+opt+d");

    await expect(flow.run()).resolves.toEqual({ feedback: "alert" });
    expect(automation.calls).toEqual([
      { method: "activateKiro", args: [] },
      { method: "pressShortcut", args: [{ key: "l", modifiers: ["cmd"] }] },
      { method: "hasAudioInput", args: [] },
      {
        method: "notify",
        args: [VOICE_NO_MICROPHONE_NOTIFICATION_TITLE, VOICE_NO_MICROPHONE_NOTIFICATION_MESSAGE],
      },
    ]);
  });

  /** **Validates: Requirements 23.2, 23.4** */
  it("preserves the setup notification and skips the microphone check when no shortcut is configured", async () => {
    const automation = new FakeAutomation({ audioInput: false });
    const flow = createVoiceFlow({ automation });

    await expect(flow.run()).resolves.toEqual({ feedback: "alert" });

    expect(automation.calls).toEqual([
      {
        method: "notify",
        args: [VOICE_SETUP_NOTIFICATION_TITLE, VOICE_SETUP_NOTIFICATION_MESSAGE],
      },
    ]);
  });
});
