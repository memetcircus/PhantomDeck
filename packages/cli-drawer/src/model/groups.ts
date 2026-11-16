/**
 * Tangent linking (R7.9, R7.11, R7.17, R7.19, R7.20). Pure, no I/O.
 *
 * Check C2 (kiro-cli 3.3.0): `/tangent` creates a child `sess_*` directory
 * with its own lease, the same Lease `pid` as the parent, a `session.json`
 * whose `parentSessionId` names the parent, and no
 * `_meta.kiro.executionTarget` marker.
 *
 * Only Live_CLI_Sessions become cards, enter the live list of
 * `chooseSendTarget` and `guardDecision`, and receive card presses. A
 * Tangent_Child is read only: the parent stands in for it (R7.20).
 */
import type { CliLog } from "../drawer/logging";

/** One running CLI_Lease with its `session.json` facts. */
export interface LeaseFacts {
  readonly sessionId: string;
  readonly pid: number;
  readonly parentSessionId: string | null;
  readonly hasMarker: boolean;
}

/** Result of `linkGroups`. */
export interface LinkedGroups {
  /** Live_CLI_Session Session_Id to its Tangent_Child Session_Ids, sorted. */
  readonly groups: ReadonlyMap<string, readonly string[]>;
  /** Tangent_Dirs that joined no group, sorted (R7.17). */
  readonly ignored: readonly string[];
}

/** A Tangent_Dir names a parent and has no marker. */
export function isTangentDir(f: Pick<LeaseFacts, "parentSessionId" | "hasMarker">): boolean {
  return f.parentSessionId !== null && !f.hasMarker;
}

/**
 * Build `LeaseFacts` for a lease. `facts` is null when `session.json` is
 * missing or unusable (`readSessionJson` gives null); such a lease is a
 * Live_CLI_Session until a readable file says otherwise.
 */
export function toLeaseFacts(
  lease: { readonly sessionId: string; readonly pid: number },
  facts: { readonly parentSessionId: string | null; readonly hasMarker: boolean } | null,
): LeaseFacts {
  return {
    sessionId: lease.sessionId,
    pid: lease.pid,
    parentSessionId: facts?.parentSessionId ?? null,
    hasMarker: facts?.hasMarker ?? false,
  };
}

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function compareFacts(a: LeaseFacts, b: LeaseFacts): number {
  return (
    byId(a.sessionId, b.sessionId) ||
    a.pid - b.pid ||
    byId(a.parentSessionId ?? "", b.parentSessionId ?? "") ||
    Number(a.hasMarker) - Number(b.hasMarker)
  );
}

/**
 * Link Tangent_Dirs to their Live_CLI_Session.
 *
 * - Every lease that is not a Tangent_Dir is a Live_CLI_Session with its own
 *   group, at first with no children.
 * - A Tangent_Dir T joins the group of P only if `T.parentSessionId` is the
 *   Session_Id of a Live_CLI_Session P and `T.pid === P.pid`. Otherwise T is
 *   ignored: orphaned, mismatched pid, or a parent that is itself a
 *   Tangent_Dir.
 * - The result does not depend on input order. A repeated Session_Id keeps
 *   one entry, chosen by a fixed order over all fields.
 */
export function linkGroups(leases: readonly LeaseFacts[]): LinkedGroups {
  const unique = new Map<string, LeaseFacts>();
  for (const lease of [...leases].sort(compareFacts)) {
    if (!unique.has(lease.sessionId)) unique.set(lease.sessionId, lease);
  }
  const live = new Map<string, LeaseFacts>();
  const tangents: LeaseFacts[] = [];
  for (const lease of unique.values()) {
    if (isTangentDir(lease)) tangents.push(lease);
    else live.set(lease.sessionId, lease);
  }
  const children = new Map<string, string[]>();
  for (const id of live.keys()) children.set(id, []);
  const ignored: string[] = [];
  for (const tangent of tangents) {
    const parent = live.get(tangent.parentSessionId as string);
    if (parent !== undefined && parent.pid === tangent.pid) children.get(parent.sessionId)?.push(tangent.sessionId);
    else ignored.push(tangent.sessionId);
  }
  return { groups: children, ignored };
}

/**
 * Log one debug line per ignored Session_Id. The line is not repeated while
 * the id stays ignored; an id that leaves and comes back is logged again.
 */
export function createIgnoredTangentReporter(log: CliLog | undefined): (ignored: readonly string[]) => void {
  let reported = new Set<string>();
  return (ignored) => {
    const now = new Set(ignored);
    for (const id of now) if (!reported.has(id)) log?.debug("cli tangent dir ignored", { sessionId: id });
    reported = now;
  };
}
