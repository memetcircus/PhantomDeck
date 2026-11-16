import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSilentLogger, type Logger } from "@phantomdeck/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCliLog } from "../src/drawer/logging";
import { createNodeCliFs, type CliFs, type CliStat } from "../src/io/cli-fs";
import { createLeaseReader, leaseDir, processIsAlive } from "../src/io/lease-reader";
import { LEASE_MAX_BYTES, parseLease } from "../src/model/lease";

const HOME = "/Users/someone";
const DIR = leaseDir(HOME);
const SECRETS = { token: "tok-SECRET-1", instanceId: "inst-SECRET-2", hostId: "host-SECRET-3" };

function lease(fields: Record<string, unknown>): string {
  return JSON.stringify({ acquiredAt: "2026-11-15T10:00:00Z", ...SECRETS, ...fields });
}

interface FakeFile {
  text: string;
  mtimeMs: number;
  kind?: "file" | "symlink" | "dir";
}

/** In-memory `CliFs` over `<DIR>/<name>`, counting reads. */
function fakeFs(files: Map<string, FakeFile>) {
  const reads: string[] = [];
  const opened: string[] = [];
  const fs: CliFs = {
    async readDir(path) {
      if (path !== DIR) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return [...files].map(([name, f]) => ({ name, isFile: (f.kind ?? "file") === "file" }));
    },
    async lstat(path): Promise<CliStat> {
      opened.push(path);
      const f = files.get(path.slice(DIR.length + 1));
      if (!f) throw new Error("ENOENT");
      return { isFile: (f.kind ?? "file") === "file", size: Buffer.byteLength(f.text), mtimeMs: f.mtimeMs };
    },
    async readCapped(path, maxBytes) {
      opened.push(path);
      reads.push(path.slice(DIR.length + 1));
      const f = files.get(path.slice(DIR.length + 1));
      if (!f) throw new Error("ENOENT");
      return Buffer.byteLength(f.text) > maxBytes ? null : f.text;
    },
  };
  return { fs, reads, opened };
}

describe("parseLease (R3.1, R3.3, R3.5)", () => {
  it("keeps only sessionId, pid and parentPid of a CLI lease", () => {
    const out = parseLease("sess_a.lease", lease({ clientName: "kiro-cli", pid: 42, parentPid: 7 }));
    expect(out).toEqual({ sessionId: "sess_a", pid: 42, parentPid: 7 });
    expect(Object.keys(out ?? {}).sort()).toEqual(["parentPid", "pid", "sessionId"]);
  });

  it("gives parentPid null when it is missing or not a positive integer", () => {
    expect(parseLease("s.lease", lease({ clientName: "kiro-cli", pid: 3 }))?.parentPid).toBeNull();
    expect(parseLease("s.lease", lease({ clientName: "kiro-cli", pid: 3, parentPid: "7" }))?.parentPid).toBeNull();
    expect(parseLease("s.lease", lease({ clientName: "kiro-cli", pid: 3, parentPid: -1 }))?.parentPid).toBeNull();
  });

  it.each([
    ["garbage", "{not json"],
    ["array", "[1]"],
    ["null", "null"],
    ["IDE lease", lease({ clientName: "kiro-ide", pid: 42 })],
    ["no clientName", lease({ pid: 42 })],
    ["missing pid", lease({ clientName: "kiro-cli" })],
    ["string pid", lease({ clientName: "kiro-cli", pid: "42" })],
    ["zero pid", lease({ clientName: "kiro-cli", pid: 0 })],
    ["fractional pid", lease({ clientName: "kiro-cli", pid: 4.5 })],
    ["unsafe pid", lease({ clientName: "kiro-cli", pid: 2 ** 60 })],
    ["oversize", lease({ clientName: "kiro-cli", pid: 42, pad: "x".repeat(LEASE_MAX_BYTES) })],
  ])("returns null for %s", (_label, text) => {
    expect(parseLease("sess_a.lease", text)).toBeNull();
  });

  it.each(["sess_a", "sess_a.json", "../x.lease", ".lease", "a b.lease", `${"a".repeat(129)}.lease`])(
    "refuses the name %j",
    (name) => {
      expect(parseLease(name, lease({ clientName: "kiro-cli", pid: 42 }))).toBeNull();
    },
  );

  it("returns null for null text", () => {
    expect(parseLease("sess_a.lease", null)).toBeNull();
  });
});

describe("LeaseReader (R3, R7.6, R26.5, R27.8, R28.2)", () => {
  function setup(alive: (pid: number) => boolean = () => true) {
    const files = new Map<string, FakeFile>();
    const { fs, reads, opened } = fakeFs(files);
    const isAlive = vi.fn(alive);
    const reader = createLeaseReader({ fs, isAlive, home: HOME });
    return { files, reads, opened, isAlive, reader };
  }

  it("returns the live CLI leases and skips everything else", async () => {
    const { files, reader } = setup((pid) => pid !== 99);
    files.set("sess_b.lease", { text: lease({ clientName: "kiro-cli", pid: 20, parentPid: 1 }), mtimeMs: 1 });
    files.set("sess_a.lease", { text: lease({ clientName: "kiro-cli", pid: 10 }), mtimeMs: 1 });
    files.set("sess_ide.lease", { text: lease({ clientName: "kiro-ide", pid: 30 }), mtimeMs: 1 });
    files.set("sess_dead.lease", { text: lease({ clientName: "kiro-cli", pid: 99 }), mtimeMs: 1 });
    files.set("sess_bad.lease", { text: "{oops", mtimeMs: 1 });
    files.set("sess_nopid.lease", { text: lease({ clientName: "kiro-cli" }), mtimeMs: 1 });
    files.set("sess_big.lease", {
      text: lease({ clientName: "kiro-cli", pid: 40, pad: "x".repeat(LEASE_MAX_BYTES) }),
      mtimeMs: 1,
    });
    files.set("sess_link.lease", { text: lease({ clientName: "kiro-cli", pid: 50 }), mtimeMs: 1, kind: "symlink" });
    files.set("sess_dir.lease", { text: "", mtimeMs: 1, kind: "dir" });
    files.set("bad name.lease", { text: lease({ clientName: "kiro-cli", pid: 60 }), mtimeMs: 1 });
    files.set("sess_c.json", { text: lease({ clientName: "kiro-cli", pid: 70 }), mtimeMs: 1 });

    const out = await reader.scan();
    expect(out).toEqual([
      { sessionId: "sess_a", pid: 10, parentPid: null },
      { sessionId: "sess_b", pid: 20, parentPid: 1 },
    ]);
    const text = JSON.stringify(out);
    for (const secret of Object.values(SECRETS)) expect(text).not.toContain(secret);
  });

  it("does not read an oversize file, a symlink or an invalid name", async () => {
    const { files, reads, opened, reader } = setup();
    files.set("sess_big.lease", { text: "x".repeat(LEASE_MAX_BYTES + 1), mtimeMs: 1 });
    files.set("sess_link.lease", { text: "{}", mtimeMs: 1, kind: "symlink" });
    files.set("..lease", { text: "{}", mtimeMs: 1 });
    await reader.scan();
    expect(reads).toEqual([]);
    for (const p of opened) expect(p.startsWith(`${DIR}/`)).toBe(true);
    expect(opened).toEqual([join(DIR, "sess_big.lease")]);
  });

  it("reads an unchanged file once and re-reads it after a change", async () => {
    const { files, reads, reader } = setup();
    files.set("sess_a.lease", { text: lease({ clientName: "kiro-cli", pid: 10 }), mtimeMs: 1 });
    await reader.scan();
    await reader.scan();
    expect(reads).toEqual(["sess_a.lease"]);
    files.set("sess_a.lease", { text: lease({ clientName: "kiro-cli", pid: 11 }), mtimeMs: 2 });
    expect(await reader.scan()).toEqual([{ sessionId: "sess_a", pid: 11, parentPid: null }]);
    expect(reads).toEqual(["sess_a.lease", "sess_a.lease"]);
  });

  it("checks liveness on every scan, so a dead pid drops the lease", async () => {
    let alive = true;
    const { files, isAlive, reader } = setup(() => alive);
    files.set("sess_a.lease", { text: lease({ clientName: "kiro-cli", pid: 10 }), mtimeMs: 1 });
    expect(await reader.scan()).toHaveLength(1);
    alive = false;
    expect(await reader.scan()).toEqual([]);
    expect(isAlive).toHaveBeenCalledTimes(2);
  });

  it("runs one scan at a time", async () => {
    const { files, reads, reader } = setup();
    files.set("sess_a.lease", { text: lease({ clientName: "kiro-cli", pid: 10 }), mtimeMs: 1 });
    const [a, b] = await Promise.all([reader.scan(), reader.scan()]);
    expect(a).toBe(b);
    expect(reads).toEqual(["sess_a.lease"]);
  });

  it("returns an empty list when the lease folder is missing", async () => {
    const reader = createLeaseReader({ fs: fakeFs(new Map()).fs, isAlive: () => true, home: "/nowhere" });
    expect(await reader.scan()).toEqual([]);
  });

  it("logs no lease secret at any level", async () => {
    const lines: string[] = [];
    const record = (...args: unknown[]) => void lines.push(JSON.stringify(args));
    const logger: Logger = { ...createSilentLogger(), debug: record, info: record, warn: record, error: record };
    const files = new Map<string, FakeFile>();
    files.set("sess_big.lease", { text: lease({ clientName: "kiro-cli", pid: 1, pad: "x".repeat(5000) }), mtimeMs: 1 });
    files.set("sess_a.lease", { text: lease({ clientName: "kiro-cli", pid: 1 }), mtimeMs: 1 });
    const reader = createLeaseReader({ fs: fakeFs(files).fs, isAlive: () => true, home: HOME, log: createCliLog(logger) });
    await reader.scan();
    expect(lines.length).toBeGreaterThan(0);
    for (const secret of Object.values(SECRETS)) expect(lines.join("\n")).not.toContain(secret);
  });
});

describe("processIsAlive", () => {
  it("is true for this process and false for a pid that cannot exist", () => {
    expect(processIsAlive(process.pid)).toBe(true);
    expect(processIsAlive(2 ** 22 + 12345)).toBe(false);
  });

  it("treats EPERM as alive and ESRCH as dead", () => {
    const spy = vi.spyOn(process, "kill");
    spy.mockImplementationOnce(() => {
      throw Object.assign(new Error("perm"), { code: "EPERM" });
    });
    expect(processIsAlive(1)).toBe(true);
    spy.mockImplementationOnce(() => {
      throw Object.assign(new Error("gone"), { code: "ESRCH" });
    });
    expect(processIsAlive(1)).toBe(false);
    spy.mockRestore();
  });
});

describe("createNodeCliFs", () => {
  let root: string | undefined;
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = undefined;
  });

  it("reads a lease folder, skips symlinks and caps reads", async () => {
    root = mkdtempSync(join(tmpdir(), "pd-cli-lease-"));
    const dir = leaseDir(root);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "sess_a.lease"), lease({ clientName: "kiro-cli", pid: process.pid }));
    writeFileSync(join(root, "target.json"), lease({ clientName: "kiro-cli", pid: process.pid }));
    symlinkSync(join(root, "target.json"), join(dir, "sess_link.lease"));
    writeFileSync(join(dir, "sess_big.lease"), "x".repeat(LEASE_MAX_BYTES + 1));

    const fs = createNodeCliFs();
    await expect(fs.readCapped(join(dir, "sess_big.lease"), LEASE_MAX_BYTES)).resolves.toBeNull();
    await expect(fs.readCapped(join(dir, "sess_link.lease"), LEASE_MAX_BYTES)).rejects.toThrow();
    expect((await fs.lstat(join(dir, "sess_link.lease"))).isFile).toBe(false);

    const reader = createLeaseReader({ fs, home: root });
    expect(await reader.scan()).toEqual([{ sessionId: "sess_a", pid: process.pid, parentPid: null }]);
  });
});
