import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSilentLogger, type Logger } from "@phantomdeck/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCliLog } from "../src/drawer/logging";
import { type CliDirent, type CliFs, type CliStat, createNodeCliFs } from "../src/io/cli-fs";
import {
  SESSION_JSON_MAX_BYTES,
  createSessionJsonReader,
  parseSessionJson,
} from "../src/io/session-json";
import { createSessionLocator, isWorkspaceDirName, sessionsRoot } from "../src/io/session-locator";
import { linkGroups, toLeaseFacts } from "../src/model/groups";

const HOME = "/Users/someone";
const ROOT = sessionsRoot(HOME);

type Node = { kind: "dir" } | { kind: "symlink" } | { kind: "file"; text: string; mtimeMs: number };

/** In-memory `CliFs` over absolute paths. Directories are implied by their children or listed explicitly. */
function fakeTree(nodes: Map<string, Node>) {
  const calls = { readDir: [] as string[], lstat: [] as string[], read: [] as string[] };
  const kindOf = (path: string): Node | undefined => {
    const n = nodes.get(path);
    if (n) return n;
    for (const key of nodes.keys()) if (key.startsWith(`${path}/`)) return { kind: "dir" };
    return undefined;
  };
  const fs: CliFs = {
    async readDir(path): Promise<CliDirent[]> {
      calls.readDir.push(path);
      if (kindOf(path)?.kind !== "dir") throw new Error("ENOENT");
      const names = new Set<string>();
      for (const key of nodes.keys()) {
        if (key.startsWith(`${path}/`)) names.add(key.slice(path.length + 1).split("/")[0] ?? "");
      }
      return [...names].map((name) => {
        const k = kindOf(join(path, name))?.kind;
        return { name, isFile: k === "file", isDirectory: k === "dir" };
      });
    },
    async lstat(path): Promise<CliStat> {
      calls.lstat.push(path);
      const n = kindOf(path);
      if (!n) throw new Error("ENOENT");
      if (n.kind === "file") return { isFile: true, isDirectory: false, size: Buffer.byteLength(n.text), mtimeMs: n.mtimeMs };
      return { isFile: false, isDirectory: n.kind === "dir", size: 0, mtimeMs: 0 };
    },
    async readCapped(path, maxBytes) {
      calls.read.push(path);
      const n = nodes.get(path);
      if (!n || n.kind !== "file") throw new Error("ENOENT");
      return Buffer.byteLength(n.text) > maxBytes ? null : n.text;
    },
  };
  return { fs, calls };
}

const file = (text: string, mtimeMs = 1): Node => ({ kind: "file", text, mtimeMs });
const sessionJson = (fields: Record<string, unknown>): string => JSON.stringify(fields);
const MARKER = { _meta: { kiro: { executionTarget: { kind: "local" } } } };

describe("isWorkspaceDirName", () => {
  it.each([
    ["ab12cd", true],
    ["cli", false],
    [".hidden", false],
    ["..", false],
    ["", false],
  ])("%j gives %s", (name, ok) => {
    expect(isWorkspaceDirName(name)).toBe(ok);
  });
});

describe("SessionLocator (R5.1, R27.7, R27.8)", () => {
  function setup(entries: [string, Node][]) {
    const nodes = new Map(entries);
    const tree = fakeTree(nodes);
    return { nodes, ...tree, locator: createSessionLocator({ fs: tree.fs, home: HOME }) };
  }

  it("finds the Session_Dir among several workspaces without computing the hash", async () => {
    const { locator } = setup([
      [join(ROOT, "ws1", "sess_a", "session.json"), file("{}")],
      [join(ROOT, "ws2", "sess_b", "session.json"), file("{}")],
      [join(ROOT, "ws3", "sess_c", "messages.jsonl"), file("")],
    ]);
    expect(await locator.locate("sess_b")).toBe(join(ROOT, "ws2", "sess_b"));
    expect(await locator.locate("sess_c")).toBe(join(ROOT, "ws3", "sess_c"));
    expect(await locator.locate("sess_a")).toBe(join(ROOT, "ws1", "sess_a"));
  });

  it("skips cli, dot names, files and symlinks", async () => {
    const { locator } = setup([
      [join(ROOT, "cli", "sess_a", "session.json"), file("{}")],
      [join(ROOT, ".tmp", "sess_a", "session.json"), file("{}")],
      [join(ROOT, "linkws"), { kind: "symlink" }],
      [join(ROOT, "plain.json"), file("{}")],
      [join(ROOT, "ws1", "sess_a"), { kind: "symlink" }],
      [join(ROOT, "ws2", "sess_a"), file("{}")],
    ]);
    expect(await locator.locate("sess_a")).toBeNull();
  });

  it("refuses an invalid Session_Id without any read", async () => {
    const { locator, calls } = setup([[join(ROOT, "ws1", "x", "session.json"), file("{}")]]);
    for (const id of ["..", "../ws1", "a/b", "", "sess a"]) expect(await locator.locate(id)).toBeNull();
    expect(calls.readDir).toEqual([]);
    expect(calls.lstat).toEqual([]);
  });

  it("caches a found path and retries a miss on the next call", async () => {
    const { nodes, calls, locator } = setup([[join(ROOT, "ws1", "sess_a", "session.json"), file("{}")]]);
    expect(await locator.locate("sess_a")).toBe(join(ROOT, "ws1", "sess_a"));
    expect(await locator.locate("sess_a")).toBe(join(ROOT, "ws1", "sess_a"));
    expect(calls.readDir).toHaveLength(1);

    expect(await locator.locate("sess_new")).toBeNull();
    nodes.set(join(ROOT, "ws2", "sess_new", "session.json"), file("{}"));
    expect(await locator.locate("sess_new")).toBe(join(ROOT, "ws2", "sess_new"));
    expect(calls.readDir).toHaveLength(3);
  });

  it("gives null when the sessions folder is missing", async () => {
    const { locator } = setup([]);
    expect(await locator.locate("sess_a")).toBeNull();
  });

  it("opens only paths under ~/.kiro/sessions", async () => {
    const { calls, locator } = setup([
      [join(ROOT, "ws1", "sess_a", "session.json"), file("{}")],
      [join(ROOT, "ws2", "other", "session.json"), file("{}")],
    ]);
    await locator.locate("sess_zz");
    for (const p of [...calls.readDir, ...calls.lstat]) expect(p === ROOT || p.startsWith(`${ROOT}/`)).toBe(true);
  });
});

describe("parseSessionJson (R5, R7.9, R7.11)", () => {
  it("keeps only the listed facts", () => {
    const text = sessionJson({
      title: "Fix the thing",
      lastModifiedAt: "2026-11-15T10:00:00Z",
      workspacePaths: ["/Users/someone/proj", "/other"],
      modelId: "claude-x",
      parentSessionId: "sess_parent",
      status: "in_progress",
      ...MARKER,
    });
    expect(parseSessionJson(text)).toEqual({
      title: "Fix the thing",
      lastModifiedAt: "2026-11-15T10:00:00Z",
      folder: "/Users/someone/proj",
      modelId: "claude-x",
      parentSessionId: "sess_parent",
      hasMarker: true,
    });
  });

  it("gives null fields and no marker for an empty object", () => {
    expect(parseSessionJson("{}")).toEqual({
      title: null,
      lastModifiedAt: null,
      folder: null,
      modelId: null,
      parentSessionId: null,
      hasMarker: false,
    });
  });

  it.each([
    ["number", 7],
    ["object", { id: "sess_a" }],
    ["path", "../sess_a"],
    ["space", "sess a"],
    ["empty", ""],
    ["null", null],
  ])("gives parentSessionId null for a %s value", (_label, value) => {
    expect(parseSessionJson(sessionJson({ parentSessionId: value }))?.parentSessionId).toBeNull();
  });

  it.each([
    ["null", null],
    ["array", [{ kind: "local" }]],
    ["string", "local"],
  ])("gives no marker when executionTarget is %s", (_label, target) => {
    expect(parseSessionJson(sessionJson({ _meta: { kiro: { executionTarget: target } } }))?.hasMarker).toBe(false);
  });

  it.each([
    ["garbage", "{not json"],
    ["array", "[1]"],
    ["null", "null"],
    ["string", '"x"'],
    ["oversize", sessionJson({ pad: "x".repeat(SESSION_JSON_MAX_BYTES) })],
  ])("returns null for %s", (_label, text) => {
    expect(parseSessionJson(text)).toBeNull();
  });
});

describe("SessionJsonReader (R5.6, R7.16, R26.1, R27.8, R28.3)", () => {
  const WS = join(ROOT, "ws1");
  function setup(entries: [string, Node][], logger: Logger = createSilentLogger()) {
    const nodes = new Map(entries);
    const tree = fakeTree(nodes);
    const reader = createSessionJsonReader({ fs: tree.fs, log: createCliLog(logger) });
    const locator = createSessionLocator({ fs: tree.fs, home: HOME });
    return { nodes, ...tree, reader, locator };
  }

  it("reads facts of a parent and a tangent child in several workspaces", async () => {
    const { reader, locator } = setup([
      [join(WS, "sess_parent", "session.json"), file(sessionJson({ title: "P", ...MARKER }))],
      [join(ROOT, "ws2", "sess_child", "session.json"), file(sessionJson({ parentSessionId: "sess_parent" }))],
    ]);
    const parentDir = await locator.locate("sess_parent");
    const childDir = await locator.locate("sess_child");
    const parent = await reader.readSessionJson(parentDir ?? "");
    const child = await reader.readSessionJson(childDir ?? "");
    expect(parent).toMatchObject({ title: "P", parentSessionId: null, hasMarker: true });
    // A Tangent_Dir: valid parentSessionId and no marker. linkGroups (task 2.9) links it to sess_parent.
    expect(child).toMatchObject({ parentSessionId: "sess_parent", hasMarker: false });
    const linked = linkGroups([
      toLeaseFacts({ sessionId: "sess_parent", pid: 4242 }, parent),
      toLeaseFacts({ sessionId: "sess_child", pid: 4242 }, child),
    ]);
    expect(Object.fromEntries(linked.groups)).toEqual({ sess_parent: ["sess_child"] });
    expect(linked.ignored).toEqual([]);
  });

  it("links a child directory's parseSessionJson facts to its parent through linkGroups", () => {
    const parent = parseSessionJson(sessionJson({ title: "P", ...MARKER }));
    const child = parseSessionJson(sessionJson({ parentSessionId: "sess_parent" }));
    const linked = linkGroups([
      toLeaseFacts({ sessionId: "sess_child", pid: 77 }, child),
      toLeaseFacts({ sessionId: "sess_parent", pid: 77 }, parent),
    ]);
    expect(Object.fromEntries(linked.groups)).toEqual({ sess_parent: ["sess_child"] });
    expect(linked.ignored).toEqual([]);
  });

  it("gives null for a missing, oversize, malformed or symlinked file", async () => {
    const { reader } = setup([
      [join(WS, "sess_big", "session.json"), file(sessionJson({ pad: "x".repeat(SESSION_JSON_MAX_BYTES) }))],
      [join(WS, "sess_bad", "session.json"), file("{oops")],
      [join(WS, "sess_link", "session.json"), { kind: "symlink" }],
      [join(WS, "sess_empty", "messages.jsonl"), file("")],
    ]);
    for (const id of ["sess_big", "sess_bad", "sess_link", "sess_empty", "sess_gone"]) {
      expect(await reader.readSessionJson(join(WS, id))).toBeNull();
    }
  });

  it("does not re-read an unchanged file and re-reads after a change", async () => {
    const path = join(WS, "sess_a", "session.json");
    const { nodes, calls, reader } = setup([[path, file(sessionJson({ modelId: "m1", ...MARKER }), 1)]]);
    expect((await reader.readSessionJson(join(WS, "sess_a")))?.modelId).toBe("m1");
    expect((await reader.readSessionJson(join(WS, "sess_a")))?.modelId).toBe("m1");
    expect(calls.read).toEqual([path]);
    expect(calls.lstat).toEqual([path, path]);

    nodes.set(path, file(sessionJson({ modelId: "m2", ...MARKER }), 2));
    expect((await reader.readSessionJson(join(WS, "sess_a")))?.modelId).toBe("m2");
    expect(calls.read).toEqual([path, path]);
  });

  it("does not re-read an unchanged malformed file and logs it once at debug with the id only", async () => {
    const logger = createSilentLogger();
    const debug = vi.spyOn(logger, "debug");
    const info = vi.spyOn(logger, "info");
    const path = join(WS, "sess_bad", "session.json");
    const { calls, reader } = setup([[path, file('{"title": "Secret title", ')]], logger);
    await reader.readSessionJson(join(WS, "sess_bad"));
    await reader.readSessionJson(join(WS, "sess_bad"));
    expect(calls.read).toEqual([path]);
    expect(debug).toHaveBeenCalledTimes(1);
    expect(debug).toHaveBeenCalledWith("cli session.json skipped: malformed", { sessionId: "sess_bad" });
    expect(info).not.toHaveBeenCalled();
  });

  it("never logs a title or a folder", async () => {
    const logger = createSilentLogger();
    const lines: unknown[] = [];
    for (const level of ["debug", "info", "warn", "error"] as const) {
      vi.spyOn(logger, level).mockImplementation((...args: unknown[]) => void lines.push(args));
    }
    const { reader } = setup(
      [[join(WS, "sess_a", "session.json"), file(sessionJson({ title: "Secret title", workspacePaths: ["/secret/folder"] }))]],
      logger,
    );
    await reader.readSessionJson(join(WS, "sess_a"));
    expect(JSON.stringify(lines)).not.toMatch(/Secret title|secret\/folder/);
  });
});

describe("createNodeCliFs directory facts", () => {
  let root: string | undefined;
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = undefined;
  });

  it("locates a real Session_Dir, skips a symlinked one and reads its session.json", async () => {
    root = mkdtempSync(join(tmpdir(), "pd-cli-sessions-"));
    const base = sessionsRoot(root);
    mkdirSync(join(base, "ws1", "sess_a"), { recursive: true });
    writeFileSync(join(base, "ws1", "sess_a", "session.json"), sessionJson({ modelId: "m", ...MARKER }));
    mkdirSync(join(root, "elsewhere", "sess_b"), { recursive: true });
    symlinkSync(join(root, "elsewhere", "sess_b"), join(base, "ws1", "sess_b"));
    const fs = createNodeCliFs();
    const locator = createSessionLocator({ fs, home: root });
    expect(await locator.locate("sess_b")).toBeNull();
    const dir = await locator.locate("sess_a");
    expect(dir).toBe(join(base, "ws1", "sess_a"));
    const reader = createSessionJsonReader({ fs });
    expect(await reader.readSessionJson(dir ?? "")).toMatchObject({ modelId: "m", hasMarker: true });
  });
});
