/**
 * Real-world pieces for session health polling (R9.7, R11.7, R12.7).
 * `createHealthWiring` assembles the core locator, reader and poller from injected ports, so the
 * plugin entry stays thin and the wiring is testable without the Stream Deck SDK.
 * `nodeHealthFs` is the only place here that touches the disk. It never logs and never returns
 * more than the bytes the reader asks for.
 */
import { closeSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  createHealthPoller,
  createHealthReader,
  createSessionLocator,
  DEFAULT_POLL_INTERVAL_MS,
} from "@phantomdeck/core";
import type {
  FileStat,
  HealthFs,
  HealthPoller,
  Logger,
  HealthReader,
  LocatorFs,
  PollTimer,
  SessionLocator,
  PollerStore,
  Thresholds,
} from "@phantomdeck/core";

/** Sessions root of Kiro, shared by the IDE and the CLI v3 store. */
export function defaultSessionsRoot(): string {
  return join(homedir(), ".kiro", "sessions");
}

export type HealthWiringFs = HealthFs & LocatorFs;

/** File-system port over `node:fs`. Every failure becomes `null` or an empty read. */
export function createNodeHealthFs(): HealthWiringFs {
  const stat = (path: string): FileStat | null => {
    try {
      const st = statSync(path, { throwIfNoEntry: false });
      return st && st.isFile() ? { mtimeMs: st.mtimeMs, size: st.size } : null;
    } catch {
      return null;
    }
  };
  return {
    stat,
    listDir(path: string): string[] | null {
      try {
        return readdirSync(path);
      } catch {
        return null;
      }
    },
    read(path: string, offset: number, length: number): Uint8Array {
      const fd = openSync(path, "r");
      try {
        const buf = Buffer.alloc(length);
        const n = readSync(fd, buf, 0, length, offset);
        return buf.subarray(0, n);
      } finally {
        closeSync(fd);
      }
    },
  };
}

/** Timer port over the global timers. The interval is unref'd so it never keeps the process alive. */
export function createNodeTimer(): PollTimer {
  return {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
    setInterval: (fn, ms) => {
      const handle = setInterval(fn, ms);
      handle.unref();
      return handle;
    },
    clearInterval: (h) => clearInterval(h as NodeJS.Timeout),
  };
}

export interface HealthWiringOptions {
  store: PollerStore;
  fs: HealthWiringFs;
  /** Sessions root. Injected so tests never touch the real home directory. */
  root: string;
  timer: PollTimer;
  now: () => number;
  /** Always `config.thresholds` in the plugin (so `~/.config/phantomdeck/config.json` can lower them). */
  thresholds: Readonly<Thresholds>;
  logger: Logger;
  intervalMs?: number;
  /** Shared with the Stats controller, so both read through one per-path cache. Built here when absent. */
  sources?: HealthSources;
}

export interface HealthSources {
  locator: SessionLocator;
  reader: HealthReader;
}

/** One locator and one reader for the plugin: the health poller and the Stats drawer share them. */
export function createHealthSources(opts: Pick<HealthWiringOptions, "fs" | "root" | "now" | "logger">): HealthSources {
  return {
    locator: createSessionLocator({ fs: opts.fs, root: opts.root, now: opts.now, logger: opts.logger }),
    reader: createHealthReader(opts.fs),
  };
}

/**
 * Builds the poller. Call `onSnapshot` from the store's `onChange`. The poller polls only while
 * `workActive`, reads once right after WORK_START, sends ACTIVITY when the file grows and applies
 * the mood only while working.
 */
export function createHealthWiring(opts: HealthWiringOptions): HealthPoller {
  const { fs, logger } = opts;
  const { locator, reader } = opts.sources ?? createHealthSources(opts);
  return createHealthPoller({
    store: opts.store,
    locator,
    reader,
    stat: fs.stat,
    timer: opts.timer,
    intervalMs: opts.intervalMs ?? DEFAULT_POLL_INTERVAL_MS,
    thresholds: opts.thresholds,
    logger,
  });
}
