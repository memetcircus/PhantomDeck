/**
 * Pressing the dimmed (offline) Crew key launches the Kiro Crew app.
 *
 * `/usr/bin/open -b com.amazon.kiro.crew` through the ExecPort (argv array, no shell).
 * At most one launch per `CREW_LAUNCH_COOLDOWN_MS`; presses inside it do nothing.
 * After a launch the poller retries its status check faster for a short window, so
 * the key returns to normal quickly. An online press is left to open the drawer.
 */
import type { Logger } from "@phantomdeck/core";
import type { ExecPort } from "@phantomdeck/cli-drawer";
import type { CrewPoller } from "./poller";
export const OPEN_BIN = "/usr/bin/open";
export const CREW_BUNDLE_ID = "com.amazon.kiro.crew";
export const CREW_OPEN_ARGS: readonly string[] = ["-b", CREW_BUNDLE_ID];
export const CREW_LAUNCH_COOLDOWN_MS = 5000;
const LAUNCH_TIMEOUT_MS = 10_000;
const LAUNCH_MAX_BUFFER = 16 * 1024;
export interface CrewLauncherDeps {
  readonly poller: Pick<CrewPoller, "snapshot" | "boost">;
  readonly exec: ExecPort;
  readonly now: () => number;
  readonly logger: Logger;
}
/** The `onOpenerPress` of the Crew contribution. */
export function createCrewLauncher(deps: CrewLauncherDeps): () => "handled" | "default" {
  let lastAt: number | undefined;
  return () => {
    if (deps.poller.snapshot().online) return "default";
    const now = deps.now();
    if (lastAt !== undefined && now - lastAt < CREW_LAUNCH_COOLDOWN_MS) return "handled";
    lastAt = now;
    deps.poller.boost();
    deps
      .exec(OPEN_BIN, CREW_OPEN_ARGS, { timeoutMs: LAUNCH_TIMEOUT_MS, maxBuffer: LAUNCH_MAX_BUFFER })
      .then(() => deps.logger.info("crew app launch requested"))
      .catch(() => deps.logger.info("crew app launch failed"));
    return "handled";
  };
}
