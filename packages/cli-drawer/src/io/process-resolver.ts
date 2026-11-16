/**
 * ProcessResolver (R4, R26.4, R26.5, R27.2; design "ProcessResolver"): the
 * Session_TTY of each Live_CLI_Session, from one process-table read.
 *
 * - The read is `/bin/ps -axo pid=,ppid=,tty=,comm=` through the `exec`
 *   wrapper: an argument array, no shell, 3000 ms timeout, 4 MiB output cap.
 * - Single flight: at most one `ps` runs at a time. A call during a running
 *   read waits for that read instead of starting another (R26.5).
 * - Results are cached per `(sessionId, pid)`. A `ps` read runs only when a
 *   pair is new, or when an unresolved pair (no Owning_Process or no tty) is
 *   due for a retry, at most every `PS_RETRY_MS`.
 * - A failed read keeps every cached result. Pairs that needed the read stay
 *   unresolved and are retried after `PS_RETRY_MS`. The failure logs one
 *   warning per `PS_WARN_INTERVAL_MS`.
 * - Pass Live_CLI_Sessions only, never a Tangent_Child (R7.19): a child shares
 *   its parent's Lease `pid` and tty and would mark the parent Ambiguous_TTY.
 */
import type { CliLog } from "../drawer/logging";
import { type LiveCliSessionRef, parsePs, resolveTtys, type SessionTty } from "../model/process-tree";
import { createExec, type ExecPort } from "./exec";

export const PS_PATH = "/bin/ps";
export const PS_ARGS: readonly string[] = Object.freeze(["-axo", "pid=,ppid=,tty=,comm="]);
export const PS_TIMEOUT_MS = 3000;
export const PS_MAX_BUFFER = 4 * 1024 * 1024;
/** Minimum time between two reads for the same unresolved pair. */
export const PS_RETRY_MS = 10_000;
/** Minimum time between two `ps` failure warnings. */
export const PS_WARN_INTERVAL_MS = 10 * 60 * 1000;

export interface ProcessResolverDeps {
  /** Injected clock in ms. */
  now: () => number;
  /** Default: `createExec()`. */
  exec?: ExecPort;
  log?: CliLog;
}

export interface ProcessResolver {
  /**
   * Session_TTY per Session_Id for the given Live_CLI_Sessions (R4.6). A
   * repeated Session_Id keeps its first entry. Never throws.
   */
  resolve(sessions: readonly LiveCliSessionRef[]): Promise<Map<string, SessionTty>>;
}

interface CacheEntry {
  readonly pid: number;
  readonly tty: string | null;
  /** Time of the last read for this pair; used only while `tty` is null. */
  readonly attemptedAt: number;
}

export function createProcessResolver(deps: ProcessResolverDeps): ProcessResolver {
  const exec = deps.exec ?? createExec();
  const { now, log } = deps;
  const cache = new Map<string, CacheEntry>();
  let inflight: Promise<string | null> | null = null;
  let lastWarnAt: number | null = null;

  /** One `ps` read, shared by concurrent callers. Null on failure. */
  function readPs(): Promise<string | null> {
    if (inflight !== null) return inflight;
    const current = exec(PS_PATH, PS_ARGS, { timeoutMs: PS_TIMEOUT_MS, maxBuffer: PS_MAX_BUFFER })
      .then((r) => r.stdout)
      .catch(() => {
        const t = now();
        if (lastWarnAt === null || t - lastWarnAt >= PS_WARN_INTERVAL_MS) {
          lastWarnAt = t;
          log?.warn("cli process table read failed");
        }
        return null;
      })
      .finally(() => {
        inflight = null;
      });
    inflight = current;
    return current;
  }

  function needsRead(session: LiveCliSessionRef, t: number): boolean {
    const hit = cache.get(session.sessionId);
    if (hit === undefined || hit.pid !== session.pid) return true;
    return hit.tty === null && t - hit.attemptedAt >= PS_RETRY_MS;
  }

  return {
    async resolve(sessions) {
      const unique: LiveCliSessionRef[] = [];
      const seen = new Set<string>();
      for (const s of sessions) {
        if (seen.has(s.sessionId)) continue;
        seen.add(s.sessionId);
        unique.push({ sessionId: s.sessionId, pid: s.pid });
      }
      for (const id of [...cache.keys()]) if (!seen.has(id)) cache.delete(id);

      const due = unique.filter((s) => needsRead(s, now()));
      if (due.length > 0) {
        const stdout = await readPs();
        const t = now();
        if (stdout === null) {
          for (const s of due) {
            const hit = cache.get(s.sessionId);
            // Keep a resolved entry for the same pair; record the attempt otherwise.
            if (hit !== undefined && hit.pid === s.pid && hit.tty !== null) continue;
            cache.set(s.sessionId, { pid: s.pid, tty: null, attemptedAt: t });
          }
        } else {
          const ttys = resolveTtys(due, parsePs(stdout));
          for (const s of due) {
            cache.set(s.sessionId, { pid: s.pid, tty: ttys.get(s.sessionId)?.tty ?? null, attemptedAt: t });
          }
        }
      }

      const counts = new Map<string, number>();
      for (const s of unique) {
        const tty = cache.get(s.sessionId)?.tty ?? null;
        if (tty !== null) counts.set(tty, (counts.get(tty) ?? 0) + 1);
      }
      const result = new Map<string, SessionTty>();
      for (const s of unique) {
        const tty = cache.get(s.sessionId)?.tty ?? null;
        result.set(s.sessionId, { tty, ambiguous: tty !== null && (counts.get(tty) ?? 0) > 1 });
      }
      return result;
    },
  };
}
