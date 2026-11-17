import { join } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { DrawerNav, KeySurface, Logger, PollTimer } from "@phantomdeck/core";
import { installCliDrawer } from "../src/index";
import { CLI_KEY, SLOT_KEY_IDS } from "../src/drawer/layout";
import type { CliDirent, CliFs, CliLogFs, CliStat } from "../src/io/cli-fs";
import { ExecError, type ExecPort } from "../src/io/exec";
import type { CliSettings, SettingsStore } from "../src/io/settings";
import { OsaPortError } from "../src/mac/osascript";
import { createListTabs, type TerminalApp, type TerminalPort } from "../src/mac/terminal-port";
import { cliDeps } from "./helpers/deps";

/*
 * Property 25 drives the real watcher (LeaseReader, SessionLocator,
 * session.json reader, ProcessResolver, tab list), the slot view, the live
 * card press and the New Session flow through `installCliDrawer`, over fake
 * disks and fake ports that also fail, with a recording logger.
 *
 * Every generated secret or session value carries a unique marker, so the
 * check is a substring search over every string the logger received: the
 * message and every string inside the extra arguments (objects, arrays and
 * errors included). Fake failures put the markers into their error messages,
 * so a flow that logged a caught error would be found too.
 */

const HOME = "/Users/tester";
const LEASES = join(HOME, ".kiro", "session-leases");
const SESSIONS = join(HOME, ".kiro", "sessions");
const WORKSPACES = [join(SESSIONS, "ws-hash-a"), join(SESSIONS, "ws-hash-b")];
const APPS: readonly TerminalApp[] = ["iterm2", "terminal"];

type LeaseForm = "json" | "garbage" | "oversize" | "unreadable";
type JsonForm = "ok" | "malformed" | "oversize" | "missing" | "unreadable";
type FocusOutcome = "focused" | "not-found" | "permission" | "timeout" | "error";

interface GenSession {
  readonly uuid: string;
  readonly client: "kiro-cli" | "kiro-ide" | "other";
  readonly pidIdx: number;
  readonly alive: boolean;
  readonly dies: boolean;
  readonly leaseForm: LeaseForm;
  readonly jsonForm: JsonForm;
  readonly pads: readonly [string, string];
  readonly folderAbsolute: boolean;
  readonly parentIdx: number | null;
  readonly hasMarker: boolean;
  readonly ttyIdx: number;
  readonly ws: number;
}

interface World {
  readonly seed: string;
  readonly sessions: readonly GenSession[];
  readonly psMode: "ok" | "fail" | "garbage";
  readonly running: readonly TerminalApp[];
  readonly listFails: readonly boolean[];
  readonly tabSubset: readonly boolean[];
  readonly focus: Readonly<Record<TerminalApp, FocusOutcome>>;
  readonly chooser: "cancelled" | "throws" | "permission" | number;
  readonly isDir: boolean;
  readonly kiroCli: boolean;
  readonly installed: readonly boolean[];
  readonly openWindow: "ok" | "throws" | "permission";
  readonly preferred: TerminalApp;
}

const sessionArb: fc.Arbitrary<GenSession> = fc.record({
  uuid: fc.uuid(),
  client: fc.constantFrom("kiro-cli" as const, "kiro-cli" as const, "kiro-ide" as const, "other" as const),
  pidIdx: fc.integer({ min: 0, max: 3 }),
  alive: fc.boolean(),
  dies: fc.boolean(),
  leaseForm: fc.constantFrom<LeaseForm>("json", "json", "json", "garbage", "oversize", "unreadable"),
  jsonForm: fc.constantFrom<JsonForm>("ok", "ok", "ok", "malformed", "oversize", "missing", "unreadable"),
  pads: fc.tuple(fc.string({ maxLength: 4 }), fc.string({ maxLength: 4 })),
  folderAbsolute: fc.boolean(),
  parentIdx: fc.option(fc.integer({ min: 0, max: 5 })),
  hasMarker: fc.boolean(),
  ttyIdx: fc.integer({ min: 0, max: 3 }),
  ws: fc.integer({ min: 0, max: 1 }),
});

const focusArb = fc.constantFrom<FocusOutcome>("focused", "not-found", "permission", "timeout", "error");

const worldArb: fc.Arbitrary<World> = fc.record({
  seed: fc.stringMatching(/^[a-z0-9]{4}$/),
  sessions: fc.uniqueArray(sessionArb, { minLength: 1, maxLength: 6, selector: (s) => s.uuid }),
  psMode: fc.constantFrom("ok" as const, "ok" as const, "fail" as const, "garbage" as const),
  running: fc.subarray([...APPS]),
  listFails: fc.tuple(fc.boolean(), fc.boolean()),
  tabSubset: fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }),
  focus: fc.record({ iterm2: focusArb, terminal: focusArb }),
  chooser: fc.oneof(fc.constantFrom("cancelled" as const, "throws" as const, "permission" as const), fc.integer({ min: 0, max: 5 })),
  isDir: fc.boolean(),
  kiroCli: fc.boolean(),
  installed: fc.tuple(fc.boolean(), fc.boolean()),
  openWindow: fc.constantFrom("ok" as const, "throws" as const, "permission" as const),
  preferred: fc.constantFrom<TerminalApp>("iterm2", "terminal"),
});

/** The generated values of one session. The trailing `x` keeps `...1x` from matching inside `...10x`. */
function valuesOf(w: World, i: number) {
  const s = w.sessions[i]!;
  const m = (kind: string) => `${kind}${w.seed}${i}x`;
  return {
    sessionId: `sess_${s.uuid}`,
    titleMarker: m("TitleQ"),
    title: `${s.pads[0]}${m("TitleQ")}${s.pads[1]}`,
    folderMarker: m("FolderQ"),
    folder: s.folderAbsolute ? `${HOME}/work/${m("FolderQ")} dir` : `work/${m("FolderQ")}`,
    token: m("TokenQ"),
    instanceId: m("InstQ"),
    hostId: m("HostQ"),
    message: m("PromptQ"),
    pid: 500 + s.pidIdx,
  };
}

/** Normalized ttys of the run: `tty` plus at most 12 alphanumerics. */
const ttyOf = (w: World, idx: number): string => `ttyZ${w.seed}${idx}q`;

interface Node {
  dir?: boolean;
  text?: string;
  size?: number;
  fail?: string;
  mtimeMs: number;
}

function buildDisk(w: World): Map<string, Node> {
  const f = new Map<string, Node>();
  f.set(LEASES, { dir: true, mtimeMs: 1 });
  f.set(SESSIONS, { dir: true, mtimeMs: 1 });
  for (const ws of WORKSPACES) f.set(ws, { dir: true, mtimeMs: 1 });
  w.sessions.forEach((s, i) => {
    const v = valuesOf(w, i);
    const leasePath = join(LEASES, `${v.sessionId}.lease`);
    const leaseJson = JSON.stringify({
      clientName: s.client === "other" ? `x-${v.token}` : s.client,
      pid: v.pid,
      parentPid: 1,
      acquiredAt: "2026-01-01T00:00:00Z",
      token: v.token,
      instanceId: v.instanceId,
      hostId: v.hostId,
    });
    if (s.leaseForm === "json") f.set(leasePath, { text: leaseJson, mtimeMs: 10 + i });
    else if (s.leaseForm === "garbage") f.set(leasePath, { text: `{${v.token} ${v.hostId}`, mtimeMs: 10 + i });
    else if (s.leaseForm === "oversize") f.set(leasePath, { text: leaseJson, size: 1 << 20, mtimeMs: 10 + i });
    else f.set(leasePath, { text: leaseJson, fail: `EACCES ${leasePath} ${v.token} ${v.instanceId}`, mtimeMs: 10 + i });

    const dir = join(WORKSPACES[s.ws]!, v.sessionId);
    f.set(dir, { dir: true, mtimeMs: 100 + i });
    const parent = s.parentIdx !== null && s.parentIdx < w.sessions.length && s.parentIdx !== i ? valuesOf(w, s.parentIdx).sessionId : undefined;
    const doc = JSON.stringify({
      title: v.title,
      workspacePaths: [v.folder],
      modelId: "claude-x",
      lastModifiedAt: "2026-01-01T00:00:00Z",
      ...(parent === undefined ? {} : { parentSessionId: parent }),
      ...(s.hasMarker ? { _meta: { kiro: { executionTarget: { kind: "local" } } } } : {}),
    });
    const jsonPath = join(dir, "session.json");
    if (s.jsonForm === "ok") f.set(jsonPath, { text: doc, mtimeMs: 200 + i });
    else if (s.jsonForm === "malformed") f.set(jsonPath, { text: `{"title": "${v.title}", ${v.folder}`, mtimeMs: 200 + i });
    else if (s.jsonForm === "oversize") f.set(jsonPath, { text: doc, size: 1 << 20, mtimeMs: 200 + i });
    else if (s.jsonForm === "unreadable") f.set(jsonPath, { text: doc, fail: `EIO ${jsonPath} ${v.title}`, mtimeMs: 200 + i });
    f.set(join(dir, "messages.jsonl"), {
      text: `${JSON.stringify({ type: "user", content: v.message })}\n`,
      mtimeMs: 300 + i,
    });
  });
  return f;
}

function fakeFs(files: Map<string, Node>): CliFs & CliLogFs {
  return {
    async readRange(path, position, length) {
      const n = files.get(path);
      if (n?.fail !== undefined) throw new Error(n.fail);
      if (n?.text === undefined) throw new Error(`ENOENT ${path}`);
      return new TextEncoder().encode(n.text).slice(position, position + length);
    },
    async readDir(path) {
      const node = files.get(path);
      if (node?.dir !== true) throw new Error(`ENOENT ${path}`);
      const out: CliDirent[] = [];
      for (const [p, n] of files) {
        if (p.startsWith(path + "/") && !p.slice(path.length + 1).includes("/")) {
          out.push({ name: p.slice(path.length + 1), isFile: n.dir !== true, isDirectory: n.dir === true });
        }
      }
      return out;
    },
    async lstat(path): Promise<CliStat> {
      const n = files.get(path);
      if (n === undefined) throw new Error(`ENOENT ${path}`);
      return { isFile: n.dir !== true, isDirectory: n.dir === true, size: n.size ?? n.text?.length ?? 0, mtimeMs: n.mtimeMs };
    },
    async readCapped(path, max) {
      const n = files.get(path);
      if (n?.fail !== undefined) throw new Error(n.fail);
      if (n?.text === undefined) throw new Error(`ENOENT ${path}`);
      return (n.size ?? n.text.length) > max ? null : n.text;
    },
  };
}

/** `ps` rows: each lease pid is a child of a `kiro-cli` on the session's tty. */
function psOutput(w: World): string {
  const rows = ["    1     0 ??       launchd"];
  w.sessions.forEach((s, i) => {
    const pid = valuesOf(w, i).pid;
    const tty = ttyOf(w, s.ttyIdx);
    rows.push(` ${pid + 1000}     1 ${tty}  kiro-cli`, ` ${pid}  ${pid + 1000} ${tty}  kiro-cli-chat`);
  });
  return rows.join("\n");
}

function osaError(kind: "permission" | "timeout", app: "iTerm2" | "Terminal.app" | "System Events"): OsaPortError {
  return kind === "permission"
    ? new OsaPortError({ kind: "permission", permission: "automation", app })
    : new OsaPortError({ kind: "timeout" });
}

type LogLine = { level: keyof Logger; message: string; meta: unknown[] };

function recordingLogger(lines: LogLine[]): Logger {
  const at = (level: keyof Logger) => (message: string, ...meta: unknown[]) => {
    lines.push({ level, message, meta });
  };
  return { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
}

/** Every string a log line carries: the message and every string nested in its extra arguments. */
function stringsOf(line: LogLine): string[] {
  const out: string[] = [String(line.message)];
  const seen = new Set<unknown>();
  const walk = (v: unknown): void => {
    if (typeof v === "string") out.push(v);
    else if (typeof v === "number" || typeof v === "boolean" || typeof v === "bigint") out.push(String(v));
    else if (v !== null && typeof v === "object" && !seen.has(v)) {
      seen.add(v);
      if (v instanceof Error) out.push(v.message, v.stack ?? "");
      for (const k of Object.getOwnPropertyNames(v)) walk((v as Record<string, unknown>)[k]);
    }
  };
  line.meta.forEach(walk);
  return out;
}

const decodeImage = (uri: string): string => {
  const m = /^data:[^;]+;base64,(.*)$/.exec(uri);
  return m === null ? uri : Buffer.from(m[1]!, "base64").toString("utf8");
};

async function runWorld(w: World) {
  const lines: LogLine[] = [];
  const images: string[] = [];
  const files = buildDisk(w);
  const alive = new Set<number>();
  w.sessions.forEach((s, i) => {
    if (s.alive) alive.add(valuesOf(w, i).pid);
  });
  let t = 0;
  const timer: PollTimer = { setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {} };
  const ttys = [0, 1, 2, 3].map((k) => ttyOf(w, k));

  const exec: ExecPort = async () => {
    if (w.psMode === "fail") throw new ExecError("exit", 1, `ps failed ${ttys.join(" ")} ${valuesOf(w, 0).token}`);
    if (w.psMode === "garbage") return { stdout: `garbage ${valuesOf(w, 0).title}\n${ttys[0]}`, stderr: "" };
    return { stdout: psOutput(w), stderr: "" };
  };

  const v0 = valuesOf(w, 0);
  const terminal: TerminalPort = {
    running: async () => new Set(w.running),
    installed: async (app) => w.installed[APPS.indexOf(app)] === true,
    listTtys: async (app) => {
      const a = APPS.indexOf(app);
      if (w.listFails[a] === true) throw osaError(a === 0 ? "permission" : "timeout", a === 0 ? "iTerm2" : "Terminal.app");
      return ttys.filter((_, k) => w.tabSubset[k] === (a === 0));
    },
    focusTty: async (app, tty) => {
      const r = w.focus[app];
      if (r === "permission") throw osaError("permission", app === "iterm2" ? "iTerm2" : "Terminal.app");
      if (r === "timeout") throw osaError("timeout", "iTerm2");
      if (r === "error") throw new Error(`focus failed for ${tty} ${v0.title} ${v0.sessionId}`);
      return r;
    },
    frontTab: async () => ({ bundleId: null, tty: null }),
    openWindow: async (_app, command) => {
      if (w.openWindow === "throws") throw new Error(`open failed: ${command}`);
      if (w.openWindow === "permission") throw osaError("permission", "iTerm2");
    },
  };
  const settings: CliSettings = { preferredTerminal: w.preferred, lastFolder: v0.folder };
  const store: SettingsStore = { load: async () => settings, current: () => settings, saveLastFolder: async () => true };

  const d = cliDeps();
  d.logger = recordingLogger(lines);
  d.timer = timer;
  d.now = () => t;
  d.home = HOME;
  d.notify = async () => {};
  d.resolveTool = (name) =>
    w.kiroCli ? { status: "found", path: `${HOME}/.local/bin/kiro-cli`, source: "extra-dir" } : { status: "missing", name };
  const disk = fakeFs(files);
  d.ports = {
    terminal,
    folder: {
      chooseFolder: async () => {
        if (w.chooser === "cancelled") return "cancelled";
        if (w.chooser === "throws") throw new Error(`chooser failed at ${v0.folder}`);
        if (w.chooser === "permission") throw osaError("permission", "System Events");
        return valuesOf(w, w.chooser % w.sessions.length).folder;
      },
    },
    settings: store,
    isDirectory: async (p) => w.isDir && p.startsWith("/"),
    watch: { fs: disk, logFs: disk, exec, isAlive: (pid) => alive.has(pid), listTabs: createListTabs(terminal) },
  };

  const handle = installCliDrawer(d);
  const contribution = d.registry.contribution("kiro-cli")!;
  let live = true;
  const surface: KeySurface = {
    isLive: () => live,
    setImage: (_k, image) => {
      images.push(image);
    },
    play: (_k, anim) => {
      for (let tick = 0; tick < 4; tick++) images.push(anim.frame(tick));
    },
    stop: () => {},
  };
  const nav: DrawerNav = { close: () => {}, openSub: () => {}, closeSub: () => {} };

  handle.start();
  await handle.watcher!.poll();
  contribution.onShow?.({ sub: null }, surface);
  await handle.watcher!.poll();
  // Some sessions end, the tab list refreshes.
  w.sessions.forEach((s, i) => {
    if (s.dies) alive.delete(valuesOf(w, i).pid);
  });
  t += 10_000;
  await handle.watcher!.poll();
  for (const key of SLOT_KEY_IDS) {
    const img = contribution.imageFor?.(key);
    if (img !== undefined) images.push(img);
    await contribution.onRelease?.(key, nav, { heldMs: 100, held: false });
  }
  await contribution.onPress(CLI_KEY.newSession, nav);
  contribution.onHide?.();
  live = false;
  handle.stop();
  return { lines, images: images.map(decodeImage) };
}

describe("CLI logging (property)", () => {
  // Feature: phantomdeck-cli, Property 25: Logs carry no session data above debug
  // **Validates: Requirements 10.9, 28.2, 28.3, 28.4**
  it("logs no session data above debug, no secret or message text at any level, and draws no message text", async () => {
    await fc.assert(
      fc.asyncProperty(worldArb, async (w) => {
        const { lines, images } = await runWorld(w);
        const all = w.sessions.map((_, i) => valuesOf(w, i));
        const ttys = [0, 1, 2, 3].map((k) => ttyOf(w, k));
        // Never at any level (R28.2; ttys are never logged).
        const never = [...all.flatMap((v) => [v.token, v.instanceId, v.hostId, v.message]), ...ttys];
        // Only at debug (R28.3).
        const debugOnly = all.flatMap((v) => [v.sessionId, v.titleMarker, v.folderMarker]);
        for (const line of lines) {
          const text = stringsOf(line);
          const banned = line.level === "debug" ? never : [...never, ...debugOnly];
          for (const value of banned) {
            const leak = text.find((s) => s.includes(value));
            expect({ level: line.level, message: line.message, leak }).toEqual({ level: line.level, message: line.message, leak: undefined });
          }
        }
        // No card image carries message text (R10.9).
        for (const image of images) for (const v of all) expect(image.includes(v.message)).toBe(false);
      }),
      { numRuns: 150 },
    );
  }, 120_000);
});
