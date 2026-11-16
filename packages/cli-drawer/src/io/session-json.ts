/**
 * `session.json` reader (R5, R7.9, R7.11, R7.16, R26.1, R27.8; design
 * "SessionLocator and session.json reader").
 *
 * - Reads `<Session_Dir>/session.json` at most once per `(path, mtimeMs, size)`.
 *   While the file is unchanged a call costs one `lstat` (R7.16, R26.1).
 * - Refuses files over `SESSION_JSON_MAX_BYTES` and anything that is not a
 *   regular file (a symlink is never followed, R27.8).
 * - Keeps only `title`, `lastModifiedAt`, `workspacePaths[0]` (as `folder`),
 *   `modelId`, `parentSessionId` (only a valid Session_Id, else null) and
 *   whether `_meta.kiro.executionTarget` is an object (`hasMarker`).
 * - A missing, unreadable, oversize or malformed file gives null, which the
 *   caller treats as `parentSessionId` null: the lease stays a
 *   Live_CLI_Session until a readable file says otherwise.
 * - Logs only at debug, only the Session_Id, once per path and cause while
 *   the file is unchanged. Title and folder are never logged (R28.3).
 */
import { basename, join } from "node:path";
import type { CliLog } from "../drawer/logging";
import { isSessionId } from "../model/ids";
import { type CliFs, createNodeCliFs } from "./cli-fs";

/** Design constants: all 583 files on the owner's disk were below 16 KiB. */
export const SESSION_JSON_MAX_BYTES = 64 * 1024;

/** The facts kept from one `session.json`. */
export interface SessionJsonFacts {
  readonly title: string | null;
  readonly lastModifiedAt: string | null;
  /** `workspacePaths[0]`. */
  readonly folder: string | null;
  readonly modelId: string | null;
  /** A string that passes `isSessionId`, else null. */
  readonly parentSessionId: string | null;
  /** True when `_meta.kiro.executionTarget` is a non-null, non-array object. */
  readonly hasMarker: boolean;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** Pure parse of `session.json` text. Null for oversize, non-JSON or non-object text. */
export function parseSessionJson(text: string, maxBytes: number = SESSION_JSON_MAX_BYTES): SessionJsonFacts | null {
  if (Buffer.byteLength(text, "utf8") > maxBytes) return null;
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(doc)) return null;
  const paths = doc.workspacePaths;
  const meta = doc._meta;
  const kiro = isObject(meta) ? meta.kiro : undefined;
  const target = isObject(kiro) ? kiro.executionTarget : undefined;
  return {
    title: str(doc.title),
    lastModifiedAt: str(doc.lastModifiedAt),
    folder: Array.isArray(paths) ? str(paths[0]) : null,
    modelId: str(doc.modelId),
    parentSessionId: isSessionId(doc.parentSessionId) ? doc.parentSessionId : null,
    hasMarker: isObject(target),
  };
}

export interface SessionJsonReaderDeps {
  /** Default: `node:fs/promises` adapter. */
  fs?: CliFs;
  log?: CliLog;
}

export interface SessionJsonReader {
  /** Facts of `<dir>/session.json`, or null when it is missing or unusable. Never throws. */
  readSessionJson(dir: string): Promise<SessionJsonFacts | null>;
}

interface CacheEntry {
  readonly mtimeMs: number;
  readonly size: number;
  readonly facts: SessionJsonFacts | null;
}

export function createSessionJsonReader(deps: SessionJsonReaderDeps = {}): SessionJsonReader {
  const fs = deps.fs ?? createNodeCliFs();
  const log = deps.log;
  const cache = new Map<string, CacheEntry>();

  function skipped(dir: string, cause: string): void {
    const id = basename(dir);
    log?.debug(`cli session.json skipped: ${cause}`, isSessionId(id) ? { sessionId: id } : undefined);
  }

  async function readOnce(dir: string): Promise<SessionJsonFacts | null> {
    const path = join(dir, "session.json");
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
    let facts: SessionJsonFacts | null = null;
    if (size > SESSION_JSON_MAX_BYTES) {
      skipped(dir, "oversize");
    } else {
      try {
        const text = await fs.readCapped(path, SESSION_JSON_MAX_BYTES);
        if (text === null) skipped(dir, "oversize");
        else {
          facts = parseSessionJson(text);
          if (facts === null) skipped(dir, "malformed");
        }
      } catch {
        skipped(dir, "unreadable");
      }
    }
    cache.set(path, { mtimeMs, size, facts });
    return facts;
  }

  return {
    readSessionJson(dir) {
      return readOnce(dir).catch(() => null);
    },
  };
}
