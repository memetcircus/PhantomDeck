/**
 * Property 11 over the real watcher (lease reader, locator, session.json
 * reader, LogTracker, ProcessResolver, PastScanner), the real tab list, the
 * real live card press and past card resume flows, and the real
 * `TerminalPort`, all over a recording fake disk and a recording exec port.
 * No process starts and no file is touched.
 */
import { join } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createSilentLogger, type DrawerNav } from "@phantomdeck/core";
import { createCardPressFlow } from "../src/drawer/card-press";
import { SLOT_KEY_IDS } from "../src/drawer/layout";
import { createCliLog } from "../src/drawer/logging";
import { createPastResumeFlow } from "../src/drawer/past-resume";
import type { ExecPort } from "../src/io/exec";
import { leaseDir } from "../src/io/lease-reader";
import { PS_ARGS } from "../src/io/process-resolver";
import { sessionsRoot } from "../src/io/session-locator";
import { createWatcherFromPorts } from "../src/install";
import { OSASCRIPT } from "../src/mac/osascript";
import {
  CHOOSE_FOLDER,
  FOCUS_TTY,
  FRONT_TAB,
  LIST_TTYS,
  OPEN_WINDOW,
  SEND_FIXED,
  SEND_INTERRUPT,
  type TerminalApp,
} from "../src/mac/scripts";
import { createListTabs, createTerminalPort } from "../src/mac/terminal-port";
import { CLI_MARKER, type FakeNode, fakeTree } from "./helpers/fake-tree";

const HOME = "/Users/tester";
const LEASES = leaseDir(HOME);
const ROOT = sessionsRoot(HOME);
const WS = join(ROOT, "ws1");
const KIRO = "/Users/tester/.local/bin/kiro-cli";

const sid = (n: number) => `sess_${n}${n}${n}${n}${n}${n}${n}${n}-0000-4000-8000-000000000000`;
/** P: a CLI session; C: its Tangent_Child (same pid); X: a Tangent_Dir with an unknown parent; D: a CLI session; I: an IDE lease. */
const P = sid(1);
const C = sid(2);
const X = sid(3);
const D = sid(4);
const I = sid(5);
const PAST = [sid(6), sid(7), sid(8)];
const LEASE_PIDS: Record<string, number> = { [P]: 500, [C]: 500, [X]: 600, [D]: 700, [I]: 800 };
const CLIENT: Record<string, string> = { [P]: "kiro-cli", [C]: "kiro-cli", [X]: "kiro-cli", [D]: "kiro-cli", [I]: "kiro-ide" };
const PIDS = [500, 600, 700, 800];

/** Every static JXA constant: the only script text osascript may get. */
const SCRIPTS = new Set<string>([
  CHOOSE_FOLDER,
  ...[OPEN_WINDOW, LIST_TTYS, FOCUS_TTY, FRONT_TAB, SEND_FIXED, SEND_INTERRUPT].flatMap((m) => Object.values(m)),
]);
/** Constants that address one Terminal_App and need it running (R26.3). OPEN_WINDOW may launch it (owner decision 2026-11-16). */
const ADDRESSED = new Map<string, TerminalApp>(
  [LIST_TTYS, FOCUS_TTY, FRONT_TAB, SEND_FIXED, SEND_INTERRUPT].flatMap((m) =>
    (Object.entries(m) as [TerminalApp, string][]).map(([app, script]) => [script, app] as const),
  ),
);
const COMM: Record<TerminalApp, string> = {
  iterm2: "/Applications/iTerm.app/Contents/MacOS/iTerm2",
  terminal: "/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal",
};

interface World {
  leases: Record<string, boolean>;
  alive: Record<number, boolean>;
  running: TerminalApp[];
}

type Action =
  | { kind: "poll"; world: World }
  | { kind: "open" }
  | { kind: "close" }
  | { kind: "press"; slot: number; world: World };

const worldArb: fc.Arbitrary<World> = fc.record({
  leases: fc.record({ [P]: fc.boolean(), [C]: fc.boolean(), [X]: fc.boolean(), [D]: fc.boolean(), [I]: fc.boolean() }),
  alive: fc.record({ 500: fc.boolean(), 600: fc.boolean(), 700: fc.boolean(), 800: fc.boolean() }),
  running: fc.subarray<TerminalApp>(["iterm2", "terminal"]),
});
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("poll" as const), world: worldArb }) },
  { weight: 1, arbitrary: fc.constant({ kind: "open" as const }) },
  { weight: 1, arbitrary: fc.constant({ kind: "close" as const }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("press" as const), slot: fc.integer({ min: 0, max: 5 }), world: worldArb }) },
);

const json = (o: object) => JSON.stringify(o);
const turnLog = json({ payload: { type: "turn_start" } }) + "\n";

function baseDisk(): Map<string, FakeNode> {
  const m = new Map<string, FakeNode>();
  m.set(LEASES, { kind: "dir", mtimeMs: 1 });
  m.set(ROOT, { kind: "dir", mtimeMs: 1 });
  m.set(WS, { kind: "dir", mtimeMs: 1 });
  const sessions: [string, object][] = [
    [P, { title: "p", lastModifiedAt: "2026-11-01T00:00:00Z", workspacePaths: ["/w/p"], _meta: CLI_MARKER }],
    [C, { title: "c", lastModifiedAt: "2026-11-01T00:00:00Z", parentSessionId: P }],
    [X, { title: "x", lastModifiedAt: "2026-11-01T00:00:00Z", parentSessionId: sid(9) }],
    [D, { title: "d", lastModifiedAt: "2026-11-02T00:00:00Z", workspacePaths: ["/w/d"], _meta: CLI_MARKER }],
    [I, { title: "i", lastModifiedAt: "2026-11-03T00:00:00Z", workspacePaths: ["/w/i"] }],
    ...PAST.map((id, k): [string, object] => [
      id,
      { title: `old${k}`, lastModifiedAt: `2026-10-0${k + 1}T00:00:00Z`, workspacePaths: ["/w/old"], _meta: CLI_MARKER },
    ]),
  ];
  sessions.forEach(([id, doc], k) => {
    m.set(join(WS, id), { kind: "dir", mtimeMs: 10 + k });
    m.set(join(WS, id, "session.json"), { kind: "file", text: json(doc), mtimeMs: 10 + k });
    m.set(join(WS, id, "messages.jsonl"), { kind: "file", text: turnLog, mtimeMs: 10 + k });
  });
  return m;
}

function applyWorld(disk: Map<string, FakeNode>, w: World): void {
  for (const id of Object.keys(LEASE_PIDS)) {
    const path = join(LEASES, `${id}.lease`);
    if (w.leases[id]) disk.set(path, { kind: "file", text: json({ clientName: CLIENT[id], pid: LEASE_PIDS[id], parentPid: 1 }), mtimeMs: 1 });
    else disk.delete(path);
  }
}

/** Reads a closed drawer may make (Property 11): lease files, CLI_Lease session.json with a running pid, group members' logs. */
function closedAllowed(w: World): { files: Set<string>; dirs: Set<string> } {
  const liveCli = Object.keys(LEASE_PIDS).filter((id) => w.leases[id] && CLIENT[id] === "kiro-cli" && w.alive[LEASE_PIDS[id]!]);
  const files = new Set<string>();
  const dirs = new Set<string>([LEASES, ROOT]);
  for (const id of liveCli) {
    dirs.add(join(WS, id));
    files.add(join(WS, id, "session.json"));
  }
  const parentLive = liveCli.includes(P);
  for (const id of liveCli) {
    // X is an ignored Tangent_Dir; C reads only as a linked child of a live P.
    if (id === X || (id === C && !parentLive)) continue;
    files.add(join(WS, id, "messages.jsonl"));
  }
  return { files, dirs };
}

/** Everything alive and both terminals running, a drawer opened and past cards pressed: osascript and window opens always occur. */
const exWorld: World = {
  leases: { [P]: true, [C]: true, [X]: true, [D]: true, [I]: true },
  alive: { 500: true, 600: true, 700: true, 800: true },
  running: ["iterm2", "terminal"],
};
const COVERAGE_EXAMPLES: [World, Action[]][] = [
  [
    exWorld,
    [
      { kind: "open" },
      { kind: "poll", world: exWorld },
      ...[0, 1, 2, 3, 4, 5].map((slot): Action => ({ kind: "press", slot, world: exWorld })),
    ],
  ],
];
describe("Process and file access allow list (property)", () => {
  // Feature: phantomdeck-cli, Property 11: Process and file access allow list
  // **Validates: Requirements 2.2, 2.3, 7.16, 26.1, 26.3, 26.4, 27.2**
  it("starts only the allowed processes, never addresses a stopped terminal, and reads only the allowed files while closed", async () => {
    let osaCalls = 0;
    let windowsOpened = 0;
    await fc.assert(
      fc.asyncProperty(worldArb, fc.array(actionArb, { minLength: 1, maxLength: 10 }), async (first, actions) => {
        let world = first;
        const nodes = baseDisk();
        applyWorld(nodes, world);
        const { fs, calls } = fakeTree(nodes);
        const execCalls: { file: string; args: readonly string[]; running: TerminalApp[] }[] = [];
        const exec: ExecPort = async (file, args) => {
          execCalls.push({ file, args: [...args], running: [...world.running] });
          if (file === "/bin/ps") {
            const rows = ["    1     0 ??       launchd", "  400     1 ttys001  kiro-cli", "  500   400 ttys001  kiro-cli-chat"];
            world.running.forEach((app, k) => rows.push(`  ${900 + k}     1 ??       ${COMM[app]}`));
            return { stdout: rows.join("\n"), stderr: "" };
          }
          const script = args[3] ?? "";
          if (Object.values(LIST_TTYS).includes(script)) return { stdout: json({ ttys: ["ttys001"] }), stderr: "" };
          if (Object.values(FOCUS_TTY).includes(script)) return { stdout: json({ result: "focused" }), stderr: "" };
          if (Object.values(OPEN_WINDOW).includes(script)) return { stdout: json({ ok: true }), stderr: "" };
          return { stdout: "{}", stderr: "" };
        };
        const log = createCliLog(createSilentLogger());
        const terminal = createTerminalPort({ exec, home: HOME, isDirectory: async (p) => p === "/Applications/iTerm.app" });
        let clock = 0;
        const watcher = createWatcherFromPorts(
          { fs, logFs: fs, exec, isAlive: (pid) => world.alive[pid] === true, listTabs: createListTabs(terminal) },
          { timer: { setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {} }, now: () => clock },
          HOME,
          log,
          undefined,
          { settings: { load: async () => ({ preferredTerminal: "iterm2", resumeIdForm: "session-id" }) } },
        );
        const press = createCardPressFlow({
          snapshot: () => watcher.snapshot(),
          terminal,
          notify: async () => {},
          log,
          resume: createPastResumeFlow({
            terminal,
            settings: { load: async () => ({ preferredTerminal: "iterm2", resumeIdForm: "session-id" }) },
            resolveTool: () => ({ status: "found", path: KIRO, source: "extra-dir" }),
            notify: async () => {},
            log,
            home: HOME,
            isDirectory: async () => true,
          }),
        });
        const nav: DrawerNav = { close: () => {}, openSub: () => {}, closeSub: () => {} };
        let open = false;

        for (const action of actions) {
          clock += 2000;
          if (action.kind === "open" || action.kind === "close") {
            open = action.kind === "open";
            watcher.setDrawerOpen(open);
            continue;
          }
          world = action.world;
          applyWorld(nodes, world);
          if (action.kind === "press") {
            // Presses happen only on a shown drawer.
            if (!open) continue;
            const before = execCalls.length;
            await press.press(SLOT_KEY_IDS[action.slot]!, nav);
            windowsOpened += execCalls.slice(before).filter((c) => Object.values(OPEN_WINDOW).includes(c.args[3] ?? "")).length;
            continue;
          }
          const before = calls.length;
          await watcher.poll();
          if (open) continue;
          const allowed = closedAllowed(world);
          for (const c of calls.slice(before)) {
            if (c.op === "readDir") {
              // No past scan while closed: only the lease and session roots are listed.
              expect([LEASES, ROOT]).toContain(c.path);
            } else if (c.path.startsWith(`${LEASES}/`)) {
              expect(c.path.endsWith(".lease")).toBe(true);
            } else if (c.op === "lstat" && allowed.dirs.has(c.path)) {
              // The locator's directory check of a live CLI_Lease Session_Dir.
            } else {
              expect({ op: c.op, path: c.path, allowed: allowed.files.has(c.path) }).toEqual({ op: c.op, path: c.path, allowed: true });
            }
          }
        }

        for (const call of execCalls) {
          if (call.file === "/bin/ps") {
            expect(call.args).toEqual([...PS_ARGS]);
            continue;
          }
          // No shell, no other program: osascript with a static constant and data arguments only.
          expect(call.file).toBe(OSASCRIPT);
          expect(call.args.slice(0, 3)).toEqual(["-l", "JavaScript", "-e"]);
          expect(SCRIPTS.has(call.args[3] ?? "")).toBe(true);
          const app = ADDRESSED.get(call.args[3]!);
          if (app !== undefined) expect(call.running).toContain(app);
          osaCalls++;
        }
        // The deck never starts kiro-cli here, and never acp or serve anywhere.
        expect(execCalls.some((c) => c.file === KIRO || c.args.includes("acp") || c.args.includes("serve"))).toBe(false);
      }),
      { numRuns: 200, examples: COVERAGE_EXAMPLES },
    );
    expect(osaCalls).toBeGreaterThan(0);
    expect(windowsOpened).toBeGreaterThan(0);
  });
});
