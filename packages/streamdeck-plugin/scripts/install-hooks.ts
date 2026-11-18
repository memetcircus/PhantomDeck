/**
 * Hook install step (R8).
 *
 * Copies the shipped `packages/streamdeck-plugin/hooks/phantomdeck-hooks.json` into
 * `<home>/.kiro/hooks`, replacing `__PORT__` with `httpPort` from the
 * PhantomDeck config. Touches exactly one file, `phantomdeck-hooks.json`. It
 * never lists the hooks directory and never reads, modifies or deletes any
 * other file there.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "@phantomdeck/core";

export const HOOK_FILE_NAME = "phantomdeck-hooks.json";
export const HOOK_NAME_PREFIX = "phantomdeck-";
export const PORT_PLACEHOLDER = "__PORT__";

export interface InstallOptions {
  /** Home directory that holds `.kiro/hooks`. Defaults to the user's home. */
  home?: string;
  /** Path of the PhantomDeck config file. Defaults to the standard location. */
  configPath?: string;
  /** Path of the shipped template. Defaults to the copy in `packages/streamdeck-plugin/hooks`. */
  templatePath?: string;
  /** Overrides the port read from the config (used by tests). */
  port?: number;
  dryRun?: boolean;
  /** Receives one line per action. */
  print?: (line: string) => void;
}

export type InstallOutcome =
  | "installed"
  | "updated"
  | "unchanged"
  | "removed"
  | "not-installed"
  | "refused";

export interface InstallResult {
  outcome: InstallOutcome;
  targetPath: string;
  dryRun: boolean;
}

export function defaultTemplatePath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "..", "hooks", HOOK_FILE_NAME);
}

/** True when the text is JSON whose `hooks` array has only names starting with `phantomdeck-`. */
export function isOwnedHookFile(text: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return false;
  }
  if (typeof parsed !== "object" || parsed === null) return false;
  const hooks = (parsed as { hooks?: unknown }).hooks;
  if (!Array.isArray(hooks) || hooks.length === 0) return false;
  return hooks.every((h) => {
    const name = (h as { name?: unknown } | null)?.name;
    return typeof name === "string" && name.startsWith(HOOK_NAME_PREFIX);
  });
}

/** Replaces every `__PORT__` in the template text. */
export function renderTemplate(template: string, port: number): string {
  return template.split(PORT_PLACEHOLDER).join(String(port));
}

function targetFor(home: string): { dir: string; file: string } {
  const dir = path.join(home, ".kiro", "hooks");
  return { dir, file: path.join(dir, HOOK_FILE_NAME) };
}

function readIfExists(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

export function installHooks(opts: InstallOptions = {}): InstallResult {
  const print = opts.print ?? (() => {});
  const dryRun = opts.dryRun === true;
  const { dir, file } = targetFor(opts.home ?? homedir());
  const port = opts.port ?? loadConfig(opts.configPath).config.httpPort;
  const rendered = renderTemplate(
    readFileSync(opts.templatePath ?? defaultTemplatePath(), "utf8"),
    port,
  );
  const tag = dryRun ? "[dry-run] would " : "";

  const existing = readIfExists(file);
  if (existing !== undefined && !isOwnedHookFile(existing)) {
    print(`refused: ${file} exists and has hooks not named ${HOOK_NAME_PREFIX}*; left untouched`);
    return { outcome: "refused", targetPath: file, dryRun };
  }
  if (existing === rendered) {
    print(`unchanged: ${file} already up to date (port ${port})`);
    return { outcome: "unchanged", targetPath: file, dryRun };
  }
  if (!dryRun) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, rendered, "utf8");
  }
  const outcome: InstallOutcome = existing === undefined ? "installed" : "updated";
  print(`${tag}${outcome === "installed" ? "write" : "update"} ${file} (port ${port})`);
  return { outcome, targetPath: file, dryRun };
}

export function uninstallHooks(opts: InstallOptions = {}): InstallResult {
  const print = opts.print ?? (() => {});
  const dryRun = opts.dryRun === true;
  const { file } = targetFor(opts.home ?? homedir());
  const tag = dryRun ? "[dry-run] would " : "";

  const existing = readIfExists(file);
  if (existing === undefined) {
    print(`not installed: ${file} does not exist`);
    return { outcome: "not-installed", targetPath: file, dryRun };
  }
  if (!isOwnedHookFile(existing)) {
    print(`refused: ${file} has hooks not named ${HOOK_NAME_PREFIX}*; left untouched`);
    return { outcome: "refused", targetPath: file, dryRun };
  }
  if (!dryRun) rmSync(file);
  print(`${tag}remove ${file}`);
  return { outcome: "removed", targetPath: file, dryRun };
}

export function main(argv: string[] = process.argv.slice(2)): number {
  const known = new Set(["--dry-run", "--uninstall"]);
  const unknown = argv.filter((a) => !known.has(a));
  if (unknown.length > 0) {
    process.stderr.write(`unknown argument: ${unknown.join(" ")}\nusage: install-hooks [--dry-run] [--uninstall]\n`);
    return 2;
  }
  const opts: InstallOptions = {
    dryRun: argv.includes("--dry-run"),
    print: (line) => process.stdout.write(`${line}\n`),
  };
  const result = argv.includes("--uninstall") ? uninstallHooks(opts) : installHooks(opts);
  return result.outcome === "refused" ? 1 : 0;
}
