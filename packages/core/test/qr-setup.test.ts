import { chmod, mkdtemp, stat, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createNodeQrCodeGenerator,
  createPhoneSetupFlow,
  createQrArtifactStore,
  QR_CLEANUP_DELAY_MS,
  QR_OPTIONS,
  QR_PNG_NAME,
  sweepQrArtifacts,
  type QrArtifactStore,
} from "../src/qr/qr-setup";
import type { TempDir } from "../src/automation/port";

function fakeTemp(path = "/private/phantomdeck-qr-test"): TempDir & { disposed: boolean } {
  const result = {
    path,
    disposed: false,
    async dispose() {
      result.disposed = true;
    },
  };
  return result;
}

function fakeStore(dir = fakeTemp()): QrArtifactStore & { dir: TempDir; paths: string[] } {
  const paths: string[] = [];
  return {
    dir,
    paths,
    async create() { return dir; },
    async writePng(temp, bytes) {
      paths.push(`${temp.path}/${QR_PNG_NAME}`);
      expect(bytes).toEqual(new Uint8Array([137, 80, 78, 71]));
      return paths[0]!;
    },
  };
}

describe("Phone setup QR flow", () => {
  it("generates a 1024px PNG through node-qrcode", async () => {
    const png = await createNodeQrCodeGenerator().toPng("http://mac.local:9959/upload/token", QR_OPTIONS);
    expect(Buffer.from(png).subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(Buffer.from(png).readUInt32BE(16)).toBe(1024);
    expect(Buffer.from(png).readUInt32BE(20)).toBe(1024);
  });

  it("passes the complete persistent URL and fixed QR options, without starting a receiver", async () => {
    const root = await mkdtemp(join(tmpdir(), "phantomdeck-qr-test-config-"));
    const configPath = join(root, "config.json");
    const store = fakeStore();
    const generated: Array<{ text: string; options: typeof QR_OPTIONS }> = [];
    const presented: string[] = [];
    const timers: Array<{ callback: () => void; delay: number }> = [];
    const flow = createPhoneSetupFlow({
      receiverPort: 9959,
      configPath,
      getIdentity: async () => ({ localHostName: "Phantom-Mac", lanIpv4Addresses: ["10.0.0.2"] }),
      qrGenerator: {
        toPng: async (text, options) => {
          generated.push({ text, options });
          return new Uint8Array([137, 80, 78, 71]);
        },
      },
      artifactStore: store,
      presentation: { presentPng: async (path) => void presented.push(path) },
      setTimeout: (callback, delay) => void timers.push({ callback, delay }),
    });

    await expect(flow.run()).resolves.toEqual({ feedback: "ok" });
    expect(generated).toEqual([{
      text: expect.stringMatching(/^http:\/\/phantom-mac\.local:9959\/upload\/[A-Za-z0-9_-]+$/),
      options: QR_OPTIONS,
    }]);
    expect(store.paths).toEqual(["/private/phantomdeck-qr-test/phone-rec-upload.png"]);
    expect(presented).toEqual(store.paths);
    expect(timers).toEqual([{ callback: expect.any(Function), delay: QR_CLEANUP_DELAY_MS }]);
    const config = JSON.parse(await readFile(configPath, "utf8")) as { receiverToken: string };
    expect(generated[0]!.text).toContain(`/upload/${config.receiverToken}`);
    expect(config.receiverToken).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    expect((store.dir as TempDir & { disposed: boolean }).disposed).toBe(false);

    timers[0]!.callback();
    expect((store.dir as TempDir & { disposed: boolean }).disposed).toBe(true);
  });

  it("disposes the private artifact directory when generation or presentation fails", async () => {
    const failingDir = fakeTemp();
    const generated = fakeStore(failingDir);
    const flow = createPhoneSetupFlow({
      receiverPort: 9959,
      receiverToken: "persistent",
      getIdentity: async () => ({ localHostName: "mac", lanIpv4Addresses: [] }),
      qrGenerator: { toPng: async () => { throw new Error("generation failed"); } },
      artifactStore: generated,
      presentation: { presentPng: async () => {} },
    });
    await expect(flow.run()).rejects.toThrow("generation failed");
    expect(failingDir.disposed).toBe(false);

    const presentationDir = fakeTemp();
    const presented = fakeStore(presentationDir);
    const presentationFlow = createPhoneSetupFlow({
      receiverPort: 9959,
      receiverToken: "persistent",
      getIdentity: async () => ({ localHostName: "mac", lanIpv4Addresses: [] }),
      qrGenerator: { toPng: async () => new Uint8Array([137, 80, 78, 71]) },
      artifactStore: presented,
      presentation: { presentPng: async () => { throw new Error("preview failed"); } },
    });
    await expect(presentationFlow.run()).rejects.toThrow("preview failed");
    expect(presentationDir.disposed).toBe(true);
  });
});

describe("QR artifact storage", () => {
  it("creates mode-0700 directories and mode-0600 PNG files, then cleans them", async () => {
    const base = await mkdtemp(join(tmpdir(), "phantomdeck-qr-storage-"));
    const store = createQrArtifactStore({ tmpdir: () => base });
    const dir = await store.create();
    const png = await store.writePng(dir, new Uint8Array([1, 2, 3]));
    const dirInfo = await stat(dir.path);
    const fileInfo = await stat(png);
    expect(dirInfo.mode & 0o777).toBe(0o700);
    expect(fileInfo.mode & 0o777).toBe(0o600);
    await dir.dispose();
    await expect(stat(dir.path)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("sweeps only stale QR artifact directories", async () => {
    const base = await mkdtemp(join(tmpdir(), "phantomdeck-qr-sweep-"));
    const oldPath = await mkdtemp(join(base, "phantomdeck-qr-"));
    const recentPath = await mkdtemp(join(base, "phantomdeck-qr-"));
    await mkdtemp(join(base, "phantomdeck-other-"));
    const now = Date.now();
    await chmod(oldPath, 0o700);
    const old = new Date(now - 2 * 60 * 60 * 1000);
    await writeFile(join(oldPath, "phone-rec-upload.png"), "old");
    const { utimes } = await import("node:fs/promises");
    await utimes(oldPath, old, old);
    const removed = await sweepQrArtifacts({ tmpdir: () => base, now: () => now, maxAgeMs: 60 * 60 * 1000 });
    expect(removed).toEqual([oldPath]);
    await expect(stat(recentPath)).resolves.toBeDefined();
  });
});
