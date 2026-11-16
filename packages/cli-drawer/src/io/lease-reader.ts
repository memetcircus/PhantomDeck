/**
 * LeaseReader (R3, design "LeaseReader"): the CLI_Leases in
 * `~/.kiro/session-leases/` whose pid is running.
 *
 * - Only `<Session_Id>.lease` names are considered (R3.4). A dirent or an
 *   `lstat` that is not a regular file (for example a symlink) is skipped
 *   (R27.8). Every opened path is `<leaseDir>/<validated name>`.
 * - A file larger than `LEASE_MAX_BYTES` is not read (R3.3). Each file is read
 *   at most once per `(name, mtimeMs, size)`.
 * - Liveness is checked on every scan (R3.2, R7.6). It starts no process.
 * - One scan at a time: a call during a running scan gets that scan's result.
 * - Only `sessionId`, `pid` and `parentPid` are kept (R3.5, R28.2).
 */
import { homedir } from "node:os";
import { join } from "node:path";
import type { CliLog } from "../drawer/logging";
import { LEASE_MAX_BYTES, type LiveLease, leaseSessionId, parseLease } from "../model/lease";
import { type CliFs, createNodeCliFs } from "./cli-fs";

/** True when `pid` is a running process. */
export type PidLiveness = (pid: number) => boolean;

/** `process.kill(pid, 0)`: `ESRCH` is dead, `EPERM` is alive (another user's process). */
export function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "EPERM";
  }
}

/** `~/.kiro/session-leases` under `home`. */
export function leaseDir(home: string = homedir()): string {
  return join(home, ".kiro", "session-leases");
}

export interface LeaseReaderDeps {
  /** Default: `node:fs/promises` adapter. */
  fs?: CliFs;
  /** Default: `processIsAlive`. */
  isAlive?: PidLiveness;
  /** Default: `os.homedir()`. */
  home?: string;
  log?: CliLog;
}

export interface LeaseReader {
  /** Live CLI_Leases, sorted by Session_Id. Never throws. */
  scan(): Promise<LiveLease[]>;
}

interface CacheEntry {
  readonly mtimeMs: number;
  readonly size: number;
  readonly lease: LiveLease | null;
}

export function createLeaseReader(deps: LeaseReaderDeps = {}): LeaseReader {
  const fs = deps.fs ?? createNodeCliFs();
  const isAlive = deps.isAlive ?? processIsAlive;
  const dir = leaseDir(deps.home);
  const log = deps.log;
  const cache = new Map<string, CacheEntry>();
  let running: Promise<LiveLease[]> | null = null;

  async function readOne(name: string, sessionId: string): Promise<LiveLease | null> {
    const path = join(dir, name);
    let mtimeMs: number;
    let size: number;
    try {
      const st = await fs.lstat(path);
      if (!st.isFile) {
        cache.delete(name);
        return null;
      }
      mtimeMs = st.mtimeMs;
      size = st.size;
    } catch {
      cache.delete(name);
      return null;
    }
    const hit = cache.get(name);
    if (hit !== undefined && hit.mtimeMs === mtimeMs && hit.size === size) return hit.lease;

    let lease: LiveLease | null = null;
    if (size > LEASE_MAX_BYTES) {
      log?.debug("cli lease skipped: oversize", { sessionId });
    } else {
      try {
        const text = await fs.readCapped(path, LEASE_MAX_BYTES);
        if (text === null) log?.debug("cli lease skipped: oversize", { sessionId });
        else lease = parseLease(name, text);
      } catch {
        log?.debug("cli lease skipped: unreadable", { sessionId });
      }
    }
    cache.set(name, { mtimeMs, size, lease });
    return lease;
  }

  async function scanOnce(): Promise<LiveLease[]> {
    let entries: { name: string; isFile: boolean }[];
    try {
      entries = await fs.readDir(dir);
    } catch {
      cache.clear();
      return [];
    }
    const seen = new Set<string>();
    const out: LiveLease[] = [];
    for (const entry of entries) {
      const sessionId = leaseSessionId(entry.name);
      if (sessionId === null || !entry.isFile) continue;
      seen.add(entry.name);
      const lease = await readOne(entry.name, sessionId);
      if (lease !== null && isAlive(lease.pid)) {
        out.push({ sessionId: lease.sessionId, pid: lease.pid, parentPid: lease.parentPid });
      }
    }
    for (const name of [...cache.keys()]) if (!seen.has(name)) cache.delete(name);
    out.sort((a, b) => (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0));
    return out;
  }

  return {
    scan() {
      if (running !== null) return running;
      const current = scanOnce()
        .catch(() => [] as LiveLease[])
        .finally(() => {
          running = null;
        });
      running = current;
      return current;
    },
  };
}
