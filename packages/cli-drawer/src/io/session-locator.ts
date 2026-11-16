/**
 * SessionLocator (R5.1, design "SessionLocator and session.json reader"):
 * finds the Session_Dir `~/.kiro/sessions/<ws>/<Session_Id>` of a session.
 *
 * - The `<ws>` hash is never computed (R5.1). The locator lists the
 *   workspace directories of `~/.kiro/sessions` (real directories, not `cli`,
 *   not dot names) and returns the first `<ws>/<Session_Id>` that is a real
 *   directory. A symlink is never followed (R27.8).
 * - Only a Session_Id that passes `isSessionId` is put into a path (R27.7).
 * - Found paths are cached per Session_Id. A miss is not cached, so it is
 *   retried on the next poll.
 * - Never throws. All reads go through the injected `CliFs`.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { isSessionId } from "../model/ids";
import { type CliFs, createNodeCliFs } from "./cli-fs";

/** `~/.kiro/sessions` under `home`. */
export function sessionsRoot(home: string = homedir()): string {
  return join(home, ".kiro", "sessions");
}

/** True for a workspace directory name: not `cli` (the v2 store) and not a dot name. */
export function isWorkspaceDirName(name: string): boolean {
  return name !== "cli" && name.length > 0 && !name.startsWith(".") && !name.includes("/");
}

export interface SessionLocatorDeps {
  /** Default: `node:fs/promises` adapter. */
  fs?: CliFs;
  /** Default: `os.homedir()`. */
  home?: string;
}

export interface SessionLocator {
  /** Absolute Session_Dir of `sessionId`, or null when none is found. Never throws. */
  locate(sessionId: string): Promise<string | null>;
}

export function createSessionLocator(deps: SessionLocatorDeps = {}): SessionLocator {
  const fs = deps.fs ?? createNodeCliFs();
  const root = sessionsRoot(deps.home);
  const found = new Map<string, string>();

  async function isDir(path: string): Promise<boolean> {
    try {
      return (await fs.lstat(path)).isDirectory === true;
    } catch {
      return false;
    }
  }

  async function search(sessionId: string): Promise<string | null> {
    let entries: Awaited<ReturnType<CliFs["readDir"]>>;
    try {
      entries = await fs.readDir(root);
    } catch {
      return null;
    }
    const names = entries
      .filter((e) => e.isDirectory === true && isWorkspaceDirName(e.name))
      .map((e) => e.name)
      .sort();
    for (const ws of names) {
      const dir = join(root, ws, sessionId);
      if (await isDir(dir)) return dir;
    }
    return null;
  }

  return {
    async locate(sessionId) {
      if (!isSessionId(sessionId)) return null;
      const hit = found.get(sessionId);
      if (hit !== undefined) return hit;
      const dir = await search(sessionId).catch(() => null);
      if (dir !== null) found.set(sessionId, dir);
      return dir;
    },
  };
}
