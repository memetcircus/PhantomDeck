import type { CliLogFs, CliStat } from "../../src/io/cli-fs";
interface FakeLogFile {
  bytes: Uint8Array;
  mtimeMs: number;
  kind: "file" | "symlink";
}
/**
 * In-memory `CliLogFs` keyed by absolute path. Every write bumps one global
 * mtime clock, so a rewrite of the same size has a new `mtimeMs`. Records the
 * ranged reads it serves.
 */
export function fakeLogFs() {
  const files = new Map<string, FakeLogFile>();
  const reads: { path: string; position: number; length: number }[] = [];
  let clock = 1000;
  const enc = new TextEncoder();
  const toBytes = (v: string | Uint8Array): Uint8Array => (typeof v === "string" ? enc.encode(v) : v);
  const fs: CliLogFs = {
    async lstat(path): Promise<CliStat> {
      const f = files.get(path);
      if (!f) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return { isFile: f.kind === "file", size: f.bytes.length, mtimeMs: f.mtimeMs };
    },
    async readRange(path, position, length) {
      const f = files.get(path);
      if (!f || f.kind !== "file") throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      reads.push({ path, position, length });
      return f.bytes.slice(position, position + length);
    },
  };
  return {
    fs,
    reads,
    /** Replace the whole file. */
    write(path: string, content: string | Uint8Array, kind: "file" | "symlink" = "file"): void {
      files.set(path, { bytes: toBytes(content).slice(), mtimeMs: ++clock, kind });
    },
    append(path: string, content: string | Uint8Array): void {
      const old = files.get(path)?.bytes ?? new Uint8Array(0);
      const add = toBytes(content);
      const next = new Uint8Array(old.length + add.length);
      next.set(old, 0);
      next.set(add, old.length);
      files.set(path, { bytes: next, mtimeMs: ++clock, kind: "file" });
    },
    remove(path: string): void {
      files.delete(path);
    },
    bytes(path: string): Uint8Array | undefined {
      return files.get(path)?.bytes;
    },
  };
}
