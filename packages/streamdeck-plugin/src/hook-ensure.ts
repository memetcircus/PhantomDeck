/**
 * Installs or updates the global Kiro hook file when the plugin starts
 * (owner decision 2026-11-21). Touches only `<home>/.kiro/hooks/phantomdeck-hooks.json`,
 * never overwrites a file PhantomDeck does not own and never throws.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { HOOK_FILE_NAME, isOwnedHookFile, renderTemplate } from "./hook-template";

export type EnsureOutcome = "installed" | "updated" | "unchanged" | "foreign-file-kept" | "failed";

export interface EnsureOptions {
  home: string;
  port: number;
  templatePath: string;
  logger: { info(msg: string): void; warn(msg: string): void };
}

/** The template copied into the plugin folder by the build. */
export function shippedTemplatePath(pluginDir: string): string {
  return path.join(pluginDir, "hooks", HOOK_FILE_NAME);
}

export function ensureHooksOnStart(opts: EnsureOptions): EnsureOutcome {
  const { logger } = opts;
  try {
    const rendered = renderTemplate(readFileSync(opts.templatePath, "utf8"), opts.port);
    const dir = path.join(opts.home, ".kiro", "hooks");
    const file = path.join(dir, HOOK_FILE_NAME);
    let existing: string | undefined;
    try {
      existing = readFileSync(file, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    if (existing !== undefined && !isOwnedHookFile(existing)) {
      logger.warn("Kiro hook file kept: a phantomdeck-hooks.json that PhantomDeck does not own already exists");
      return "foreign-file-kept";
    }
    if (existing === rendered) {
      logger.info("Kiro hook file unchanged");
      return "unchanged";
    }
    mkdirSync(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, rendered, { encoding: "utf8", mode: 0o644 });
      renameSync(tmp, file);
    } catch (err) {
      rmSync(tmp, { force: true });
      throw err;
    }
    const outcome = existing === undefined ? "installed" : "updated";
    logger.info(`Kiro hook file ${outcome}`);
    return outcome;
  } catch {
    logger.warn("Could not install the Kiro hook file");
    return "failed";
  }
}
