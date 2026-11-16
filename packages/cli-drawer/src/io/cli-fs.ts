/**
 * File-system port of the CLI package (design: `CliFs`). Every reader in
 * `io/` goes through it, so tests inject a fake tree. All calls are read only.
 */
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";

/** A directory entry. `isFile` is false for symlinks, directories and other types (R27.8). */
export interface CliDirent {
  readonly name: string;
  readonly isFile: boolean;
  /** True only for a real directory, never for a symlink to one. Absent means false. */
  readonly isDirectory?: boolean;
}

/** `lstat` facts. A symlink is never followed, so `isFile` is false for it. */
export interface CliStat {
  readonly isFile: boolean;
  /** True only for a real directory (a symlink is not followed). Absent means false. */
  readonly isDirectory?: boolean;
  readonly size: number;
  readonly mtimeMs: number;
}

export interface CliFs {
  /** Entries of a directory. Rejects when it is missing or unreadable. */
  readDir(path: string): Promise<CliDirent[]>;
  /** `lstat` of a path. Rejects when it is missing or unreadable. */
  lstat(path: string): Promise<CliStat>;
  /**
   * UTF-8 text of a regular file, or null when it is larger than `maxBytes`.
   * Never follows a symlink. Rejects when it is missing or unreadable.
   */
  readCapped(path: string, maxBytes: number): Promise<string | null>;
}

/**
 * File-system port of the `LogTracker`: `lstat` plus a ranged read, so only
 * appended bytes are read (R6.6). Kept apart from `CliFs` so the readers that
 * never read a byte range do not need it.
 */
export interface CliLogFs {
  lstat(path: string): Promise<CliStat>;
  /**
   * Up to `length` bytes of a regular file from byte `position`. Fewer bytes
   * near the end of the file. Never follows a symlink. Rejects when the file
   * is missing, unreadable or not a regular file.
   */
  readRange(path: string, position: number, length: number): Promise<Uint8Array>;
}
/** The default adapter over `node:fs/promises`. */
export function createNodeCliFs(): CliFs & CliLogFs {
  return {
    async readRange(path, position, length) {
      const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const st = await handle.stat();
        if (!st.isFile()) throw new Error("not a regular file");
        const buf = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buf, 0, length, position);
        return buf.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    },
    async readDir(path) {
      const entries = await readdir(path, { withFileTypes: true });
      return entries.map((e) => ({ name: e.name, isFile: e.isFile(), isDirectory: e.isDirectory() }));
    },
    async lstat(path) {
      const st = await lstat(path);
      return { isFile: st.isFile(), isDirectory: st.isDirectory(), size: st.size, mtimeMs: st.mtimeMs };
    },
    async readCapped(path, maxBytes) {
      const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const st = await handle.stat();
        if (!st.isFile()) throw new Error("not a regular file");
        if (st.size > maxBytes) return null;
        // One byte more than the cap shows a file that grew after the stat.
        const buf = Buffer.alloc(maxBytes + 1);
        const { bytesRead } = await handle.read(buf, 0, maxBytes + 1, 0);
        if (bytesRead > maxBytes) return null;
        return buf.subarray(0, bytesRead).toString("utf8");
      } finally {
        await handle.close();
      }
    },
  };
}
