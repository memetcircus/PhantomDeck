/**
 * Process tree and tty resolution (R3.6, R4, R7.19). Pure, no I/O.
 *
 * The watcher reads `/bin/ps -axo pid=,ppid=,tty=,comm=` and passes the text
 * to `parsePs`. The spike showed that a Lease `pid` is a `node` process whose
 * ancestors are `bun`, then `kiro-cli`, then the shell. The topmost
 * `kiro-cli` ancestor (nearest the shell) holds the terminal tty.
 */

/** One row of the process table. `tty` is normalized; null means no tty. */
export interface ProcRow {
  readonly pid: number;
  readonly ppid: number;
  readonly tty: string | null;
  readonly comm: string;
}

/**
 * A Live_CLI_Session as `resolveTtys` needs it. Callers pass Live_CLI_Sessions
 * only, never a Tangent_Child or an ignored Tangent_Dir (R7.19).
 */
export interface LiveCliSessionRef {
  readonly sessionId: string;
  readonly pid: number;
}

/** Session_TTY lookup result for one Live_CLI_Session. */
export interface SessionTty {
  readonly tty: string | null;
  readonly ambiguous: boolean;
}

/** Maximum number of ancestors `owningProcess` visits. */
export const MAX_ANCESTOR_DEPTH = 64;

const OWNER_NAME = "kiro-cli";
const TTY_PATTERN = /^(?:\/dev\/)?(tty[A-Za-z0-9]{1,12})$/;
const PS_LINE = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*\S)\s*$/;

/**
 * Normalize a tty name from `ps` or a Terminal_App (R4.5).
 * `/dev/ttys007` and `ttys007` give `ttys007`; `??` and anything else give null.
 */
export function normalizeTty(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const match = TTY_PATTERN.exec(raw);
  return match ? (match[1] as string) : null;
}

/**
 * Parse `ps -axo pid=,ppid=,tty=,comm=` output. `comm` is the rest of the line
 * after three columns, so a path with spaces parses. Malformed lines are
 * skipped; the first row wins for a repeated pid.
 */
export function parsePs(stdout: string): Map<number, ProcRow> {
  const rows = new Map<number, ProcRow>();
  if (typeof stdout !== "string") return rows;
  for (const line of stdout.split("\n")) {
    const match = PS_LINE.exec(line);
    if (!match) continue;
    const pid = Number(match[1]);
    const ppid = Number(match[2]);
    if (!Number.isSafeInteger(pid) || pid <= 0 || !Number.isSafeInteger(ppid)) continue;
    if (rows.has(pid)) continue;
    rows.set(pid, { pid, ppid, tty: normalizeTty(match[3] as string), comm: match[4] as string });
  }
  return rows;
}

function baseName(comm: string): string {
  const slash = comm.lastIndexOf("/");
  return slash < 0 ? comm : comm.slice(slash + 1);
}

/**
 * The Owning_Process of a Lease `pid`: the topmost strict ancestor whose
 * command base name is `kiro-cli` (R4.1). The lease process itself is never a
 * candidate (R4.2). The walk stops at a missing parent, a cycle, or after
 * `MAX_ANCESTOR_DEPTH` ancestors. Returns null when no ancestor matches.
 */
export function owningProcess(leasePid: number, rows: Map<number, ProcRow>): ProcRow | null {
  const visited = new Set<number>([leasePid]);
  let owner: ProcRow | null = null;
  let parentPid = rows.get(leasePid)?.ppid;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH; depth += 1) {
    if (parentPid === undefined || visited.has(parentPid)) break;
    const row = rows.get(parentPid);
    if (!row) break;
    visited.add(parentPid);
    if (baseName(row.comm) === OWNER_NAME) owner = row;
    parentPid = row.ppid;
  }
  return owner;
}

/**
 * Resolve the Session_TTY of each Live_CLI_Session, keyed by Session_Id (R4.6).
 *
 * Pass Live_CLI_Sessions only. A Tangent_Child shares its parent's Lease `pid`
 * and tty, so passing one would mark the parent Ambiguous_TTY (R7.19).
 * A session without an Owning_Process, or whose Owning_Process has no tty,
 * gets `tty: null` (R4.3). Two or more sessions on one tty are all marked
 * ambiguous (R4.4, check C6). A repeated Session_Id keeps its first entry.
 */
export function resolveTtys(
  sessions: readonly LiveCliSessionRef[],
  rows: Map<number, ProcRow>,
): Map<string, SessionTty> {
  const ttyOf = new Map<string, string | null>();
  const counts = new Map<string, number>();
  for (const session of sessions) {
    if (ttyOf.has(session.sessionId)) continue;
    const tty = owningProcess(session.pid, rows)?.tty ?? null;
    ttyOf.set(session.sessionId, tty);
    if (tty !== null) counts.set(tty, (counts.get(tty) ?? 0) + 1);
  }
  const result = new Map<string, SessionTty>();
  for (const [sessionId, tty] of ttyOf) {
    result.set(sessionId, { tty, ambiguous: tty !== null && (counts.get(tty) ?? 0) > 1 });
  }
  return result;
}
