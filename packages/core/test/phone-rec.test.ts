import { describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { ActionRunner } from "../src/flows/action-runner";
import {
  createPhoneRecFlow,
  phoneRecNotification,
  selectEvenlySpreadFrames,
  type PhoneRecAutomation,
} from "../src/flows/phone-rec";
import { createMediaChatFocusStrategy } from "../src/automation/chat-focus";
import { MissingToolError } from "../src/automation/osa-error";
import type { ExecutableResolver } from "../src/automation/executable-resolver";
import type { PhoneReceiver, ReceiverResult } from "../src/receiver/phone-receiver";
import { FakeAutomation } from "./fakes/fake-automation";

class FakeReceiver implements PhoneReceiver {
  private resolve!: (result: ReceiverResult) => void;
  private resultPromise!: Promise<ReceiverResult>;
  listening = false;
  starts = 0;
  readonly cleanup = vi.fn(async () => {});

  constructor(private readonly result: ReceiverResult) {}

  start(): Promise<ReceiverResult> {
    this.starts += 1;
    this.resultPromise = new Promise((resolve) => {
      this.resolve = resolve;
    });
    this.listening = true;
    return this.resultPromise;
  }
  async stop(): Promise<void> {
    if (!this.listening) return;
    this.listening = false;
    this.resolve({ success: false, status: "stopped" });
  }
  isListening(): boolean { return this.listening; }
  port(): number | undefined { return this.listening ? 9959 : undefined; }
  address(): string | undefined { return this.listening ? "0.0.0.0" : undefined; }
  token(): string | undefined { return "test-token"; }
  uploadPath(): string | undefined { return this.listening ? "/upload/test-token" : undefined; }
  finish(result = this.result): void {
    this.listening = false;
    this.resolve(result);
  }
  upload(result = this.result): void {
    this.finish(result);
  }
}

function mediaResult(contentType: string, cleanup: () => Promise<void>): ReceiverResult {
  return {
    success: true,
    status: "uploaded",
    filePath: "/private/phantomdeck/upload.bin",
    contentType,
    cleanup,
  };
}

function flowAutomation(options: { frames?: string[] } = {}): FakeAutomation & PhoneRecAutomation {
  return new FakeAutomation({ clipboardText: "clipboard before", frames: options.frames }) as FakeAutomation & PhoneRecAutomation;
}

describe("Phone Rec frame selection", () => {
  /** **Validates: Requirements 21.7** */
  it("selects at most eight ordered, evenly spread frames including both ends", () => {
    fc.assert(
      fc.property(fc.array(fc.integer(), { minLength: 1, maxLength: 100 }), (frames) => {
        const selected = selectEvenlySpreadFrames(frames);
        expect(selected.length).toBe(Math.min(frames.length, 8));
        expect(selected[0]).toBe(frames[0]);
        expect(selected.at(-1)).toBe(frames.at(-1));
        const expected = frames.length <= 8
          ? frames
          : Array.from({ length: 8 }, (_, index) => frames[Math.round(index * (frames.length - 1) / 7)]);
        expect(selected).toEqual(expected);
      }),
    );
  });

  it("returns an empty selection for an empty input", () => {
    expect(selectEvenlySpreadFrames([])).toEqual([]);
  });
});

describe("Phone Rec flow", () => {
  it("notifies with the approved setup instruction and retains the complete upload URL, then pastes a photo", async () => {
    const automation = flowAutomation();
    const receiver = new FakeReceiver(mediaResult("image/jpeg", async () => {}));
    const focus = createMediaChatFocusStrategy(automation);
    const flow = createPhoneRecFlow(automation, focus, receiver, {
      pasteDelayMs: 0,
      hostName: () => "phantom-mac",
      networkInterfaces: () => ({
        en0: [
          { address: "192.168.1.44", netmask: "255.255.255.0", family: "IPv4", mac: "" , internal: false, cidr: "192.168.1.44/24" },
          { address: "127.0.0.1", netmask: "255.0.0.0", family: "IPv4", mac: "", internal: true, cidr: "127.0.0.1/8" },
        ],
      }),
    });

    const setupNotification = phoneRecNotification(
      "phantom-mac",
      ["192.168.1.44"],
      9959,
      "/upload/test-token",
    );
    const expectedMessage = "Open Shortcuts and run “PhantomDeck Record”. Record a short clip, then stop recording. To set up the Shortcut, hold Phone Rec for 1 second to show the QR code.";
    expect(setupNotification).toEqual({
      url: "http://192.168.1.44:9959/upload/test-token",
      message: expectedMessage,
    });

    const run = flow.run();
    await Promise.resolve();
    const notification = automation.calls.find((call) => call.method === "notify");
    expect(notification?.args).toEqual(["Phone Rec", expectedMessage]);
    expect(String(notification?.args[1])).not.toContain("phantom-mac");
    expect(String(notification?.args[1])).not.toContain("192.168.1.44");
    expect(String(notification?.args[1])).not.toContain("9959");
    expect(String(notification?.args[1])).not.toContain("/upload/test-token");
    expect(String(notification?.args[1])).not.toContain("test-token");
    expect(String(notification?.args[1])).not.toContain("Host:");
    expect(String(notification?.args[1])).not.toContain("LAN IPv4:");
    expect(String(notification?.args[1])).not.toContain("Upload URL:");

    receiver.upload();
    await expect(run).resolves.toEqual({ feedback: "ok" });
    expect(automation.calls).toContainEqual({ method: "activateKiro", args: [] });
    expect(automation.methodNames).toEqual([
      "notify",
      "pasteboard.snapshot",
      "activateKiro",
      "pasteboard.writeFileRefs",
      "pressShortcut",
      "delay",
      "pasteboard.restore",
    ]);
    expect(automation.clipboardText).toBe("clipboard before");
  });

  it("extracts, selects and pastes video frames in one clipboard transaction, then cleans both temp directories", async () => {
    const automation = flowAutomation({ frames: Array.from({ length: 20 }, (_, i) => `/frames/${i}.jpg`) });
    const receiverCleanup = vi.fn(async () => {});
    const receiver = new FakeReceiver(mediaResult("video/mp4", receiverCleanup));
    const focus = { ensure: vi.fn(async () => {}) };
    const flow = createPhoneRecFlow(automation, focus, receiver, { pasteDelayMs: 0 });

    const run = flow.run();
    await Promise.resolve();
    receiver.upload();
    await expect(run).resolves.toEqual({ feedback: "ok" });

    expect(automation.calls.filter((call) => call.method === "extractFrames")).toHaveLength(1);
    expect(automation.calls.filter((call) => call.method === "pasteboard.snapshot")).toHaveLength(1);
    expect(automation.calls.filter((call) => call.method === "pasteboard.restore")).toHaveLength(1);
    expect(automation.calls.filter((call) => call.method === "pasteboard.writeFileRefs").map((call) => call.args[0])).toEqual([
      ["/frames/0.jpg"],
      ["/frames/3.jpg"],
      ["/frames/5.jpg"],
      ["/frames/8.jpg"],
      ["/frames/11.jpg"],
      ["/frames/14.jpg"],
      ["/frames/16.jpg"],
      ["/frames/19.jpg"],
    ]);
    expect(automation.tempDirs).toHaveLength(1);
    expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
    expect(receiverCleanup).toHaveBeenCalledOnce();
    expect(automation.clipboardText).toBe("clipboard before");
  });

  it("does not report success until the final selected frame delay completes", async () => {
    const automation = flowAutomation({ frames: ["/frames/0.jpg", "/frames/1.jpg"] });
    const receiver = new FakeReceiver(mediaResult("video/mp4", async () => {}));
    const focus = { ensure: vi.fn(async () => {}) };
    const originalDelay = automation.delay.bind(automation);
    let delayCount = 0;
    let finalDelayStarted = false;
    let releaseFinalDelay!: () => void;
    const finalDelay = new Promise<void>((resolve) => {
      releaseFinalDelay = resolve;
    });
    automation.delay = async (milliseconds) => {
      await originalDelay(milliseconds);
      delayCount += 1;
      if (delayCount === 2) {
        finalDelayStarted = true;
        await finalDelay;
      }
    };

    const run = Promise.resolve(createPhoneRecFlow(automation, focus, receiver, { pasteDelayMs: 0 }).run());
    await Promise.resolve();
    receiver.upload();
    await vi.waitFor(() => expect(finalDelayStarted).toBe(true));

    let settled = false;
    void run.then(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(automation.calls.filter((call) => call.method === "pasteboard.writeFileRefs").map((call) => call.args[0])).toEqual([
      ["/frames/0.jpg"],
      ["/frames/1.jpg"],
    ]);

    releaseFinalDelay();
    await expect(run).resolves.toEqual({ feedback: "ok" });
    expect(automation.calls.filter((call) => call.method === "pressShortcut")).toHaveLength(2);
    expect(automation.clipboardText).toBe("clipboard before");
  });

  it("fails an accepted video with zero selected frames before starting clipboard paste", async () => {
    const automation = flowAutomation();
    const receiverCleanup = vi.fn(async () => {});
    const receiver = new FakeReceiver(mediaResult("video/mp4", receiverCleanup));
    const focus = { ensure: vi.fn(async () => {}) };
    const run = createPhoneRecFlow(automation, focus, receiver, { pasteDelayMs: 0 }).run();
    await Promise.resolve();
    receiver.upload();

    await expect(run).rejects.toMatchObject({
      name: "PhoneRecProcessingError",
      stage: "extraction",
      selectedFrameCount: 1,
    });
    expect(focus.ensure).not.toHaveBeenCalled();
    expect(automation.calls.filter((call) => call.method.startsWith("pasteboard.")).map((call) => call.method)).toEqual([]);
    expect(automation.calls.filter((call) => call.method === "pressShortcut")).toHaveLength(0);
    expect(automation.calls.filter((call) => call.method === "delay")).toHaveLength(0);
    expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
    expect(receiverCleanup).toHaveBeenCalledOnce();
    expect(automation.clipboardText).toBe("clipboard before");
  });

  it("rejects a second run while waiting without replacing the receiver", async () => {
    const automation = flowAutomation();
    const receiver = new FakeReceiver(mediaResult("image/jpeg", async () => {}));
    const flow = createPhoneRecFlow(automation, { ensure: async () => {} }, receiver, { pasteDelayMs: 0 });

    const first = flow.run();
    await Promise.resolve();
    await expect(flow.run()).resolves.toEqual({ feedback: "alert" });
    expect(receiver.starts).toBe(1);
    expect(automation.calls.at(-1)?.args).toEqual([
      "Phone Rec",
      "Phone Rec is already waiting for your iPhone. Run “PhantomDeck Record” or wait for the timeout.",
    ]);

    receiver.upload();
    await expect(first).resolves.toEqual({ feedback: "ok" });
  });

  it("rejects a second run while processing the previous video", async () => {
    const automation = flowAutomation({ frames: ["/frames/0.jpg"] });
    let processing = false;
    automation.extractFrames = async () => {
      processing = true;
      return ["/frames/0.jpg"];
    };
    let releasePaste!: () => void;
    const paste = new Promise<void>((resolve) => { releasePaste = resolve; });
    automation.delay = async () => paste;
    const receiver = new FakeReceiver(mediaResult("video/mp4", async () => {}));
    const flow = createPhoneRecFlow(automation, { ensure: async () => {} }, receiver, { pasteDelayMs: 0 });

    const first = flow.run();
    await Promise.resolve();
    receiver.upload();
    await vi.waitFor(() => expect(processing).toBe(true));

    await expect(flow.run()).resolves.toEqual({ feedback: "alert" });
    expect(automation.calls.at(-1)?.args).toEqual([
      "Phone Rec",
      "Phone Rec is still processing the previous video.",
    ]);

    releasePaste();
    await expect(first).resolves.toEqual({ feedback: "ok" });
  });

  it("reports timeout feedback and resets so the next press can start", async () => {
    const automation = flowAutomation();
    const receiver = new FakeReceiver({ success: false, status: "timeout" });
    const flow = createPhoneRecFlow(automation, { ensure: async () => {} }, receiver);

    const first = flow.run();
    await Promise.resolve();
    receiver.finish();
    await expect(first).resolves.toEqual({ feedback: "alert" });
    expect(automation.calls.at(-1)?.args).toEqual([
      "Phone Rec",
      "No media was received from the iPhone within 60 seconds. Open Shortcuts and run “PhantomDeck Record”, then try again.",
    ]);

    const second = flow.run();
    await Promise.resolve();
    expect(receiver.starts).toBe(2);
    receiver.finish();
    await expect(second).resolves.toEqual({ feedback: "alert" });
  });
  it("does not touch the clipboard when the receiver times out", async () => {
    const automation = flowAutomation();
    const receiver = new FakeReceiver({ success: false, status: "timeout" });
    const focus = { ensure: vi.fn(async () => {}) };
    const run = createPhoneRecFlow(automation, focus, receiver).run();
    await Promise.resolve();
    receiver.finish();

    await expect(run).resolves.toEqual({ feedback: "alert" });
    expect(focus.ensure).not.toHaveBeenCalled();
    expect(automation.methodNames).toEqual(["notify", "notify"]);
    expect(automation.calls.at(-1)?.args).toEqual([
      "Phone Rec",
      "No media was received from the iPhone within 60 seconds. Open Shortcuts and run “PhantomDeck Record”, then try again.",
    ]);
    expect(automation.clipboardText).toBe("clipboard before");
  });

  it("cleans uploaded and extracted files when media processing fails", async () => {
    const automation = flowAutomation();
    automation.extractFrames = async () => {
      throw new Error("conversion failed");
    };
    const receiverCleanup = vi.fn(async () => {});
    const receiver = new FakeReceiver(mediaResult("video/mp4", receiverCleanup));
    const focus = { ensure: vi.fn(async () => {}) };
    const run = createPhoneRecFlow(automation, focus, receiver, { pasteDelayMs: 0 }).run();
    await Promise.resolve();
    receiver.upload();

    await expect(run).rejects.toMatchObject({
      name: "PhoneRecProcessingError",
      stage: "extraction",
      causeName: "Error",
    });
    expect(receiverCleanup).toHaveBeenCalledOnce();
    expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
    expect(automation.clipboardText).toBe("clipboard before");
  });

  it("does not require ffprobe before creating a temporary frame directory", async () => {
    const automation = flowAutomation({ frames: ["/frames/0.jpg"] });
    const receiver = new FakeReceiver(mediaResult("video/mp4", async () => {}));
    const resolver: ExecutableResolver = {
      resolve: (name) => name === "ffprobe"
        ? { status: "missing", name }
        : { status: "found", path: "/custom/ffmpeg", source: "process-path" },
    };
    const run = createPhoneRecFlow(
      automation,
      { ensure: async () => {} },
      receiver,
      { pasteDelayMs: 0, executableResolver: resolver },
    ).run();
    await Promise.resolve();
    receiver.upload();

    await expect(run).resolves.toEqual({ feedback: "ok" });
    expect(automation.tempDirs).toHaveLength(1);
    expect(automation.methodNames).toContain("extractFrames");
  });

  it("passes resolver-selected absolute tools into the media automation", async () => {
    const automation = flowAutomation({ frames: ["/frames/0.jpg"] });
    let received: unknown;
    automation.extractFrames = async (_video, _directory, executables) => {
      received = executables;
      return ["/frames/0.jpg"];
    };
    const receiver = new FakeReceiver(mediaResult("video/mp4", async () => {}));
    const resolver: ExecutableResolver = {
      resolve: (name) => ({
        status: "found",
        path: `/opt/homebrew/bin/${name}`,
        source: "homebrew-default",
      }),
    };
    const run = createPhoneRecFlow(
      automation,
      { ensure: async () => {} },
      receiver,
      { pasteDelayMs: 0, executableResolver: resolver },
    ).run();
    await Promise.resolve();
    receiver.upload();

    await expect(run).resolves.toEqual({ feedback: "ok" });
    expect(received).toEqual({
      ffprobe: { status: "found", path: "/opt/homebrew/bin/ffprobe", source: "homebrew-default" },
      ffmpeg: { status: "found", path: "/opt/homebrew/bin/ffmpeg", source: "homebrew-default" },
    });
  });

  it("uses the existing named missing-tool notification path", async () => {
    const automation = flowAutomation();
    automation.extractFrames = async () => {
      throw new MissingToolError("ffmpeg");
    };
    const receiver = new FakeReceiver(mediaResult("video/mp4", async () => {}));
    const notifications: Array<{ title: string; message: string }> = [];
    const runner = new ActionRunner({
      flows: new Map([["rec.phone", createPhoneRecFlow(automation, { ensure: async () => {} }, receiver, { pasteDelayMs: 0 })]]),
      automation: {
        notify: async (title, message) => {
          notifications.push({ title, message });
        },
      },
    });
    const run = runner.run("rec.phone");
    await Promise.resolve();
    receiver.upload();

    await expect(run).resolves.toEqual({ feedback: "alert" });
    expect(notifications.at(-1)).toEqual({
      title: "Tool required",
      message: "Missing required tool: ffmpeg. ffprobe and ffmpeg are both supplied by the ffmpeg package. Install with brew install ffmpeg, then restart or reload Stream Deck so the plugin can see the installation.",
    });
  });
});
