import type { AutomationPort } from "../automation/port";
import type { Logger } from "../logger";
import type { ActionFlow, FlowResult } from "./action-runner";
import { defaultOriginValidator, type OriginValidator } from "./origin-validator";
/** Fixed notification when no current Kiro workspace signal is available. */
export const NO_CURRENT_WORKSPACE_MESSAGE = "Open Repo needs a recent Kiro workspace signal";
/** Fixed notification for failed or unsafe origin lookup. */
export const NO_SAFE_ORIGIN_MESSAGE = "No safe origin remote found";
export interface RepositoryRootPort {
  currentRepositoryPath(): Promise<string | undefined>;
}
export interface OpenRepoFlowOptions {
  readonly roots: RepositoryRootPort;
  readonly automation: Pick<AutomationPort, "runProcess" | "notify">;
  readonly logger: Logger;
  readonly validator?: OriginValidator;
}
/**
 * Opens the current repository's validated HTTPS `origin` in the default browser.
 * Read-only. Never logs the repository path, remote or URL.
 */
export function createOpenRepoFlow(options: OpenRepoFlowOptions): ActionFlow {
  const { roots, automation, logger } = options;
  const validator = options.validator ?? defaultOriginValidator;
  const fail = async (message = NO_SAFE_ORIGIN_MESSAGE): Promise<FlowResult> => {
    await automation.notify("PhantomDeck", message);
    return { feedback: "alert" };
  };
  return {
    run: async (): Promise<FlowResult> => {
      let repositoryPath: string | undefined;
      try {
        repositoryPath = await roots.currentRepositoryPath();
      } catch {
        logger.warn("repository root lookup failed");
        return fail();
      }
      if (repositoryPath === undefined || repositoryPath === "") return fail(NO_CURRENT_WORKSPACE_MESSAGE);
      let rootLookup;
      try {
        rootLookup = await automation.runProcess("git", ["-C", repositoryPath, "rev-parse", "--show-toplevel"]);
      } catch {
        logger.warn("git repository lookup could not start");
        return fail();
      }
      if (rootLookup.exitCode !== 0) {
        logger.warn(`git exited with code ${rootLookup.exitCode}`);
        return fail();
      }
      const repositoryRoot = rootLookup.stdout.endsWith("\n")
        ? rootLookup.stdout.slice(0, -1).replace(/\r$/, "")
        : rootLookup.stdout;
      if (repositoryRoot === "" || !repositoryRoot.startsWith("/") || /[\u0000-\u001f\u007f-\u009f]/.test(repositoryRoot)) return fail();
      let lookup;
      try {
        lookup = await automation.runProcess("git", ["-C", repositoryRoot, "remote", "get-url", "origin"]);
      } catch {
        logger.warn("git remote lookup could not start");
        return fail();
      }
      if (lookup.exitCode !== 0) {
        logger.warn(`git exited with code ${lookup.exitCode}`);
        return fail();
      }
      const url = validator.validate(lookup.stdout);
      if (url === undefined) return fail();
      let opened;
      try {
        opened = await automation.runProcess("open", [url]);
      } catch {
        logger.warn("open command could not start");
        return fail();
      }
      if (opened.exitCode !== 0) {
        logger.warn(`open exited with code ${opened.exitCode}`);
        return fail();
      }
      return { feedback: "ok" };
    },
  };
}
