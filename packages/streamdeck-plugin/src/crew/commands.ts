/**
 * `kirocrew open <slot_key>` (crew-sessions-drawer Requirement 3.4, design "CrewCommands").
 *
 * Runs through the cli-drawer `ExecPort` (absolute path, argv array, no
 * shell). Output is not read beyond success: stdout and stderr never reach a
 * log. A key that fails the slot key rule never reaches exec.
 */
import type { Logger } from "@phantomdeck/core";
import type { ExecPort } from "@phantomdeck/cli-drawer";
import { isSlotKey } from "./model";

export const OPEN_TIMEOUT_MS = 10_000;
export const OPEN_MAX_BUFFER = 64 * 1024;

export interface CrewCommands {
  open(slotKey: string): Promise<boolean>;
}

export interface CrewCommandsDeps {
  /** Absolute path of `kirocrew`; undefined when it was not found. */
  readonly kirocrewPath: string | undefined;
  readonly exec: ExecPort;
  readonly logger: Logger;
}

export function createCrewCommands(deps: CrewCommandsDeps): CrewCommands {
  return {
    async open(slotKey) {
      if (deps.kirocrewPath === undefined || !isSlotKey(slotKey)) {
        deps.logger.info("crew open refused");
        return false;
      }
      try {
        await deps.exec(deps.kirocrewPath, ["open", slotKey], { timeoutMs: OPEN_TIMEOUT_MS, maxBuffer: OPEN_MAX_BUFFER });
        deps.logger.debug("crew open", { slotKey });
        return true;
      } catch {
        deps.logger.info("crew open failed");
        return false;
      }
    },
  };
}
