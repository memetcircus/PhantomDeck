import busboy from "busboy";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { chmodSync, createWriteStream, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { open, stat } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { Transform, pipeline as pipelineCallback, type Readable } from "node:stream";
import { promisify } from "node:util";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createTempDir } from "../automation/temp-dir";
import type { TempDir } from "../automation/port";
import { defaultConfigPath } from "../config/config";
import { createSilentLogger, type Logger } from "../logger";

const pipeline = promisify(pipelineCallback);

export const DEFAULT_RECEIVER_PORT = 9959;
export const RECEIVER_TIMEOUT_MS = 60_000;
export const RECEIVER_MAX_SIZE_BYTES = 50 * 1024 * 1024;
export const RECEIVER_BIND_HOST = "0.0.0.0";
export const RECEIVER_UPLOAD_PREFIX = "/upload/";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const CONFIG_MODE = 0o600;
const CONFIG_DIRECTORY_MODE = 0o700;

export type ReceiverResultStatus = "uploaded" | "timeout" | "stopped" | "busy" | "error";

export interface ReceiverResult {
  readonly success: boolean;
  readonly status: ReceiverResultStatus;
  readonly filePath?: string;
  readonly contentType?: string;
  readonly size?: number;
  readonly error?: string;
  /** Disposes the private upload directory after the flow consumes the file. */
  readonly cleanup?: () => Promise<void>;
}

export interface PhoneReceiverOptions {
  /** The receiver port. Port 0 is supported for tests. */
  readonly receiverPort?: number;
  /** Alias accepted by the lower-level receiver API and tests. */
  readonly port?: number;
  readonly receiverToken?: string;
  readonly configPath?: string;
  readonly timeoutMs?: number;
  readonly maxSizeBytes?: number;
  /** Base directory used by the existing private-temp-dir implementation. */
  readonly tmpdir?: () => string;
  readonly logger?: Logger;
}

export interface PhoneReceiver {
  start(overrides?: PhoneReceiverOptions): Promise<ReceiverResult>;
  stop(): Promise<void>;
  isListening(): boolean;
  port(): number | undefined;
  address(): string | undefined;
  token(): string | undefined;
  uploadPath(): string | undefined;
}

interface ResolvedOptions {
  readonly port: number;
  readonly receiverToken?: string;
  readonly configPath: string;
  readonly timeoutMs: number;
  readonly maxSizeBytes: number;
  readonly tmpdir?: () => string;
  readonly logger: Logger;
}

interface StoredUpload {
  readonly filePath: string;
  readonly contentType: string;
  readonly size: number;
  readonly temp: TempDir;
}

interface MultipartUpload {
  readonly filePath: string;
  readonly contentType: string;
  readonly size: number;
  readonly temp: TempDir;
}

class ByteLimitTransform extends Transform {
  private total = 0;

  constructor(private readonly limit: number) {
    super();
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null, data?: Buffer) => void): void {
    this.total += chunk.length;
    if (this.total > this.limit) {
      callback(new UploadTooLargeError());
      return;
    }
    callback(null, chunk);
  }
}

class UploadTooLargeError extends Error {
  constructor() {
    super("Upload exceeds the configured size limit");
    this.name = "UploadTooLargeError";
  }
}

class UnsupportedMediaError extends Error {
  constructor() {
    super("Multipart upload does not contain an image or video file");
    this.name = "UnsupportedMediaError";
  }
}

class UploadStorageError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "UploadStorageError";
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isValidReceiverToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN_PATTERN.test(token);
}

function mediaType(value: string | undefined): string {
  return (value ?? "").split(";", 1)[0]!.trim().toLowerCase();
}

function mediaTypeFromFilename(filename: string | undefined): string {
  switch (extname(filename ?? "").toLowerCase()) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".gif":
      return "image/gif";
    case ".heic":
      return "image/heic";
    case ".heif":
      return "image/heif";
    case ".mov":
      return "video/quicktime";
    case ".mp4":
    case ".m4v":
      return "video/mp4";
    case ".webm":
      return "video/webm";
    default:
      return "";
  }
}

function multipartMediaType(mimeType: string | undefined, filename: string | undefined): string {
  const declared = mediaType(mimeType);
  return isImageOrVideo(declared) ? declared : mediaTypeFromFilename(filename);
}

function isImageOrVideo(value: string | undefined): boolean {
  const type = mediaType(value);
  return type.startsWith("image/") || type.startsWith("video/");
}

const SIGNATURE_BYTES = 16;
const JPEG_MAGIC = [0xff, 0xd8, 0xff];
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const GIF_MAGIC = [0x47, 0x49, 0x46, 0x38];
const WEBM_MAGIC = [0x1a, 0x45, 0xdf, 0xa3];
const FTYP_MAGIC = [0x66, 0x74, 0x79, 0x70];

function startsWith(head: Uint8Array, magic: readonly number[], offset = 0): boolean {
  return head.length >= offset + magic.length && magic.every((byte, i) => head[offset + i] === byte);
}

/**
 * True when the leading bytes match the declared media type. HEIC/HEIF, MP4
 * and MOV are ISO base media files and carry `ftyp` at byte 4. Unknown types
 * are refused, so only media the deck can paste or decode reaches ffmpeg.
 */
export function hasMediaSignature(contentType: string, head: Uint8Array): boolean {
  switch (mediaType(contentType)) {
    case "image/jpeg":
      return startsWith(head, JPEG_MAGIC);
    case "image/png":
      return startsWith(head, PNG_MAGIC);
    case "image/gif":
      return startsWith(head, GIF_MAGIC);
    case "image/heic":
    case "image/heif":
    case "video/mp4":
    case "video/quicktime":
      return startsWith(head, FTYP_MAGIC, 4);
    case "video/webm":
      return startsWith(head, WEBM_MAGIC);
    default:
      return false;
  }
}

async function readHead(path: string): Promise<Uint8Array> {
  const file = await open(path, "r");
  try {
    const buffer = Buffer.alloc(SIGNATURE_BYTES);
    const { bytesRead } = await file.read(buffer, 0, SIGNATURE_BYTES, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

function extensionForMediaType(value: string): string {
  switch (mediaType(value)) {
    case "image/jpeg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/gif":
      return ".gif";
    case "image/heic":
    case "image/heif":
      return ".heic";
    case "video/mp4":
      return ".mp4";
    case "video/quicktime":
      return ".mov";
    case "video/webm":
      return ".webm";
    default:
      return mediaType(value).startsWith("video/") ? ".video" : ".image";
  }
}

function response(res: http.ServerResponse, status: number, body = "", done?: () => void): void {
  if (res.writableEnded) {
    done?.();
    return;
  }
  res.writeHead(status, { Connection: "close" });
  res.end(body, done);
}

function consume(req: http.IncomingMessage): void {
  req.resume();
}

function contentLengthTooLarge(req: http.IncomingMessage, maxSizeBytes: number): boolean {
  const header = req.headers["content-length"];
  if (header === undefined) return false;
  const length = Number(header);
  return Number.isFinite(length) && length >= 0 && length > maxSizeBytes;
}

function createServerFile(temp: TempDir, contentType: string): { path: string; stream: ReturnType<typeof createWriteStream> } {
  const path = join(temp.path, `upload-${randomUUID()}${extensionForMediaType(contentType)}`);
  return { path, stream: createWriteStream(path, { flags: "wx", mode: CONFIG_MODE }) };
}

function readConfigObject(path: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Generates a path-safe receiver token and persists it without exposing it to
 * the logger. Existing valid tokens are kept so the iPhone URL remains stable.
 */
export function loadOrCreateReceiverToken(configPath: string, configuredToken?: string): string {
  const raw = readConfigObject(configPath);
  const existing = configuredToken ?? raw.receiverToken;
  if (isValidReceiverToken(existing)) return existing;

  const token = randomBytes(32).toString("hex");
  const directory = dirname(configPath);
  mkdirSync(directory, { recursive: true, mode: CONFIG_DIRECTORY_MODE });
  chmodSync(directory, CONFIG_DIRECTORY_MODE);

  const updated = { ...raw, receiverToken: token };
  const temporary = join(directory, `.phantomdeck-config-${randomUUID()}.tmp`);
  writeFileSync(temporary, `${JSON.stringify(updated, null, 2)}\n`, { encoding: "utf8", mode: CONFIG_MODE, flag: "wx" });
  chmodSync(temporary, CONFIG_MODE);
  renameSync(temporary, configPath);
  return token;
}

function resolveOptions(defaults: PhoneReceiverOptions, overrides: PhoneReceiverOptions): ResolvedOptions {
  const merged = { ...defaults, ...overrides };
  return {
    port: merged.receiverPort ?? merged.port ?? DEFAULT_RECEIVER_PORT,
    receiverToken: merged.receiverToken,
    configPath: merged.configPath ?? defaultConfigPath(),
    timeoutMs: merged.timeoutMs ?? RECEIVER_TIMEOUT_MS,
    maxSizeBytes: merged.maxSizeBytes ?? RECEIVER_MAX_SIZE_BYTES,
    tmpdir: merged.tmpdir,
    logger: merged.logger ?? createSilentLogger(),
  };
}

function validPort(port: number): boolean {
  return Number.isInteger(port) && port >= 0 && port <= 65535;
}

/** Compares the request path with the tokenized upload path in constant time. */
export function uploadPathMatches(path: string, token: string | undefined): boolean {
  if (token === undefined || token === "") return false;
  const actual = Buffer.from(path, "utf8");
  const expected = Buffer.from(`${RECEIVER_UPLOAD_PREFIX}${token}`, "utf8");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
function parseUploadPath(url: string | undefined): string {
  try {
    return new URL(url ?? "/", "http://localhost").pathname;
  } catch {
    return "";
  }
}

async function streamRawUpload(
  req: http.IncomingMessage,
  options: ResolvedOptions,
): Promise<StoredUpload> {
  const temp = await createTempDir({ tmpdir: options.tmpdir });
  const contentType = mediaType(req.headers["content-type"]);
  try {
    const output = createServerFile(temp, contentType);
    await pipeline(req, new ByteLimitTransform(options.maxSizeBytes), output.stream);
    const size = await stat(output.path);
    return { filePath: output.path, contentType, size: size.size, temp };
  } catch (error) {
    await temp.dispose();
    if (error instanceof UploadTooLargeError) throw error;
    throw new UploadStorageError("Failed to save upload", error);
  }
}

async function streamMultipartUpload(
  req: http.IncomingMessage,
  options: ResolvedOptions,
): Promise<MultipartUpload> {
  return new Promise((resolve, reject) => {
    let temp: TempDir | undefined;
    let filePath: string | undefined;
    let fileType = "";
    let fileSize = 0;
    let fileSeen = false;
    let fileTruncated = false;
    let parserError: Error | undefined;
    let fileError: Error | undefined;
    let fileTask: Promise<void> = Promise.resolve();
    let settled = false;

    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      const cleanup = temp?.dispose() ?? Promise.resolve();
      void cleanup.then(() => reject(error), () => reject(error));
    };

    let parser: ReturnType<typeof busboy>;
    try {
      parser = busboy({
        headers: req.headers,
        preservePath: false,
        limits: {
          fileSize: options.maxSizeBytes,
          files: 1,
          fields: 32,
          parts: 33,
        },
      });
    } catch (error) {
      fail(error instanceof Error ? error : new Error("Malformed multipart request"));
      consume(req);
      return;
    }

    parser.on("file", (_field, file: Readable, info) => {
      if (fileSeen) {
        file.resume();
        fileError ??= new Error("Only one upload file is accepted");
        return;
      }
      fileSeen = true;
      fileType = multipartMediaType(info.mimeType, info.filename);
      if (!isImageOrVideo(fileType)) {
        file.resume();
        fileError = new UnsupportedMediaError();
        return;
      }

      fileTask = (async () => {
        try {
          temp = await createTempDir({ tmpdir: options.tmpdir });
          const output = createServerFile(temp, fileType);
          filePath = output.path;
          file.on("data", (chunk: Buffer) => {
            fileSize += chunk.length;
          });
          file.on("limit", () => {
            fileTruncated = true;
          });
          await pipeline(file, output.stream);
        } catch (error) {
          fileError = error instanceof UploadTooLargeError
            ? error
            : new UploadStorageError("Failed to save upload", error);
          file.resume();
        }
      })();
    });
    parser.on("filesLimit", () => {
      fileError ??= new Error("Only one upload file is accepted");
    });
    parser.on("error", (error: Error) => {
      parserError = error;
    });
    parser.on("close", () => {
      void (async () => {
        await fileTask;
        if (settled) return;
        if (parserError) return fail(parserError);
        if (fileTruncated) return fail(new UploadTooLargeError());
        if (fileError) return fail(fileError);
        if (!fileSeen || !filePath || !temp) return fail(new Error("Multipart request did not contain a media file"));
        settled = true;
        resolve({ filePath, contentType: fileType, size: fileSize, temp });
      })().catch((error: unknown) => fail(error instanceof Error ? error : new Error("Multipart upload failed")));
    });

    req.on("error", (error) => fail(error));
    req.pipe(parser);
  });
}

export function createPhoneReceiver(defaults: PhoneReceiverOptions = {}): PhoneReceiver {
  let server: http.Server | undefined;
  let active = false;
  let listening = false;
  let settled = false;
  let uploadInProgress = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let activeTemp: TempDir | undefined;
  let receiverToken: string | undefined;
  let completion: Promise<void> | undefined;
  let resolveResult: ((result: ReceiverResult) => void) | undefined;

  const finish = (result: ReceiverResult, preserveUpload = false): void => {
    if (!active || settled) return;
    settled = true;
    active = false;
    listening = false;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    const temp = preserveUpload ? undefined : activeTemp;
    const uploadCleanup = preserveUpload && activeTemp !== undefined ? () => activeTemp!.dispose() : undefined;
    activeTemp = preserveUpload ? activeTemp : undefined;
    const closing = server;
    server = undefined;
    const closePromise = new Promise<void>((resolve) => {
      if (!closing || !closing.listening) {
        resolve();
        return;
      }
      let closed = false;
      const resolveOnce = (): void => {
        if (closed) return;
        closed = true;
        resolve();
      };
      closing.once("close", resolveOnce);
      closing.close(resolveOnce);
      closing.closeAllConnections();
      if (!closing.listening) resolveOnce();
    });
    completion = closePromise.then(async () => {
      await temp?.dispose();
      resolveResult?.(uploadCleanup === undefined ? result : { ...result, cleanup: uploadCleanup });
      resolveResult = undefined;
    });
  };

  const failRequest = async (res: http.ServerResponse, status: number, temp?: TempDir): Promise<void> => {
    await temp?.dispose();
    response(res, status);
  };

  const handle = async (req: http.IncomingMessage, res: http.ServerResponse, options: ResolvedOptions): Promise<void> => {
    const path = parseUploadPath(req.url);
    if (!uploadPathMatches(path, receiverToken)) {
      consume(req);
      response(res, 404);
      return;
    }
    if (req.method !== "POST") {
      consume(req);
      response(res, 405);
      return;
    }
    if (settled || !active) {
      consume(req);
      response(res, 409);
      return;
    }
    if (uploadInProgress) {
      consume(req);
      response(res, 409);
      return;
    }

    const rawContentType = req.headers["content-type"];
    const type = mediaType(rawContentType);
    const accepted = type === "multipart/form-data" || isImageOrVideo(type);
    if (!accepted) {
      consume(req);
      response(res, 415);
      return;
    }
    if (contentLengthTooLarge(req, options.maxSizeBytes)) {
      consume(req);
      response(res, 413);
      return;
    }

    uploadInProgress = true;
    let stored: StoredUpload | MultipartUpload | undefined;
    try {
      stored = type === "multipart/form-data"
        ? await streamMultipartUpload(req, options)
        : await streamRawUpload(req, options);
      if (!hasMediaSignature(stored.contentType, await readHead(stored.filePath))) throw new UnsupportedMediaError();
      if (settled || !active) {
        await stored.temp.dispose();
        response(res, 409);
        return;
      }
      activeTemp = stored.temp;
      response(res, 200, JSON.stringify({ ok: true }), () => {
        finish(
          {
            success: true,
            status: "uploaded",
            filePath: stored!.filePath,
            contentType: stored!.contentType,
            size: stored!.size,
          },
          true,
        );
      });
    } catch (error) {
      const status = error instanceof UploadTooLargeError ? 413
        : error instanceof UnsupportedMediaError ? 415
        : error instanceof UploadStorageError ? 500
        : 400;
      await failRequest(res, status, stored?.temp);
    } finally {
      uploadInProgress = false;
    }
  };

  return {
    start(overrides = {}): Promise<ReceiverResult> {
      if (active) return Promise.resolve({ success: false, status: "busy", error: "Receiver is already listening" });

      const options = resolveOptions(defaults, overrides);
      if (!validPort(options.port) || options.timeoutMs <= 0 || options.maxSizeBytes <= 0) {
        return Promise.resolve({ success: false, status: "error", error: "Invalid receiver options" });
      }

      active = true;
      settled = false;
      uploadInProgress = false;
      completion = undefined;
      const result = new Promise<ReceiverResult>((resolve) => {
        resolveResult = resolve;
      });

      try {
        receiverToken = loadOrCreateReceiverToken(options.configPath, options.receiverToken);
      } catch (error) {
        finish({ success: false, status: "error", error: error instanceof Error ? error.message : "Could not persist receiver token" });
        return result;
      }

      const currentServer = http.createServer((req, res) => {
        void handle(req, res, options).catch((error: unknown) => {
          options.logger.warn("phone receiver request failed", error instanceof Error ? error.message : "unknown error");
          response(res, 500);
        });
      });
      server = currentServer;

      const onStartError = (error: NodeJS.ErrnoException): void => {
        options.logger.error(
          error.code === "EADDRINUSE"
            ? `phone receiver: port ${options.port} is already in use`
            : `phone receiver failed to start: ${error.message}`,
        );
        finish({ success: false, status: "error", error: error.code === "EADDRINUSE" ? "Port is already in use" : "Receiver failed to start" });
      };
      currentServer.once("error", onStartError);
      currentServer.on("clientError", (_error, socket) => {
        if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
        else socket.destroy();
      });
      currentServer.listen(options.port, RECEIVER_BIND_HOST, () => {
        currentServer.off("error", onStartError);
        currentServer.on("error", (error) => {
          options.logger.warn("phone receiver server error", error.message);
          finish({ success: false, status: "error", error: "Receiver server error" });
        });
        listening = true;
        timer = setTimeout(() => finish({ success: false, status: "timeout", error: "Receiver timed out" }), options.timeoutMs);
      });
      return result;
    },

    async stop(): Promise<void> {
      if (!active) return;
      finish({ success: false, status: "stopped", error: "Receiver stopped" });
      await completion;
    },

    isListening: () => listening,
    port: () => {
      const address = server?.address();
      return listening && address && typeof address !== "string" ? (address as AddressInfo).port : undefined;
    },
    address: () => {
      const address = server?.address();
      return listening && address && typeof address !== "string" ? (address as AddressInfo).address : undefined;
    },
    token: () => receiverToken,
    uploadPath: () => (receiverToken ? `${RECEIVER_UPLOAD_PREFIX}${receiverToken}` : undefined),
  };
}

export const PhoneReceiver = createPhoneReceiver;
