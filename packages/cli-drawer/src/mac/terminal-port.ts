/**
 * `TerminalPort` (design: "Terminal adapters", R4.5, R12.1, R14.4, R26.3,
 * R26.4, R27.2).
 *
 * - `running()` reads the process table with `/bin/ps` (no AppleScript).
 * - `installed(app)` checks that the app bundle directory exists.
 * - `listTtys(app)` runs the static `LIST_TTYS` constant with no argv and
 *   returns the normalized ttys. After an Automation error for an app, tab
 *   listing for that app pauses for 60 s, so the user is not prompted again
 *   on every poll (design: "Error handling").
 * - `focusTty(app, tty)` runs the static `FOCUS_TTY` constant with the
 *   normalized tty as its only argv item.
 * - `openWindow(app, command)` runs the static `OPEN_WINDOW` constant with the
 *   command as its only argv item.
 *
 * - `frontTab()` runs the static `FRONT_TAB` constant of a running app with no
 *   argv: the frontmost bundle id and, when that app is in front, its front
 *   tab tty (normalized). When the other running app is in front, its
 *   constant runs next for the tty.
 *
 * `listTtys`, `focusTty` and `frontTab` read `running()` first and send no
 * AppleScript to an app that is not running (R26.3).
 */
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CliPermissionApp } from "../drawer/notifications";
import type { ExecPort } from "../io/exec";
import { normalizeTty } from "../model/process-tree";
import type { OsaFailure } from "./errors";
import { OsaPortError, runOsa } from "./osascript";
import { FOCUS_TTY, FRONT_TAB, LIST_TTYS, OPEN_WINDOW, TERMINAL_BUNDLE_IDS, type TerminalApp } from "./scripts";

export type { TerminalApp } from "./scripts";

export interface TerminalPort {
  running(): Promise<ReadonlySet<TerminalApp>>;
  installed(app: TerminalApp): Promise<boolean>;
  /** Normalized ttys of every tab or session. `[]` when the app is not running. */
  listTtys(app: TerminalApp): Promise<string[]>;
  /** `not-found` when the app is not running or holds no tab with that tty. */
  focusTty(app: TerminalApp, tty: string): Promise<"focused" | "not-found">;
  /**
   * Frontmost bundle id and normalized front tab tty. The tty is null unless a
   * Terminal_App is in front. With no Terminal_App running nothing runs and
   * both are null.
   */
  frontTab(): Promise<FrontTabResult>;
  openWindow(app: TerminalApp, command: string): Promise<void>;
}

export interface FrontTabResult {
  readonly bundleId: string | null;
  readonly tty: string | null;
}

/** Parse a `FRONT_TAB` result, or null when the shape is wrong. */
export function parseFrontTab(out: Record<string, unknown>): FrontTabResult | null {
  const { bundleId, tty } = out;
  if (bundleId !== null && typeof bundleId !== "string") return null;
  if (tty !== null && typeof tty !== "string") return null;
  return {
    bundleId: typeof bundleId === "string" && bundleId.length > 0 ? bundleId : null,
    tty: typeof tty === "string" ? normalizeTty(tty) : null,
  };
}

/** Tab listing pause for an app after an Automation error (design: "Error handling"). */
export const AUTOMATION_PAUSE_MS = 60_000;

/** Fixed process table read, the same argv as the ProcessResolver (design R4). */
export const PS = "/bin/ps";
export const PS_ARGS: readonly string[] = ["-axo", "pid=,ppid=,tty=,comm="];
export const PS_TIMEOUT_MS = 3000;
export const PS_MAX_BUFFER = 4 * 1024 * 1024;

/** `comm` suffix of each Terminal_App's main executable. */
export const TERMINAL_COMM_SUFFIX: Readonly<Record<TerminalApp, string>> = {
  iterm2: "/iTerm.app/Contents/MacOS/iTerm2",
  terminal: "/Terminal.app/Contents/MacOS/Terminal",
};

export const TERMINAL_APP_NAMES: Readonly<Record<TerminalApp, CliPermissionApp>> = {
  iterm2: "iTerm2",
  terminal: "Terminal.app",
};

/** Bundle locations checked by `installed`. `~` is the injected home. */
function bundlePaths(app: TerminalApp, home: string): string[] {
  if (app === "iterm2") return ["/Applications/iTerm.app", join(home, "Applications", "iTerm.app")];
  return [
    "/System/Applications/Utilities/Terminal.app",
    "/Applications/Utilities/Terminal.app",
    join(home, "Applications", "Terminal.app"),
  ];
}

const PS_ROW = /^\s*\d+\s+\d+\s+\S+\s+(.+)$/;

/** Terminal_Apps whose main executable appears in `ps -axo pid=,ppid=,tty=,comm=` output. */
export function parseRunningApps(stdout: string): Set<TerminalApp> {
  const found = new Set<TerminalApp>();
  for (const line of stdout.split("\n")) {
    const m = PS_ROW.exec(line);
    if (!m) continue;
    const comm = m[1]!.trimEnd();
    for (const app of ["iterm2", "terminal"] as const) {
      if (comm.endsWith(TERMINAL_COMM_SUFFIX[app])) found.add(app);
    }
  }
  return found;
}

export interface TerminalPortDeps {
  exec: ExecPort;
  /** Default: `os.homedir()`. */
  home?: string;
  /** Default: `fs.stat(path).isDirectory()`, false on any error. */
  isDirectory?: (path: string) => Promise<boolean>;
  /** Clock for the Automation pause. Default: `Date.now`. */
  now?: () => number;
}

function isAutomationDenied(failure: OsaFailure): boolean {
  return failure.kind === "permission" && failure.permission === "automation";
}

/** Normalized, de-duplicated ttys of a `LIST_TTYS` result, or null when the shape is wrong. */
export function parseTtyList(out: Record<string, unknown>): string[] | null {
  const raw = out.ttys;
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const tty = normalizeTty(item);
    if (tty !== null) seen.add(tty);
  }
  return [...seen];
}

async function defaultIsDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

export function createTerminalPort(deps: TerminalPortDeps): TerminalPort {
  const { exec } = deps;
  const home = deps.home ?? homedir();
  const isDirectory = deps.isDirectory ?? defaultIsDirectory;
  const now = deps.now ?? Date.now;
  /** Per app: the end of the tab listing pause and the failure that started it. */
  const paused = new Map<TerminalApp, { until: number; failure: OsaFailure }>();

  async function running(): Promise<Set<TerminalApp>> {
    try {
      const { stdout } = await exec(PS, PS_ARGS, { timeoutMs: PS_TIMEOUT_MS, maxBuffer: PS_MAX_BUFFER });
      return parseRunningApps(stdout);
    } catch {
      // No process table: treat every app as not running, so no AppleScript call follows.
      return new Set<TerminalApp>();
    }
  }

  /** Run a script for `app`; an Automation error starts the tab listing pause. */
  async function runFor(app: TerminalApp, script: string, args: readonly string[]): Promise<Record<string, unknown>> {
    try {
      return await runOsa(exec, script, args, { addressed: TERMINAL_APP_NAMES[app] });
    } catch (error) {
      if (error instanceof OsaPortError && isAutomationDenied(error.failure)) {
        paused.set(app, { until: now() + AUTOMATION_PAUSE_MS, failure: error.failure });
      }
      throw error;
    }
  }

  return {
    running,
    async listTtys(app) {
      const pause = paused.get(app);
      if (pause !== undefined) {
        // During the pause, reject with the failure that started it and send nothing.
        if (now() < pause.until) throw new OsaPortError(pause.failure);
        paused.delete(app);
      }
      if (!(await running()).has(app)) return [];
      const ttys = parseTtyList(await runFor(app, LIST_TTYS[app], []));
      if (ttys === null) throw new OsaPortError({ kind: "failed" });
      return ttys;
    },
    async focusTty(app, tty) {
      const bare = typeof tty === "string" ? normalizeTty(tty) : null;
      if (bare === null) throw new OsaPortError({ kind: "failed" });
      if (!(await running()).has(app)) return "not-found";
      const out = await runFor(app, FOCUS_TTY[app], [bare]);
      if (out.result === "focused" || out.result === "not-found") return out.result;
      throw new OsaPortError({ kind: "failed" });
    },
    async frontTab() {
      const apps = await running();
      const order = (["iterm2", "terminal"] as const).filter((app) => apps.has(app));
      const first = order[0];
      if (first === undefined) return { bundleId: null, tty: null };
      const read = async (app: TerminalApp): Promise<FrontTabResult> => {
        const front = parseFrontTab(await runOsa(exec, FRONT_TAB[app], [], { addressed: TERMINAL_APP_NAMES[app] }));
        if (front === null) throw new OsaPortError({ kind: "failed" });
        return front;
      };
      const front = await read(first);
      const other = order[1];
      if (other !== undefined && front.bundleId === TERMINAL_BUNDLE_IDS[other]) return read(other);
      return front;
    },
    async installed(app) {
      for (const path of bundlePaths(app, home)) {
        if (await isDirectory(path)) return true;
      }
      return false;
    },
    async openWindow(app, command) {
      if (typeof command !== "string" || command.length === 0) throw new OsaPortError({ kind: "failed" });
      const out = await runOsa(exec, OPEN_WINDOW[app], [command], { addressed: TERMINAL_APP_NAMES[app] });
      if (out.ok !== true) throw new OsaPortError({ kind: "failed" });
    },
  };
}

/**
 * The watcher's tab list (`ListTabs`): normalized tty to the Terminal_App that
 * holds it, over both apps. An app that fails or is paused adds no entry; the
 * other app still does. A tty seen in both apps keeps the first (iTerm2).
 */
export function createListTabs(terminal: Pick<TerminalPort, "listTtys">): () => Promise<ReadonlyMap<string, TerminalApp>> {
  return async () => {
    const tabs = new Map<string, TerminalApp>();
    for (const app of ["iterm2", "terminal"] as const) {
      let ttys: string[];
      try {
        ttys = await terminal.listTtys(app);
      } catch {
        continue;
      }
      for (const tty of ttys) if (!tabs.has(tty)) tabs.set(tty, app);
    }
    return tabs;
  };
}
