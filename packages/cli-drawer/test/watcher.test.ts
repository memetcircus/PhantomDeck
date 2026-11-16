import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { PollTimer } from "@phantomdeck/core";
import { installCliDrawer } from "../src/index";
import type { CliDirent, CliFs, CliStat } from "../src/io/cli-fs";
import type { ExecPort } from "../src/io/exec";
import { createWatcherFromPorts } from "../src/install";
import { createCliLog } from "../src/drawer/logging";
import { TAB_LIST_INTERVAL_MS, WATCH_INTERVAL_MS, type CliWatcherChange } from "../src/drawer/watcher";
import type { TerminalApp } from "../src/mac/scripts";
import { cliDeps } from "./helpers/deps";

const HOME = "/Users/tester";
const LEASES = join(HOME, ".kiro", "session-leases");
const SESSIONS = join(HOME, ".kiro", "sessions");
const WS = join(SESSIONS, "ws-hash-1");

const PARENT = "sess_11111111-1111-4111-8111-111111111111";
const CHILD = "sess_22222222-2222-4222-8222-222222222222";
const OTHER = "sess_33333333-3333-4333-8333-333333333333";
const IDE = "sess_44444444-4444-4444-8444-444444444444";

interface Node {
  dir?: boolean;
  text?: string;
  mtimeMs: number;
}

/** A fake disk: an absolute path map, recording every call. */
function fakeFs(files: Map<string, Node>) {
  const calls: { op: string; path: string }[] = [];
  const fs: CliFs = {
    async readDir(path) {
      calls.push({ op: "readDir", path });
      const node = files.get(path);
      if (node?.dir !== true) throw new Error("ENOENT");
      const out: CliDirent[] = [];
      for (const [p, n] of files) {
        if (p.startsWith(path + "/") && !p.slice(path.length + 1).includes("/")) {
          out.push({ name: p.slice(path.length + 1), isFile: n.dir !== true, isDirectory: n.dir === true });
        }
      }
      return out;
    },
    async lstat(path): Promise<CliStat> {
      calls.push({ op: "lstat", path });
      const n = files.get(path);
      if (n === undefined) throw new Error("ENOENT");
      return { isFile: n.dir !== true, isDirectory: n.dir === true, size: n.text?.length ?? 0, mtimeMs: n.mtimeMs };
    },
    async readCapped(path, max) {
      calls.push({ op: "readCapped", path });
      const n = files.get(path);
      if (n?.text === undefined) throw new Error("ENOENT");
      return n.text.length > max ? null : n.text;
    },
  };
  return { fs, calls };
}

const lease = (clientName: string, pid: number) => JSON.stringify({ clientName, pid, parentPid: 1, token: "secret" });

/** The disk of check C2: a parent CLI session with a tangent child on the same pid, one more CLI session, one IDE lease. */
function c2Disk(): Map<string, Node> {
  const f = new Map<string, Node>();
  f.set(LEASES, { dir: true, mtimeMs: 1 });
  f.set(join(LEASES, `${PARENT}.lease`), { text: lease("kiro-cli", 500), mtimeMs: 1 });
  f.set(join(LEASES, `${CHILD}.lease`), { text: lease("kiro-cli", 500), mtimeMs: 1 });
  f.set(join(LEASES, `${OTHER}.lease`), { text: lease("kiro-cli", 600), mtimeMs: 1 });
  f.set(join(LEASES, `${IDE}.lease`), { text: lease("kiro-ide", 700), mtimeMs: 1 });
  f.set(SESSIONS, { dir: true, mtimeMs: 1 });
  f.set(WS, { dir: true, mtimeMs: 1 });
  const marker = { kiro: { executionTarget: { kind: "local" } } };
  f.set(join(WS, PARENT), { dir: true, mtimeMs: 100 });
  f.set(join(WS, PARENT, "session.json"), {
    text: JSON.stringify({ title: "Parent", workspacePaths: ["/w/p"], modelId: "m1", _meta: marker }),
    mtimeMs: 200,
  });
  f.set(join(WS, PARENT, "messages.jsonl"), { text: "", mtimeMs: 300 });
  f.set(join(WS, CHILD), { dir: true, mtimeMs: 900 });
  f.set(join(WS, CHILD, "session.json"), { text: JSON.stringify({ title: "Tangent", parentSessionId: PARENT }), mtimeMs: 900 });
  f.set(join(WS, CHILD, "messages.jsonl"), { text: "", mtimeMs: 950 });
  f.set(join(WS, OTHER), { dir: true, mtimeMs: 400 });
  f.set(join(WS, OTHER, "session.json"), { text: JSON.stringify({ title: "Other", _meta: marker }), mtimeMs: 500 });
  return f;
}

/** `ps` rows: each lease pid is a child of a `kiro-cli` on its own tty. */
const PS_OUT = ["  1     0 ??       launchd", " 400     1 ttys001  kiro-cli", " 500   400 ttys001  kiro-cli-chat",
  " 410     1 ttys002  kiro-cli", " 600   410 ttys002  kiro-cli-chat"].join("\n");

function fakeTimer() {
  const intervals: { fn: () => void; ms: number }[] = [];
  const timer: PollTimer = {
    setTimeout: vi.fn(),
    clearTimeout: vi.fn(),
    setInterval: vi.fn((fn: () => void, ms: number) => {
      intervals.push({ fn, ms });
      return intervals.length;
    }),
    clearInterval: vi.fn(),
  };
  return { timer, fire: () => intervals.forEach((i) => i.fn()), intervals };
}

function setup(files = c2Disk(), opts: { listTabs?: () => Promise<ReadonlyMap<string, TerminalApp>> } = {}) {
  const disk = fakeFs(files);
  const { timer, fire, intervals } = fakeTimer();
  let t = 0;
  const exec = vi.fn<ExecPort>(async () => ({ stdout: PS_OUT, stderr: "" }));
  const alive = new Set([500, 600, 700]);
  const d = cliDeps();
  const watcher = createWatcherFromPorts(
    { fs: disk.fs, exec, isAlive: (pid) => alive.has(pid), ...(opts.listTabs ? { listTabs: opts.listTabs } : {}) },
    { timer, now: () => t },
    HOME,
    createCliLog(d.logger),
  );
  const changes: CliWatcherChange[] = [];
  watcher.subscribe((c) => changes.push(c));
  return { watcher, disk, exec, alive, timer, fire, intervals, changes, advance: (ms: number) => (t += ms) };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("CliWatcher discovery", () => {
  it("polls every 2000 ms with the injected timer and stops on stop()", async () => {
    const s = setup();
    s.watcher.start();
    s.watcher.start();
    expect(s.intervals.map((i) => i.ms)).toEqual([WATCH_INTERVAL_MS]);
    await s.watcher.poll();
    s.watcher.stop();
    expect(s.timer.clearInterval).toHaveBeenCalledWith(1);
  });

  it("closed drawer: reads only leases, ps and CLI_Lease session.json; the child gets no card", async () => {
    const s = setup();
    s.watcher.start();
    await s.watcher.poll();
    const reads = s.disk.calls.filter((c) => c.op === "readCapped").map((c) => c.path).sort();
    expect(reads).toEqual(
      [
        join(LEASES, `${CHILD}.lease`),
        join(LEASES, `${IDE}.lease`),
        join(LEASES, `${OTHER}.lease`),
        join(LEASES, `${PARENT}.lease`),
        join(WS, CHILD, "session.json"),
        join(WS, OTHER, "session.json"),
        join(WS, PARENT, "session.json"),
      ].sort(),
    );
    // No messages.jsonl, no Activity_Time stat and no IDE Session_Dir while closed.
    expect(s.disk.calls.some((c) => c.path.endsWith("messages.jsonl"))).toBe(false);
    expect(s.disk.calls.some((c) => c.path.includes(IDE) && !c.path.startsWith(LEASES))).toBe(false);
    expect(s.exec).toHaveBeenCalledTimes(1);

    const live = s.watcher.snapshot().live;
    expect(live.map((l) => l.sessionId)).toEqual([PARENT, OTHER]);
    const parent = live[0]!;
    expect(parent).toMatchObject({ tty: "ttys001", ambiguous: false, state: "idle", title: null, folder: null, modelId: null, activityMs: 0 });
    expect(parent.children).toEqual([{ sessionId: CHILD }]);
    expect(live.every((l) => l.state === "idle")).toBe(true);
    expect(s.watcher.snapshot().past).toEqual([]);
    expect(s.watcher.snapshot().waiting).toBe(false);
    expect(JSON.stringify(s.watcher.snapshot())).not.toContain("secret");
  });

  it("runs ps only for new Live_CLI_Session pids", async () => {
    const s = setup();
    s.watcher.start();
    await s.watcher.poll();
    s.fire();
    await s.watcher.poll();
    expect(s.exec).toHaveBeenCalledTimes(1);
  });

  it("open drawer: titles, Activity_Time order, and the tab list only while open, every 10 s", async () => {
    const listTabs = vi.fn(async () => new Map<string, TerminalApp>([["ttys002", "terminal"]]));
    const s = setup(c2Disk(), { listTabs });
    s.watcher.start();
    await s.watcher.poll();
    expect(listTabs).not.toHaveBeenCalled();

    s.watcher.setDrawerOpen(true);
    await s.watcher.poll();
    expect(listTabs).toHaveBeenCalledTimes(1);
    const live = s.watcher.snapshot().live;
    // OTHER (activity 500) is newer than PARENT (activity 300): the child's newer files do not count.
    expect(live.map((l) => [l.sessionId, l.activityMs, l.title])).toEqual([
      [OTHER, 500, "Other"],
      [PARENT, 300, "Parent"],
    ]);
    expect(live[0]!.app).toBe("terminal");
    expect(live[1]!).toMatchObject({ folder: "/w/p", modelId: "m1", app: null });

    s.advance(WATCH_INTERVAL_MS);
    s.fire();
    await s.watcher.poll();
    expect(listTabs).toHaveBeenCalledTimes(1);
    s.advance(TAB_LIST_INTERVAL_MS);
    s.fire();
    await s.watcher.poll();
    expect(listTabs).toHaveBeenCalledTimes(2);

    s.watcher.setDrawerOpen(false);
    s.advance(TAB_LIST_INTERVAL_MS);
    s.fire();
    await s.watcher.poll();
    expect(listTabs).toHaveBeenCalledTimes(2);
    expect(s.watcher.snapshot().live.every((l) => l.title === null)).toBe(true);
  });

  it("skips a tick while a poll runs (single flight)", async () => {
    const s = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const orig = s.disk.fs.readDir;
    let readDirs = 0;
    s.disk.fs.readDir = async (p) => {
      if (p === LEASES) {
        readDirs += 1;
        await gate;
      }
      return orig(p);
    };
    s.watcher.start();
    s.fire();
    s.fire();
    await flush();
    expect(readDirs).toBe(1);
    release();
    await s.watcher.poll();
    expect(readDirs).toBe(1);
  });

  it("a session ending emits ended and drops its card", async () => {
    const s = setup();
    s.watcher.start();
    await s.watcher.poll();
    expect(s.changes).toHaveLength(1);
    expect(s.changes[0]!.ended).toEqual([]);
    s.alive.delete(600);
    s.fire();
    await s.watcher.poll();
    expect(s.changes).toHaveLength(2);
    expect(s.changes[1]!.ended).toEqual([OTHER]);
    expect(s.changes[1]!.snapshot.live.map((l) => l.sessionId)).toEqual([PARENT]);
    // An unchanged poll publishes nothing.
    s.fire();
    await s.watcher.poll();
    expect(s.changes).toHaveLength(2);
  });

  it("a poll that outlives stop() publishes nothing", async () => {
    const s = setup();
    s.watcher.start();
    s.watcher.stop();
    await s.watcher.poll();
    expect(s.changes).toEqual([]);
  });
});

describe("installCliDrawer with watch ports", () => {
  it("start runs the watcher, the drawer show and hide hooks set the open state, and no notification is sent", async () => {
    const files = c2Disk();
    const disk = fakeFs(files);
    const { timer, intervals } = fakeTimer();
    const d = cliDeps();
    const exec = vi.fn<ExecPort>(async () => ({ stdout: PS_OUT, stderr: "" }));
    const ports = {
      terminal: { running: vi.fn(), installed: vi.fn(), openWindow: vi.fn() },
      folder: { chooseFolder: vi.fn() },
      settings: { load: vi.fn(), save: vi.fn() },
      watch: { fs: disk.fs, exec, isAlive: () => true },
    } as unknown as NonNullable<typeof d.ports>;
    const handle = installCliDrawer({ ...d, timer, home: HOME, ports });
    expect(intervals).toHaveLength(0);
    handle.start();
    expect(intervals.map((i) => i.ms)).toEqual([WATCH_INTERVAL_MS]);
    await handle.watcher!.poll();
    expect(handle.watcher!.snapshot().live.map((l) => l.sessionId)).toEqual([PARENT, OTHER]);

    const contribution = d.registry.contribution("kiro-cli")!;
    contribution.onShow?.({ sub: null }, { isLive: () => true, setImage: vi.fn(), play: vi.fn(), stop: vi.fn() });
    await handle.watcher!.poll();
    expect(handle.watcher!.snapshot().live[0]!.title).toBe("Other");
    contribution.onHide?.();
    handle.stop();

    expect(d.notify).not.toHaveBeenCalled();
  });
});
