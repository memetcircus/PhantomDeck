/**
 * Model_Catalogue loader (R20.1, R20.4, R20.5, R27.2, R27.9; design "Model
 * drawer and catalogue").
 *
 * - Runs the resolved `kiro-cli` with exactly `chat --list-models -f json`,
 *   through the `ExecPort` (argv array, no shell, stdin closed), with `cwd`
 *   the home directory, an 8000 ms timeout and a 1 MiB output cap.
 * - A parsed catalogue is cached for 10 minutes. A failure (kiro-cli missing,
 *   non-zero exit, timeout, output cap, unparsable output) is not cached and
 *   shows one notification per failed run.
 * - Concurrent calls share the run in flight, so one Model_Drawer open starts
 *   at most one run.
 *
 * Logs name the failure kind only; stdout and stderr are never logged.
 */
import { join } from "node:path";
import type { CliResolveTool } from "../index";
import { type CatalogueItem, parseCatalogue } from "../model/catalogue";
import type { CliLog } from "../drawer/logging";
import { type CliNotify, notifyCli } from "../drawer/notifications";
import { ExecError, type ExecPort } from "./exec";

/** The exact arguments (R20.1). */
export const LIST_MODELS_ARGS: readonly string[] = Object.freeze(["chat", "--list-models", "-f", "json"]);
/** Timeout and output cap of the run (design constants). */
export const LIST_MODELS_TIMEOUT_MS = 8000;
export const LIST_MODELS_MAX_BUFFER = 1024 * 1024;
/** Cache lifetime of a loaded catalogue (design constants). */
export const CATALOGUE_TTL_MS = 10 * 60 * 1000;

export interface CatalogueLoaderDeps {
  exec: ExecPort;
  resolveTool: CliResolveTool;
  home: string;
  now: () => number;
  notify: CliNotify;
  log: CliLog;
}

export interface CatalogueLoader {
  /** The cached catalogue when younger than 10 minutes, else null. Starts nothing. */
  cached(): readonly CatalogueItem[] | null;
  /** The cached catalogue, or one run of `kiro-cli`; null after a failure (already notified). */
  load(): Promise<readonly CatalogueItem[] | null>;
}

export function createCatalogueLoader(deps: CatalogueLoaderDeps): CatalogueLoader {
  const { log } = deps;
  let cache: { readonly items: readonly CatalogueItem[]; readonly at: number } | null = null;
  let inflight: Promise<readonly CatalogueItem[] | null> | null = null;

  const fresh = (): readonly CatalogueItem[] | null => {
    if (cache === null) return null;
    const age = deps.now() - cache.at;
    return age >= 0 && age < CATALOGUE_TTL_MS ? cache.items : null;
  };

  async function run(): Promise<readonly CatalogueItem[] | null> {
    const tool = deps.resolveTool("kiro-cli", { extraDirs: [join(deps.home, ".local", "bin")] });
    if (tool.status !== "found") {
      log.warn("cli models: kiro-cli was not found");
      await notifyCli(deps.notify, { kind: "kiroCliMissing" });
      return null;
    }
    let stdout: string;
    try {
      ({ stdout } = await deps.exec(tool.path, LIST_MODELS_ARGS, {
        cwd: deps.home,
        timeoutMs: LIST_MODELS_TIMEOUT_MS,
        maxBuffer: LIST_MODELS_MAX_BUFFER,
      }));
    } catch (error) {
      log.warn(`cli models: list failed (${error instanceof ExecError ? error.kind : "error"})`);
      await notifyCli(deps.notify, { kind: "modelsFailed" });
      return null;
    }
    const items = parseCatalogue(stdout);
    if (items === null) {
      log.warn("cli models: list output did not parse");
      await notifyCli(deps.notify, { kind: "modelsFailed" });
      return null;
    }
    cache = { items: Object.freeze(items), at: deps.now() };
    log.info(`cli models: ${items.length} models loaded`);
    return cache.items;
  }

  return {
    cached: fresh,
    load() {
      const hit = fresh();
      if (hit !== null) return Promise.resolve(hit);
      if (inflight === null) {
        inflight = run()
          .catch(() => {
            log.warn("cli models: unexpected failure");
            return null;
          })
          .finally(() => {
            inflight = null;
          });
      }
      return inflight;
    },
  };
}
