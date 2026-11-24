import http from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createPhoneRecFlow,
  selectEvenlySpreadFrames,
  type PhoneRecAutomation,
} from "../src/flows/phone-rec";
import {
  createPhoneSetupFlow,
  QR_CLEANUP_DELAY_MS,
  QR_OPTIONS,
  QR_PNG_NAME,
  type QrArtifactStore,
} from "../src/qr/qr-setup";
import {
  createPhoneReceiver,
  type PhoneReceiver,
  type ReceiverResult,
} from "../src/receiver/phone-receiver";
import type { TempDir } from "../src/automation/port";
import { FakeAutomation } from "./fakes/fake-automation";

class ControlledReceiver implements PhoneReceiver {
  private resolveResult!: (result: ReceiverResult) => void;
  private readonly resultPromise: Promise<ReceiverResult>;
  private listening = false;

  constructor(private readonly defaultResult: ReceiverResult) {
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
    this.finish({ success: false, status: "stopped" });
  }

  isListening(): boolean { return this.listening; }
  port(): number | undefined { return this.listening ? 9959 : undefined; }
  address(): string | undefined { return this.listening ? "127.0.0.1" : undefined; }
  token(): string | undefined { return "persistent-token"; }
  uploadPath(): string | undefined { return this.listening ? "/upload/persistent-token" : undefined; }

  finish(result = this.defaultResult): void {
    this.listening = false;
    this.resolveResult(result);
  }
}

function acceptedResult(contentType: string, cleanup: () => Promise<void>): ReceiverResult {
  return {
    success: true,
    status: "uploaded",
    filePath: "/private/phantomdeck/upload.bin",
    contentType,
    cleanup,
  };
}

function flowAutomation(frames: string[] = []): FakeAutomation & PhoneRecAutomation {
  return new FakeAutomation({ clipboardText: "clipboard before", frames }) as FakeAutomation & PhoneRecAutomation;
}

function selectedPaths(frames: readonly string[]): string[][] {
  return selectEvenlySpreadFrames(frames).map((frame) => [frame]);
}

async function runControlledFlow(
  automation: FakeAutomation & PhoneRecAutomation,
  focus: { ensure: () => Promise<void> },
  receiverResult: ReceiverResult,
  options: Parameters<typeof createPhoneRecFlow>[3] = { pasteDelayMs: 0 },
): Promise<Awaited<ReturnType<ReturnType<typeof createPhoneRecFlow>["run"]>>> {
  const receiver = new ControlledReceiver(receiverResult);
  const run = createPhoneRecFlow(automation, focus, receiver, options).run();
  await Promise.resolve();
  receiver.finish();
  return run;
}

describe("Phone Rec preservation properties", () => {
  /** **Validates: Requirements 3.5** */
  it("selects at most eight ordered frames and preserves endpoints for arbitrary inputs", () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.nat(), { minLength: 1, maxLength: 128 }), (frames) => {
        const selected = selectEvenlySpreadFrames(frames);
        expect(selected.length).toBe(Math.min(frames.length, 8));
        expect(selected[0]).toBe(frames[0]);
        expect(selected.at(-1)).toBe(frames.at(-1));
        for (let index = 1; index < selected.length; index += 1) {
          expect(frames.indexOf(selected[index]!)).toBeGreaterThanOrEqual(
            frames.indexOf(selected[index - 1]!),
          );
        }
      }),
    );
  });

  /** **Validates: Requirements 3.3, 3.4, 3.5** */
  it("keeps the accepted-video file-reference and paste sequence ordered for arbitrary frame counts", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 40 }), async (frameCount) => {
        const frames = Array.from({ length: frameCount }, (_, index) => `/frames/${index}.jpg`);
        const automation = flowAutomation(frames);
        const focus = { ensure: vi.fn(async () => {}) };
        const cleanup = vi.fn(async () => {});

        await expect(runControlledFlow(automation, focus, acceptedResult("video/mp4", cleanup))).resolves.toEqual({
          feedback: "ok",
        });
        expect(automation.calls.filter((call) => call.method === "pasteboard.writeFileRefs").map((call) => call.args[0])).toEqual(
          selectedPaths(frames),
        );
        expect(automation.calls.filter((call) => call.method === "pressShortcut")).toHaveLength(Math.min(frameCount, 8));
        expect(automation.calls.filter((call) => call.method === "pasteboard.snapshot")).toHaveLength(1);
        expect(automation.calls.filter((call) => call.method === "pasteboard.restore")).toHaveLength(1);
        expect(cleanup).toHaveBeenCalledOnce();
        expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
      }),
    );
  });

  /** **Validates: Requirements 3.3, 3.4** */
  it.each([
    ["focus", async (automation: FakeAutomation & PhoneRecAutomation, focus: { ensure: () => Promise<void> }) => {
      focus.ensure = async () => { throw new Error("focus failed"); };
    }],
    ["file-reference", async (automation: FakeAutomation & PhoneRecAutomation) => {
      automation.pasteboard.writeFileRefs = async () => { throw new Error("file-reference failed"); };
    }],
    ["shortcut", async (automation: FakeAutomation & PhoneRecAutomation) => {
      automation.pressShortcut = async () => { throw new Error("shortcut failed"); };
    }],
    ["delay", async (automation: FakeAutomation & PhoneRecAutomation) => {
      automation.delay = async () => { throw new Error("delay failed"); };
    }],
  ] as const)("restores the clipboard exactly once when %s fails", async (_stage, injectFailure) => {
    const automation = flowAutomation(["/frames/0.jpg", "/frames/1.jpg"]);
    const focus = { ensure: vi.fn(async () => {}) };
    await injectFailure(automation, focus);
    const cleanup = vi.fn(async () => {});

    await expect(runControlledFlow(automation, focus, acceptedResult("video/mp4", cleanup))).rejects.toThrow();
    expect(automation.calls.filter((call) => call.method === "pasteboard.snapshot")).toHaveLength(1);
    expect(automation.calls.filter((call) => call.method === "pasteboard.restore")).toHaveLength(1);
    expect(automation.clipboardText).toBe("clipboard before");
    expect(cleanup).toHaveBeenCalledOnce();
    expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
  });

  /** **Validates: Requirements 3.4, 3.7** */
  it("cleans the upload and frame directory when extraction fails before paste", async () => {
    const automation = flowAutomation();
    automation.extractFrames = async () => { throw new Error("extraction failed"); };
    const focus = { ensure: vi.fn(async () => {}) };
    const cleanup = vi.fn(async () => {});

    await expect(runControlledFlow(automation, focus, acceptedResult("video/mp4", cleanup))).rejects.toThrow("extraction failed");
    expect(cleanup).toHaveBeenCalledOnce();
    expect(automation.tempDirs[0]).toMatchObject({ disposed: true });
    expect(automation.calls.filter((call) => call.method.startsWith("pasteboard.")).map((call) => call.method)).toEqual([]);
  });

  /** **Validates: Requirements 3.6** */
  it("pastes a photo as one file reference without creating frames or extracting video", async () => {
    const automation = flowAutomation();
    const focus = { ensure: vi.fn(async () => {}) };
    const cleanup = vi.fn(async () => {});

    await expect(runControlledFlow(automation, focus, acceptedResult("image/jpeg", cleanup))).resolves.toEqual({ feedback: "ok" });
    expect(automation.calls.filter((call) => call.method === "pasteboard.writeFileRefs").map((call) => call.args[0])).toEqual([
      ["/private/phantomdeck/upload.bin"],
    ]);
    expect(automation.calls.some((call) => call.method === "extractFrames")).toBe(false);
    expect(automation.calls.some((call) => call.method === "tempDir")).toBe(false);
    expect(automation.calls.filter((call) => call.method === "pasteboard.snapshot")).toHaveLength(1);
    expect(automation.calls.filter((call) => call.method === "pasteboard.restore")).toHaveLength(1);
    expect(cleanup).toHaveBeenCalledOnce();
  });
});

describe("Phone Rec tokenized receiver preservation", () => {
  let root: string | undefined;
  let receiver: PhoneReceiver | undefined;

  afterEach(async () => {
    await receiver?.stop();
    receiver = undefined;
    if (root !== undefined) await rm(root, { recursive: true, force: true });
    root = undefined;
  });

  /** **Validates: Requirements 3.1, 3.7** */
  it("rejects the wrong tokenized path while accepting the exact persistent path", async () => {
    root = await mkdtemp(join(tmpdir(), "pd-phone-preservation-"));
    receiver = createPhoneReceiver({
      configPath: join(root, "config.json"),
      tmpdir: () => root!,
      port: 0,
      receiverToken: "persistent-token",
    });
    const pending = receiver.start();
    const port = await waitForPort(receiver);
    const wrongStatus = await send(port, "/upload/wrong-token");
    expect(wrongStatus).toBe(404);
    expect(receiver.isListening()).toBe(true);
    expect(await send(port, receiver.uploadPath()!)).toBe(200);
    const result = await pending;
    expect(result).toMatchObject({ success: true, status: "uploaded", contentType: "image/jpeg" });
    await result.cleanup?.();
    expect(receiver.isListening()).toBe(false);
  });
});

describe("Phone Rec QR preservation", () => {
  /** **Validates: Requirements 3.2** */
  it("generates the persistent tokenized URL without starting a receiver", async () => {
    const dir: TempDir & { disposed: boolean } = {
      path: "/private/phantomdeck-qr-preservation",
      disposed: false,
      async dispose() { dir.disposed = true; },
    };
    const store: QrArtifactStore = {
      async create() { return dir; },
      async writePng(temp, bytes) {
        expect(temp).toBe(dir);
        expect(bytes).toEqual(new Uint8Array([137, 80, 78, 71]));
        return `${temp.path}/${QR_PNG_NAME}`;
      },
    };
    const generated: string[] = [];
    const presented: string[] = [];
    const timers: Array<{ callback: () => void; delay: number }> = [];

    const flow = createPhoneSetupFlow({
      receiverPort: 9959,
      receiverToken: "persistent-token",
      getIdentity: async () => ({ localHostName: "Phantom-Mac", lanIpv4Addresses: ["10.0.0.2"] }),
      qrGenerator: {
        toPng: async (text, options) => {
          generated.push(text);
          expect(options).toBe(QR_OPTIONS);
          return new Uint8Array([137, 80, 78, 71]);
        },
      },
      artifactStore: store,
      presentation: { presentPng: async (path) => { presented.push(path); } },
      setTimeout: (callback, delay) => { timers.push({ callback, delay }); },
    });

    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });
    expect(generated).toEqual(["http://phantom-mac.local:9959/upload/persistent-token"]);
    expect(presented).toEqual(["/private/phantomdeck-qr-preservation/phone-rec-upload.png"]);
    expect(timers).toEqual([{ callback: expect.any(Function), delay: QR_CLEANUP_DELAY_MS }]);
    expect(dir.disposed).toBe(false);
    timers[0]!.callback();
    expect(dir.disposed).toBe(true);
  });
});

function send(port: number, path: string, body: string | Buffer = Buffer.from([0xff, 0xd8, 0xff, 0xe0])): Promise<number> {
  return new Promise((resolve) => {
    const request = http.request(
      {
        host: "127.0.0.1",
        port,
        method: "POST",
        path,
        headers: { "content-type": "image/jpeg", "content-length": Buffer.byteLength(body) },
        agent: false,
      },
      (response) => {
        response.resume();
        response.on("end", () => resolve(response.statusCode ?? 0));
      },
    );
    request.on("error", () => resolve(0));
    request.end(body);
  });
}

async function waitForPort(receiver: PhoneReceiver): Promise<number> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const port = receiver.port();
    if (port !== undefined) return port;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error("receiver did not start");
}
