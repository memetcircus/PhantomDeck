import { describe, expect, it } from "vitest";
import {
  FOCUS_EXEC_TIMEOUT_MS,
  FOCUS_MAX_OUTPUT_BYTES,
  FOCUS_SQL,
  SQLITE_BINARY,
  createFocusSignal,
  isValidDbPath,
  parseFocusedSession,
} from "../src/stats/focus-signal";
import type { FocusExec, FocusFs } from "../src/stats/focus-signal";

const ROOT = "/ws";
const value = (focused: unknown) => JSON.stringify({ firstTimeProject: false, "sessionPanels.entries": [], "sessionPanels.focused": focused });

class FakeFs implements FocusFs {
  files = new Map<string, { mtimeMs: number; size: number; text?: string }>();
  dirs = new Map<string, string[]>();
  statCalls = 0;
  listDir(path: string) {
    return this.dirs.get(path) ?? null;
  }
  stat(path: string) {
    this.statCalls++;
    const f = this.files.get(path);
    return f ? { mtimeMs: f.mtimeMs, size: f.size } : null;
  }
  readText(path: string) {
    return this.files.get(path)?.text ?? null;
  }
  addWorkspace(name: string, folder: string, mtimeMs: number) {
    this.dirs.set(ROOT, [...(this.dirs.get(ROOT) ?? []), name]);
    this.files.set(`${ROOT}/${name}/workspace.json`, { mtimeMs: 0, size: 1, text: JSON.stringify({ folder }) });
    this.files.set(`${ROOT}/${name}/state.vscdb`, { mtimeMs, size: 100 });
  }
  touch(name: string, mtimeMs: number) {
    this.files.get(`${ROOT}/${name}/state.vscdb`)!.mtimeMs = mtimeMs;
  }
}

function setup(output: string | Error = value("sess_a")) {
  const fs = new FakeFs();
  fs.addWorkspace("h1", "file:///Users/me/proj", 10);
  fs.addWorkspace("h2", "file:///Users/me/other%20dir", 20);
  const clock = { t: 0 };
  const calls: Array<{ file: string; args: readonly string[]; options: unknown }> = [];
  let out: string | Error = output;
  const exec: FocusExec = async (file, args, options) => {
    calls.push({ file, args, options });
    if (out instanceof Error) throw out;
    return out;
  };
  const signal = createFocusSignal({ fs, exec, storageRoot: ROOT, now: () => clock.t });
  return { fs, clock, calls, signal, setOut: (o: string | Error) => (out = o) };
}

describe("parseFocusedSession", () => {
  it("reads the flat dotted key", () => {
    expect(parseFocusedSession(`${value("sess_x")}\n`)).toBe("sess_x");
  });
  it.each([["not json"], ["{}"], ["[]"], ["null"], [value(5)], [value("../x")], [value("")], [JSON.stringify({ sessionPanels: { focused: "sess_x" } })]])(
    "returns null for %s",
    (text) => {
      expect(parseFocusedSession(text)).toBeNull();
    },
  );
});

describe("isValidDbPath", () => {
  it("accepts only <root>/<one dir>/state.vscdb", () => {
    expect(isValidDbPath(ROOT, "/ws/h1/state.vscdb")).toBe(true);
    for (const bad of ["/ws/state.vscdb", "/ws/h1/other.db", "/ws/../etc/state.vscdb", "/ws/a/b/state.vscdb", "/tmp/h1/state.vscdb", "/wsx/h1/state.vscdb", "/ws/./state.vscdb", "/ws//state.vscdb", "h1/state.vscdb"]) {
      expect(isValidDbPath(ROOT, bad), bad).toBe(false);
    }
  });
});

describe("focus signal", () => {
  it("runs sqlite3 through exec with fixed arguments and the validated path last but one", async () => {
    const { signal, calls } = setup();
    expect(await signal.poll("/Users/me/proj")).toBe(true);
    expect(signal.current()).toBe("sess_a");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.file).toBe(SQLITE_BINARY);
    expect(calls[0]!.args).toEqual(["-readonly", "-cmd", ".timeout 500", "/ws/h1/state.vscdb", FOCUS_SQL]);
    expect(calls[0]!.options).toEqual({ timeout: FOCUS_EXEC_TIMEOUT_MS, maxBuffer: FOCUS_MAX_OUTPUT_BYTES });
  });
  it("picks the workspace by folder, decoding the URI, and caches cwd to db", async () => {
    const { signal, calls, fs } = setup();
    await signal.poll("/Users/me/other dir");
    expect(calls[0]!.args).toContain("/ws/h2/state.vscdb");
    fs.dirs.set(ROOT, []);
    fs.touch("h2", 99);
    await signal.poll("/Users/me/other dir");
    expect(calls).toHaveLength(2);
    expect(calls[1]!.args).toContain("/ws/h2/state.vscdb");
  });
  it("a cwd inside a workspace folder matches it", async () => {
    const { signal, calls } = setup();
    await signal.poll("/Users/me/proj/packages/core");
    expect(calls[0]!.args).toContain("/ws/h1/state.vscdb");
  });
  it("without a cwd uses the newest db by mtime", async () => {
    const { signal, calls } = setup();
    await signal.poll(null);
    expect(calls[0]!.args).toContain("/ws/h2/state.vscdb");
  });
  it("an unknown cwd falls back to the newest db and rescans at most every 30 s", async () => {
    const { signal, fs, clock, calls } = setup();
    await signal.poll("/nowhere");
    expect(calls[0]!.args).toContain("/ws/h2/state.vscdb");
    fs.addWorkspace("h3", "file:///nowhere", 30);
    clock.t = 29_000;
    await signal.poll("/nowhere");
    expect(calls).toHaveLength(1);
    clock.t = 31_000;
    await signal.poll("/nowhere");
    expect(calls[1]!.args).toContain("/ws/h3/state.vscdb");
  });
  it("queries only when the mtime changed and caches the value", async () => {
    const { signal, calls, fs, setOut } = setup();
    await signal.poll(null);
    expect(await signal.poll(null)).toBe(false);
    expect(await signal.poll(null)).toBe(false);
    expect(calls).toHaveLength(1);
    setOut(value("sess_b"));
    fs.touch("h2", 21);
    expect(await signal.poll(null)).toBe(true);
    expect(calls).toHaveLength(2);
    expect(signal.current()).toBe("sess_b");
  });
  it("a changed size alone triggers a query", async () => {
    const { signal, calls, fs } = setup();
    await signal.poll(null);
    fs.files.get("/ws/h2/state.vscdb")!.size = 101;
    await signal.poll(null);
    expect(calls).toHaveLength(2);
  });
  it.each([
    ["busy", Object.assign(new Error("busy"), { code: 5 })],
    ["timeout", Object.assign(new Error("t"), { killed: true })],
    ["missing binary", Object.assign(new Error("x"), { code: "ENOENT" })],
  ])("%s means unavailable and is retried on the next poll", async (_n, err) => {
    const { signal, calls, setOut } = setup(err);
    expect(await signal.poll(null)).toBe(false);
    expect(signal.current()).toBeNull();
    setOut(value("sess_a"));
    expect(await signal.poll(null)).toBe(true);
    expect(calls).toHaveLength(2);
  });
  it("malformed output and an invalid id are unavailable", async () => {
    const { signal, setOut, fs } = setup("garbage");
    await signal.poll(null);
    expect(signal.current()).toBeNull();
    setOut(value("../../x"));
    fs.touch("h2", 50);
    await signal.poll(null);
    expect(signal.current()).toBeNull();
  });
  it("a missing workspace db is unavailable and spawns nothing", async () => {
    const { signal, calls, fs } = setup();
    fs.files.clear();
    expect(await signal.poll(null)).toBe(false);
    expect(calls).toHaveLength(0);
  });
  it("never queries a path outside the storage root", async () => {
    const { fs, calls } = setup();
    fs.dirs.set(ROOT, ["..", "a/b", "ok"]);
    fs.files.set("/ws/ok/workspace.json", { mtimeMs: 0, size: 1, text: JSON.stringify({ folder: "file:///x" }) });
    fs.files.set("/ws/ok/state.vscdb", { mtimeMs: 1, size: 1 });
    const signal = createFocusSignal({ fs, exec: async (f, a) => (calls.push({ file: f, args: a, options: {} }), value("sess_a")), storageRoot: ROOT, now: () => 0 });
    await signal.poll(null);
    expect(calls.map((c) => c.args[3])).toEqual(["/ws/ok/state.vscdb"]);
  });
});
