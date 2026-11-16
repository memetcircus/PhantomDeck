import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type LeaseFacts, isTangentDir, linkGroups } from "../src/model/groups";
import { type ProcRow, resolveTtys } from "../src/model/process-tree";

// --- Reference model ---------------------------------------------------------
// Written from the glossary (Live_CLI_Session, Tangent_Dir, Tangent_Child) and
// R7.17. Shares no code with `groups.ts`.

/** Tangent_Dir: a string `parentSessionId` and no marker. */
function refIsTangent(f: LeaseFacts): boolean {
  return typeof f.parentSessionId === "string" && f.hasMarker === false;
}

interface RefResult {
  groups: Record<string, string[]>;
  ignored: string[];
}

function refLink(leases: readonly LeaseFacts[]): RefResult {
  const live = leases.filter((f) => !refIsTangent(f));
  const groups: Record<string, string[]> = {};
  for (const p of live) groups[p.sessionId] = [];
  const ignored: string[] = [];
  for (const t of leases.filter(refIsTangent)) {
    const parent = live.find((p) => p.sessionId === t.parentSessionId);
    if (parent && parent.pid === t.pid) groups[parent.sessionId]?.push(t.sessionId);
    else ignored.push(t.sessionId);
  }
  for (const id of Object.keys(groups)) groups[id]?.sort();
  ignored.sort();
  return { groups, ignored };
}

// --- Generators --------------------------------------------------------------
// Lease ids are file names, so each Session_Id appears once. A small pid pool
// makes shared pids (and so Ambiguous_TTYs) between live sessions common.

const PIDS = [101, 102, 103, 104, 105];
const leasePid = fc.constantFrom(...PIDS);

/** A lease that is not a Tangent_Dir: no parent, or a parent plus the marker. */
const liveSpec = fc.record({
  pid: leasePid,
  parent: fc.constantFrom("none", "marked"),
  marker: fc.boolean(),
});

/**
 * A Tangent_Dir. `parent` picks a live lease, another Tangent_Dir (nested), a
 * dead Session_Id or a marked live lease; `samePid` copies the parent's pid,
 * otherwise a random pid (which may match by chance).
 */
const tangentSpec = fc.record({
  parentKind: fc.constantFrom("live", "tangent", "dead"),
  parentIndex: fc.nat({ max: 9 }),
  samePid: fc.boolean(),
  pid: leasePid,
});

/** Process tree: each lease pid is a `node` under an owner that may be `kiro-cli` with a tty. */
const owners = fc.array(
  fc.record({
    isKiro: fc.boolean(),
    tty: fc.option(fc.constantFrom("ttys001", "ttys002", "ttys003"), { nil: null, freq: 4 }),
  }),
  { minLength: PIDS.length, maxLength: PIDS.length },
);

function buildRows(spec: readonly { isKiro: boolean; tty: string | null }[]): Map<number, ProcRow> {
  const rows = new Map<number, ProcRow>();
  PIDS.forEach((pid, i) => {
    const owner = spec[i] as { isKiro: boolean; tty: string | null };
    rows.set(pid, { pid, ppid: pid + 1000, tty: owner.tty, comm: "node" });
    rows.set(pid + 1000, { pid: pid + 1000, ppid: 1, tty: owner.tty, comm: owner.isKiro ? "/usr/local/bin/kiro-cli" : "-zsh" });
  });
  return rows;
}

const scenario = fc
  .record({
    lives: fc.array(liveSpec, { maxLength: 6 }),
    tangents: fc.array(tangentSpec, { maxLength: 8 }),
    owners,
  })
  .map(({ lives, tangents, owners: ownerSpec }) => {
    const live: LeaseFacts[] = lives.map((s, i) => ({
      sessionId: `sess_live${i}`,
      pid: s.pid,
      parentSessionId: s.parent === "marked" ? `sess_live${(i + 1) % lives.length}` : null,
      hasMarker: s.parent === "marked" ? true : s.marker,
    }));
    const tangentIds = tangents.map((_, i) => `sess_tan${i}`);
    const tan: LeaseFacts[] = [];
    tangents.forEach((s, i) => {
      let parentSessionId: string;
      let parentPid: number | undefined;
      if (s.parentKind === "live" && live.length > 0) {
        const p = live[s.parentIndex % live.length] as LeaseFacts;
        parentSessionId = p.sessionId;
        parentPid = p.pid;
      } else if (s.parentKind === "tangent" && i > 0) {
        const p = tan[s.parentIndex % i] as LeaseFacts;
        parentSessionId = p.sessionId;
        parentPid = p.pid;
      } else if (s.parentKind === "tangent") {
        parentSessionId = tangentIds[s.parentIndex % tangentIds.length] as string;
      } else {
        parentSessionId = `sess_dead${s.parentIndex}`;
      }
      tan.push({
        sessionId: tangentIds[i] as string,
        pid: s.samePid && parentPid !== undefined ? parentPid : s.pid,
        parentSessionId,
        hasMarker: false,
      });
    });
    return { live, tan, rows: buildRows(ownerSpec) };
  })
  .chain((s) => {
    const all = [...s.live, ...s.tan];
    return fc
      .tuple(
        fc.shuffledSubarray(all, { minLength: all.length, maxLength: all.length }),
        fc.shuffledSubarray(all, { minLength: all.length, maxLength: all.length }),
      )
      .map(([order1, order2]) => ({ ...s, order1, order2 }));
  });

const plain = (groups: ReadonlyMap<string, readonly string[]>): Record<string, string[]> =>
  Object.fromEntries([...groups].map(([k, v]) => [k, [...v]]));

const ttyView = (m: ReadonlyMap<string, { tty: string | null; ambiguous: boolean }>) =>
  Object.fromEntries([...m].map(([k, v]) => [k, { tty: v.tty, ambiguous: v.ambiguous }]));

// --- Property ----------------------------------------------------------------

describe("tangent linking property", () => {
  // Feature: phantomdeck-cli, Property 27: Tangent_Child linking
  // **Validates: Requirements 7.9, 7.11, 7.17, 7.19, 7.20**
  it("links Tangent_Childs like the reference model, independent of order, without changing ttys", () => {
    fc.assert(
      fc.property(scenario, ({ live, tan, rows, order1, order2 }) => {
        const got = linkGroups(order1);
        const want = refLink(order1);

        // Groups and ignored list match the reference (R7.9, R7.11, R7.17).
        expect(plain(got.groups)).toEqual(want.groups);
        expect([...got.ignored]).toEqual(want.ignored);
        for (const f of order1) expect(isTangentDir(f)).toBe(refIsTangent(f));

        // Every non-Tangent_Dir is a Live_CLI_Session with its own group; no
        // Tangent_Dir is in the live list (R7.11, R7.20).
        const liveList = [...got.groups.keys()].sort();
        expect(liveList).toEqual(live.map((f) => f.sessionId).sort());
        for (const t of tan) expect(got.groups.has(t.sessionId)).toBe(false);

        // Each Tangent_Dir is a child of exactly one group or ignored, never both.
        const children = [...got.groups.values()].flat();
        expect([...children, ...got.ignored].sort()).toEqual(tan.map((t) => t.sessionId).sort());

        // Same result for any input order.
        const again = linkGroups(order2);
        expect(plain(again.groups)).toEqual(plain(got.groups));
        expect([...again.ignored]).toEqual([...got.ignored]);

        // Adding Tangent_Dirs leaves the Live_CLI_Session ttys and
        // Ambiguous_TTY flags unchanged (R7.19).
        const baseline = resolveTtys(
          live.map((f) => ({ sessionId: f.sessionId, pid: f.pid })),
          rows,
        );
        const pidOf = new Map(order1.map((f) => [f.sessionId, f.pid]));
        const withTangents = resolveTtys(
          liveList.map((id) => ({ sessionId: id, pid: pidOf.get(id) as number })),
          rows,
        );
        expect(ttyView(withTangents)).toEqual(ttyView(baseline));
        for (const t of tan) expect(withTangents.has(t.sessionId)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});
