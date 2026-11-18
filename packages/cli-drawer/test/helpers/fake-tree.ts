/**
 * A fake read-only disk for the readers: absolute path to node, recording
 * every call. Directories list their direct children. A `symlink` node is
 * never a file or a directory, as `lstat` sees it.
 */
import type { CliDirent, CliFs, CliLogFs, CliStat } from "../../src/io/cli-fs";

export type FakeNode =
  | { readonly kind: "dir"; readonly mtimeMs: number }
  | { readonly kind: "file"; readonly text: string; readonly mtimeMs: number }
  | { readonly kind: "symlink"; readonly mtimeMs?: number };

export interface FakeCall {
  readonly op: "readDir" | "lstat" | "readCapped" | "readRange";
  readonly path: string;
}

export function fakeTree(nodes: Map<string, FakeNode>): { fs: CliFs & CliLogFs; calls: FakeCall[] } {
  const calls: FakeCall[] = [];
  const enoent = (): Error => Object.assign(new Error("ENOENT"), { code: "ENOENT" });
  const fs: CliFs & CliLogFs = {
    async readDir(path): Promise<CliDirent[]> {
      calls.push({ op: "readDir", path });
      if (nodes.get(path)?.kind !== "dir") throw enoent();
      const out: CliDirent[] = [];
      for (const [p, n] of nodes) {
        if (!p.startsWith(path + "/")) continue;
        const name = p.slice(path.length + 1);
        if (name.includes("/")) continue;
        out.push({ name, isFile: n.kind === "file", isDirectory: n.kind === "dir" });
      }
      return out;
    },
    async lstat(path): Promise<CliStat> {
      calls.push({ op: "lstat", path });
      const n = nodes.get(path);
      if (n === undefined) throw enoent();
      return {
        isFile: n.kind === "file",
        isDirectory: n.kind === "dir",
        size: n.kind === "file" ? Buffer.byteLength(n.text) : 0,
        mtimeMs: n.mtimeMs ?? 0,
      };
    },
    async readCapped(path, maxBytes) {
      calls.push({ op: "readCapped", path });
      const n = nodes.get(path);
      if (n?.kind !== "file") throw enoent();
      return Buffer.byteLength(n.text) > maxBytes ? null : n.text;
    },
    async readRange(path, position, length) {
      calls.push({ op: "readRange", path });
      const n = nodes.get(path);
      if (n?.kind !== "file") throw enoent();
      return new Uint8Array(Buffer.from(n.text, "utf8").subarray(position, position + length));
    },
  };
  return { fs, calls };
}

/** The CLI marker object of `session.json`. */
export const CLI_MARKER = { kiro: { executionTarget: { kind: "local" } } };
