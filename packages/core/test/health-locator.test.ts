import { describe, expect, it } from "vitest";
import { createSessionLocator, type LocatorFs } from "../src/health/locator";
import type { FileStat } from "../src/health/reader";

const ROOT = "/sessions";

/** Fake tree: map of file path to mtime. Directories are derived from file paths. */
class FakeTree implements LocatorFs {
  files = new Map<string, number>();
  dirs = new Set<string>();
  statCalls = 0;
  listCalls = 0;

  add(path: string, mtimeMs = 1): this {
    this.files.set(path, mtimeMs);
    const parts = path.split("/").filter(Boolean);
    for (let i = 1; i < parts.length; i++) this.dirs.add("/" + parts.slice(0, i).join("/"));
    return this;
  }
  listDir(path: string): string[] | null {
    this.listCalls++;
    if (!this.dirs.has(path)) return null;
    const prefix = path + "/";
    const names = new Set<string>();
    for (const p of [...this.files.keys(), ...this.dirs]) {
      if (p.startsWith(prefix)) names.add(p.slice(prefix.length).split("/")[0]!);
    }
    return [...names];
  }
  stat(path: string): FileStat | null {
    this.statCalls++;
    const m = this.files.get(path);
    return m === undefined ? null : { mtimeMs: m, size: 10 };
  }
}

function make(tree: FakeTree, clock = { t: 0 }) {
  return { clock, loc: createSessionLocator({ fs: tree, root: ROOT, now: () => clock.t }) };
}

describe("session locator", () => {
  it("finds an id that matches the directory name exactly", () => {
    const tree = new FakeTree().add(`${ROOT}/ws1/abc/messages.jsonl`);
    expect(make(tree).loc.locate("abc")).toEqual({ kind: "found", path: `${ROOT}/ws1/abc/messages.jsonl` });
  });

  it("finds an id stored with the sess_ prefix, in any workspace", () => {
    const tree = new FakeTree().add(`${ROOT}/ws1/sess_other/messages.jsonl`).add(`${ROOT}/ws2/sess_abc/messages.jsonl`);
    expect(make(tree).loc.locate("abc")).toEqual({ kind: "found", path: `${ROOT}/ws2/sess_abc/messages.jsonl` });
  });

  it("finds a full sess_ id given as is", () => {
    const tree = new FakeTree().add(`${ROOT}/ws1/sess_abc/messages.jsonl`);
    expect(make(tree).loc.locate("sess_abc")).toEqual({ kind: "found", path: `${ROOT}/ws1/sess_abc/messages.jsonl` });
  });

  it("returns unknown for an unknown id, not the newest file", () => {
    const tree = new FakeTree().add(`${ROOT}/ws1/sess_new/messages.jsonl`, 999);
    expect(make(tree).loc.locate("missing")).toEqual({ kind: "unknown" });
  });

  it("returns unknown for an invalid id without touching the file system", () => {
    const tree = new FakeTree().add(`${ROOT}/ws1/sess_new/messages.jsonl`, 999);
    const { loc } = make(tree);
    for (const id of ["..", "a/b", "", "x".repeat(129), "a\0b"]) expect(loc.locate(id)).toEqual({ kind: "unknown" });
    expect(tree.listCalls + tree.statCalls).toBe(0);
  });

  it("returns the newest sess_* file by mtime when no id is given", () => {
    const tree = new FakeTree()
      .add(`${ROOT}/ws1/sess_old/messages.jsonl`, 10)
      .add(`${ROOT}/ws2/sess_new/messages.jsonl`, 50)
      .add(`${ROOT}/ws2/sess_mid/messages.jsonl`, 30);
    expect(make(tree).loc.locate()).toEqual({ kind: "found", path: `${ROOT}/ws2/sess_new/messages.jsonl` });
  });

  it("ignores directories that are not sess_* in the fallback", () => {
    const tree = new FakeTree()
      .add(`${ROOT}/ws1/sess_a/messages.jsonl`, 10)
      .add(`${ROOT}/ws1/cli/messages.jsonl`, 500)
      .add(`${ROOT}/ws1/notes/messages.jsonl`, 600);
    expect(make(tree).loc.locate()).toEqual({ kind: "found", path: `${ROOT}/ws1/sess_a/messages.jsonl` });
  });

  it("returns unknown when no id is given and nothing exists", () => {
    expect(make(new FakeTree()).loc.locate()).toEqual({ kind: "unknown" });
  });

  it("rate-limits retries of a miss to once per 3000 ms", () => {
    const tree = new FakeTree().add(`${ROOT}/ws1/sess_x/messages.jsonl`);
    const { loc, clock } = make(tree);
    expect(loc.locate("abc")).toEqual({ kind: "unknown" });
    const afterFirst = tree.listCalls;
    tree.add(`${ROOT}/ws1/sess_abc/messages.jsonl`);

    clock.t = 2999;
    expect(loc.locate("abc")).toEqual({ kind: "unknown" });
    expect(tree.listCalls).toBe(afterFirst);

    clock.t = 3000;
    expect(loc.locate("abc")).toEqual({ kind: "found", path: `${ROOT}/ws1/sess_abc/messages.jsonl` });
  });

  it("caches found paths and rescans when the cached file disappears", () => {
    const tree = new FakeTree().add(`${ROOT}/ws1/abc/messages.jsonl`);
    const { loc } = make(tree);
    loc.locate("abc");
    const lists = tree.listCalls;
    loc.locate("abc");
    expect(tree.listCalls).toBe(lists);

    tree.files.delete(`${ROOT}/ws1/abc/messages.jsonl`);
    tree.add(`${ROOT}/ws2/abc/messages.jsonl`);
    expect(loc.locate("abc")).toEqual({ kind: "found", path: `${ROOT}/ws2/abc/messages.jsonl` });
  });
});

describe("newestSession (Stats, activity time)", () => {
  it("counts a never-prompted session that has only session.json, and returns its messages.jsonl path", () => {
    const tree = new FakeTree().add(`${ROOT}/ws/sess_old/messages.jsonl`, 100).add(`${ROOT}/ws/sess_new/session.json`, 500);
    const { loc } = make(tree);
    expect(loc.newestSession()).toEqual({ dirName: "sess_new", path: `${ROOT}/ws/sess_new/messages.jsonl`, activityMs: 500 });
  });
  it("uses the newest of session.json and messages.jsonl, and ignores non-sess entries", () => {
    const tree = new FakeTree()
      .add(`${ROOT}/ws/sess_a/session.json`, 100)
      .add(`${ROOT}/ws/sess_a/messages.jsonl`, 900)
      .add(`${ROOT}/ws/sess_b/messages.jsonl`, 800)
      .add(`${ROOT}/ws/other/messages.jsonl`, 9999);
    expect(make(tree).loc.newestSession()?.path).toBe(`${ROOT}/ws/sess_a/messages.jsonl`);
  });
  it("returns null without sessions and rescans at most once per ttl", () => {
    const tree = new FakeTree();
    const { loc, clock } = make(tree);
    expect(loc.newestSession()).toBeNull();
    tree.add(`${ROOT}/ws/sess_a/session.json`, 5);
    expect(loc.newestSession()).toBeNull(); // inside the ttl: cached
    clock.t = 1000;
    expect(loc.newestSession()?.activityMs).toBe(5);
  });
});
