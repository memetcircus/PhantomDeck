import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type LiveCliSessionRef,
  type ProcRow,
  owningProcess,
  resolveTtys,
} from "../src/model/process-tree";

// Reference constants, written out here so the model shares no code with the source.
const REF_OWNER = "kiro-cli";
const REF_MAX_ANCESTORS = 64;

// --- Reference model ---------------------------------------------------------

/** Strict ancestors of `pid`, nearest first. Stops at a missing parent or a repeat. */
function refAncestors(pid: number, rows: ReadonlyMap<number, ProcRow>): ProcRow[] {
  const seen: number[] = [pid];
  const chain: ProcRow[] = [];
  let current = rows.get(pid);
  while (current !== undefined && chain.length < REF_MAX_ANCESTORS) {
    const parent = rows.get(current.ppid);
    if (parent === undefined || seen.includes(parent.pid)) break;
    seen.push(parent.pid);
    chain.push(parent);
    current = parent;
  }
  return chain;
}

/** Topmost strict ancestor named `kiro-cli` (base name), or null. */
function refOwner(pid: number, rows: ReadonlyMap<number, ProcRow>): ProcRow | null {
  const owners = refAncestors(pid, rows).filter((row) => row.comm.split("/").pop() === REF_OWNER);
  return owners.length === 0 ? null : (owners[owners.length - 1] as ProcRow);
}

function refResolve(
  sessions: readonly LiveCliSessionRef[],
  rows: ReadonlyMap<number, ProcRow>,
): Map<string, { tty: string | null; ambiguous: boolean }> {
  const first = new Map<string, number>();
  for (const s of sessions) if (!first.has(s.sessionId)) first.set(s.sessionId, s.pid);
  const tty = new Map<string, string | null>();
  for (const [id, pid] of first) tty.set(id, refOwner(pid, rows)?.tty ?? null);
  const out = new Map<string, { tty: string | null; ambiguous: boolean }>();
  for (const [id, t] of tty) {
    const shared = [...tty].some(([other, ot]) => other !== id && t !== null && ot === t);
    out.set(id, { tty: t, ambiguous: shared });
  }
  return out;
}

// --- Generators --------------------------------------------------------------

// A small pid pool, so parents, cycles and missing parents all occur often.
const pid = fc.integer({ min: 1, max: 24 });
const ppid = fc.oneof({ weight: 8, arbitrary: pid }, { weight: 1, arbitrary: fc.constant(0) });
const tty = fc.option(fc.constantFrom("ttys001", "ttys002", "ttys003", "ttys004"), { nil: null, freq: 3 });
const comm = fc.constantFrom(
  "kiro-cli",
  "/usr/local/bin/kiro-cli",
  "/Users/someone/.local/bin/kiro-cli",
  "node",
  "/opt/bun",
  "-zsh",
  "/bin/zsh",
  "kiro-cli-chat",
  "/opt/kiro-cli/node",
  "kiro",
);

const forest = fc
  .array(fc.record({ pid, ppid, tty, comm }), { maxLength: 24 })
  .map((list) => {
    const rows = new Map<number, ProcRow>();
    for (const row of list) if (!rows.has(row.pid)) rows.set(row.pid, row);
    return rows;
  });

const sessions = fc.array(
  fc.record({ sessionId: fc.constantFrom("sess_a", "sess_b", "sess_c", "sess_d", "sess_e"), pid }),
  { maxLength: 8 },
);

// --- Property ----------------------------------------------------------------

describe("process tree properties", () => {
  // Feature: phantomdeck-cli, Property 2: Owning process and ambiguous ttys
  // **Validates: Requirements 3.6, 4.1, 4.2, 4.3, 4.4, 4.6**
  it("matches the reference model for owningProcess and resolveTtys", () => {
    fc.assert(
      fc.property(forest, sessions, (rows, live) => {
        for (const s of live) {
          expect(owningProcess(s.pid, rows)).toEqual(refOwner(s.pid, rows));
        }

        const got = resolveTtys(live, rows);
        const want = refResolve(live, rows);
        // One entry per Session_Id, none for a process without a lease (R3.6, R4.6).
        expect([...got.keys()].sort()).toEqual([...new Set(live.map((s) => s.sessionId))].sort());
        expect(new Map([...got].map(([k, v]) => [k, { ...v }]))).toEqual(want);

        // The lease pid's own tty is never used (R4.2): changing it leaves that session's tty as is.
        // One session at a time, because a lease pid may be an ancestor of another session.
        for (const s of live) {
          const own = rows.get(s.pid);
          if (!own) continue;
          const swapped = new Map(rows);
          swapped.set(s.pid, { ...own, tty: own.tty === "ttys009" ? null : "ttys009" });
          expect(owningProcess(s.pid, swapped)?.tty ?? null).toBe(refOwner(s.pid, rows)?.tty ?? null);
        }
      }),
      { numRuns: 200 },
    );
  });
});
