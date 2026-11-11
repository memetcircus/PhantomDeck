import { chmod, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import QRCode from "qrcode";
import type { ActionFlow, FlowResult } from "../flows/action-runner";
import { defaultConfigPath } from "../config/config";
import { loadOrCreateReceiverToken } from "../receiver/phone-receiver";
import type { TempDir } from "../automation/port";
import { resolveReceiverUrl, type ReceiverUrl } from "./receiver-url";

export const PHONE_SETUP_LONG_PRESS_MS = 750;
export const QR_CLEANUP_DELAY_MS = 30_000;
export const QR_ARTIFACT_PREFIX = "phantomdeck-qr-";
export const QR_PNG_NAME = "phone-rec-upload.png";
export const QR_OPTIONS = Object.freeze({
  errorCorrectionLevel: "H" as const,
  width: 1024,
  margin: 4,
});

export interface QrCodeGenerator {
  toPng(text: string, options: typeof QR_OPTIONS): Promise<Uint8Array>;
}

export class QrPresentationError extends Error {
  constructor() {
    super("Could not open the Phone Rec QR code in Preview");
    this.name = "QrPresentationError";
  }
}

export interface QrPresentationPort {
  presentPng(path: string): Promise<void>;
}

export interface QrArtifactStore {
  create(): Promise<TempDir>;
  writePng(dir: TempDir, bytes: Uint8Array): Promise<string>;
}

export interface QrIdentity {
  readonly localHostName?: string;
  readonly lanIpv4Addresses: readonly string[];
}

export interface PhoneSetupReceiverConfig {
  readonly receiverPort: number;
  readonly receiverToken?: string;
}

export interface PhoneSetupFlowOptions {
  readonly receiverPort?: number;
  readonly receiverToken?: string;
  readonly configPath?: string;
  readonly getReceiverConfig?: () => Promise<PhoneSetupReceiverConfig>;
  readonly resolveUrl?: typeof resolveReceiverUrl;
  readonly getIdentity: () => Promise<QrIdentity>;
  readonly qrGenerator?: QrCodeGenerator;
  readonly artifactStore?: QrArtifactStore;
  readonly presentation: QrPresentationPort;
  readonly setTimeout?: (callback: () => void, delayMs: number) => unknown;
}

export function createNodeQrCodeGenerator(): QrCodeGenerator {
  return {
    async toPng(text, options): Promise<Uint8Array> {
      return QRCode.toBuffer(text, {
        type: "png",
        errorCorrectionLevel: options.errorCorrectionLevel,
        width: options.width,
        margin: options.margin,
      });
    },
  };
}

function privateTempDir(path: string): TempDir {
  let disposed: Promise<void> | undefined;
  return {
    path,
    dispose() {
      disposed ??= rm(path, { recursive: true, force: true });
      return disposed;
    },
  };
}

export interface QrArtifactStoreOptions {
  readonly tmpdir?: () => string;
}

export function createQrArtifactStore(options: QrArtifactStoreOptions = {}): QrArtifactStore {
  const getTmpDir = options.tmpdir ?? tmpdir;
  return {
    async create(): Promise<TempDir> {
      const path = await mkdtemp(join(getTmpDir(), QR_ARTIFACT_PREFIX));
      await chmod(path, 0o700);
      return privateTempDir(path);
    },
    async writePng(dir, bytes): Promise<string> {
      const path = join(dir.path, QR_PNG_NAME);
      await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
      await chmod(path, 0o600);
      const info = await stat(path);
      if (!info.isFile() || info.size === 0) throw new Error("QR artifact is empty");
      return path;
    },
  };
}

export interface QrSweepOptions {
  readonly tmpdir?: () => string;
  readonly now?: () => number;
  readonly maxAgeMs?: number;
}

export async function sweepQrArtifacts(options: QrSweepOptions = {}): Promise<string[]> {
  const base = (options.tmpdir ?? tmpdir)();
  const now = options.now?.() ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? 60 * 60 * 1000;
  const removed: string[] = [];
  let entries;
  try {
    entries = await readdir(base, { withFileTypes: true });
  } catch {
    return removed;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(QR_ARTIFACT_PREFIX)) continue;
    const path = join(base, entry.name);
    try {
      const info = await stat(path);
      if (now - info.mtimeMs <= maxAgeMs) continue;
      await rm(path, { recursive: true, force: true });
      removed.push(path);
    } catch {
      // Another cleanup may have won the race.
    }
  }
  return removed;
}

async function defaultReceiverConfig(options: PhoneSetupFlowOptions): Promise<PhoneSetupReceiverConfig> {
  return {
    receiverPort: options.receiverPort ?? 9959,
    receiverToken: loadOrCreateReceiverToken(
      options.configPath ?? defaultConfigPath(),
      options.receiverToken,
    ),
  };
}

/** Presents the persistent Phone Rec upload URL as a QR without starting the receiver. */
export function createPhoneSetupFlow(options: PhoneSetupFlowOptions): ActionFlow {
  const resolveUrl = options.resolveUrl ?? resolveReceiverUrl;
  const generator = options.qrGenerator ?? createNodeQrCodeGenerator();
  const artifacts = options.artifactStore ?? createQrArtifactStore();
  const schedule = options.setTimeout ?? ((callback, delayMs) => setTimeout(callback, delayMs));

  return {
    submitsPrompt: false,
    async run(): Promise<FlowResult> {
      let dir: TempDir | undefined;
      let cleanupScheduled = false;
      try {
        const config = await (options.getReceiverConfig?.() ?? defaultReceiverConfig(options));
        const identity = await options.getIdentity();
        const resolved: ReceiverUrl = resolveUrl({
          receiverPort: config.receiverPort,
          receiverToken: config.receiverToken ?? "",
          localHostName: identity.localHostName,
          lanIpv4Addresses: identity.lanIpv4Addresses,
        });
        const png = await generator.toPng(resolved.url, QR_OPTIONS);
        dir = await artifacts.create();
        const path = await artifacts.writePng(dir, png);
        await options.presentation.presentPng(path);
        const retained = dir;
        schedule(() => void retained.dispose(), QR_CLEANUP_DELAY_MS);
        cleanupScheduled = true;
        return { feedback: "ok" };
      } finally {
        if (!cleanupScheduled) await dir?.dispose();
      }
    },
  };
}
