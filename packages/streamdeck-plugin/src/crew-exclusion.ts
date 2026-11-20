/**
 * Kiro Crew sessions never drive the IDE working screen, the ghost mood or Stats (owner decision 2026-11-20).
 * Core stays free of Crew terms and takes this rule as an injected predicate.
 *
 * Marker (read-only check of ~/.kiro/sessions on 2026-11-20, 49 Crew sessions matched, no IDE or sub-agent session):
 * `session.json` has `agentMode` starting with `kirocrew` (`kirocrew`, `kirocrew-lite`, the mate conductor), or
 * `_meta.kiro.customAgents` lists such an agent (three sessions in the Crew workspace have `agentMode` `vibe`).
 * IDE chats, spec sessions and IDE sub-agents (`wf-coder`, `wf-planner`, `semantic_reviewer`) match neither.
 * The hook payload has no agent field, so the hook path looks the session up by id. No user path is used.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const PREFIX = "kirocrew";
const MAX_SESSION_JSON_BYTES = 256 * 1024;

/** True when a parsed `session.json` belongs to a Kiro Crew session. */
export function isCrewSession(json: unknown): boolean {
  if (json === null || typeof json !== "object" || Array.isArray(json)) return false;
  const rec = json as { agentMode?: unknown; _meta?: { kiro?: { customAgents?: unknown } } | null };
  if (typeof rec.agentMode === "string" && rec.agentMode.startsWith(PREFIX)) return true;
  const agents = rec._meta?.kiro?.customAgents;
  return Array.isArray(agents) && agents.some((a) => typeof (a as { id?: unknown } | null)?.id === "string" && (a as { id: string }).id.startsWith(PREFIX));
}

/**
 * Looks a session up by hook `session_id` under the sessions root (`<root>/<workspace>/sess_*`).
 * A missing or unreadable `session.json` means "not excluded".
 */
export function createCrewSessionLookup(root: string): (sessionId: string) => Promise<boolean> {
  return async (sessionId) => {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(sessionId)) return false;
    const names = sessionId.startsWith("sess_") ? [sessionId] : [sessionId, `sess_${sessionId}`];
    try {
      for (const ws of readdirSync(root)) {
        if (ws.startsWith(".")) continue;
        for (const name of names) {
          const path = join(root, ws, name, "session.json");
          const st = statSync(path, { throwIfNoEntry: false });
          if (!st || !st.isFile() || st.size > MAX_SESSION_JSON_BYTES) continue;
          return isCrewSession(JSON.parse(readFileSync(path, "utf8")));
        }
      }
    } catch {
      // Unreadable tree or bad JSON: not excluded.
    }
    return false;
  };
}
