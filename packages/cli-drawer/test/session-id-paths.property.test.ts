import { posix } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CliDirent, CliFs, CliStat } from "../src/io/cli-fs";
import { createLeaseReader, leaseDir } from "../src/io/lease-reader";
import { createSessionJsonReader } from "../src/io/session-json";
import { createSessionLocator, sessionsRoot } from "../src/io/session-locator";
import { createPastScanner } from "../src/io/past-scanner";

const HOME = "/Users/someone";
const LEASES = leaseDir(HOME);
const ROOT = sessionsRoot(HOME);

// Reference pattern, written out here so the check does not share code with the readers.
const REF_ID = /^[A-Za-z0-9_-]{1,128}$/;
const refValid = (s: string): boolean => REF_ID.test(s);

type Kind = "file" | "dir" | "symlink";

interface LeaseEntry {
  readonly name: string;
  readonly kind: Kind;
}
interface SessionEntry {
  readonly name: string;
  readonly kind: Kind;
  readonly json: "file" | "symlink" | "none";
  readonly parentSessionId: string;
  readonly marker: boolean;
}
interface WorkspaceEntry {
  readonly name: string;
  readonly kind: Kind;
  readonly sessions: readonly SessionEntry[];
}
interface Tree {
  readonly leases: readonly LeaseEntry[];
  readonly workspaces: readonly WorkspaceEntry[];
}

// --- Generators -------------------------------------------------------------

const validId = fc.oneof(
  fc.uuid().map((u) => `sess_${u}`),
  fc.stringMatching(/^[A-Za-z0-9_-]{1,128}$/),
);
const badId = fc.oneof(
  fc.constantFrom(
    "",
    ".",
    "..",
    "../x",
    "../../etc",
    "a/b",
    "/abs",
    "a\\b",
    "..\\..\\x",
    "a\0b",
    "\0",
    "sess_é",
    "👻",
    "sess_a/../../..",
    "sess_a.lease",
    " a",
    "a\n",
    "a".repeat(129),
  ),
  fc.string({ unit: "binary", maxLength: 20 }),
  fc.string({ unit: "grapheme", maxLength: 10 }),
  fc.string({ minLength: 129, maxLength: 300 }),
);
/** Any string used as a lease stem, directory name or Session_Id. Some generated "bad" strings are valid; the reference decides. */
const candidate = fc.oneof({ weight: 3, arbitrary: validId }, { weight: 2, arbitrary: badId });

const kind = fc.constantFrom<Kind>("file", "dir", "dir", "symlink");

const leaseEntry: fc.Arbitrary<LeaseEntry> = fc.record({
  name: fc.oneof({ weight: 4, arbitrary: candidate.map((c) => `${c}.lease`) }, { weight: 1, arbitrary: candidate }),
  kind: fc.constantFrom<Kind>("file", "file", "dir", "symlink"),
});

const sessionEntry: fc.Arbitrary<SessionEntry> = fc.record({
  name: candidate,
  kind,
  json: fc.constantFrom<"file" | "symlink" | "none">("file", "file", "symlink", "none"),
  parentSessionId: candidate,
  marker: fc.boolean(),
});

// Directory listings on a real disk never contain `/` or NUL; the fake still offers dot names and `cli`.
const wsName = fc.oneof(
  fc.stringMatching(/^[a-f0-9]{8}$/),
  fc.constantFrom("cli", ".", "..", ".hidden", "a b", "é", "a\\b", "..\\.."),
);
const workspace: fc.Arbitrary<WorkspaceEntry> = fc.record({
  name: wsName,
  kind,
  sessions: fc.uniqueArray(sessionEntry, { maxLength: 5, selector: (s) => s.name }),
});

const tree: fc.Arbitrary<Tree> = fc.record({
  leases: fc.uniqueArray(leaseEntry, { maxLength: 10, selector: (l) => l.name }),
  workspaces: fc.uniqueArray(workspace, { maxLength: 5, selector: (w) => w.name }),
});

// --- Recording fake CliFs ---------------------------------------------------

type Node = { kind: "dir"; children: Map<string, Node> } | { kind: "symlink" } | { kind: "file"; text: string };

interface Call {
  readonly op: "readDir" | "lstat" | "readCapped";
  readonly path: string;
}

const LEASE_TEXT = JSON.stringify({ clientName: "kiro-cli", pid: 7, parentPid: 1 });

function build(t: Tree): Map<string, Node> {
  const nodes = new Map<string, Node>();
  const leaseChildren = new Map<string, Node>();
  for (const l of t.leases) {
    const n: Node = l.kind === "file" ? { kind: "file", text: LEASE_TEXT } : l.kind === "dir" ? { kind: "dir", children: new Map() } : { kind: "symlink" };
    leaseChildren.set(l.name, n);
    nodes.set(`${LEASES}/${l.name}`, n);
  }
  nodes.set(LEASES, { kind: "dir", children: leaseChildren });
  const wsChildren = new Map<string, Node>();
  for (const w of t.workspaces) {
    let wn: Node;
    if (w.kind === "dir") {
      const sessChildren = new Map<string, Node>();
      for (const s of w.sessions) {
        let sn: Node;
        if (s.kind === "dir") {
          const files = new Map<string, Node>();
          const json: Node | null =
            s.json === "file"
              ? {
                  kind: "file",
                  text: JSON.stringify({
                    title: "t",
                    parentSessionId: s.parentSessionId,
                    lastModifiedAt: "2026-11-01T00:00:00Z",
                    ...(s.marker ? { _meta: { kiro: { executionTarget: {} } } } : {}),
                  }),
                }
              : s.json === "symlink"
                ? { kind: "symlink" }
                : null;
          if (json !== null) {
            files.set("session.json", json);
            nodes.set(`${ROOT}/${w.name}/${s.name}/session.json`, json);
          }
          sn = { kind: "dir", children: files };
        } else {
          sn = s.kind === "file" ? { kind: "file", text: "{}" } : { kind: "symlink" };
        }
        sessChildren.set(s.name, sn);
        nodes.set(`${ROOT}/${w.name}/${s.name}`, sn);
      }
      wn = { kind: "dir", children: sessChildren };
    } else {
      wn = w.kind === "file" ? { kind: "file", text: "" } : { kind: "symlink" };
    }
    wsChildren.set(w.name, wn);
    nodes.set(`${ROOT}/${w.name}`, wn);
  }
  nodes.set(ROOT, { kind: "dir", children: wsChildren });
  return nodes;
}

function recordingFs(t: Tree): { fs: CliFs; calls: Call[] } {
  const nodes = build(t);
  const calls: Call[] = [];
  const enoent = () => Object.assign(new Error("ENOENT"), { code: "ENOENT" });
  const fs: CliFs = {
    async readDir(path): Promise<CliDirent[]> {
      calls.push({ op: "readDir", path });
      const n = nodes.get(path);
      if (n?.kind !== "dir") throw enoent();
      return [...n.children].map(([name, c]) => ({ name, isFile: c.kind === "file", isDirectory: c.kind === "dir" }));
    },
    async lstat(path): Promise<CliStat> {
      calls.push({ op: "lstat", path });
      const n = nodes.get(path);
      if (n === undefined) throw enoent();
      const size = n.kind === "file" ? Buffer.byteLength(n.text) : 0;
      return { isFile: n.kind === "file", isDirectory: n.kind === "dir", size, mtimeMs: 1 };
    },
    async readCapped(path, maxBytes) {
      calls.push({ op: "readCapped", path });
      const n = nodes.get(path);
      if (n?.kind !== "file") throw new Error("ELOOP or ENOENT");
      return Buffer.byteLength(n.text) > maxBytes ? null : n.text;
    },
  };
  return { fs, calls };
}

// --- Reference model and containment ---------------------------------------

function expectedLeaseIds(t: Tree): string[] {
  return t.leases
    .filter((l) => l.kind === "file" && l.name.endsWith(".lease") && refValid(l.name.slice(0, -".lease".length)))
    .map((l) => l.name.slice(0, -".lease".length))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function expectedLocation(t: Tree, id: string): string | null {
  if (!refValid(id)) return null;
  const ws = t.workspaces
    .filter((w) => w.kind === "dir" && w.name !== "cli" && w.name.length > 0 && !w.name.startsWith("."))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const w of ws) if (w.sessions.some((s) => s.name === id && s.kind === "dir")) return `${ROOT}/${w.name}/${id}`;
  return null;
}

/** A path segment that cannot move up or sideways after normalization. */
const plainSegment = (s: string): boolean => s.length > 0 && s !== "." && s !== ".." && !s.includes("/") && !s.includes("\0");

/** Null when `call` stays inside its root, else the reason. */
function containmentError(call: Call): string | null {
  const p = call.path;
  if (posix.normalize(p) !== p) return "path changes under normalization";
  if (call.op === "readDir") {
    if (p === LEASES || p === ROOT) return null;
    // The PastScanner lists one workspace directory level, never deeper (task 9.1).
    const rest = p.startsWith(`${ROOT}/`) ? p.slice(ROOT.length + 1) : null;
    return rest !== null && plainSegment(rest) ? null : "readDir outside the two roots";
  }
  if (p.startsWith(`${LEASES}/`)) {
    const name = p.slice(LEASES.length + 1);
    if (name.includes("/") || !name.endsWith(".lease")) return "lease path is not one .lease name";
    return refValid(name.slice(0, -".lease".length)) ? null : "lease stem is not a Session_Id";
  }
  if (p.startsWith(`${ROOT}/`)) {
    const segs = p.slice(ROOT.length + 1).split("/");
    const [ws, id, file] = segs;
    if (segs.length !== 2 && segs.length !== 3) return "session path depth";
    if (ws === undefined || !plainSegment(ws)) return "workspace segment";
    if (id === undefined || !refValid(id)) return "session segment is not a Session_Id";
    if (segs.length === 3 && file !== "session.json") return "file other than session.json";
    if (call.op === "readCapped" && segs.length !== 3) return "read of a directory path";
    return null;
  }
  return "outside ~/.kiro/session-leases/ and ~/.kiro/sessions/";
}

describe("Session id validation and path containment (property)", () => {
  // Feature: phantomdeck-cli, Property 20: Session id validation and path containment
  // **Validates: Requirements 3.4, 27.7, 27.8**
  it("accepts only valid Session_Ids and opens only paths under the lease and session roots", async () => {
    await fc.assert(
      fc.asyncProperty(tree, fc.array(candidate, { maxLength: 6 }), async (t, extra) => {
        const { fs, calls } = recordingFs(t);

        // LeaseReader: only `<Session_Id>.lease` regular files are accepted (R3.4, R27.7, R27.8).
        const leases = await createLeaseReader({ fs, isAlive: () => true, home: HOME }).scan();
        expect(leases.map((l) => l.sessionId)).toEqual(expectedLeaseIds(t));
        for (const l of leases) expect(refValid(l.sessionId)).toBe(true);

        // SessionLocator: an invalid id opens nothing; a valid id resolves like the reference.
        const locator = createSessionLocator({ fs, home: HOME });
        const reader = createSessionJsonReader({ fs });
        const queries = [...t.workspaces.flatMap((w) => w.sessions.map((s) => s.name)), ...extra];
        for (const id of queries) {
          const before = calls.length;
          const dir = await locator.locate(id);
          if (!refValid(id)) expect(calls.length).toBe(before);
          expect(dir).toBe(expectedLocation(t, id));
          if (dir === null) continue;

          // session.json reader: reads only `<dir>/session.json` regular files; parentSessionId only when valid.
          const facts = await reader.readSessionJson(dir);
          const [ws, sid] = dir.slice(ROOT.length + 1).split("/");
          const entry = t.workspaces.find((w) => w.name === ws)?.sessions.find((s) => s.name === sid);
          if (entry?.json !== "file") expect(facts).toBeNull();
          else expect(facts?.parentSessionId).toBe(refValid(entry.parentSessionId) ? entry.parentSessionId : null);
        }

        // PastScanner: only `sess_*` real directories with a valid Session_Id under a real workspace dir (R27.7, R27.8).
        const past = await createPastScanner({ fs, home: HOME }).scan(9, new Set());
        const expectedPast = t.workspaces
          .filter((w) => w.kind === "dir" && w.name !== "cli" && w.name.length > 0 && !w.name.startsWith("."))
          .flatMap((w) =>
            w.sessions
              .filter((s) => s.kind === "dir" && s.json === "file" && s.marker && s.name.startsWith("sess_") && refValid(s.name))
              .map((s) => `${ROOT}/${w.name}/${s.name}`),
          )
          .sort();
        if (expectedPast.length <= 9) expect(past.map((e) => e.dir).sort()).toEqual(expectedPast);
        else {
          expect(past).toHaveLength(9);
          for (const e of past) expect(expectedPast).toContain(e.dir);
        }
        for (const e of past) {
          expect(refValid(e.sessionId) && e.sessionId.startsWith("sess_")).toBe(true);
          expect(e.dir.endsWith(`/${e.sessionId}`)).toBe(true);
        }

        for (const call of calls) expect({ call, error: containmentError(call) }).toEqual({ call, error: null });
      }),
      { numRuns: 200 },
    );
  });
});
