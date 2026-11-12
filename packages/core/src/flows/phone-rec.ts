import { hostname, networkInterfaces, type NetworkInterfaceInfo } from "node:os";
import { withClipboard } from "../automation/clipboard-session";
import type { ChatFocusStrategy } from "../automation/chat-focus";
import type { AutomationPort, Pasteboard, TempDir } from "../automation/port";
import type { Shortcut } from "../automation/shortcut";
import type { PhoneReceiver, ReceiverResult } from "../receiver/phone-receiver";
import { isUsableLanIpv4, resolveReceiverUrl } from "../qr/receiver-url";
import { MissingToolError } from "../automation/osa-error";
import type {
  ExecutableResolver,
  ResolvedMediaExecutables,
} from "../automation/executable-resolver";
import { PhoneRecProcessingError, type PhoneRecFailureStage } from "./phone-rec-error";
import type { ActionFlow, FlowResult } from "./action-runner";

const PASTE: Shortcut = { key: "v", modifiers: ["cmd"] };

export const PHONE_REC_PASTE_DELAY_MS = 250;
export const PHONE_REC_STARTUP_TIMEOUT_MS = 5_000;

const PHONE_REC_WAITING_MESSAGE = "Phone Rec is already waiting for your iPhone. Run “PhantomDeck Record” or wait for the timeout.";
const PHONE_REC_PROCESSING_MESSAGE = "Phone Rec is still processing the previous video.";
const PHONE_REC_TIMEOUT_MESSAGE = "No media was received from the iPhone within 60 seconds. Open Shortcuts and run “PhantomDeck Record”, then try again.";

type PhoneRecPhase = "idle" | "waiting" | "processing";

export type PhoneRecAutomation = Pick<AutomationPort, "pressShortcut" | "tempDir" | "delay"> & {
  readonly extractFrames: (
    video: string,
    destDir: string,
    executables?: ResolvedMediaExecutables,
  ) => Promise<string[]>;
  readonly pasteboard: Pasteboard;
  readonly notify: (title: string, message: string) => Promise<void>;
};

export type PhoneRecFocus = Pick<ChatFocusStrategy, "ensure">;

export interface PhoneRecEnvironment {
  /** The stable value from `scutil --get LocalHostName` when available. */
  readonly localHostName?: () => string | undefined | Promise<string | undefined>;
  /** Backward-compatible identity seam used by existing callers and tests. */
  readonly hostName?: () => string;
  readonly networkInterfaces?: () => NodeJS.Dict<NetworkInterfaceInfo[]>;
  readonly executableResolver?: ExecutableResolver;
}

export interface PhoneRecFlowOptions extends PhoneRecEnvironment {
  readonly pasteDelayMs?: number;
  readonly startupTimeoutMs?: number;
  readonly yieldToServer?: () => Promise<void>;
}

/** Selects no more than `limit` frames at deterministic, evenly spaced indices. */
export function selectEvenlySpreadFrames<T>(frames: readonly T[], limit = 8): T[] {
  if (limit <= 0 || frames.length === 0) return [];
  if (frames.length <= limit) return [...frames];
  if (limit === 1) return [frames[0]!];

  return Array.from({ length: limit }, (_, index) => {
    const frameIndex = Math.round((index * (frames.length - 1)) / (limit - 1));
    return frames[frameIndex]!;
  });
}

/** Returns the non-internal IPv4 addresses that an iPhone can use on the LAN. */
export function lanIpv4Addresses(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): string[] {
  const addresses: string[] = [];
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      const family = entry.family as string | number;
      if ((family === "IPv4" || family === 4) && !entry.internal && isUsableLanIpv4(entry.address) && !addresses.includes(entry.address)) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

export function phoneRecNotification(
  host: string,
  addresses: readonly string[],
  port: number,
  uploadPath: string,
  resolvedUrl?: string,
): { message: string; url: string } {
  const url = resolvedUrl ?? `http://${addresses[0] ?? host}:${port}${uploadPath}`;
  return {
    url,
    message: "Open Shortcuts and run “PhantomDeck Record”. Record a short clip, then stop recording. To set up the Shortcut, hold Phone Rec for 1 second to show the QR code.",
  };
}

async function yieldOnce(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

async function waitForReceiver(
  receiver: PhoneReceiver,
  timeoutMs: number,
  yieldToServer: () => Promise<void>,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!receiver.isListening()) {
    if (Date.now() >= deadline) throw new Error("Phone receiver did not start listening");
    await yieldToServer();
  }
}

async function stopQuietly(receiver: PhoneReceiver): Promise<void> {
  try {
    await receiver.stop();
  } catch {
    // Preserve the original flow error. The receiver owns its own stop logging.
  }
}

async function runPhoneRecStage<T>(
  stage: PhoneRecFailureStage,
  selectedFrameCount: number,
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    // MissingToolError has a dedicated ActionRunner notification with the named
    // executable and install guidance. Keep that behavior unchanged.
    if (error instanceof MissingToolError || error instanceof PhoneRecProcessingError) {
      throw error;
    }
    throw new PhoneRecProcessingError(stage, selectedFrameCount, error);
  }
}

async function pasteSelectedFrame(
  automation: PhoneRecAutomation,
  path: string,
  selectedFrameCount: number,
  pasteDelayMs: number,
): Promise<void> {
  await runPhoneRecStage("file-reference", selectedFrameCount, () =>
    automation.pasteboard.writeFileRefs([path]),
  );
  await runPhoneRecStage("paste", selectedFrameCount, () =>
    automation.pressShortcut(PASTE),
  );
  await runPhoneRecStage("delay", selectedFrameCount, () =>
    automation.delay(pasteDelayMs),
  );
}

async function pasteFiles(
  automation: PhoneRecAutomation,
  focus: PhoneRecFocus,
  paths: readonly string[],
  pasteDelayMs: number,
): Promise<void> {
  if (paths.length === 0) {
    throw new PhoneRecProcessingError("extraction", 1, new Error("No media frames were produced"));
  }

  await withClipboard(automation, async () => {
    await runPhoneRecStage("focus", paths.length, () => focus.ensure());
    for (const path of paths) {
      await pasteSelectedFrame(automation, path, paths.length, pasteDelayMs);
    }
  });
}

/** Starts the one-shot LAN receiver and attaches the uploaded photo or video. */
export function createPhoneRecFlow(
  automation: PhoneRecAutomation,
  focus: PhoneRecFocus,
  receiver: PhoneReceiver,
  options: PhoneRecFlowOptions = {},
): ActionFlow {
  const pasteDelayMs = options.pasteDelayMs ?? PHONE_REC_PASTE_DELAY_MS;
  const startupTimeoutMs = options.startupTimeoutMs ?? PHONE_REC_STARTUP_TIMEOUT_MS;
  const yieldToServer = options.yieldToServer ?? yieldOnce;
  const getHostName = options.hostName ?? hostname;
  const getLocalHostName = options.localHostName;
  const getInterfaces = options.networkInterfaces ?? networkInterfaces;
  let phase: PhoneRecPhase = "idle";

  return {
    submitsPrompt: false,
    run: async (): Promise<FlowResult> => {
      if (phase === "waiting") {
        await automation.notify("Phone Rec", PHONE_REC_WAITING_MESSAGE);
        return { feedback: "alert" };
      }
      if (phase === "processing") {
        await automation.notify("Phone Rec", PHONE_REC_PROCESSING_MESSAGE);
        return { feedback: "alert" };
      }

      phase = "waiting";
      let resultPromise: Promise<ReceiverResult> | undefined;
      try {
        resultPromise = receiver.start();
        await waitForReceiver(receiver, startupTimeoutMs, yieldToServer);
        const port = receiver.port();
        const uploadPath = receiver.uploadPath();
        const receiverToken = receiver.token();
        if (
          port === undefined ||
          uploadPath === undefined ||
          receiverToken === undefined
        ) {
          throw new Error("Phone receiver did not publish an upload URL");
        }

        const hostIdentity = getLocalHostName?.();
        const hostName = typeof hostIdentity === "string" || hostIdentity === undefined
          ? hostIdentity
          : await hostIdentity;
        const addresses = lanIpv4Addresses(getInterfaces());
        const resolved = resolveReceiverUrl({
          receiverPort: port,
          receiverToken,
          localHostName: hostName,
          lanIpv4Addresses: addresses,
        });
        const notification = phoneRecNotification(
          getHostName(),
          addresses,
          port,
          uploadPath,
          resolved.url,
        );
        await automation.notify("Phone Rec", notification.message);

        const result = await resultPromise!;
        if (!result.success || result.status !== "uploaded" || result.filePath === undefined) {
          if (result.status === "timeout") {
            await automation.notify("Phone Rec", PHONE_REC_TIMEOUT_MESSAGE);
            return { feedback: "alert" };
          }
          return { feedback: "ignored" };
        }
        phase = "processing";
        return await processUpload(
          automation,
          focus,
          result,
          pasteDelayMs,
          options.executableResolver,
        );
      } catch (error) {
        await stopQuietly(receiver);
        await resultPromise?.catch(() => {});
        throw error;
      } finally {
        phase = "idle";
      }
    },
  };
}

function resolveMediaExecutables(resolver: ExecutableResolver): ResolvedMediaExecutables {
  const ffprobe = resolver.resolve("ffprobe");
  const ffmpeg = resolver.resolve("ffmpeg");
  if (ffmpeg.status === "missing") throw new MissingToolError(ffmpeg.name);
  return {
    ffprobe: ffprobe.status === "found" ? ffprobe : undefined,
    ffmpeg,
  };
}

async function processUpload(
  automation: PhoneRecAutomation,
  focus: PhoneRecFocus,
  result: ReceiverResult,
  pasteDelayMs: number,
  executableResolver?: ExecutableResolver,
): Promise<FlowResult> {
  let framesTemp: TempDir | undefined;
  try {
    if (result.contentType?.startsWith("image/") === true) {
      await pasteFiles(automation, focus, [result.filePath!], pasteDelayMs);
      return { feedback: "ok" };
    }
    if (!result.contentType?.startsWith("video/")) {
      throw new Error("Receiver returned an unsupported media type");
    }

    const executables = executableResolver === undefined
      ? undefined
      : resolveMediaExecutables(executableResolver);
    framesTemp = await runPhoneRecStage("extraction", 1, () => automation.tempDir());
    const extractedFrames = await runPhoneRecStage("extraction", 1, () =>
      automation.extractFrames(
        result.filePath!,
        framesTemp!.path,
        executables,
      ),
    );
    const selectedFrames = selectEvenlySpreadFrames(extractedFrames);
    if (selectedFrames.length === 0) {
      throw new PhoneRecProcessingError("extraction", 1, new Error("No media frames were produced"));
    }
    await pasteFiles(automation, focus, selectedFrames, pasteDelayMs);
    return { feedback: "ok" };
  } finally {
    await framesTemp?.dispose();
    await result.cleanup?.();
  }
}
