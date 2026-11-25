import { execFile as nodeExecFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  classifyOsaError,
  createTempDir,
  deserializeSnapshot,
  serializeSnapshot,
  KiroNotRunning,
  MissingToolError,
  PermissionError,
  QrPresentationError,
  type AutomationPort,
  type ExecutableResolver,
  type ResolvedMediaExecutables,
  type Pasteboard,
  type Shortcut,
  type TempDir,
} from "@phantomdeck/core";

import { createExecutableResolver } from "./executable-resolver";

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
  /** Output cap in bytes for stdout and stderr each. Defaults to DEFAULT_MAX_BUFFER. */
  maxBuffer?: number;
}
/** Absolute paths of the fixed macOS tools. Never resolved through PATH. */
export const OSASCRIPT = "/usr/bin/osascript";
export const OPEN = "/usr/bin/open";
export const SCUTIL = "/usr/sbin/scutil";
/** Small default cap: osascript, open, scutil, sips, screencapture and system_profiler print little. */
export const DEFAULT_MAX_BUFFER = 1024 * 1024;
/** Cap for scripts that emit status text only (keystroke, activate, frontmost, notify, dialog, writes). */
export const SCRIPT_MAX_BUFFER = 64 * 1024;
/**
 * Large cap kept only for the pasteboard snapshot, restore and text read. A snapshot serializes every
 * pasteboard item (images, files, rich text) as base64 on stdout, which can be tens of MiB.
 */
export const PASTEBOARD_MAX_BUFFER = 256 * 1024 * 1024;
export type ExecFile = (file: string, args: string[], options?: ExecOptions) => Promise<ExecResult>;
export const defaultExecFile: ExecFile = (file, args, options) =>
  new Promise((resolve, reject) => {
    const child = nodeExecFile(
      file,
      args,
      { encoding: "utf8", timeout: options?.timeout ?? 15_000, maxBuffer: options?.maxBuffer ?? DEFAULT_MAX_BUFFER },
      (error, stdout, stderr) => {
        if (error) {
          const code = (error as { code?: unknown }).code;
          reject({ code: typeof code === "number" || typeof code === "string" ? code : 1, stderr: String(stderr ?? "") });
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
  executableResolver?: ExecutableResolver;
  /** Directory holding the static JXA scripts. */
  scriptsDir?: string;
  sleep?: (ms: number) => Promise<void>;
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

/** An absolute path from a `file:` URL, or null for anything else (empty, other schemes, malformed). */
export function fileUrlToPath(url: string): string | null {
  if (!url.startsWith("file://")) return null;
  try {
    return fileURLToPath(url);
  } catch {
    return null;
  }
}

const MODIFIER_NAMES = {
  ctrl: "control",
  opt: "option",
  shift: "shift",
  cmd: "command",
} as const;

function reportHasAudioInput(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(reportHasAudioInput);
  if (value === null || typeof value !== "object") return false;

  const record = value as Record<string, unknown>;
  const input = record.coreaudio_device_input;
  if (
    input === true
    || (typeof input === "string" && input.toLowerCase() === "yes")
    || (typeof input === "number" && input > 0)
  ) return true;
  return Object.values(record).some(reportHasAudioInput);
}

export class MacAutomation implements AutomationPort {
  readonly pasteboard: Pasteboard = {
    snapshot: async () => {
      const out = await this.runScript("pb-snapshot.js", [], { raw: true, maxBuffer: PASTEBOARD_MAX_BUFFER });
      // Validate and canonicalize so a broken capture can never be restored later.
      return { kind: "pasteboard-snapshot", data: serializeSnapshot(deserializeSnapshot(out)) };
    },
    restore: async (s) => {
      if (typeof s.data !== "string") throw new Error("Invalid pasteboard snapshot");
      deserializeSnapshot(s.data);
      await this.runScript("pb-restore.js", [], { input: s.data, maxBuffer: PASTEBOARD_MAX_BUFFER });
    },
    writeText: async (text) => {
      await this.runScript("pb-write-text.js", [], { input: text });
    },
    readText: () => this.runScript("pb-read-text.js", [], { raw: true, maxBuffer: PASTEBOARD_MAX_BUFFER }),
    writeFileRefs: async (paths) => {
      await this.runScript("pb-write-file-refs.js", paths);
    },
  };
  private readonly exec: ExecFile;
  readonly executableResolver: ExecutableResolver;
  private readonly scriptsDir: string;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly screenshotTimeoutMs: number;

  constructor(options: MacAutomationOptions = {}) {
    this.exec = options.execFile ?? defaultExecFile;
    this.executableResolver = options.executableResolver ?? createExecutableResolver();
    this.scriptsDir = options.scriptsDir ?? DEFAULT_SCRIPTS_DIR;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.screenshotTimeoutMs = options.screenshotTimeoutMs ?? 30_000;
  }

  /** Runs a static JXA script. Failures are classified; arguments and stderr are never logged. */
  private async runScript(
    script: string,
    args: string[],
    opts: { input?: string; raw?: boolean; maxBuffer?: number } = {},
  ): Promise<string> {
    try {
      const { stdout } = await this.exec(
        OSASCRIPT,
        ["-l", "JavaScript", join(this.scriptsDir, script), ...args],
        { ...(opts.input !== undefined ? { input: opts.input } : {}), maxBuffer: opts.maxBuffer ?? SCRIPT_MAX_BUFFER },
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

  /**
   * Checks the structured macOS audio report without exposing device details.
   * A command or parse error is treated as available so a transient check failure
   * does not block Voice; only a valid report with no input device returns false.
   */
  async hasAudioInput(): Promise<boolean> {
    try {
      const { stdout } = await this.exec("/usr/sbin/system_profiler", ["SPAudioDataType", "-json"]);
      return reportHasAudioInput(JSON.parse(stdout) as unknown);
    } catch {
      return true;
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

  /**
   * Path of the file in Kiro's active editor, from the `AXDocument` attribute of its front window
   * (checked on Kiro 1.4.215). Null when Kiro is not running, has no window, or the value is not a
   * `file:` URL. The path is never logged.
   */
  async activeKiroFilePath(): Promise<string | null> {
    const out = await this.runScript("active-document.js", [KIRO_BUNDLE_ID]);
    return fileUrlToPath(out);
  }

  /**
   * Brings the Kiro window that has `folder` open to the front. `open -b` hands the folder to Kiro as an
   * open-document request, so an already open folder is focused. No key is sent. Not tried on a folder that is closed.
   */
  async raiseKiroWorkspace(folder: string): Promise<void> {
    if (!folder.startsWith("/") || folder.includes("\0")) throw new Error("Workspace folder must be an absolute path");
    await this.exec(OPEN, ["-b", KIRO_BUNDLE_ID, folder], { timeout: 10_000, maxBuffer: SCRIPT_MAX_BUFFER });
  }
  /** Title of Kiro's front window (`name of window 1`), or an empty string. */
  async kiroFrontWindowTitle(): Promise<string> {
    return this.runScript("front-window-title.js", [KIRO_BUNDLE_ID]);
  }
  async notify(title: string, message: string): Promise<void> {
    await this.runScript("notify.js", [title, message]);
  }

  delay(ms: number): Promise<void> {
    return this.sleep(ms);
  }

  async presentPng(path: string): Promise<void> {
    try {
      await this.exec(OPEN, ["-a", "Preview", path], { timeout: 10_000, maxBuffer: SCRIPT_MAX_BUFFER });
    } catch {
      throw new QrPresentationError();
    }
  }

  async localHostName(): Promise<string | undefined> {
    try {
      const result = await this.exec(SCUTIL, ["--get", "LocalHostName"], { timeout: 5_000, maxBuffer: SCRIPT_MAX_BUFFER });
      return result.stdout.trim() || undefined;
    } catch {
      return undefined;
    }
  }

  async captureRegion(outputPath: string): Promise<string | "cancelled"> {
    try {
      await this.exec(
        "/usr/sbin/screencapture",
        ["-i", outputPath],
        { timeout: this.screenshotTimeoutMs },
      );
    } catch (error) {
      const err = error as { code?: unknown; stderr?: unknown };
      throw classifyOsaError(
        typeof err?.code === "number" ? err.code : 1,
        typeof err?.stderr === "string" ? err.stderr : "",
      );
    }

    try {
      const info = await stat(outputPath);
      return info.isFile() && info.size > 0 ? outputPath : "cancelled";
    } catch (error) {
      if (isMissingPathError(error)) return "cancelled";
      throw error;
    }
  }

  async chooseScreenRecordMode(): Promise<"quick" | "long" | "cancelled"> {
    const result = await this.runScript("screen-record-dialog.js", []);
    switch (result.toLowerCase()) {
      case "quick":
        return "quick";
      case "long":
        return "long";
      default:
        return "cancelled";
    }
  }

  async captureFrame(destPath: string): Promise<void> {
    try {
      await this.exec(
        "/usr/sbin/screencapture",
        ["-x", destPath],
        { timeout: this.screenshotTimeoutMs },
      );
    } catch (error) {
      const err = error as { code?: unknown; stderr?: unknown };
      throw classifyOsaError(
        typeof err?.code === "number" ? err.code : 1,
        typeof err?.stderr === "string" ? err.stderr : "",
      );
    }

    try {
      const info = await stat(destPath);
      if (!info.isFile() || info.size === 0) throw new PermissionError("screen-recording");
    } catch (error) {
      if (error instanceof PermissionError || !isMissingPathError(error)) throw error;
      throw new PermissionError("screen-recording");
    }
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
  async extractFrames(video: string, destDir: string, executables?: ResolvedMediaExecutables): Promise<string[]> {
    const resolved = executables ?? resolveMediaExecutables(this.executableResolver);
    let filter = "fps=1,scale=1280:-2";
    if (resolved.ffprobe !== undefined) {
      try {
        const probe = await this.exec(
          resolved.ffprobe.path,
          ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", video],
          { timeout: 10_000 },
        );
        const dimensions = /^(\d+)x(\d+)$/.exec(probe.stdout.trim());
        if (dimensions !== null) {
          const width = Number(dimensions[1]);
          const height = Number(dimensions[2]);
          if (Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0 && height > width) {
            filter = "transpose=1,fps=1,scale=1280:-2";
          }
        }
      } catch {
        // ffprobe only determines portrait rotation. ffmpeg remains authoritative.
      }
    }

    try {
      await this.exec(
        resolved.ffmpeg.path,
        ["-y", "-i", video, "-vf", filter, "-q:v", "4", join(destDir, "frame-%05d.jpg")],
        { timeout: 30_000 },
      );
    } catch (error) {
      if (isMissingExecutable(error)) {
        throw new MissingToolError("ffmpeg", missingReason(resolved.ffmpeg.source));
      }
      throw error;
    }

    const names = (await readdir(destDir)).filter((name) => /^frame-\d{5}\.jpg$/.test(name)).sort();
    return names.map((name) => join(destDir, name));
  }

  tempDir(): Promise<TempDir> {
    return createTempDir();
  }
}

function resolveMediaExecutables(resolver: ExecutableResolver): ResolvedMediaExecutables {
  const ffprobe = resolver.resolve("ffprobe");
  const ffmpeg = resolver.resolve("ffmpeg");
  if (ffmpeg.status === "missing") throw new MissingToolError(ffmpeg.name);
  return {
    ffprobe: ffprobe.status === "found" ? ffprobe : undefined,
    ffmpeg,
  };
}

function missingReason(source: "process-path" | "homebrew-default"): "not-found" | "gui-path-mismatch" {
  return source === "homebrew-default" ? "gui-path-mismatch" : "not-found";
}

function isMissingExecutable(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const code = "code" in error ? error.code : undefined;
  const message = "message" in error ? error.message : undefined;
  return code === "ENOENT" || (typeof message === "string" && message.includes("ENOENT"));
}

function isMissingPathError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

/**
 * True when a Kiro window title names the workspace folder. The title is `<file> — <folder>`
 * (Kiro 1.5.11), so the folder name must be one whole segment. Two folders with the same name cannot be told apart.
 */
export function titleShowsFolder(title: string, folder: string): boolean {
  const name = folder.replace(/\/+$/, "").split("/").pop() ?? "";
  return name !== "" && title.split(/\s[\u2014\u2013-]\s/).some((segment) => segment.trim() === name);
}
