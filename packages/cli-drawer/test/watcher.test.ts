import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ContributionHost, type PollTimer } from "@phantomdeck/core";
import { installCliDrawer } from "../src/index";
import type { CliDirent, CliFs, CliLogFs, CliStat } from "../src/io/cli-fs";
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
  const fs: CliFs & CliLogFs = {
    async readRange(path, position, length) {
      calls.push({ op: "readRange", path });
      const n = files.get(path);
      if (n?.text === undefined) throw new Error("ENOENT");
      return new TextEncoder().encode(n.text).slice(position, position + length);
    },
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
    { fs: disk.fs, logFs: disk.fs, exec, isAlive: (pid) => alive.has(pid), ...(opts.listTabs ? { listTabs: opts.listTabs } : {}) },
    { timer, now: () => t },
    HOME,
    createCliLog(d.logger),
  );
  const changes: CliWatcherChange[] = [];
  watcher.subscribe((c) => changes.push(c));
  /** Append JSON lines to a file of the fake disk with a new mtime. */
  const append = (path: string, ...records: object[]) => {
    const n = files.get(path) ?? { text: "", mtimeMs: 0 };
    files.set(path, { text: (n.text ?? "") + records.map((r) => JSON.stringify(r) + "\n").join(""), mtimeMs: n.mtimeMs + 1 });
  };
  return { watcher, disk, exec, alive, timer, fire, intervals, changes, files, append, advance: (ms: number) => (t += ms) };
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

  it("calls poll listeners after every poll, also when nothing changed, after the change listeners (Voice ticks)", async () => {
    const s = setup();
    const order: string[] = [];
    s.watcher.subscribe(() => order.push("change"));
    const off = s.watcher.subscribePolls(() => order.push("poll"));
    await s.watcher.poll();
    await s.watcher.poll();
    expect(order).toEqual(["change", "poll", "poll"]);
    off();
    await s.watcher.poll();
    expect(order).toHaveLength(3);
  });

  it("closed drawer: reads only leases, ps, CLI_Lease session.json and group members' messages.jsonl; the child gets no card", async () => {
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
    // messages.jsonl only of the Session_Group members (OTHER has none on disk); no IDE Session_Dir.
    const logPaths = [...new Set(s.disk.calls.filter((c) => c.path.endsWith("messages.jsonl")).map((c) => c.path))].sort();
    expect(logPaths).toEqual([join(WS, CHILD, "messages.jsonl"), join(WS, OTHER, "messages.jsonl"), join(WS, PARENT, "messages.jsonl")].sort());
    expect(s.disk.calls.filter((c) => c.op === "readRange").every((c) => c.path.endsWith("messages.jsonl"))).toBe(true);
    expect(s.disk.calls.some((c) => c.path.includes(IDE) && !c.path.startsWith(LEASES))).toBe(false);
    expect(s.exec).toHaveBeenCalledTimes(1);

    const live = s.watcher.snapshot().live;
    expect(live.map((l) => l.sessionId)).toEqual([PARENT, OTHER]);
    const parent = live[0]!;
    expect(parent).toMatchObject({ tty: "ttys001", ambiguous: false, state: "idle", title: null, folder: null, modelId: null, activityMs: 0 });
    expect(parent.children.map((c) => c.sessionId)).toEqual([CHILD]);
    expect(parent.children[0]!.log).toMatchObject({ lastTurn: null });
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

const turn = (type: "turn_start" | "turn_end") => ({ payload: { type } });
const pending = (toolCallId: string) => ({ payload: { type: "pending_interaction", interactionType: "tool_approval", toolCallId } });
const resolved = (toolCallId: string) => ({ payload: { type: "interaction_resolved", toolCallId } });

describe("CliWatcher log state (R6.9, R7.9, R7.13 to R7.17, R23.10)", () => {
  const PARENT_LOG = join(WS, PARENT, "messages.jsonl");
  const CHILD_LOG = join(WS, CHILD, "messages.jsonl");

  it("the parent card shows the child's working and waiting while the drawer is closed, and publishes waiting changes", async () => {
    const s = setup();
    s.watcher.start();
    await s.watcher.poll();
    expect(s.watcher.snapshot().live[0]!.state).toBe("idle");

    s.append(CHILD_LOG, turn("turn_start"));
    s.fire();
    await s.watcher.poll();
    let snap = s.watcher.snapshot();
    expect(snap.live.map((l) => [l.sessionId, l.state])).toEqual([
      [PARENT, "working"],
      [OTHER, "idle"],
    ]);
    expect(snap.live[0]!.children[0]!.log.lastTurn).toBe("turn_start");
    expect(snap.waiting).toBe(false);
    expect(s.changes.at(-1)!.waitingChanged).toBe(false);

    s.append(CHILD_LOG, pending("t1"));
    s.fire();
    await s.watcher.poll();
    snap = s.watcher.snapshot();
    expect(snap.live[0]!.state).toBe("waiting");
    expect(snap.waiting).toBe(true);
    expect(s.changes.at(-1)!.waitingChanged).toBe(true);
    expect([...snap.live[0]!.children[0]!.log.openApprovals]).toEqual(["t1"]);

    s.append(CHILD_LOG, resolved("t1"));
    s.fire();
    await s.watcher.poll();
    expect(s.watcher.snapshot().live[0]!.state).toBe("working");
    expect(s.watcher.snapshot().waiting).toBe(false);
    expect(s.changes.at(-1)!.waitingChanged).toBe(true);

    s.append(CHILD_LOG, turn("turn_end"));
    s.fire();
    await s.watcher.poll();
    expect(s.watcher.snapshot().live[0]!.state).toBe("idle");
    expect(s.watcher.snapshot().live.some((l) => l.title !== null)).toBe(false);
  });

  it("a parent approval with only a child Open_Turn is working, not waiting", async () => {
    const s = setup();
    s.append(PARENT_LOG, pending("p1"));
    s.append(CHILD_LOG, turn("turn_start"));
    s.watcher.start();
    await s.watcher.poll();
    expect(s.watcher.snapshot().live[0]!.state).toBe("working");
    expect(s.watcher.snapshot().waiting).toBe(false);
  });

  it("only appended bytes are read on the next poll", async () => {
    const s = setup();
    s.append(PARENT_LOG, turn("turn_start"));
    s.watcher.start();
    await s.watcher.poll();
    const before = s.disk.calls.filter((c) => c.op === "readRange").length;
    s.fire();
    await s.watcher.poll();
    expect(s.disk.calls.filter((c) => c.op === "readRange").length).toBe(before);
  });

  it("an ignored Tangent_Dir gets no messages.jsonl read", async () => {
    const files = c2Disk();
    const ORPHAN = "sess_55555555-5555-4555-8555-555555555555";
    files.set(join(LEASES, `${ORPHAN}.lease`), { text: lease("kiro-cli", 600), mtimeMs: 1 });
    files.set(join(WS, ORPHAN), { dir: true, mtimeMs: 1 });
    files.set(join(WS, ORPHAN, "session.json"), {
      text: JSON.stringify({ parentSessionId: "sess_99999999-9999-4999-8999-999999999999" }),
      mtimeMs: 1,
    });
    files.set(join(WS, ORPHAN, "messages.jsonl"), { text: JSON.stringify(turn("turn_start")) + "\n", mtimeMs: 1 });
    const s = setup(files);
    s.watcher.start();
    await s.watcher.poll();
    s.watcher.setDrawerOpen(true);
    await s.watcher.poll();
    expect(s.disk.calls.some((c) => c.path === join(WS, ORPHAN, "messages.jsonl"))).toBe(false);
    expect(s.watcher.snapshot().live.map((l) => l.sessionId)).not.toContain(ORPHAN);
    expect(s.watcher.snapshot().live.every((l) => l.state === "idle")).toBe(true);
  });

  it("open drawer orders a waiting card first", async () => {
    const s = setup();
    s.append(PARENT_LOG, turn("turn_start"), pending("a"));
    s.watcher.setDrawerOpen(true);
    s.watcher.start();
    await s.watcher.poll();
    expect(s.watcher.snapshot().live.map((l) => [l.sessionId, l.state])).toEqual([
      [PARENT, "waiting"],
      [OTHER, "idle"],
    ]);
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
      watch: { fs: disk.fs, logFs: disk.fs, exec, isAlive: () => true },
    } as unknown as NonNullable<typeof d.ports>;
    const store = { getSnapshot: vi.fn(() => ({ epoch: 0 })), closeDrawer: vi.fn() };
    const host = new ContributionHost({ registry: d.registry, store });
    const handle = installCliDrawer({ ...d, host, timer, home: HOME, ports });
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

    // CLI work reaches no core store: a waiting session dispatches nothing (R24.1).
    files.set(join(WS, PARENT, "messages.jsonl"), {
      text: [turn("turn_start"), pending("x")].map((r) => JSON.stringify(r) + "\n").join(""),
      mtimeMs: 301,
    });
    await handle.watcher!.poll();
    expect(handle.watcher!.snapshot().waiting).toBe(true);
    expect(store.closeDrawer).not.toHaveBeenCalled();
    handle.stop();

    expect(d.notify).not.toHaveBeenCalled();
  });
});

describe("CliWatcher past cards (task 9.1)", () => {
  const PAST_A = "sess_55555555-5555-4555-8555-555555555555";
  const PAST_B = "sess_66666666-6666-4666-8666-666666666666";
  const IDE_DIR = "sess_77777777-7777-4777-8777-777777777777";
  const marker = { kiro: { executionTarget: { kind: "local" } } };
  function pastDisk(): Map<string, Node> {
    const f = c2Disk();
    f.set(join(WS, PAST_A), { dir: true, mtimeMs: 1000 });
    f.set(join(WS, PAST_A, "session.json"), {
      text: JSON.stringify({ title: "Old one", lastModifiedAt: new Date(0).toISOString(), workspacePaths: ["/w/a"], _meta: marker }),
      mtimeMs: 1000,
    });
    f.set(join(WS, PAST_B), { dir: true, mtimeMs: 2000 });
    f.set(join(WS, PAST_B, "session.json"), {
      text: JSON.stringify({ title: "New one", lastModifiedAt: new Date(7_200_000).toISOString(), workspacePaths: ["/w/b"], _meta: marker }),
      mtimeMs: 2000,
    });
    f.set(join(WS, IDE_DIR), { dir: true, mtimeMs: 3000 });
    f.set(join(WS, IDE_DIR, "session.json"), {
      text: JSON.stringify({ title: "ide", lastModifiedAt: new Date(1).toISOString() }),
      mtimeMs: 3000,
    });
    return f;
  }
  const wsListings = (calls: { op: string; path: string }[]) => calls.filter((c) => c.op === "readDir" && c.path === WS);

  it("scans nothing while the drawer is closed", async () => {
    const s = setup(pastDisk());
    s.watcher.start();
    await s.watcher.poll();
    s.advance(60_000);
    await s.watcher.poll();
    expect(wsListings(s.disk.calls)).toEqual([]);
    expect(s.disk.calls.some((c) => c.path.includes(PAST_A) || c.path.includes(PAST_B))).toBe(false);
    expect(s.watcher.snapshot().past).toEqual([]);
  });

  it("open: past cards follow the live cards newest first with a time badge; no IDE session, no live id, no tangent", async () => {
    const s = setup(pastDisk());
    s.advance(3 * 3_600_000);
    s.watcher.setDrawerOpen(true);
    await s.watcher.poll();
    const snap = s.watcher.snapshot();
    expect(snap.live.map((l) => l.sessionId)).toEqual([OTHER, PARENT]);
    expect(snap.past.map((p) => [p.sessionId, p.title, p.badge, p.state])).toEqual([
      [PAST_B, "New one", "1h", "past"],
      [PAST_A, "Old one", "3h", "past"],
    ]);
  });

  it("scans at most every 10 s while open, and again at once after a reopen", async () => {
    const s = setup(pastDisk());
    s.watcher.setDrawerOpen(true);
    await s.watcher.poll();
    expect(wsListings(s.disk.calls)).toHaveLength(1);
    s.advance(WATCH_INTERVAL_MS);
    await s.watcher.poll();
    s.advance(WATCH_INTERVAL_MS);
    await s.watcher.poll();
    expect(wsListings(s.disk.calls)).toHaveLength(1);
    expect(s.watcher.snapshot().past).toHaveLength(2);
    s.advance(10_000);
    await s.watcher.poll();
    expect(wsListings(s.disk.calls)).toHaveLength(2);
    s.watcher.setDrawerOpen(false);
    await s.watcher.poll();
    expect(s.watcher.snapshot().past).toEqual([]);
    s.watcher.setDrawerOpen(true);
    await s.watcher.poll();
    expect(wsListings(s.disk.calls)).toHaveLength(3);
  });

  it("fills only the free slots, and scans nothing with no free slot", async () => {
    const f = pastDisk();
    const s = setup(f);
    // 8 live sessions: PARENT, OTHER and six more leases without a Session_Dir.
    for (let i = 0; i < 6; i++) {
      f.set(join(LEASES, `sess_8888888${i}-0000-4000-8000-000000000000.lease`), { text: lease("kiro-cli", 800 + i), mtimeMs: 1 });
      s.alive.add(800 + i);
    }
    s.watcher.setDrawerOpen(true);
    await s.watcher.poll();
    expect(s.watcher.snapshot().live).toHaveLength(8);
    expect(s.watcher.snapshot().past.map((p) => p.sessionId)).toEqual([PAST_B]);
    // A ninth live session: no free slot, so no scan and no past card.
    f.set(join(LEASES, `sess_88888889-0000-4000-8000-000000000000.lease`), { text: lease("kiro-cli", 899), mtimeMs: 1 });
    s.alive.add(899);
    s.advance(20_000);
    const before = wsListings(s.disk.calls).length;
    await s.watcher.poll();
    expect(s.watcher.snapshot().live).toHaveLength(9);
    expect(s.watcher.snapshot().past).toEqual([]);
    expect(wsListings(s.disk.calls)).toHaveLength(before);
  });
});
