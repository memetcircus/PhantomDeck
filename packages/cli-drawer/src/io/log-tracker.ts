/**
 * Per-path incremental `messages.jsonl` reader (R6, R7.8, R7.9, R7.16,
 * R7.17; design "LogTracker").
 *
 * - One cache entry per absolute path `{ mtimeMs, size, offset, remainder,
 *   state }` (R6.6). Never one global value: a parent and each of its
 *   Tangent_Childs have their own entry, offset and state (R7.9, R7.16).
 * - Unchanged `mtimeMs` and `size`: no read. A grown file: only the bytes
 *   `[offset, size)` are read, in `LOG_CHUNK_BYTES` chunks with a yield
 *   between chunks. The last partial line waits in `remainder` as bytes, so a
 *   split inside a multi-byte character is safe (R6.5).
 * - A partial line over `LOG_LINE_MAX_BYTES` is dropped and the reader skips
 *   to the next newline (resync).
 * - A shrink, or the same size with a new `mtimeMs`, discards the entry and
 *   re-reads from the start (R6.7).
 * - A missing file, a non-regular file or a read error gives the empty state
 *   and drops the entry (R7.5).
 * - The caller passes only files of Session_Group members. It never passes a
 *   file of a past session (R6.8) or of an ignored Tangent_Dir (R7.17), and
 *   calls `retain` each poll so entries of ended sessions and of children
 *   that left their group are deleted.
 * - Logs no path and no line content (R28.2).
 */
import { basename, isAbsolute } from "node:path";
import type { CliLog } from "../drawer/logging";
import { EMPTY_LOG_STATE, type LogState, applyRecord, parseLine } from "../model/log-records";
import { type CliLogFs, createNodeCliFs } from "./cli-fs";
/** Design constants. */
export const LOG_CHUNK_BYTES = 256 * 1024;
export const LOG_LINE_MAX_BYTES = 1024 * 1024;
const NEWLINE = 0x0a;
export interface LogTrackerDeps {
  /** Default: `node:fs/promises` adapter. */
  fs?: CliLogFs;
  log?: CliLog;
  /** Chunk size of one read. Default `LOG_CHUNK_BYTES`. */
  chunkBytes?: number;
  /** Longest partial line kept in `remainder`. Default `LOG_LINE_MAX_BYTES`. */
  maxLineBytes?: number;
  /** Yield between chunks. Default: one `setImmediate` turn. */
  yieldNow?: () => Promise<void>;
}
export interface LogTracker {
  /** The state of the file at `path` (an absolute path). Never throws. */
  read(path: string): Promise<LogState>;
  /**
   * Fresh_Log_Read (R32.6): the poll's incremental read of each path, run now,
   * on the shared cache entry. A poll read of the same path that is already
   * running is awaited first, then the path is read again, so one path is
   * never read twice at once and the result sees bytes appended after that
   * poll's stat. Only absolute `messages.jsonl` paths are read, the files the
   * poll reads (R26.1); any other path gives the empty state. The states come
   * back in the order of `paths`. Never throws.
   */
  refresh(paths: readonly string[]): Promise<LogState[]>;
  /** Delete every entry whose path is not in `paths`. */
  retain(paths: Iterable<string>): void;
  /** Delete the entry of one path. */
  forget(path: string): void;
  /** Paths that have a cache entry, sorted. */
  tracked(): string[];
}
interface Entry {
  mtimeMs: number;
  size: number;
  offset: number;
  remainder: Uint8Array;
  /** True while the reader drops bytes up to the next newline after an over-cap line. */
  skipping: boolean;
  state: LogState;
}
const EMPTY_BYTES = new Uint8Array(0);
function freshEntry(): Entry {
  return { mtimeMs: 0, size: 0, offset: 0, remainder: EMPTY_BYTES, skipping: false, state: EMPTY_LOG_STATE };
}
function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b;
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}
export function createLogTracker(deps: LogTrackerDeps = {}): LogTracker {
  const fs = deps.fs ?? createNodeCliFs();
  const log = deps.log;
  const chunkBytes = Math.max(1, deps.chunkBytes ?? LOG_CHUNK_BYTES);
  const maxLineBytes = Math.max(1, deps.maxLineBytes ?? LOG_LINE_MAX_BYTES);
  const yieldNow = deps.yieldNow ?? (() => new Promise<void>((resolve) => setImmediate(resolve)));
  const decoder = new TextDecoder("utf-8");
  const cache = new Map<string, Entry>();
  const inFlight = new Map<string, Promise<LogState>>();
  /** Apply the complete lines of `bytes` to `e`; keep the partial tail. */
  function consume(e: Entry, bytes: Uint8Array): void {
    const buf = e.skipping ? bytes : concat(e.remainder, bytes);
    let start = 0;
    let state = e.state;
    for (let i = buf.indexOf(NEWLINE); i !== -1; i = buf.indexOf(NEWLINE, start)) {
      if (e.skipping) e.skipping = false;
      else {
        const r = parseLine(decoder.decode(buf.subarray(start, i)));
        if (r !== null) state = applyRecord(state, r);
      }
      start = i + 1;
    }
    e.state = state;
    if (e.skipping) {
      e.remainder = EMPTY_BYTES;
      return;
    }
    const tail = buf.subarray(start);
    if (tail.length > maxLineBytes) {
      log?.debug("cli messages.jsonl line over cap skipped");
      e.remainder = EMPTY_BYTES;
      e.skipping = true;
    } else {
      e.remainder = tail.slice();
    }
  }
  async function readOnce(path: string): Promise<LogState> {
    let st: Awaited<ReturnType<CliLogFs["lstat"]>>;
    try {
      st = await fs.lstat(path);
    } catch {
      cache.delete(path);
      return EMPTY_LOG_STATE;
    }
    if (!st.isFile) {
      cache.delete(path);
      return EMPTY_LOG_STATE;
    }
    const hit = cache.get(path);
    if (hit !== undefined && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.state;
    const rewritten = hit !== undefined && (st.size < hit.offset || (st.size === hit.size && st.mtimeMs !== hit.mtimeMs));
    const base = hit === undefined || rewritten ? freshEntry() : hit;
    // Work on a copy, so a failed read leaves no half-applied entry.
    const e: Entry = { ...base };
    let pos = e.offset;
    try {
      while (pos < st.size) {
        const bytes = await fs.readRange(path, pos, Math.min(chunkBytes, st.size - pos));
        if (bytes.length === 0) break;
        consume(e, bytes);
        pos += bytes.length;
        if (pos < st.size) await yieldNow();
      }
    } catch {
      cache.delete(path);
      log?.debug("cli messages.jsonl unreadable");
      return EMPTY_LOG_STATE;
    }
    // A short read (the file shrank while reading) records the size reached;
    // the next poll sees the shrink or the growth.
    e.offset = pos;
    e.size = pos < st.size ? pos : st.size;
    e.mtimeMs = st.mtimeMs;
    cache.set(path, e);
    return e.state;
  }
  function read(path: string): Promise<LogState> {
    if (!isAbsolute(path)) return Promise.resolve(EMPTY_LOG_STATE);
    const running = inFlight.get(path);
    if (running !== undefined) return running;
    const p = readOnce(path)
      .catch(() => EMPTY_LOG_STATE)
      .finally(() => inFlight.delete(path));
    inFlight.set(path, p);
    return p;
  }
  async function refreshOne(path: string): Promise<LogState> {
    if (!isAbsolute(path) || basename(path) !== "messages.jsonl") return EMPTY_LOG_STATE;
    // Wait for every read already running on this path, then read once more.
    for (let running = inFlight.get(path); running !== undefined; running = inFlight.get(path)) {
      await running.catch(() => EMPTY_LOG_STATE);
    }
    return read(path);
  }
  return {
    read,
    refresh(paths) {
      return Promise.all([...paths].map(refreshOne));
    },
    retain(paths) {
      const keep = new Set(paths);
      for (const path of [...cache.keys()]) if (!keep.has(path)) cache.delete(path);
    },
    forget(path) {
      cache.delete(path);
    },
    tracked() {
      return [...cache.keys()].sort();
    },
  };
}
