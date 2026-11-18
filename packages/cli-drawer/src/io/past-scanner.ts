/**
 * PastScanner (R5, R26.1, R26.2, R27.7, R27.8; design "PastScanner" with the
 * owner's cheaper scan rule, docs/spec-deviations.md 2026-11-18).
 *
 * `scan(limit, exclude, filter)` fills at most `limit` free Session_Slots with
 * the most recently closed CLI sessions:
 *
 * 1. `limit <= 0`: nothing is read at all.
 * 2. List the workspace directories of `~/.kiro/sessions` (real directories,
 *    not `cli`, not dot names; the hash is never computed, R5.1), then their
 *    `sess_*` entries that are real directories (a symlink is never followed,
 *    R27.8) and whose names pass `isSessionId` (R27.7).
 * 3. Drop the excluded Session_Ids (every CLI_Lease of the poll, so live
 *    sessions and Tangent_Childs) before any further read.
 * 4. `lstat` each directory and sort by its mtime, newest first (stat only).
 * 5. Newest first: `lstat` `<dir>/session.json` and classify it, read at most
 *    once per `(path, mtimeMs, size)`. Stop as soon as `limit` entries passed
 *    the classification and the workspace filter.
 *
 * The result is ordered by `lastModifiedAt`, newest first (R9.3). Never
 * throws. Titles and folders are never logged; Session_Ids only at debug.
 */
import { join } from "node:path";
import type { CliLog } from "../drawer/logging";
import { isSessionId } from "../model/ids";
import { classifySessionJson, comparePast, type PastEntry, type PastFacts, passesPastFilter } from "../model/past";
import { type CliFs, createNodeCliFs } from "./cli-fs";
import { SESSION_JSON_MAX_BYTES } from "./session-json";
import { isWorkspaceDirName, sessionsRoot } from "./session-locator";

/** Session_Dir name prefix of the v3 store. */
export const SESSION_DIR_PREFIX = "sess_";

export interface PastScannerDeps {
  /** Default: `node:fs/promises` adapter. */
  fs?: CliFs;
  /** Default: `os.homedir()`. */
  home?: string;
  log?: CliLog;
}

export interface PastScanner {
  /**
   * At most `limit` Past_CLI_Sessions, newest first. `exclude` holds the
   * Session_Ids that must never be listed (live leases). `filter` is the
   * optional `pastSessionsFolder` (R5.7).
   */
  scan(limit: number, exclude: ReadonlySet<string>, filter?: string): Promise<PastEntry[]>;
}

interface CacheEntry {
  readonly mtimeMs: number;
  readonly size: number;
  readonly facts: PastFacts | null;
}

interface Candidate {
  readonly sessionId: string;
  readonly dir: string;
  readonly mtimeMs: number;
}

export function createPastScanner(deps: PastScannerDeps = {}): PastScanner {
  const fs = deps.fs ?? createNodeCliFs();
  const root = sessionsRoot(deps.home);
  const log = deps.log;
  const cache = new Map<string, CacheEntry>();

  async function dirs(path: string): Promise<string[]> {
    try {
      return (await fs.readDir(path)).filter((e) => e.isDirectory === true).map((e) => e.name);
    } catch {
      return [];
    }
  }

  async function candidates(exclude: ReadonlySet<string>): Promise<Candidate[]> {
    const out: Candidate[] = [];
    const workspaces = (await dirs(root)).filter(isWorkspaceDirName).sort();
    for (const ws of workspaces) {
      const base = join(root, ws);
      for (const name of (await dirs(base)).sort()) {
        if (!name.startsWith(SESSION_DIR_PREFIX) || !isSessionId(name) || exclude.has(name)) continue;
        const dir = join(base, name);
        try {
          const st = await fs.lstat(dir);
          if (st.isDirectory !== true) continue;
          out.push({ sessionId: name, dir, mtimeMs: Number.isFinite(st.mtimeMs) ? st.mtimeMs : Number.NEGATIVE_INFINITY });
        } catch {
          // Gone since the listing.
        }
      }
    }
    // Newest directory first; the Session_Id breaks ties, so the order never depends on readdir.
    return out.sort((a, b) =>
      a.mtimeMs !== b.mtimeMs ? (a.mtimeMs > b.mtimeMs ? -1 : 1) : a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0,
    );
  }

  async function classify(c: Candidate): Promise<PastFacts | null> {
    const path = join(c.dir, "session.json");
    let mtimeMs: number;
    let size: number;
    try {
      const st = await fs.lstat(path);
      if (!st.isFile) {
        cache.delete(path);
        return null;
      }
      mtimeMs = st.mtimeMs;
      size = st.size;
    } catch {
      cache.delete(path);
      return null;
    }
    const hit = cache.get(path);
    if (hit !== undefined && hit.mtimeMs === mtimeMs && hit.size === size) return hit.facts;
    let facts: PastFacts | null = null;
    if (size <= SESSION_JSON_MAX_BYTES) {
      try {
        const text = await fs.readCapped(path, SESSION_JSON_MAX_BYTES);
        facts = text === null ? null : classifySessionJson(text, SESSION_JSON_MAX_BYTES);
      } catch {
        log?.debug("cli past scan: session.json unreadable", { sessionId: c.sessionId });
      }
    }
    cache.set(path, { mtimeMs, size, facts });
    return facts;
  }

  async function scan(limit: number, exclude: ReadonlySet<string>, filter?: string): Promise<PastEntry[]> {
    const want = Number.isFinite(limit) ? Math.floor(limit) : 0;
    if (want <= 0) return [];
    const found: PastEntry[] = [];
    const visited = new Set<string>();
    for (const c of await candidates(exclude)) {
      if (found.length >= want) break;
      visited.add(join(c.dir, "session.json"));
      const facts = await classify(c);
      if (facts === null || !passesPastFilter(facts, filter)) continue;
      found.push({ sessionId: c.sessionId, dir: c.dir, ...facts });
    }
    // Keep the cache to the files this scan looked at, so it cannot grow without bound.
    for (const path of cache.keys()) if (!visited.has(path)) cache.delete(path);
    return found.sort(comparePast);
  }

  return {
    scan(limit, exclude, filter) {
      return scan(limit, exclude, filter).catch(() => []);
    },
  };
}
