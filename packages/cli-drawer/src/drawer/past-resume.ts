/**
 * Past card press (R13, R14, R27.5, R27.7, R27.9; design "New Session and
 * resume").
 *
 * A Short_Press on a past card (a hold acts as a Short_Press, R32.12) resumes
 * that session in a NEW window of the Preferred_Terminal:
 *
 * 1. The folder `workspacePaths[0]` must be absolute, free of control
 *    characters and an existing directory, else the fixed "folder invalid"
 *    notification and no window (R13.3).
 * 2. `kiro-cli` is resolved through `resolveTool` with `~/.local/bin`, else
 *    the fixed "kiro-cli was not found." notification and no window (R13.4).
 * 3. The settings give `resumeIdForm` (default `session-id`, check C3) and
 *    the Preferred_Terminal; the app is chosen from what is installed (R14.1,
 *    R14.2). Opening a new window may launch the app (owner decision
 *    2026-11-16, `model/terminal-choice.ts`).
 * 4. `buildResumeCommand` builds `cd -- <folder> && <kiro-cli> chat
 *    --resume-id <id>` from fixed parts and shell-quoted values (R13.1,
 *    R13.2); `openWindow` writes it into the new window.
 *
 * The flow has no keystroke port, so it types nothing into any tab. The
 * drawer stays open whatever the result (fix 4e9e174, replaces R13.5).
 * Titles, folders and Session_Ids reach the logger only at debug (R28.3).
 */
import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { FlowResult } from "@phantomdeck/core";
import type { CliResolveTool } from "../index";
import type { SettingsStore } from "../io/settings";
import { OsaPortError } from "../mac/osascript";
import type { TerminalPort } from "../mac/terminal-port";
import { buildResumeCommand, DEFAULT_RESUME_ID_FORM, isAcceptableFolder } from "../model/commands";
import type { PastEntry } from "../model/past";
import { chooseTerminalFor } from "../model/terminal-choice";
import type { CliLog } from "./logging";
import { type CliNotice, type CliNotify, notifyCli } from "./notifications";

const OK: FlowResult = { feedback: "ok" };
const ALERT: FlowResult = { feedback: "alert" };
const IGNORED: FlowResult = { feedback: "ignored" };

export interface PastResumeDeps {
  terminal: Pick<TerminalPort, "installed" | "openWindow">;
  settings: Pick<SettingsStore, "load">;
  resolveTool: CliResolveTool;
  notify: CliNotify;
  log: CliLog;
  home: string;
  /** Default: `fs.stat(path).isDirectory()`, false on any error. */
  isDirectory?: (path: string) => Promise<boolean>;
}

export interface PastResumeFlow {
  press(entry: Pick<PastEntry, "sessionId" | "folder">): Promise<FlowResult>;
}

async function defaultIsDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

export function createPastResumeFlow(deps: PastResumeDeps): PastResumeFlow {
  const { log } = deps;
  const isDirectory = deps.isDirectory ?? defaultIsDirectory;
  let busy = false;

  const fail = async (notice: CliNotice): Promise<FlowResult> => {
    await notifyCli(deps.notify, notice);
    return ALERT;
  };

  async function run(entry: Pick<PastEntry, "sessionId" | "folder">): Promise<FlowResult> {
    const folder = entry.folder;
    if (folder === null || !isAcceptableFolder(folder) || !(await isDirectory(folder))) {
      log.info("cli resume: session folder refused");
      log.debug("cli resume: folder refused", { sessionId: entry.sessionId });
      return fail({ kind: "folderInvalid" });
    }
    const tool = deps.resolveTool("kiro-cli", { extraDirs: [join(deps.home, ".local", "bin")] });
    if (tool.status !== "found") {
      log.warn("cli resume: kiro-cli was not found");
      return fail({ kind: "kiroCliMissing" });
    }
    const settings = await deps.settings.load();
    const command = buildResumeCommand(folder, tool.path, entry.sessionId, settings.resumeIdForm ?? DEFAULT_RESUME_ID_FORM);
    if (command === null) {
      // A Session_Id that the chosen id form refuses; no fixed text names it, so only the key alerts.
      log.warn("cli resume: the command could not be built");
      return ALERT;
    }
    const app = await chooseTerminalFor(deps.terminal, settings.preferredTerminal);
    if (app === "none") {
      log.warn("cli resume: no supported terminal app is installed");
      return fail({ kind: "noTerminal" });
    }
    try {
      await deps.terminal.openWindow(app, command);
    } catch (error) {
      if (error instanceof OsaPortError && error.failure.kind === "permission") {
        return fail({ kind: "permission", permission: error.failure.permission, app: error.failure.app });
      }
      log.warn("cli resume: open window failed");
      return ALERT;
    }
    log.info(`cli resume: window opened in ${app}`);
    log.debug("cli resume: resumed", { sessionId: entry.sessionId, folder });
    return OK;
  }

  return {
    async press(entry) {
      if (busy) return IGNORED;
      busy = true;
      try {
        return await run(entry);
      } catch {
        log.warn("cli resume: unexpected failure");
        return ALERT;
      } finally {
        busy = false;
      }
    },
  };
}
