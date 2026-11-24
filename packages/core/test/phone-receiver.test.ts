import http from "node:http";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createPhoneReceiver,
  hasMediaSignature,
  isValidReceiverToken,
  RECEIVER_MAX_SIZE_BYTES,
  RECEIVER_TIMEOUT_MS,
  type PhoneReceiver,
  type ReceiverResult,
} from "../src/receiver/phone-receiver";
import type { Logger } from "../src/logger";
function ftyp(brand: string): Buffer {
  return Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from(`ftyp${brand}`), Buffer.alloc(8)]);
}
const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("jpeg-data")]);
const PNG_BYTES = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png")]);
const MOV_BYTES = ftyp("qt  ");

interface Reply {
  status: number;
  body: string;
}

function send(
  port: number,
  options: { method?: string; path: string; contentType?: string; body?: Buffer | string },
): Promise<Reply> {
  return new Promise((resolve) => {
    const headers: Record<string, string> = {};
    if (options.contentType) headers["content-type"] = options.contentType;
    const request = http.request(
      { host: "127.0.0.1", port, method: options.method ?? "GET", path: options.path, headers, agent: false },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString() }));
      },
    );
    request.on("error", () => resolve({ status: 0, body: "" }));
    if (options.body !== undefined) request.write(options.body);
    request.end();
  });
}

function logger(): Logger & { errors: string[] } {
  const errors: string[] = [];
  return {
    errors,
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: (message) => errors.push(message),
  };
}

async function waitForPort(receiver: PhoneReceiver): Promise<number> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const port = receiver.port();
    if (port !== undefined) return port;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error("receiver did not start");
}

function multipart(contentType: string, data: Buffer, filename: string): { body: Buffer; contentType: string } {
  const boundary = "phantomdeck-test-boundary";
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const ending = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { body: Buffer.concat([header, data, ending]), contentType: `multipart/form-data; boundary=${boundary}` };
}

let base: string;
let configPath: string;
let receiver: PhoneReceiver | undefined;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "pd-receiver-test-"));
  configPath = join(base, "config.json");
});

afterEach(async () => {
  await receiver?.stop();
  receiver = undefined;
  await rm(base, { recursive: true, force: true });
});

function make(options: Parameters<typeof createPhoneReceiver>[0] = {}): PhoneReceiver {
  receiver = createPhoneReceiver({ configPath, tmpdir: () => base, port: 0, ...options });
  return receiver;
}

describe("phone receiver", () => {
  it("uses the configured defaults and persists a safe token on first start", async () => {
    expect(RECEIVER_MAX_SIZE_BYTES).toBe(50 * 1024 * 1024);
    expect(RECEIVER_TIMEOUT_MS).toBe(60_000);
    const r = make();
    const pending = r.start();
    const port = await waitForPort(r);
    expect(r.address()).toBe("0.0.0.0");
    expect(r.token()).toMatch(/^[A-Za-z0-9_-]{64}$/);
    expect(r.uploadPath()).toBe(`/upload/${r.token()}`);
    expect(JSON.parse(await readFile(configPath, "utf8")).receiverToken).toBe(r.token());
    await r.stop();
    await expect(pending).resolves.toMatchObject({ success: false, status: "stopped" });
    expect(port).toBeGreaterThan(0);
  });

  it("validates receiver tokens and keeps the upload path exact", async () => {
    expect(isValidReceiverToken("safe-token_1")).toBe(true);
    expect(isValidReceiverToken("../config")).toBe(false);
    expect(isValidReceiverToken("a/b")).toBe(false);
    expect(isValidReceiverToken("x".repeat(129))).toBe(false);

    const r = make({ receiverToken: "fixed-token_1" });
    const pending = r.start();
    const port = await waitForPort(r);
    expect((await send(port, { method: "POST", path: "/upload/other", contentType: "image/jpeg", body: "x" })).status).toBe(404);
    expect((await send(port, { method: "POST", path: "/upload/fixed-token_1/extra", contentType: "image/jpeg", body: "x" })).status).toBe(404);
    await r.stop();
    await pending;
  });

  it("returns 404 for a wrong path, 405 for a wrong method, and 415 for a wrong type", async () => {
    const r = make({ receiverToken: "test-token" });
    const pending = r.start();
    const port = await waitForPort(r);
    const path = r.uploadPath()!;
    expect((await send(port, { method: "POST", path: "/wrong", contentType: "image/jpeg", body: "x" })).status).toBe(404);
    expect((await send(port, { method: "GET", path })).status).toBe(405);
    expect((await send(port, { method: "POST", path, contentType: "application/octet-stream", body: "x" })).status).toBe(415);
    expect(r.isListening()).toBe(true);
    await r.stop();
    await pending;
  });

  it("rejects an oversized raw upload while cleaning its partial private directory", async () => {
    const r = make({ receiverToken: "large-test", maxSizeBytes: 8 });
    const pending = r.start();
    const port = await waitForPort(r);
    const response = await send(port, { method: "POST", path: r.uploadPath()!, contentType: "image/jpeg", body: Buffer.alloc(9, 1) });
    expect(response.status).toBe(413);
    expect(r.isListening()).toBe(true);
    expect((await readdir(base)).filter((name) => name.startsWith("phantomdeck-")).length).toBe(0);
    await r.stop();
    await pending;
  });

  it("accepts one multipart file, ignores the client filename, and closes", async () => {
    const r = make({ receiverToken: "success-test" });
    const pending = r.start();
    const port = await waitForPort(r);
    const upload = multipart("image/jpeg", JPEG_BYTES, "client-secret-name.jpg");
    expect((await send(port, { method: "POST", path: r.uploadPath()!, contentType: upload.contentType, body: upload.body })).status).toBe(200);
    const result = await pending;
    expect(result).toMatchObject({ success: true, status: "uploaded", contentType: "image/jpeg", size: JPEG_BYTES.length });
    expect(result.filePath).toBeDefined();
    expect(result.filePath).not.toContain("client-secret-name");
    expect(await readFile(result.filePath!)).toEqual(JPEG_BYTES);
    expect(((await stat(dirname(result.filePath!))).mode & 0o777).toString(8)).toBe("700");
    expect(r.isListening()).toBe(false);
    expect(r.port()).toBeUndefined();
    await rm(dirname(result.filePath!), { recursive: true, force: true });
  });

  it("accepts an iPhone MOV multipart part with a generic MIME type and preserves video handoff", async () => {
    const r = make({ receiverToken: "iphone-mov-test" });
    const pending = r.start();
    const port = await waitForPort(r);
    const upload = multipart("application/octet-stream", MOV_BYTES, "IMG_1234.MOV");

    expect((await send(port, { method: "POST", path: r.uploadPath()!, contentType: upload.contentType, body: upload.body })).status).toBe(200);
    const result = await pending;

    expect(result).toMatchObject({ success: true, status: "uploaded", contentType: "video/quicktime", size: MOV_BYTES.length });
    expect(result.filePath).toMatch(/\.mov$/);
    expect(result.filePath).not.toContain("IMG_1234.MOV");
    expect(await readFile(result.filePath!)).toEqual(MOV_BYTES);
    await result.cleanup?.();
  });

  it("closes after its timeout and removes active temporary state", async () => {
    const r = make({ receiverToken: "timeout-test", timeoutMs: 20 });
    const result = await r.start();
    expect(result).toMatchObject({ success: false, status: "timeout" });
    expect(r.isListening()).toBe(false);
    expect((await readdir(base)).filter((name) => name.startsWith("phantomdeck-")).length).toBe(0);
  });

  it("ignores a second start without opening another listener", async () => {
    const r = make({ receiverToken: "single-start" });
    const first = r.start();
    const port = await waitForPort(r);
    await expect(r.start()).resolves.toMatchObject({ success: false, status: "busy" });
    expect(r.port()).toBe(port);
    await r.stop();
    await expect(first).resolves.toMatchObject({ success: false, status: "stopped" });
  });

  it("reports a port-in-use start failure without throwing", async () => {
    const blocker = http.createServer((_req, res) => res.end());
    await new Promise<void>((resolve) => blocker.listen(0, "0.0.0.0", () => resolve()));
    const blockedPort = (blocker.address() as { port: number }).port;
    const log = logger();
    const r = make({ receiverPort: blockedPort, logger: log });
    await expect(r.start()).resolves.toMatchObject({ success: false, status: "error" });
    expect(log.errors).toHaveLength(1);
    await new Promise<void>((resolve, reject) => blocker.close((error) => error ? reject(error) : resolve()));
  });

  it("rejects uploads whose bytes are not the declared media, cleans up and keeps waiting", async () => {
    const r = make({ receiverToken: "signature-test" });
    const pending = r.start();
    const port = await waitForPort(r);
    const fake = multipart("image/jpeg", Buffer.from("#!/bin/sh\necho hi\n"), "photo.jpg");
    expect((await send(port, { method: "POST", path: r.uploadPath()!, contentType: fake.contentType, body: fake.body })).status).toBe(415);
    expect((await send(port, { method: "POST", path: r.uploadPath()!, contentType: "video/quicktime", body: PNG_BYTES })).status).toBe(415);
    expect(r.isListening()).toBe(true);
    expect((await readdir(base)).filter((name) => name.startsWith("phantomdeck-")).length).toBe(0);
    await r.stop();
    await pending;
  });
  it("accepts JPEG, PNG, HEIC, MOV, MP4 and WebM by their leading bytes", () => {
    expect(hasMediaSignature("image/jpeg", JPEG_BYTES)).toBe(true);
    expect(hasMediaSignature("image/png", PNG_BYTES)).toBe(true);
    expect(hasMediaSignature("image/heic", ftyp("heic"))).toBe(true);
    expect(hasMediaSignature("video/quicktime", MOV_BYTES)).toBe(true);
    expect(hasMediaSignature("video/mp4", ftyp("isom"))).toBe(true);
    expect(hasMediaSignature("video/webm", Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]))).toBe(true);
    expect(hasMediaSignature("image/jpeg", PNG_BYTES)).toBe(false);
    expect(hasMediaSignature("image/png", MOV_BYTES)).toBe(false);
    expect(hasMediaSignature("video/mp4", JPEG_BYTES)).toBe(false);
    expect(hasMediaSignature("image/webp", Buffer.from("RIFF0000WEBP"))).toBe(false);
    expect(hasMediaSignature("image/jpeg", Buffer.alloc(0))).toBe(false);
  });
  it("cleans malformed multipart uploads and keeps waiting", async () => {
    const r = make({ receiverToken: "malformed-test" });
    const pending = r.start();
    const port = await waitForPort(r);
    expect((await send(port, { method: "POST", path: r.uploadPath()!, contentType: "multipart/form-data", body: "not multipart" })).status).toBe(400);
    expect(r.isListening()).toBe(true);
    expect((await readdir(base)).filter((name) => name.startsWith("phantomdeck-")).length).toBe(0);
    await r.stop();
    await pending;
  });
});
