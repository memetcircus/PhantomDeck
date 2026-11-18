import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createPastScanner } from "../src/io/past-scanner";
import { sessionsRoot } from "../src/io/session-locator";
import { classifySessionJson } from "../src/model/past";
import { CLI_MARKER, type FakeNode, fakeTree } from "./helpers/fake-tree";

const HOME = "/Users/tester";
const ROOT = sessionsRoot(HOME);
const id = (n: number) => `sess_${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const iso = (ms: number) => new Date(ms).toISOString();

interface Sess {
  ws?: string;
  n: number;
  dirMtime: number;
  json?: object | string | null;
}

function disk(sessions: Sess[], extra: [string, FakeNode][] = []): Map<string, FakeNode> {
  const m = new Map<string, FakeNode>();
  m.set(ROOT, { kind: "dir", mtimeMs: 1 });
  for (const s of sessions) {
    const ws = join(ROOT, s.ws ?? "ws-a");
    m.set(ws, { kind: "dir", mtimeMs: 1 });
    const dir = join(ws, id(s.n));
    m.set(dir, { kind: "dir", mtimeMs: s.dirMtime });
    if (s.json !== null) {
      const text = typeof s.json === "string" ? s.json : JSON.stringify(s.json ?? cli(s.dirMtime, `t${s.n}`, "/w/a"));
      m.set(join(dir, "session.json"), { kind: "file", text, mtimeMs: s.dirMtime });
    }
  }
  for (const [p, n] of extra) m.set(p, n);
  return m;
}
const cli = (ms: number, title: string, folder: string, more: object = {}) => ({
  title,
  lastModifiedAt: iso(ms),
  workspacePaths: [folder],
  _meta: CLI_MARKER,
  ...more,
});
const ide = (ms: number) => ({ title: "ide", lastModifiedAt: iso(ms), workspacePaths: ["/w/a"] });
const reads = (calls: { op: string; path: string }[]) => calls.filter((c) => c.op === "readCapped").map((c) => c.path);

describe("classifySessionJson (R5.2 to R5.4)", () => {
  it("keeps a CLI session with name, time and folder; refuses IDE sessions and bad times", () => {
    expect(classifySessionJson(JSON.stringify(cli(5000, "T", "/w/x")))).toEqual({ title: "T", folder: "/w/x", lastModifiedMs: 5000 });
    expect(classifySessionJson(JSON.stringify(ide(5000)))).toBeNull();
    expect(classifySessionJson(JSON.stringify({ ...cli(1, "T", "/w"), lastModifiedAt: "yesterday" }))).toBeNull();
    expect(classifySessionJson(JSON.stringify({ ...cli(1, "T", "/w"), lastModifiedAt: 5 }))).toBeNull();
    expect(classifySessionJson(JSON.stringify({ ...cli(1, "T", "/w"), _meta: { kiro: { executionTarget: "x" } } }))).toBeNull();
    expect(classifySessionJson("not json")).toBeNull();
    // A Tangent_Dir has no marker (check C2).
    expect(classifySessionJson(JSON.stringify({ title: "tan", lastModifiedAt: iso(1), parentSessionId: id(1) }))).toBeNull();
  });
});

describe("PastScanner", () => {
  it("lists CLI sessions newest first and skips IDE sessions, live ids and Tangent_Dirs", async () => {
    const { fs } = fakeTree(
      disk([
        { n: 1, dirMtime: 100, json: cli(1000, "old", "/w/a") },
        { n: 2, dirMtime: 300, json: cli(3000, "new", "/w/b") },
        { n: 3, dirMtime: 400, json: ide(4000) },
        { n: 4, dirMtime: 500, json: cli(5000, "live", "/w/a") },
        { n: 5, dirMtime: 600, json: { title: "tangent", lastModifiedAt: iso(6000), parentSessionId: id(4) } },
        { ws: "ws-b", n: 6, dirMtime: 200, json: cli(2000, "other ws", "/w/c") },
      ]),
    );
    const out = await createPastScanner({ fs, home: HOME }).scan(9, new Set([id(4)]));
    expect(out.map((e) => e.sessionId)).toEqual([id(2), id(6), id(1)]);
    expect(out[0]).toEqual({ sessionId: id(2), dir: join(ROOT, "ws-a", id(2)), title: "new", folder: "/w/b", lastModifiedMs: 3000 });
  });

  it("with N free slots reads at most N CLI session.json files once enough are found, newest directories first", async () => {
    const sessions = Array.from({ length: 8 }, (_, i) => ({ n: i, dirMtime: 100 + i }));
    const { fs, calls } = fakeTree(disk(sessions));
    const out = await createPastScanner({ fs, home: HOME }).scan(3, new Set());
    expect(out.map((e) => e.sessionId)).toEqual([id(7), id(6), id(5)]);
    expect(reads(calls)).toEqual([7, 6, 5].map((n) => join(ROOT, "ws-a", id(n), "session.json")));
  });

  it("keeps reading past IDE sessions until the slots are filled", async () => {
    const { fs, calls } = fakeTree(
      disk([
        { n: 1, dirMtime: 100 },
        { n: 2, dirMtime: 200, json: ide(2) },
        { n: 3, dirMtime: 300, json: ide(3) },
      ]),
    );
    const out = await createPastScanner({ fs, home: HOME }).scan(1, new Set());
    expect(out.map((e) => e.sessionId)).toEqual([id(1)]);
    expect(reads(calls)).toHaveLength(3);
  });

  it("reads nothing with no free slot", async () => {
    const { fs, calls } = fakeTree(disk([{ n: 1, dirMtime: 1 }]));
    expect(await createPastScanner({ fs, home: HOME }).scan(0, new Set())).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("re-reads session.json only when its mtime or size changed", async () => {
    const nodes = disk([{ n: 1, dirMtime: 100 }]);
    const { fs, calls } = fakeTree(nodes);
    const scanner = createPastScanner({ fs, home: HOME });
    await scanner.scan(2, new Set());
    await scanner.scan(2, new Set());
    expect(reads(calls)).toHaveLength(1);
    const path = join(ROOT, "ws-a", id(1), "session.json");
    nodes.set(path, { kind: "file", text: JSON.stringify(cli(9000, "renamed", "/w/a")), mtimeMs: 200 });
    const out = await scanner.scan(2, new Set());
    expect(reads(calls)).toHaveLength(2);
    expect(out[0]!.title).toBe("renamed");
  });

  it("applies the pastSessionsFolder filter only when it is set", async () => {
    const { fs } = fakeTree(
      disk([
        { n: 1, dirMtime: 100, json: cli(1000, "a", "/w/a") },
        { n: 2, dirMtime: 200, json: cli(2000, "b", "/w/b") },
      ]),
    );
    const scanner = createPastScanner({ fs, home: HOME });
    expect((await scanner.scan(9, new Set(), "/w/a")).map((e) => e.sessionId)).toEqual([id(1)]);
    expect((await scanner.scan(9, new Set())).map((e) => e.sessionId)).toEqual([id(2), id(1)]);
  });

  it("skips cli, dot names, symlinks, non-sess names and oversize files", async () => {
    const big = JSON.stringify(cli(1, "x".repeat(70_000), "/w"));
    const { fs } = fakeTree(
      disk(
        [
          { n: 1, dirMtime: 100 },
          { n: 2, dirMtime: 200, json: big },
        ],
        [
          [join(ROOT, "cli"), { kind: "dir", mtimeMs: 1 }],
          [join(ROOT, "cli", id(7)), { kind: "dir", mtimeMs: 999 }],
          [join(ROOT, "cli", id(7), "session.json"), { kind: "file", text: JSON.stringify(cli(9, "v2", "/w")), mtimeMs: 9 }],
          [join(ROOT, ".hidden"), { kind: "dir", mtimeMs: 1 }],
          [join(ROOT, ".hidden", id(8)), { kind: "dir", mtimeMs: 999 }],
          [join(ROOT, ".hidden", id(8), "session.json"), { kind: "file", text: JSON.stringify(cli(9, "dot", "/w")), mtimeMs: 9 }],
          [join(ROOT, "ws-a", id(9)), { kind: "symlink", mtimeMs: 999 }],
          [join(ROOT, "ws-a", "other_dir"), { kind: "dir", mtimeMs: 999 }],
          [join(ROOT, "ws-a", "other_dir", "session.json"), { kind: "file", text: JSON.stringify(cli(9, "x", "/w")), mtimeMs: 9 }],
        ],
      ),
    );
    const out = await createPastScanner({ fs, home: HOME }).scan(9, new Set());
    expect(out.map((e) => e.sessionId)).toEqual([id(1)]);
  });
});
