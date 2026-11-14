/**
 * Real-world pieces for the focused session tab signal (Stats).
 * The only process started is `/usr/bin/sqlite3`, through `execFile` (no shell) with fixed arguments;
 * the arguments are built and validated in core. Failures reject and core treats them as "unavailable".
 */
import { execFile as nodeExecFile } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createFocusSignal } from "@phantomdeck/core";
import type { FocusExec, FocusFs, FocusSignal, Logger } from "@phantomdeck/core";

type ExecFileFn = (
  file: string,
  args: readonly string[],
  options: { encoding: "utf8"; timeout: number; maxBuffer: number },
  callback: (error: Error | null, stdout: string) => void,
) => unknown;

export function defaultWorkspaceStorageRoot(): string {
  return join(homedir(), "Library", "Application Support", "Kiro", "User", "workspaceStorage");
}

export function createNodeFocusExec(execFile: ExecFileFn = nodeExecFile as unknown as ExecFileFn): FocusExec {
  return (file, args, { timeout, maxBuffer }) =>
    new Promise((resolve, reject) => {
      execFile(file, args, { encoding: "utf8", timeout, maxBuffer }, (error, stdout) => (error ? reject(error) : resolve(String(stdout))));
    });
}

export function createNodeFocusFs(): FocusFs {
  return {
    listDir(path) {
      try {
        return readdirSync(path);
      } catch {
        return null;
      }
    },
    stat(path) {
      try {
        const st = statSync(path, { throwIfNoEntry: false });
        return st && st.isFile() ? { mtimeMs: st.mtimeMs, size: st.size } : null;
      } catch {
        return null;
      }
    },
    readText(path) {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return null;
      }
    },
  };
}

export function createNodeFocusSignal(logger: Logger): FocusSignal {
  return createFocusSignal({
    fs: createNodeFocusFs(),
    exec: createNodeFocusExec(),
    storageRoot: defaultWorkspaceStorageRoot(),
    now: () => Date.now(),
    logger,
  });
}
