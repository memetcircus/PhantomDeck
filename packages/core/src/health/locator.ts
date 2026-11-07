/**
 * Session locator (R11.3, R11.5).
 * Finds the `messages.jsonl` of a session under the sessions root without computing the workspace hash.
 * An id that is given but not found yields `unknown`, never the newest file.
 * Ids are never logged above debug level. File contents are never read here.
 */
import { candidateDirNames, isValidSessionId } from "../work/session-id";
import type { Logger } from "../logger";
import type { FileStat } from "./reader";

/** File-system port. Tests inject a fake tree. */
export interface LocatorFs {
  /** Entry names of a directory, or null when it does not exist or cannot be read. */
  listDir(path: string): string[] | null;
  /** Returns null when the file does not exist or cannot be read. */
  stat(path: string): FileStat | null;
}

export type LocateResult = { kind: "found"; path: string } | { kind: "unknown" };

export interface SessionLocator {
  /** `sessionId` undefined means "newest session". Any provided id that is invalid or not found is `unknown`. */
  locate(sessionId?: string): LocateResult;
}

export interface LocatorOptions {
  fs: LocatorFs;
  /** Sessions root, for example `~/.kiro/sessions`. Injected so tests never touch the real home. */
  root: string;
  /** Clock in milliseconds. */
  now: () => number;
  logger?: Logger;
  /** Minimum time between retries of a missed id. Default 3000. */
  retryMs?: number;
}

export const DEFAULT_RETRY_MS = 3000;
const FILE_NAME = "messages.jsonl";
const UNKNOWN: LocateResult = { kind: "unknown" };

function join(...parts: string[]): string {
  return parts.join("/").replace(/\/{2,}/g, "/");
}

export function createSessionLocator(opts: LocatorOptions): SessionLocator {
  const { fs, root, now, logger } = opts;
  const retryMs = opts.retryMs ?? DEFAULT_RETRY_MS;
  const found = new Map<string, string>();
  const lastMiss = new Map<string, number>();

  function workspaces(): string[] {
    return fs.listDir(root) ?? [];
  }

  function scanForId(id: string): string | null {
    const candidates = candidateDirNames(id);
    for (const ws of workspaces()) {
      for (const dir of candidates) {
        const path = join(root, ws, dir, FILE_NAME);
        if (fs.stat(path)) return path;
      }
    }
    return null;
  }

  function newest(): string | null {
    let best: { path: string; mtimeMs: number } | null = null;
    for (const ws of workspaces()) {
      const wsPath = join(root, ws);
      for (const dir of fs.listDir(wsPath) ?? []) {
        if (!dir.startsWith("sess_")) continue;
        const path = join(wsPath, dir, FILE_NAME);
        const st = fs.stat(path);
        if (st && (!best || st.mtimeMs > best.mtimeMs)) best = { path, mtimeMs: st.mtimeMs };
      }
    }
    return best ? best.path : null;
  }

  return {
    locate(sessionId?: string): LocateResult {
      if (sessionId === undefined) {
        const path = newest();
        return path ? { kind: "found", path } : UNKNOWN;
      }
      if (!isValidSessionId(sessionId)) return UNKNOWN;

      const cached = found.get(sessionId);
      if (cached !== undefined) {
        if (fs.stat(cached)) return { kind: "found", path: cached };
        found.delete(sessionId);
      }

      const t = now();
      const prev = lastMiss.get(sessionId);
      if (prev !== undefined && t - prev < retryMs) return UNKNOWN;

      const path = scanForId(sessionId);
      if (path) {
        found.set(sessionId, path);
        lastMiss.delete(sessionId);
        logger?.debug("session locator: found");
        return { kind: "found", path };
      }
      lastMiss.set(sessionId, t);
      logger?.debug("session locator: not found");
      return UNKNOWN;
    },
  };
}
