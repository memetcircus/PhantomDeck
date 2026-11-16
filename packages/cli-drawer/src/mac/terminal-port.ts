/**
 * `TerminalPort` for new windows (design: "Terminal adapters", R14.4, R26.3,
 * R26.4, R27.2). Tab listing and focus arrive in task 2.16, `frontTab` in task 3.2.
 *
 * - `running()` reads the process table with `/bin/ps` (no AppleScript).
 * - `installed(app)` checks that the app bundle directory exists.
 * - `openWindow(app, command)` runs the static `OPEN_WINDOW` constant with the
 *   command as its only argv item.
 */
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CliPermissionApp } from "../drawer/notifications";
import type { ExecPort } from "../io/exec";
import { OsaPortError, runOsa } from "./osascript";
import { OPEN_WINDOW, type TerminalApp } from "./scripts";

export type { TerminalApp } from "./scripts";

export interface TerminalPort {
  running(): Promise<ReadonlySet<TerminalApp>>;
  installed(app: TerminalApp): Promise<boolean>;
  openWindow(app: TerminalApp, command: string): Promise<void>;
}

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
  return {
    async running() {
      try {
        const { stdout } = await exec(PS, PS_ARGS, { timeoutMs: PS_TIMEOUT_MS, maxBuffer: PS_MAX_BUFFER });
        return parseRunningApps(stdout);
      } catch {
        // No process table: treat every app as not running, so no AppleScript call follows.
        return new Set<TerminalApp>();
      }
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
