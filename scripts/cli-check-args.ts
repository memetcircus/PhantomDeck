/**
 * Argument parser of the development check script `scripts/cli-check.ts`
 * (phantomdeck-cli task 2.17, owner check C5).
 *
 * Each command names one `TerminalPort` or `FolderPort` method and takes its
 * arguments explicitly. Nothing has a default. This file only parses; it runs
 * nothing.
 */
import { normalizeTty } from "../packages/cli-drawer/src/model/process-tree";
import type { TerminalApp } from "../packages/cli-drawer/src/mac/scripts";

export const CLI_CHECK_APPS: readonly TerminalApp[] = ["iterm2", "terminal"];

export type CliCheckCommand =
  | { readonly method: "running" }
  | { readonly method: "installed"; readonly app: TerminalApp }
  | { readonly method: "listTtys"; readonly app: TerminalApp }
  | { readonly method: "focusTty"; readonly app: TerminalApp; readonly tty: string }
  | { readonly method: "openWindow"; readonly app: TerminalApp; readonly command: string }
  | { readonly method: "chooseFolder"; readonly defaultLocation: string };

export type ParsedCliCheckArgs =
  | { readonly help: true }
  | { readonly help: false; readonly command: CliCheckCommand }
  | { readonly help: false; readonly error: string };

export const CLI_CHECK_USAGE = [
  "Usage: npm run cli-check -- <method> [arguments]",
  "",
  "Runs one TerminalPort or FolderPort method with the real ports (development only).",
  "<app> is iterm2 or terminal.",
  "",
  "  running",
  "  installed <app>",
  "  listTtys <app>",
  "  focusTty <app> <tty>     tty as ttys007 or /dev/ttys007",
  "  openWindow <app> <command>  opens a new window that runs <command>",
  "  chooseFolder <path>      absolute path the folder chooser starts in",
].join("\n");

const ARITY: Readonly<Record<CliCheckCommand["method"], number>> = {
  running: 0,
  installed: 1,
  listTtys: 1,
  focusTty: 2,
  openWindow: 2,
  chooseFolder: 1,
};

function isMethod(value: string): value is CliCheckCommand["method"] {
  return Object.prototype.hasOwnProperty.call(ARITY, value);
}

function isApp(value: string): value is TerminalApp {
  return (CLI_CHECK_APPS as readonly string[]).includes(value);
}

export function parseCliCheckArgs(input: readonly string[]): ParsedCliCheckArgs {
  // `npm run x -- a b` and `vite-node file -- a b` may pass the separator on.
  const argv = input[0] === "--" ? input.slice(1) : input;
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) return { help: true };

  const [method, ...rest] = argv as [string, ...string[]];
  if (!isMethod(method)) {
    return { help: false, error: `unknown method: ${method} (one of ${Object.keys(ARITY).join(", ")})` };
  }
  if (rest.length !== ARITY[method]) {
    return { help: false, error: `${method} takes ${ARITY[method]} argument(s), got ${rest.length}` };
  }

  if (method === "running") return { help: false, command: { method } };

  if (method === "chooseFolder") {
    const defaultLocation = rest[0]!;
    if (!defaultLocation.startsWith("/")) return { help: false, error: "chooseFolder needs an absolute path" };
    return { help: false, command: { method, defaultLocation } };
  }

  const app = rest[0]!;
  if (!isApp(app)) return { help: false, error: `app must be one of: ${CLI_CHECK_APPS.join(", ")}` };

  if (method === "installed" || method === "listTtys") return { help: false, command: { method, app } };

  if (method === "focusTty") {
    const tty = normalizeTty(rest[1]!);
    if (tty === null) return { help: false, error: "tty must look like ttys007 or /dev/ttys007" };
    return { help: false, command: { method, app, tty } };
  }

  const command = rest[1]!;
  if (command.trim().length === 0) return { help: false, error: "openWindow needs a non-empty command" };
  return { help: false, command: { method, app, command } };
}
