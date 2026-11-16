/**
 * Development check script for owner checks C5 (phantomdeck-cli task 2.17)
 * and C9 (task 4.1).
 *
 * Runs one `TerminalPort`, `KeystrokePort` or `FolderPort` method by name with
 * explicit arguments, through the real ports (`createExec`,
 * `createTerminalPort`, `createKeystrokePort`, `createFolderPort`).
 * Development only: no plugin source imports this file, so rollup never
 * bundles it.
 *
 *   npm run cli-check -- listTtys iterm2
 *   npm run cli-check -- focusTty terminal ttys007
 *   npm run cli-check -- sendFixed iterm2 ttys007 model claude-sonnet-5.5
 *
 * `sendFixed` takes only a Fixed_Command (the parser refuses any other text).
 * It focuses the tab, waits the 150 ms settle delay, then runs `SEND_FIXED`,
 * whose in-script guard types nothing unless that app and tty are in front.
 *
 * The result is printed as one JSON line. A port failure prints only its fixed
 * failure case (never stderr) and exits 1.
 */
import { createExec } from "../packages/cli-drawer/src/io/exec";
import { FOCUS_SETTLE_MS } from "../packages/cli-drawer/src/drawer/cli-drawer";
import { createFolderPort } from "../packages/cli-drawer/src/mac/folder-port";
import { createKeystrokePort } from "../packages/cli-drawer/src/mac/keystroke-port";
import { TERMINAL_BUNDLE_IDS } from "../packages/cli-drawer/src/mac/scripts";
import { OsaPortError } from "../packages/cli-drawer/src/mac/osascript";
import { createTerminalPort } from "../packages/cli-drawer/src/mac/terminal-port";
import { CLI_CHECK_USAGE, parseCliCheckArgs, type CliCheckCommand } from "./cli-check-args";

async function run(command: CliCheckCommand): Promise<unknown> {
  const exec = createExec();
  const terminal = createTerminalPort({ exec });
  switch (command.method) {
    case "running":
      return [...(await terminal.running())];
    case "installed":
      return terminal.installed(command.app);
    case "listTtys":
      return terminal.listTtys(command.app);
    case "focusTty":
      return terminal.focusTty(command.app, command.tty);
    case "openWindow":
      await terminal.openWindow(command.app, command.command);
      return "opened";
    case "chooseFolder":
      return createFolderPort({ exec }).chooseFolder(command.defaultLocation);
    case "frontTab":
      return terminal.frontTab();
    case "sendFixed": {
      if ((await terminal.focusTty(command.app, command.tty)) !== "focused") return "not-found";
      await new Promise((resolve) => setTimeout(resolve, FOCUS_SETTLE_MS));
      return createKeystrokePort({ exec }).sendFixed(command.fixed, {
        bundleId: TERMINAL_BUNDLE_IDS[command.app],
        tty: command.tty,
      });
    }
  }
}

async function main(argv: readonly string[]): Promise<number> {
  const parsed = parseCliCheckArgs(argv);
  if (parsed.help) {
    process.stdout.write(`${CLI_CHECK_USAGE}\n`);
    return 0;
  }
  if ("error" in parsed) {
    process.stderr.write(`cli-check: ${parsed.error}\n\n${CLI_CHECK_USAGE}\n`);
    return 2;
  }
  try {
    const result = await run(parsed.command);
    process.stdout.write(`${JSON.stringify({ method: parsed.command.method, result })}\n`);
    return 0;
  } catch (error) {
    const failure = error instanceof OsaPortError ? error.failure : { kind: "unexpected" };
    process.stderr.write(`${JSON.stringify({ method: parsed.command.method, failure })}\n`);
    return 1;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  () => {
    process.exitCode = 1;
  },
);
