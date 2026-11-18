/**
 * CLI drawer settings in `~/.config/phantomdeck/cli.json` (design: "Settings",
 * decision 6, R14, R28.3).
 *
 * - Every field is optional: `preferredTerminal`, `resumeIdForm` (default
 *   `session-id`, check C3), `pastSessionsFolder` (absolute, default absent:
 *   all folders, R5.7) and `lastFolder`.
 * - An invalid field falls back to its default on its own, with one warning
 *   that names the field and never its value (R14.3, R28.3). The same
 *   warnings are not repeated on the next load while the set of invalid
 *   fields stays the same (the past scan loads the file every 10 s).
 * - A missing file gives the defaults with no warning. An unreadable, too
 *   large or malformed file gives the defaults with one warning and never throws.
 * - The file is written atomically (temp file in the same directory, mode
 *   0600, rename), and only when `lastFolder` changes. Other keys in the file
 *   are kept. A file that exists but does not parse is never overwritten.
 */
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import type { CliLog } from "../drawer/logging";
import type { TerminalApp } from "../mac/scripts";
import { DEFAULT_RESUME_ID_FORM, isResumeIdForm, type ResumeIdForm } from "../model/commands";
import { DEFAULT_TERMINAL, isTerminalApp } from "../model/terminal-choice";

export interface CliSettings {
  readonly preferredTerminal: TerminalApp;
  /** Id form of `--resume-id` (design decision 7). Absent reads as `session-id`. */
  readonly resumeIdForm?: ResumeIdForm;
  /** Workspace filter of the past cards (R5.7). Absent: every folder. */
  readonly pastSessionsFolder?: string;
  readonly lastFolder?: string;
}

export const DEFAULT_SETTINGS: CliSettings = { preferredTerminal: DEFAULT_TERMINAL, resumeIdForm: DEFAULT_RESUME_ID_FORM };

/** Largest `cli.json` the loader reads. */
export const SETTINGS_MAX_BYTES = 64 * 1024;
/** Longest folder path accepted (same bound as the New Session folder, design R15). */
export const FOLDER_MAX_LENGTH = 1024;

/** `~/.config/phantomdeck/cli.json` under `home`. */
export function settingsPath(home: string = homedir()): string {
  return join(home, ".config", "phantomdeck", "cli.json");
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** Absolute path string, at most 1024 characters, no control characters. Existence is checked at use. */
export function isValidFolder(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= FOLDER_MAX_LENGTH &&
    isAbsolute(value) &&
    !CONTROL.test(value)
  );
}

type Raw = Record<string, unknown>;

/** Validate a parsed object field by field. `warn` receives only field names. */
export function validateSettings(raw: Raw, warn: (field: string) => void): CliSettings {
  let preferredTerminal = DEFAULT_SETTINGS.preferredTerminal;
  if ("preferredTerminal" in raw) {
    if (isTerminalApp(raw.preferredTerminal)) preferredTerminal = raw.preferredTerminal;
    else warn("preferredTerminal");
  }
  let resumeIdForm: ResumeIdForm = DEFAULT_RESUME_ID_FORM;
  if ("resumeIdForm" in raw) {
    if (isResumeIdForm(raw.resumeIdForm)) resumeIdForm = raw.resumeIdForm;
    else warn("resumeIdForm");
  }
  let pastSessionsFolder: string | undefined;
  if ("pastSessionsFolder" in raw) {
    if (isValidFolder(raw.pastSessionsFolder)) pastSessionsFolder = raw.pastSessionsFolder;
    else warn("pastSessionsFolder");
  }
  let lastFolder: string | undefined;
  if ("lastFolder" in raw) {
    if (isValidFolder(raw.lastFolder)) lastFolder = raw.lastFolder;
    else warn("lastFolder");
  }
  return {
    preferredTerminal,
    resumeIdForm,
    ...(pastSessionsFolder === undefined ? {} : { pastSessionsFolder }),
    ...(lastFolder === undefined ? {} : { lastFolder }),
  };
}

/** The file system calls the store makes. Default: `node:fs/promises`. */
export interface SettingsFs {
  readFile(path: string): Promise<Buffer>;
  writeFile(path: string, data: string, options: { mode: number; flag: string }): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
  mkdir(path: string, options: { recursive: true; mode: number }): Promise<unknown>;
}

const NODE_FS: SettingsFs = {
  readFile: (p) => readFile(p),
  writeFile: (p, d, o) => writeFile(p, d, o),
  rename: (a, b) => rename(a, b),
  unlink: (p) => unlink(p),
  mkdir: (p, o) => mkdir(p, o),
};

export interface SettingsStoreDeps {
  log: CliLog;
  /** Default: `settingsPath()`. */
  path?: string;
  fs?: SettingsFs;
}

export interface SettingsStore {
  /** Read and validate the file. Never throws. */
  load(): Promise<CliSettings>;
  /** The last loaded or saved settings (defaults before the first load). */
  current(): CliSettings;
  /**
   * Save `folder` as `lastFolder`. Writes only when it is valid and differs from
   * the current value. Returns `true` when the file was written. Never throws.
   */
  saveLastFolder(folder: string): Promise<boolean>;
}

type ReadResult = { kind: "missing" } | { kind: "bad" } | { kind: "ok"; raw: Raw };

function isEnoent(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "ENOENT";
}

export function createSettingsStore(deps: SettingsStoreDeps): SettingsStore {
  const { log } = deps;
  const path = deps.path ?? settingsPath();
  const fs = deps.fs ?? NODE_FS;
  let settings: CliSettings = DEFAULT_SETTINGS;
  let tempSeq = 0;
  /** The warnings of the last load; the next load repeats none of them while they are the same. */
  let lastWarnings = "";
  const flushWarnings = (warnings: string[]): void => {
    const key = warnings.join("\n");
    if (key !== lastWarnings) for (const w of warnings) log.warn(w);
    lastWarnings = key;
  };

  async function readRaw(): Promise<ReadResult> {
    let buf: Buffer;
    try {
      buf = await fs.readFile(path);
    } catch (err) {
      return isEnoent(err) ? { kind: "missing" } : { kind: "bad" };
    }
    if (buf.length > SETTINGS_MAX_BYTES) return { kind: "bad" };
    try {
      const parsed: unknown = JSON.parse(buf.toString("utf8"));
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { kind: "bad" };
      return { kind: "ok", raw: parsed as Raw };
    } catch {
      return { kind: "bad" };
    }
  }

  return {
    async load() {
      const r = await readRaw();
      const warnings: string[] = [];
      if (r.kind === "missing") settings = DEFAULT_SETTINGS;
      else if (r.kind === "bad") {
        warnings.push("cli settings file ignored: not a readable JSON object, using defaults");
        settings = DEFAULT_SETTINGS;
      } else {
        settings = validateSettings(r.raw, (field) => warnings.push(`cli settings field ${field} is invalid, using its default`));
      }
      flushWarnings(warnings);
      return settings;
    },
    current: () => settings,
    async saveLastFolder(folder) {
      if (!isValidFolder(folder)) {
        log.warn("cli settings: lastFolder not saved, the folder is invalid");
        return false;
      }
      if (settings.lastFolder === folder) return false;
      // Re-read so edits made since the last load are kept. Never overwrite a broken file.
      const r = await readRaw();
      if (r.kind === "bad") {
        log.warn("cli settings: lastFolder not saved, the file is not a readable JSON object");
        return false;
      }
      const next: Raw = { ...(r.kind === "ok" ? r.raw : {}), lastFolder: folder };
      const dir = dirname(path);
      tempSeq += 1;
      const temp = join(dir, `.cli.json.${process.pid}.${tempSeq}.${Date.now()}.part`);
      try {
        await fs.mkdir(dir, { recursive: true, mode: 0o700 });
        await fs.writeFile(temp, JSON.stringify(next, null, 2) + "\n", { mode: 0o600, flag: "wx" });
        await fs.rename(temp, path);
      } catch {
        await fs.unlink(temp).catch(() => undefined);
        log.warn("cli settings: lastFolder not saved, the write failed");
        return false;
      }
      settings = { ...settings, lastFolder: folder };
      return true;
    },
  };
}
