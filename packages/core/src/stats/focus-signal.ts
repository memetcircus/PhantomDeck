/**
 * Focused session tab (Stats, spike `docs/spikes/phase2-session-tab-signal.md`, confirmed on Kiro 1.4.178).
 * Kiro IDE writes the focused session id to the workspace `state.vscdb` (SQLite `ItemTable`, key
 * `kiro.kiroAgent`, flat JSON key `"sessionPanels.focused"`). This is undocumented internal state:
 * every failure means "unavailable" and the caller falls back to its older rule.
 * The db is read through macOS `/usr/bin/sqlite3` (execFile, no shell, fixed arguments, read-only),
 * and only when the file's mtime or size changed. Ids and titles are never logged above debug level.
 */
import type { Logger } from "../logger";
import { isValidSessionId } from "../work/session-id";

/** Same shape as `FileStat` in the health reader. */
export interface FocusFileStat {
  mtimeMs: number;
  size: number;
}

export interface FocusFs {
  /** Entry names of a directory, or null when it cannot be read. */
  listDir(path: string): string[] | null;
  /** Null when the file does not exist or cannot be read. */
  stat(path: string): FocusFileStat | null;
  /** Text of a small file, or null when it cannot be read. */
  readText(path: string): string | null;
}

/** Runs a program without a shell. Resolves with stdout; rejects on a non-zero exit, timeout or missing binary. */
export type FocusExec = (file: string, args: readonly string[], options: { timeout: number; maxBuffer: number }) => Promise<string>;

export interface FocusSignal {
  /** Last known focused session id, or null when unavailable. Does no IO. */
  current(): string | null;
  /**
   * Checks the db for `cwd` (the last hook cwd, or null) and queries only if its mtime or size changed.
   * Resolves with true when `current()` changed.
   */
  poll(cwd: string | null): Promise<boolean>;
}

export const SQLITE_BINARY = "/usr/bin/sqlite3";
/** Fixed query. The db path is the only variable argument. */
export const FOCUS_SQL = "SELECT value FROM ItemTable WHERE key='kiro.kiroAgent'";
export const FOCUS_QUERY_ARGS_BEFORE_PATH: readonly string[] = ["-readonly", "-cmd", ".timeout 500"];
export const FOCUS_EXEC_TIMEOUT_MS = 1000;
/** The value is about 1.2 KB; anything over this is rejected. */
export const FOCUS_MAX_OUTPUT_BYTES = 256 * 1024;
export const FOCUS_RESCAN_MS = 30_000;
const FOCUS_KEY = "sessionPanels.focused";
const DB_NAME = "state.vscdb";
const MAX_WORKSPACE_JSON_BYTES = 64 * 1024;

export interface FocusSignalOptions {
  fs: FocusFs;
  exec: FocusExec;
  /** `~/Library/Application Support/Kiro/User/workspaceStorage`. */
  storageRoot: string;
  now: () => number;
  logger?: Logger;
  /** Minimum time between rescans of the workspace folders. Default 30 s. */
  rescanMs?: number;
}

/** True only for `<storageRoot>/<one directory name>/state.vscdb`. */
export function isValidDbPath(storageRoot: string, path: string): boolean {
  const root = storageRoot.endsWith("/") ? storageRoot : `${storageRoot}/`;
  if (!root.startsWith("/") || !path.startsWith(root)) return false;
  const parts = path.slice(root.length).split("/");
  return parts.length === 2 && parts[1] === DB_NAME && isSafeSegment(parts[0]!);
}

function isSafeSegment(name: string): boolean {
  return name.length > 0 && name !== "." && name !== ".." && !name.includes("\0") && !name.includes("/");
}

/** `file:///a/b%20c` to `/a/b c`, or null when it is not a file URI. */
function folderPath(uri: unknown): string | null {
  if (typeof uri !== "string") return null;
  try {
    const url = new URL(uri);
    if (url.protocol !== "file:") return null;
    const path = decodeURIComponent(url.pathname).replace(/\/+$/, "");
    return path === "" ? null : path;
  } catch {
    return null;
  }
}

/** Parses the `kiro.kiroAgent` value. Returns a valid session id or null. */
export function parseFocusedSession(output: string): string | null {
  try {
    const value: unknown = JSON.parse(output.trim());
    if (value === null || typeof value !== "object") return null;
    const id = (value as Record<string, unknown>)[FOCUS_KEY];
    return isValidSessionId(id) ? id : null;
  } catch {
    return null;
  }
}

export interface Workspace {
  folder: string;
  db: string;
  mtimeMs: number;
}
/** Workspace folders under `root` (no trailing slash) that have a `workspace.json` folder and a `state.vscdb`. */
export function scanWorkspaces(fs: FocusFs, root: string): Workspace[] {
  const found: Workspace[] = [];
  for (const name of fs.listDir(root) ?? []) {
    if (!isSafeSegment(name)) continue;
    const text = fs.readText(`${root}/${name}/workspace.json`);
    if (text === null || text.length > MAX_WORKSPACE_JSON_BYTES) continue;
    let folder: string | null = null;
    try {
      folder = folderPath((JSON.parse(text) as { folder?: unknown } | null)?.folder);
    } catch {
      folder = null;
    }
    const db = `${root}/${name}/${DB_NAME}`;
    const st = folder === null ? null : fs.stat(db);
    if (folder !== null && st !== null) found.push({ folder, db, mtimeMs: st.mtimeMs });
  }
  return found;
}
/** Parses `sessionPanels.entries` and `sessionPanels.focused` of the `kiro.kiroAgent` value, or null. */
export function parseSessionPanels(output: string): { focused: string | null; entries: Array<{ id: string; location: string }> } | null {
  try {
    const value: unknown = JSON.parse(output.trim());
    if (value === null || typeof value !== "object") return null;
    const rec = value as Record<string, unknown>;
    const raw = rec["sessionPanels.entries"];
    if (!Array.isArray(raw)) return null;
    const entries: Array<{ id: string; location: string }> = [];
    for (const e of raw) {
      const o = e as { id?: unknown; location?: unknown } | null;
      if (o && isValidSessionId(o.id) && typeof o.location === "string") entries.push({ id: o.id, location: o.location });
    }
    const focused = rec[FOCUS_KEY];
    return { focused: isValidSessionId(focused) ? focused : null, entries };
  } catch {
    return null;
  }
}
export function createFocusSignal(opts: FocusSignalOptions): FocusSignal {
  const { fs, exec, storageRoot, now, logger } = opts;
  const rescanMs = opts.rescanMs ?? FOCUS_RESCAN_MS;
  const root = storageRoot.replace(/\/+$/, "");
  const byCwd = new Map<string, string>();
  let workspaces: Workspace[] = [];
  let scannedAt: number | null = null;
  let newestDb: string | null = null;
  let seen: { db: string; sig: string } | null = null;
  let value: string | null = null;

  function scan(): void {
    scannedAt = now();
    workspaces = scanWorkspaces(fs, root);
    // shortcut: newest mtime is judged at scan time, so with several Kiro windows and no known cwd it can lag by up to the rescan interval.
    newestDb = workspaces.reduce<Workspace | null>((best, w) => (best === null || w.mtimeMs > best.mtimeMs ? w : best), null)?.db ?? null;
  }

  function matchCwd(cwd: string): string | null {
    const path = cwd.replace(/\/+$/, "");
    let best: Workspace | null = null;
    for (const w of workspaces) {
      if ((path === w.folder || path.startsWith(`${w.folder}/`)) && (best === null || w.folder.length > best.folder.length)) best = w;
    }
    return best?.db ?? null;
  }

  const due = (): boolean => scannedAt === null || now() - scannedAt >= rescanMs;

  function resolveDb(cwd: string | null): string | null {
    if (cwd !== null) {
      const cached = byCwd.get(cwd);
      if (cached !== undefined && fs.stat(cached) !== null) return cached;
      byCwd.delete(cwd);
      let db = matchCwd(cwd);
      if (db === null && due()) {
        scan();
        db = matchCwd(cwd);
      }
      if (db !== null) {
        byCwd.set(cwd, db);
        return db;
      }
    }
    if (due()) scan();
    return newestDb;
  }

  async function query(db: string): Promise<string | null> {
    if (!isValidDbPath(root, db)) return null;
    const out = await exec(SQLITE_BINARY, [...FOCUS_QUERY_ARGS_BEFORE_PATH, db, FOCUS_SQL], {
      timeout: FOCUS_EXEC_TIMEOUT_MS,
      maxBuffer: FOCUS_MAX_OUTPUT_BYTES,
    });
    return out.length > FOCUS_MAX_OUTPUT_BYTES ? null : parseFocusedSession(out);
  }

  function set(next: string | null): boolean {
    const changed = next !== value;
    value = next;
    return changed;
  }

  return {
    current: () => value,
    async poll(cwd) {
      const db = resolveDb(cwd);
      const st = db === null ? null : fs.stat(db);
      if (db === null || st === null) {
        seen = null;
        return set(null);
      }
      const wal = fs.stat(`${db}-wal`);
      const sig = `${st.mtimeMs}:${st.size}:${wal?.mtimeMs ?? 0}:${wal?.size ?? 0}`;
      if (seen !== null && seen.db === db && seen.sig === sig) return false;
      try {
        const id = await query(db);
        seen = { db, sig };
        return set(id);
      } catch (error) {
        // Busy, timeout or missing binary: unavailable. Retry on the next poll.
        seen = null;
        logger?.debug(`focus signal unavailable: ${(error as { code?: unknown } | null)?.code ?? "error"}`);
        return set(null);
      }
    },
  };
}

/** One workspace's session tab state (`sessionPanels.*`). `workspace` is the db path, `folder` the workspace folder (set by `list`). */
export interface PanelState {
  workspace: string;
  folder?: string;
  focused: string | null;
  entries: Array<{ id: string; location: string }>;
}
export interface SessionPanelsReader {
  /** Every Kiro workspace state, rescanned on each call. Workspaces that cannot be read are left out. */
  list(): Promise<PanelState[]>;
  /** One workspace again (a db path from `list`), or null. */
  read(workspace: string): Promise<PanelState | null>;
}
/** Reads the tab list through the same read-only sqlite3 call as the focus signal. Undocumented state: callers treat any failure as unavailable. */
export function createSessionPanelsReader(opts: Pick<FocusSignalOptions, "fs" | "exec" | "storageRoot">): SessionPanelsReader {
  const root = opts.storageRoot.replace(/\/+$/, "");
  async function read(db: string): Promise<PanelState | null> {
    if (!isValidDbPath(root, db)) return null;
    try {
      const out = await opts.exec(SQLITE_BINARY, [...FOCUS_QUERY_ARGS_BEFORE_PATH, db, FOCUS_SQL], {
        timeout: FOCUS_EXEC_TIMEOUT_MS,
        maxBuffer: FOCUS_MAX_OUTPUT_BYTES,
      });
      const parsed = out.length > FOCUS_MAX_OUTPUT_BYTES ? null : parseSessionPanels(out);
      return parsed === null ? null : { workspace: db, ...parsed };
    } catch {
      return null;
    }
  }
  return {
    read,
    async list() {
      const all = await Promise.all(
        scanWorkspaces(opts.fs, root).map(async (w): Promise<PanelState | null> => {
          const state = await read(w.db);
          return state === null ? null : { ...state, folder: w.folder };
        }),
      );
      return all.filter((s): s is PanelState => s !== null);
    },
  };
}
