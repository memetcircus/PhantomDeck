/**
 * New Session key (design: "New Session and resume", R15, R14, R27.9).
 *
 * Press: choose a folder in the macOS chooser at the default location
 * (`lastFolder` if it is an existing directory, else `~/Projects` if it exists,
 * else the home directory). Cancel does nothing and shows no notification
 * (R15.3). A chosen folder must pass the folder rule and be an existing
 * directory (R15.4). Then `kiro-cli` is resolved through `resolveTool` with
 * `~/.local/bin` as an extra directory (R27.9), the Terminal_App is chosen
 * (R14), the command is built from fixed parts (R15.2) and written into a NEW
 * window (R15.1). The chosen folder is saved as `lastFolder`. The drawer stays
 * open (R15 asks for no close).
 *
 * Only one flow runs at a time: a press while the chooser is open is ignored.
 * The folder reaches the logger only at debug (R28.3).
 */
import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { FlowResult } from "@phantomdeck/core";
import type { CliResolveTool } from "../index";
import type { FolderPort } from "../mac/folder-port";
import { OsaPortError } from "../mac/osascript";
import type { TerminalPort } from "../mac/terminal-port";
import { buildNewSessionCommand, isAcceptableFolder } from "../model/commands";
import { chooseTerminalFor } from "../model/terminal-choice";
import type { SettingsStore } from "../io/settings";
import type { CliLog } from "./logging";
import { notifyCli, type CliNotice, type CliNotify } from "./notifications";

const OK: FlowResult = { feedback: "ok" };
const ALERT: FlowResult = { feedback: "alert" };
const IGNORED: FlowResult = { feedback: "ignored" };

export interface NewSessionDeps {
  folder: FolderPort;
  terminal: TerminalPort;
  settings: SettingsStore;
  resolveTool: CliResolveTool;
  notify: CliNotify;
  log: CliLog;
  home: string;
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

/** Drop one trailing slash the chooser may print, except for `/` itself. */
function trimTrailingSlash(path: string): string {
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

/** The chooser's default location: `lastFolder`, else `~/Projects`, else home. */
export async function defaultLocation(
  lastFolder: string | undefined,
  home: string,
  isDirectory: (path: string) => Promise<boolean>,
): Promise<string> {
  if (lastFolder !== undefined && isAcceptableFolder(lastFolder) && (await isDirectory(lastFolder))) return lastFolder;
  const projects = join(home, "Projects");
  if (await isDirectory(projects)) return projects;
  return home;
}

export interface NewSessionFlow {
  press(): Promise<FlowResult>;
}

export function createNewSessionFlow(deps: NewSessionDeps): NewSessionFlow {
  const { log } = deps;
  const isDirectory = deps.isDirectory ?? defaultIsDirectory;
  let busy = false;

  const fail = async (notice: CliNotice): Promise<FlowResult> => {
    await notifyCli(deps.notify, notice);
    return ALERT;
  };

  /** Permission failures get the fixed permission text; other failures only alert. */
  const osaFailure = async (error: unknown, step: string): Promise<FlowResult> => {
    if (error instanceof OsaPortError) {
      const f = error.failure;
      if (f.kind === "permission") return fail({ kind: "permission", permission: f.permission, app: f.app });
      log.warn(`cli new session: ${step} failed (${f.kind})`);
      return ALERT;
    }
    log.warn(`cli new session: ${step} failed`);
    return ALERT;
  };

  async function run(): Promise<FlowResult> {
    const settings = await deps.settings.load();
    const location = await defaultLocation(settings.lastFolder, deps.home, isDirectory);
    log.debug("cli new session: chooser default location", { folder: location });

    let chosen: string;
    try {
      const result = await deps.folder.chooseFolder(location);
      if (result === "cancelled") {
        log.debug("cli new session: folder chooser cancelled");
        return IGNORED;
      }
      chosen = trimTrailingSlash(result);
    } catch (error) {
      return osaFailure(error, "folder chooser");
    }
    log.debug("cli new session: folder chosen", { folder: chosen });

    if (!isAcceptableFolder(chosen) || !(await isDirectory(chosen))) {
      log.info("cli new session: chosen folder refused");
      return fail({ kind: "folderInvalid" });
    }

    const tool = deps.resolveTool("kiro-cli", { extraDirs: [join(deps.home, ".local", "bin")] });
    if (tool.status !== "found") {
      log.warn("cli new session: kiro-cli was not found");
      return fail({ kind: "kiroCliMissing" });
    }

    const app = await chooseTerminalFor(deps.terminal, settings.preferredTerminal);
    if (app === "none") {
      log.warn("cli new session: no supported terminal app is installed");
      return fail({ kind: "noTerminal" });
    }

    const command = buildNewSessionCommand(chosen, tool.path);
    if (command === null) {
      log.warn("cli new session: the command could not be built");
      return fail({ kind: "folderInvalid" });
    }

    try {
      await deps.terminal.openWindow(app, command);
    } catch (error) {
      return osaFailure(error, "open window");
    }
    log.info(`cli new session: window opened in ${app}`);
    await deps.settings.saveLastFolder(chosen);
    return OK;
  }

  return {
    async press() {
      if (busy) return IGNORED;
      busy = true;
      try {
        return await run();
      } catch {
        log.warn("cli new session: unexpected failure");
        return ALERT;
      } finally {
        busy = false;
      }
    },
  };
}
