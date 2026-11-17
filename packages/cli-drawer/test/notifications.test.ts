import { describe, expect, it, vi } from "vitest";
import {
  CLI_MESSAGES,
  CLI_NOTIFY_TITLE,
  type CliNotice,
  noticeText,
  notifyCli,
  permissionMessage,
} from "../src/drawer/notifications";

describe("CLI notifications (design: Notifications)", () => {
  it("every fixed text matches the design table", () => {
    expect(CLI_NOTIFY_TITLE).toBe("Kiro CLI");
    expect(CLI_MESSAGES).toEqual({
      noSession: "No Kiro CLI session found.",
      tabNotFound: "Could not find the terminal tab. Supported: iTerm2 and Terminal.app.",
      ambiguousTty: "Two Kiro CLI sessions share this tab. Nothing was sent.",
      guardFailed: "Kiro CLI tab is not in front. Nothing was sent.",
      sessionEnded: "That Kiro CLI session has ended. Nothing was sent.",
      folderInvalid: "The session folder is missing or invalid.",
      kiroCliMissing: "kiro-cli was not found.",
      modelsFailed: "Could not load the Kiro CLI model list.",
      noTerminal: "No supported terminal found. Supported: iTerm2 and Terminal.app.",
      dictationPending: "Send or clear the dictated text first.",
    });
  });

  it("permission texts name only the fixed kind and app", () => {
    expect(permissionMessage("accessibility", "System Events")).toBe(
      "PhantomDeck needs Accessibility permission for System Events.",
    );
    expect(permissionMessage("automation", "iTerm2")).toBe("PhantomDeck needs Automation permission for iTerm2.");
    expect(permissionMessage("automation", "Terminal.app")).toBe(
      "PhantomDeck needs Automation permission for Terminal.app.",
    );
  });

  it("a cast outside value never reaches a permission text", () => {
    const text = permissionMessage("automation", "/Users/me/secret-project" as never);
    expect(text).toBe("PhantomDeck needs Automation permission for System Events.");
  });

  it("notifyCli sends the title and the fixed text, and swallows a failing notify", async () => {
    const notify = vi.fn(async () => undefined);
    const notice: CliNotice = { kind: "noSession" };
    await notifyCli(notify, notice);
    expect(notify).toHaveBeenCalledWith("Kiro CLI", "No Kiro CLI session found.");
    expect(noticeText({ kind: "permission", permission: "accessibility", app: "System Events" })).toBe(
      "PhantomDeck needs Accessibility permission for System Events.",
    );
    await expect(notifyCli(async () => Promise.reject(new Error("x")), notice)).resolves.toBeUndefined();
  });
});
