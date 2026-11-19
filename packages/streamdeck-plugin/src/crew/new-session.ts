/**
 * The Crew New Session key (port of Grid's `LiveCrewSource.CreateSession` and
 * `GridGatewayClient.CreateSlot`).
 *
 * 1. Reuse an empty slot of a fresh slot list (see `findEmptySession`).
 * 2. Otherwise create one: `POST /api/chat/slots` with `{"name":"phantomdeck-<yyMMdd-HHmmss>"}`
 *    and nothing else; the key is the response `key`, else the name.
 * 3. Validate the key with the slot key rule, then `kirocrew open <key>`.
 *
 * Online only. A second press within `NEW_SESSION_DEBOUNCE_MS` is ignored. The deck sends
 * no message, prompt, approval or steer. Logged events are fixed texts (no ticket, cookie,
 * body or title).
 */
import type { FlowResult, Logger } from "@phantomdeck/core";
import type { CrewCommands } from "./commands";
import type { GatewayClient } from "./gateway-client";
import { findEmptySession, isSlotKey, newSessionName } from "./model";
import type { CrewPoller } from "./poller";
export const NEW_SESSION_DEBOUNCE_MS = 3000;
export interface NewSessionDeps {
  readonly poller: Pick<CrewPoller, "snapshot">;
  readonly client: Pick<GatewayClient, "slots" | "createSlot">;
  readonly commands: CrewCommands;
  readonly now: () => number;
  readonly logger: Logger;
}
const IGNORED: FlowResult = { feedback: "ignored" };
const OK: FlowResult = { feedback: "ok" };
const ALERT: FlowResult = { feedback: "alert" };
export function createNewSessionFlow(deps: NewSessionDeps): { run(): Promise<FlowResult> } {
  let lastAt: number | undefined;
  return {
    async run() {
      if (!deps.poller.snapshot().online) return IGNORED;
      const now = deps.now();
      if (lastAt !== undefined && now - lastAt < NEW_SESSION_DEBOUNCE_MS) return IGNORED;
      lastAt = now;
      const list = await deps.client.slots();
      if (!list.ok) {
        deps.logger.info(`crew new session failed (list ${list.reason})`);
        return ALERT;
      }
      let key = findEmptySession(list.value);
      if (key === undefined) {
        const name = newSessionName(now);
        const created = await deps.client.createSlot(name);
        if (!created.ok) {
          deps.logger.info(`crew new session failed (create ${created.reason})`);
          return ALERT;
        }
        key = created.value ?? name;
      }
      if (!isSlotKey(key)) {
        deps.logger.info("crew new session refused (invalid key)");
        return ALERT;
      }
      if (!(await deps.commands.open(key))) return ALERT;
      deps.logger.info("crew new session opened");
      return OK;
    },
  };
}
