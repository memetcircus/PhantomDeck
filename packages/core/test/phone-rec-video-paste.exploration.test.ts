import { describe, expect, it, vi } from "vitest";
import { ActionRunner } from "../src/flows/action-runner";
import {
  createPhoneRecFlow,
  phoneRecNotification,
  type PhoneRecAutomation,
} from "../src/flows/phone-rec";
import type { PhoneReceiver, ReceiverResult } from "../src/receiver/phone-receiver";
import { FakeAutomation } from "./fakes/fake-automation";

const APPROVED_NOTIFICATION =
  "Open Shortcuts and run ‘PhantomDeck Record’. Record a short clip, then stop recording. To set up the Shortcut, hold Phone Rec for 1 second to show the QR code.";

class ExplorationReceiver implements PhoneReceiver {
  private resolveResult!: (result: ReceiverResult) => void;
  private readonly resultPromise: Promise<ReceiverResult>;
  private listening = false;

  constructor(private readonly accepted: ReceiverResult) {
    this.resultPromise = new Promise((resolve) => {
      this.resolveResult = resolve;
    });
  }

  start(): Promise<ReceiverResult> {
    this.listening = true;
    return this.resultPromise;
  }

  async stop(): Promise<void> {
    if (!this.listening) return;
    this.listening = false;
    this.resolveResult({ success: false, status: "stopped" });
  }

  isListening(): boolean { return this.listening; }
  port(): number | undefined { return this.listening ? 9959 : undefined; }
  address(): string | undefined { return this.listening ? "127.0.0.1" : undefined; }
  token(): string | undefined { return "exploration-token"; }
  uploadPath(): string | undefined { return "/upload/exploration-token"; }

  accept(): void {
    this.listening = false;
    this.resolveResult(this.accepted);
  }
}

function acceptedVideo(
  cleanup: () => Promise<void> = async () => {},
): ReceiverResult {
  return {
    success: true,
    status: "uploaded",
    filePath: "/private/phantomdeck/upload/video.mp4",
    contentType: "video/mp4",
    cleanup,
  };
}

function createAutomation(frames: string[]): FakeAutomation & PhoneRecAutomation {
  return new FakeAutomation({ clipboardText: "clipboard before", frames }) as FakeAutomation & PhoneRecAutomation;
}

describe("Phone Rec bug-condition exploration", () => {
  it("accepted video reaches ordered file-reference and paste calls before success", async () => {
    const automation = createAutomation([
      "/private/phantomdeck/frames/frame-0.jpg",
      "/private/phantomdeck/frames/frame-1.jpg",
    ]);
    const receiver = new ExplorationReceiver(acceptedVideo());
    let focusReady = false;
    const focus = {
      ensure: vi.fn(async () => {
        focusReady = true;
      }),
    };
    const writeAndPasteOrder: string[] = [];
    const originalWriteFileRefs = automation.pasteboard.writeFileRefs;
    automation.pasteboard.writeFileRefs = async (paths) => {
      expect(focusReady).toBe(true);
      writeAndPasteOrder.push(`write:${paths[0]}`);
      await originalWriteFileRefs(paths);
    };
    const originalPressShortcut = automation.pressShortcut.bind(automation);
    automation.pressShortcut = async (shortcut) => {
      if (shortcut.key === "v") writeAndPasteOrder.push("paste");
      await originalPressShortcut(shortcut);
    };

    const run = createPhoneRecFlow(automation, focus, receiver, { pasteDelayMs: 0 }).run();
    await Promise.resolve();
    receiver.accept();

    await expect(run).resolves.toEqual({ feedback: "ok" });
    expect(automation.methodNames).toContain("extractFrames");
    expect(writeAndPasteOrder).toEqual([
      "write:/private/phantomdeck/frames/frame-0.jpg",
      "paste",
      "write:/private/phantomdeck/frames/frame-1.jpg",
      "paste",
    ]);
    expect(automation.clipboardText).toBe("clipboard before");
  });

  it.each([
    {
      name: "empty extraction",
      frames: [] as string[],
      fail: (_automation: FakeAutomation & PhoneRecAutomation, _focus: { ensure: () => Promise<void> }) => {},
      stage: "extraction",
    },
    {
      name: "extraction rejection",
      frames: ["/private/phantomdeck/frames/frame-0.jpg"],
      fail: (automation: FakeAutomation & PhoneRecAutomation) => {
        automation.extractFrames = async () => {
          throw new Error("ffmpeg leaked /private/phantomdeck/upload/video.mp4");
        };
      },
      stage: "extraction",
    },
    {
      name: "focus rejection",
      frames: ["/private/phantomdeck/frames/frame-0.jpg"],
      fail: (_automation: FakeAutomation & PhoneRecAutomation, focus: { ensure: ReturnType<typeof vi.fn> }) => {
        focus.ensure.mockRejectedValue(new Error("focus failed for /private/phantomdeck/upload/video.mp4"));
      },
      stage: "focus",
    },
    {
      name: "file-reference rejection",
      frames: ["/private/phantomdeck/frames/frame-0.jpg"],
      fail: (automation: FakeAutomation & PhoneRecAutomation) => {
        automation.pasteboard.writeFileRefs = async () => {
          throw new Error("pasteboard rejected /private/phantomdeck/frames/frame-0.jpg");
        };
      },
      stage: "file-reference",
    },
    {
      name: "Cmd+V rejection",
      frames: ["/private/phantomdeck/frames/frame-0.jpg"],
      fail: (automation: FakeAutomation & PhoneRecAutomation) => {
        automation.pressShortcut = async (shortcut) => {
          if (shortcut.key === "v") throw new Error("Cmd+V failed for /private/phantomdeck/frames/frame-0.jpg");
        };
      },
      stage: "paste",
    },
    {
      name: "inter-frame delay rejection",
      frames: ["/private/phantomdeck/frames/frame-0.jpg"],
      fail: (automation: FakeAutomation & PhoneRecAutomation) => {
        automation.delay = async () => {
          throw new Error("delay failed for /private/phantomdeck/frames/frame-0.jpg");
        };
      },
      stage: "delay",
    },
  ])("accepted video with $name reports a safe $stage failure", async ({ frames, fail, stage }) => {
    const automation = createAutomation(frames);
    const receiverCleanup = vi.fn(async () => {});
    const receiver = new ExplorationReceiver(acceptedVideo(receiverCleanup));
    const focus = { ensure: vi.fn(async () => {}) };
    fail(automation, focus);
    const notifications: Array<{ title: string; message: string }> = [];
    const runner = new ActionRunner({
      flows: new Map([["rec.phone", createPhoneRecFlow(automation, focus, receiver, { pasteDelayMs: 0 })]]),
      notify: async (title, message) => {
        notifications.push({ title, message });
      },
    });

    const run = runner.run("rec.phone");
    await Promise.resolve();
    receiver.accept();

    await expect(run).resolves.toEqual({ feedback: "alert" });
    expect(receiverCleanup).toHaveBeenCalledOnce();
    expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
    expect(automation.clipboardText).toBe("clipboard before");

    const failureNotification = notifications.at(-1);
    expect(failureNotification?.title).toBe("Phone Rec failed");
    expect(failureNotification?.message).toContain(stage);
    expect(failureNotification?.message).toContain("Error");
    expect(failureNotification?.message).toContain(String(Math.max(frames.length, 1)));
    expect(failureNotification?.message).not.toContain("/private/phantomdeck");
  });

  it("uses the approved English startup instruction without network diagnostics", () => {
    const notification = phoneRecNotification(
      "phantom-mac",
      ["192.168.1.44"],
      9959,
      "/upload/exploration-token",
      "http://192.168.1.44:9959/upload/exploration-token",
    );

    expect(notification.message).toBe(APPROVED_NOTIFICATION);
    expect(notification.message).not.toContain("Host:");
    expect(notification.message).not.toContain("LAN IPv4:");
    expect(notification.message).not.toContain("Upload URL:");
    expect(notification.message).not.toContain("phantom-mac");
    expect(notification.message).not.toContain("192.168.1.44");
    expect(notification.message).not.toContain("9959");
    expect(notification.message).not.toContain("exploration-token");
  });
});
