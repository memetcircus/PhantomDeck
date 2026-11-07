import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lstat, mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { OsPort } from "./capture.ts";
import { parseWindowList, type WindowInfo } from "./window.ts";

const run = promisify(execFile);
const SWIFT_SCRIPT = fileURLToPath(new URL("./list-windows.swift", import.meta.url));

/** Real macOS implementation. All commands use argument arrays, never a shell. */
export const macOs: OsPort = {
  async activateApp(appName) {
    await run("/usr/bin/osascript", ["-e", `tell application "${appName}" to activate`], {
      timeout: 10_000,
    });
  },

  async listWindows(): Promise<WindowInfo[]> {
    const { stdout } = await run("/usr/bin/swift", [SWIFT_SCRIPT], {
      timeout: 60_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return parseWindowList(stdout);
  },

  async ensureShotDir(dir) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const st = await lstat(dir);
    if (!st.isDirectory() || st.isSymbolicLink()) {
      throw new Error(`${dir} is not a plain directory`);
    }
    if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
      throw new Error(`${dir} is owned by another user`);
    }
  },

  async captureWindow(windowId, outPath) {
    // -l <id>: that window only. -o: no shadow. -x: no sound.
    await run("/usr/sbin/screencapture", ["-l", String(windowId), "-o", "-x", outPath], {
      timeout: 15_000,
    });
  },

  readFile: (path) => readFile(path),
  randomSuffix: () => randomBytes(4).toString("hex"),
  now: () => new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};
