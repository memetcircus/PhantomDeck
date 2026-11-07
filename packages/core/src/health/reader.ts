/**
 * Incremental reader for `messages.jsonl` (R11.4, R11.6, R30.6).
 * One cache entry per absolute path. Only appended bytes are read, in capped chunks.
 * This module never logs and never returns file contents.
 */
import { parseChunk } from "./parser";

export interface FileStat {
  mtimeMs: number;
  size: number;
}

/** File-system port. Tests inject a fake. */
export interface HealthFs {
  /** Returns null when the file does not exist or cannot be read. */
  stat(path: string): FileStat | null;
  /** Reads up to `length` bytes starting at `offset`. May return fewer at end of file. */
  read(path: string, offset: number, length: number): Uint8Array;
}

export interface SessionHealth {
  /** Last contextUsage percentage, or null if none was seen. */
  usage: number | null;
  media: number;
}

export interface HealthReader {
  /** Returns the file's health, or null if the file is missing. */
  read(path: string): SessionHealth | null;
}

/** Upper bound for one read call, so work and memory per step stay bounded. */
export const MAX_READ_BYTES = 1024 * 1024;

const NEWLINE = 0x0a;
const decoder = new TextDecoder("utf-8");

interface Entry {
  mtimeMs: number;
  size: number;
  /** Bytes consumed from the file so far (complete lines plus remainder). */
  offset: number;
  /** Trailing bytes after the last newline. Kept as bytes so UTF-8 sequences are never split. */
  remainder: Uint8Array;
  usage: number | null;
  media: number;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b;
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function freshEntry(stat: FileStat): Entry {
  return { mtimeMs: stat.mtimeMs, size: 0, offset: 0, remainder: new Uint8Array(0), usage: null, media: 0 };
}

export function createHealthReader(fs: HealthFs, maxReadBytes: number = MAX_READ_BYTES): HealthReader {
  const cache = new Map<string, Entry>();
  const step = Math.max(1, Math.floor(maxReadBytes));

  function snapshot(e: Entry): SessionHealth {
    return { usage: e.usage, media: e.media };
  }

  function consume(e: Entry, bytes: Uint8Array): void {
    const buf = concat(e.remainder, bytes);
    const lastNl = buf.lastIndexOf(NEWLINE);
    if (lastNl < 0) {
      e.remainder = buf;
      return;
    }
    const parsed = parseChunk(decoder.decode(buf.subarray(0, lastNl + 1)));
    if (parsed.usage !== null) e.usage = parsed.usage;
    e.media += parsed.media;
    e.remainder = buf.slice(lastNl + 1);
  }

  return {
    read(path: string): SessionHealth | null {
      const stat = fs.stat(path);
      if (!stat) {
        cache.delete(path);
        return null;
      }

      let e = cache.get(path);
      if (e && e.mtimeMs === stat.mtimeMs && e.size === stat.size) return snapshot(e);

      // Truncation or first sight: start over.
      if (!e || stat.size < e.offset) {
        e = freshEntry(stat);
        cache.set(path, e);
      }

      try {
        while (e.offset < stat.size) {
          const want = Math.min(step, stat.size - e.offset);
          const bytes = fs.read(path, e.offset, want);
          if (bytes.length === 0) break;
          consume(e, bytes);
          e.offset += bytes.length;
        }
      } catch {
        // Keep what was parsed so far; the next call retries from `offset`.
        return snapshot(e);
      }

      // Record the stat only when fully caught up, so a short read is retried.
      if (e.offset >= stat.size) {
        e.mtimeMs = stat.mtimeMs;
        e.size = stat.size;
      }
      return snapshot(e);
    },
  };
}
