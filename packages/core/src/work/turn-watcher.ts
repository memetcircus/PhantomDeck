/**
 * Fallback working signal from the turn records in `messages.jsonl`.
 * Spec sessions in Kiro IDE do not send the `UserPromptSubmit` hook, so the hook path alone never shows the
 * working screen for them. Every session writes `turn_start` at prompt time and `turn_end` when the turn ends
 * (both carry `payload.turnId`), so an open turn is a `turn_start` with no later `turn_end` of the same id.
 *
 * Each newly open turn is reported once through `onStart`, and the end of the last open turn once through
 * `onEnd`. A turn is never reported twice, so the Stop key's release is not undone by the next poll.
 * Only files modified within `activeWindowMs` are read, so a turn left open by a crash is ignored.
 * Sessions whose `session.json` carries `_meta.kiro.executionTarget` (terminal sessions) are skipped, and so are sessions the injected `isExcludedSession` matches.
 * This module never logs and never returns file contents.
 */
import type { FileStat } from "../health/reader";

/** File-system port. Tests inject a fake. */
export interface TurnWatcherFs {
  listDir(path: string): string[] | null;
  stat(path: string): FileStat | null;
  read(path: string, offset: number, length: number): Uint8Array;
}

export interface TurnWatcherOptions {
  fs: TurnWatcherFs;
  /** Sessions root, for example `~/.kiro/sessions`. */
  root: string;
  now: () => number;
  /** A turn opened in session `id` (the `sess_*` directory name). */
  onStart: (id: string) => void;
  /** The last open turn of session `id` ended. */
  onEnd: (id: string) => void;
  /** Parsed `session.json` of a session to skip like a terminal session (the surface supplies the rule). */
  isExcludedSession?: (sessionJson: unknown) => boolean;
  /** Only `messages.jsonl` files modified within this window are read. Default 60 s. */
  activeWindowMs?: number;
  /** Bytes read from the end of a file seen for the first time. Default 256 KiB. */
  tailBytes?: number;
  /** Upper bound for one read call. Default 1 MiB. */
  maxReadBytes?: number;
}

export interface TurnWatcher {
  /** One scan of the sessions root. Never throws. */
  poll(): void;
}

export const DEFAULT_TURN_ACTIVE_WINDOW_MS = 60_000;
export const DEFAULT_TURN_TAIL_BYTES = 256 * 1024;
export const DEFAULT_TURN_POLL_INTERVAL_MS = 2000;
const MAX_READ_BYTES = 1024 * 1024;
const MAX_SESSION_JSON_BYTES = 256 * 1024;
const REPORTED_LIMIT = 64;
const NEWLINE = 0x0a;
const decoder = new TextDecoder("utf-8");

interface Entry {
  /** The `sess_*` directory name, for `onEnd` when the file disappears. */
  id: string;
  offset: number;
  remainder: Uint8Array;
  /** The first line after a tail seek may be partial and is dropped. */
  dropFirst: boolean;
  open: Set<string>;
  /** Turn ids already reported through `onStart`, oldest first. */
  reported: string[];
  /** True after `onStart` until the matching `onEnd`. */
  active: boolean;
}

function join(...parts: string[]): string {
  return parts.join("/").replace(/\/{2,}/g, "/");
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b;
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/** `turn_start` or `turn_end` with its turn id, or null for any other line. */
export function parseTurnLine(line: string): { kind: "start" | "end"; turnId: string } | null {
  if (!line.includes('"turn_')) return null;
  try {
    const record: unknown = JSON.parse(line);
    if (record === null || typeof record !== "object") return null;
    const payload = (record as Record<string, unknown>).payload;
    if (payload === null || typeof payload !== "object") return null;
    const { type, turnId } = payload as Record<string, unknown>;
    if (typeof turnId !== "string" || turnId.length === 0) return null;
    if (type === "turn_start") return { kind: "start", turnId };
    if (type === "turn_end") return { kind: "end", turnId };
    return null;
  } catch {
    return null;
  }
}

export function createTurnWatcher(opts: TurnWatcherOptions): TurnWatcher {
  const { fs, root, now, onStart, onEnd } = opts;
  const activeWindowMs = opts.activeWindowMs ?? DEFAULT_TURN_ACTIVE_WINDOW_MS;
  const tailBytes = Math.max(0, opts.tailBytes ?? DEFAULT_TURN_TAIL_BYTES);
  const step = Math.max(1, Math.floor(opts.maxReadBytes ?? MAX_READ_BYTES));
  const entries = new Map<string, Entry>();
  /** Directory path to "skip" verdict, cached once `session.json` was read. */
  const skipCache = new Map<string, boolean>();

  function readWhole(path: string, size: number): string | null {
    if (size > MAX_SESSION_JSON_BYTES) return null;
    let buf: Uint8Array = new Uint8Array(0);
    while (buf.length < size) {
      const bytes = fs.read(path, buf.length, Math.min(step, size - buf.length));
      if (bytes.length === 0) break;
      buf = concat(buf, bytes);
    }
    return buf.length === size ? decoder.decode(buf) : null;
  }

  function skipped(dirPath: string): boolean {
    const hit = skipCache.get(dirPath);
    if (hit !== undefined) return hit;
    const path = join(dirPath, "session.json");
    const st = fs.stat(path);
    if (!st) return false;
    let skip = false;
    try {
      const text = readWhole(path, st.size);
      if (text === null) return false;
      const value: unknown = JSON.parse(text);
      const meta = (value as { _meta?: { kiro?: { executionTarget?: unknown } } } | null)?._meta;
      skip = (meta?.kiro?.executionTarget !== undefined && meta.kiro.executionTarget !== null) || opts.isExcludedSession?.(value) === true;
    } catch {
      return false;
    }
    skipCache.set(dirPath, skip);
    return skip;
  }

  function consume(e: Entry, bytes: Uint8Array): void {
    const buf = concat(e.remainder, bytes);
    const lastNl = buf.lastIndexOf(NEWLINE);
    if (lastNl < 0) {
      e.remainder = buf;
      return;
    }
    const lines = decoder.decode(buf.subarray(0, lastNl + 1)).split("\n");
    if (e.dropFirst) {
      lines.shift();
      e.dropFirst = false;
    }
    for (const line of lines) {
      const turn = parseTurnLine(line);
      if (turn === null) continue;
      if (turn.kind === "start") e.open.add(turn.turnId);
      else e.open.delete(turn.turnId);
    }
    e.remainder = buf.slice(lastNl + 1);
  }

  function report(id: string, e: Entry): void {
    let newest: string | null = null;
    for (const turnId of e.open) newest = turnId;
    if (newest !== null && !e.reported.includes(newest)) {
      e.reported.push(newest);
      if (e.reported.length > REPORTED_LIMIT) e.reported.shift();
      e.active = true;
      onStart(id);
    } else if (newest === null && e.active) {
      e.active = false;
      onEnd(id);
    }
  }

  function pollFile(id: string, path: string, st: FileStat): void {
    let e = entries.get(path);
    if (!e || st.size < e.offset) {
      const offset = Math.max(0, st.size - tailBytes);
      e = { id, offset, remainder: new Uint8Array(0), dropFirst: offset > 0, open: new Set(), reported: e?.reported ?? [], active: e?.active ?? false };
      entries.set(path, e);
    }
    try {
      while (e.offset < st.size) {
        const bytes = fs.read(path, e.offset, Math.min(step, st.size - e.offset));
        if (bytes.length === 0) break;
        consume(e, bytes);
        e.offset += bytes.length;
      }
    } catch {
      // Keep what was parsed; the next poll retries from `offset`.
    }
    report(id, e);
  }

  /**
   * Crew helper sessions (title and summary runs) write `turn_start`, end the turn and delete their whole
   * directory within about 12 s. The `turn_end` can vanish with the directory before a poll reads it, and no
   * Stop hook follows, so a reported turn whose file is gone counts as ended.
   * shortcut: a file that is only briefly unreadable also ends the turn; the next write reports it again.
   */
  function endVanished(): void {
    for (const [path, e] of entries) {
      if (fs.stat(path) !== null) continue;
      entries.delete(path);
      if (e.active) onEnd(e.id);
    }
  }
  return {
    poll(): void {
      const t = now();
      try {
        for (const ws of fs.listDir(root) ?? []) {
          if (ws.startsWith(".")) continue;
          const wsPath = join(root, ws);
          for (const dir of fs.listDir(wsPath) ?? []) {
            if (!dir.startsWith("sess_")) continue;
            const dirPath = join(wsPath, dir);
            const path = join(dirPath, "messages.jsonl");
            const st = fs.stat(path);
            if (!st) continue;
            // A file that went quiet keeps its entry, so an end written later is still read.
            if (t - st.mtimeMs > activeWindowMs && !entries.has(path)) continue;
            if (skipped(dirPath)) continue;
            pollFile(dir, path, st);
          }
        }
        endVanished();
      } catch {
        // A failed scan is retried on the next poll.
      }
    },
  };
}
