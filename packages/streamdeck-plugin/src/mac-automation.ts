import { execFile as nodeExecFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  classifyOsaError,
  createTempDir,
  deserializeSnapshot,
  serializeSnapshot,
  KiroNotRunning,
  type AutomationPort,
  type Pasteboard,
  type Shortcut,
  type TempDir,
} from "@phantomdeck/core";

export const KIRO_BUNDLE_ID = "dev.kiro.desktop";

export interface ExecResult {
  stdout: string;
  stderr: string;
}

/** Runs a program with an argument array. Never a shell. Rejects with `{ code, stderr }` on failure. */
export interface ExecOptions {
  /** Written to the child's stdin, then stdin is closed. */
  input?: string;
  /** Maximum runtime for commands that wait for user interaction. */
  timeout?: number;
}
export type ExecFile = (file: string, args: string[], options?: ExecOptions) => Promise<ExecResult>;
export const defaultExecFile: ExecFile = (file, args, options) =>
  new Promise((resolve, reject) => {
    const child = nodeExecFile(
      file,
      args,
      { encoding: "utf8", timeout: options?.timeout ?? 15_000, maxBuffer: 256 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const code = (error as { code?: unknown }).code;
          reject({ code: typeof code === "number" ? code : 1, stderr: String(stderr ?? "") });
        } else {
          resolve({ stdout: String(stdout), stderr: String(stderr) });
        }
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(options?.input ?? "");
  });
export interface MacAutomationOptions {
  execFile?: ExecFile;
  /** Directory holding the static JXA scripts. */
  scriptsDir?: string;
  sleep?: (ms: number) => Promise<void>;
  /** Override the system screenshot folder in tests. */
  screenshotFolder?: string;
  /** Poll interval for the folder watcher. */
  screenshotPollIntervalMs?: number;
  /** Maximum time spent waiting for the interactive capture. */
  screenshotTimeoutMs?: number;
}

const DEFAULT_SCRIPTS_DIR = fileURLToPath(
  new URL("../com.phantomdeck.deck.sdPlugin/scripts/jxa/", import.meta.url),
);

const KEY_CODES: Record<string, number> = {
  up: 126, down: 125, left: 123, right: 124,
  return: 36, escape: 53, tab: 48, space: 49, delete: 51,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97,
  f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111,
};

const MODIFIER_NAMES = {
  ctrl: "control",
  opt: "option",
  shift: "shift",
  cmd: "command",
} as const;

function isScreenshotExtension(extension: string): boolean {
  const normalized = extension.toLowerCase();
  return normalized === ".png" || normalized === ".jpg" || normalized === ".heic";
}

function notImplemented(name: string): never {
  throw new Error(`MacAutomation.${name} is not implemented yet`);
}

export class MacAutomation implements AutomationPort {
  readonly pasteboard: Pasteboard = {
    snapshot: async () => {
      const out = await this.runScript("pb-snapshot.js", [], { raw: true });
      // Validate and canonicalize so a broken capture can never be restored later.
      return { kind: "pasteboard-snapshot", data: serializeSnapshot(deserializeSnapshot(out)) };
    },
    restore: async (s) => {
      if (typeof s.data !== "string") throw new Error("Invalid pasteboard snapshot");
      deserializeSnapshot(s.data);
      await this.runScript("pb-restore.js", [], { input: s.data });
    },
    writeText: async (text) => {
      await this.runScript("pb-write-text.js", [], { input: text });
    },
    readText: () => this.runScript("pb-read-text.js", [], { raw: true }),
    writeFileRefs: async (paths) => {
      await this.runScript("pb-write-file-refs.js", paths);
    },
  };
  private readonly exec: ExecFile;
  private readonly scriptsDir: string;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly screenshotFolder?: string;
  private readonly screenshotPollIntervalMs: number;
  private readonly screenshotTimeoutMs: number;

  constructor(options: MacAutomationOptions = {}) {
    this.exec = options.execFile ?? defaultExecFile;
    this.scriptsDir = options.scriptsDir ?? DEFAULT_SCRIPTS_DIR;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.screenshotFolder = options.screenshotFolder;
    this.screenshotPollIntervalMs = options.screenshotPollIntervalMs ?? 100;
    this.screenshotTimeoutMs = options.screenshotTimeoutMs ?? 30_000;
  }

  /** Runs a static JXA script. Failures are classified; arguments and stderr are never logged. */
  private async runScript(
    script: string,
    args: string[],
    opts: { input?: string; raw?: boolean } = {},
  ): Promise<string> {
    try {
      const { stdout } = await this.exec(
        "osascript",
        ["-l", "JavaScript", join(this.scriptsDir, script), ...args],
        opts.input !== undefined ? { input: opts.input } : undefined,
      );
      return opts.raw ? stdout.replace(/\n$/, "") : stdout.trim();
    } catch (e) {
      const err = e as { code?: unknown; stderr?: unknown };
      throw classifyOsaError(
        typeof err?.code === "number" ? err.code : 1,
        typeof err?.stderr === "string" ? err.stderr : "",
      );
    }
  }

  async pressShortcut(s: Shortcut): Promise<void> {
    const named = KEY_CODES[s.key];
    const mods = s.modifiers.map((m) => MODIFIER_NAMES[m]);
    const args = named !== undefined ? ["code", String(named), ...mods] : ["char", s.key, ...mods];
    await this.runScript("keystroke.js", args);
  }

  async activateKiro(): Promise<"ok" | "not-running"> {
    try {
      const out = await this.runScript("activate.js", [KIRO_BUNDLE_ID]);
      return out === "ok" ? "ok" : "not-running";
    } catch (e) {
      if (e instanceof KiroNotRunning) return "not-running";
      throw e;
    }
  }

  async isKiroFrontmost(): Promise<boolean> {
    return (await this.runScript("frontmost.js", [])) === KIRO_BUNDLE_ID;
  }

  async notify(title: string, message: string): Promise<void> {
    await this.runScript("notify.js", [title, message]);
  }

  delay(ms: number): Promise<void> {
    return this.sleep(ms);
  }

  async captureRegion(): Promise<string | "cancelled"> {
    const folder = await this.screenshotDirectory();
    const before = new Set(await this.imageFiles(folder));
    let captureFinished = false;

    void this.exec(
      "/usr/sbin/screencapture",
      ["-i"],
      { timeout: this.screenshotTimeoutMs },
    ).then(
      () => {
        captureFinished = true;
      },
      () => {
        captureFinished = true;
      },
    );

    const deadline = Date.now() + this.screenshotTimeoutMs;
    while (Date.now() <= deadline) {
      const created = await this.newImageFile(folder, before);
      if (created !== undefined) return created;
      if (captureFinished) return "cancelled";
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await this.sleep(Math.min(this.screenshotPollIntervalMs, remaining));
    }
    return "cancelled";
  }

  private async screenshotDirectory(): Promise<string> {
    if (this.screenshotFolder !== undefined) return this.screenshotFolder;
    try {
      const result = await this.exec("/usr/bin/defaults", ["read", "com.apple.screencapture", "location"]);
      const folder = result.stdout.trim();
      return folder || join(homedir(), "Desktop");
    } catch {
      return join(homedir(), "Desktop");
    }
  }

  private async imageFiles(folder: string): Promise<string[]> {
    try {
      const entries = await readdir(folder, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isFile() && isScreenshotExtension(extname(entry.name)))
        .map((entry) => entry.name);
    } catch {
      return [];
    }
  }

  private async newImageFile(folder: string, before: ReadonlySet<string>): Promise<string | undefined> {
    const files = await this.imageFiles(folder);
    const created = files.find((name) => !before.has(name));
    return created === undefined ? undefined : join(folder, created);
  }

  captureFrame(_destPath: string): Promise<void> {
    return notImplemented("captureFrame"); // later task
  }
  async toJpeg(src: string, dest: string, maxWidth: number, quality: number): Promise<void> {
    const info = await this.exec("/usr/bin/sips", ["-g", "pixelWidth", src]);
    const width = Number(/pixelWidth:\s*(\d+)/.exec(info.stdout)?.[1]);
    if (!Number.isFinite(width)) throw new Error("Could not read screenshot width");

    const args = [
      "--setProperty", "format", "jpeg",
      "--setProperty", "formatOptions", String(quality),
    ];
    if (width > maxWidth) args.push("--resampleWidth", String(maxWidth));
    args.push("--out", dest, src);
    await this.exec("/usr/bin/sips", args);
  }
  extractFrames(_video: string, _destDir: string): Promise<string[]> {
    return notImplemented("extractFrames"); // later task
  }

  tempDir(): Promise<TempDir> {
    return createTempDir();
  }
}
