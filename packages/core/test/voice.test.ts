import { describe, expect, it } from "vitest";
import {
  createVoiceFlow,
  VOICE_SETUP_NOTIFICATION_MESSAGE,
  VOICE_SETUP_NOTIFICATION_TITLE,
} from "../src/flows/voice";
import { FakeAutomation } from "./fakes/fake-automation";

describe("Voice flow", () => {
  /** **Validates: Requirements 23.1, 23.4** */
  it("sends the configured Dictation shortcut exactly once", async () => {
    const automation = new FakeAutomation();
    const flow = createVoiceFlow(automation, "ctrl+opt+d");

    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });

    expect(automation.calls).toEqual([
      {
        method: "pressShortcut",
        args: [{ key: "d", modifiers: ["ctrl", "opt"] }],
      },
    ]);
  });

  /** **Validates: Requirements 23.2, 23.4** */
  it("notifies and alerts without sending when no shortcut is configured", async () => {
    const automation = new FakeAutomation();
    const flow = createVoiceFlow({ automation });

    await expect(flow.run()).resolves.toEqual({ feedback: "alert" });

    expect(automation.calls).toEqual([
      {
        method: "notify",
        args: [VOICE_SETUP_NOTIFICATION_TITLE, VOICE_SETUP_NOTIFICATION_MESSAGE],
      },
    ]);
    expect(automation.calls.some((call) => call.method === "pressShortcut")).toBe(false);
  });
});
