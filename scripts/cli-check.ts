/**
 * Development check script for owner check C5 (phantomdeck-cli task 2.17).
 *
 * Runs one `TerminalPort` or `FolderPort` method by name with explicit
 * arguments, through the real ports (`createExec`, `createTerminalPort`,
 * `createFolderPort`). Development only: no plugin source imports this file,
 * so rollup never bundles it.
 *
 *   npm run cli-check -- listTtys iterm2
 *   npm run cli-check -- focusTty terminal ttys007
 *
 * The result is printed as one JSON line. A port failure prints only its fixed
 * failure case (never stderr) and exits 1.
 */
import { createExec } from "../packages/cli-drawer/src/io/exec";
import { createFolderPort } from "../packages/cli-drawer/src/mac/folder-port";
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
