import { SESSIONS_SHORTCUTS, SESSIONS_SHORTCUT_IDS } from "../../src/catalogue/shortcuts";
import type { SessionsActionId, ShortcutDef } from "../../src/catalogue/shortcuts";
import { LAYOUT, sessionsKey } from "../../src/layout/deck-layout";
import type { Layout } from "../../src/layout/types";

/**
 * Every Sessions shortcut is verified since task 26.6, so the shipped layout has
 * no inert Sessions key left. Tests of the inert path (R25.4) use this override:
 * the shipped catalogue with `verified: false` on the given entries.
 */
export function unverifiedCatalogue(
  ids: readonly SessionsActionId[] = SESSIONS_SHORTCUT_IDS,
): Readonly<Record<SessionsActionId, ShortcutDef>> {
  const out = { ...SESSIONS_SHORTCUTS };
  for (const id of ids) out[id] = { ...SESSIONS_SHORTCUTS[id], verified: false };
  return out;
}

const isSessionsId = (id: string): id is SessionsActionId =>
  (SESSIONS_SHORTCUT_IDS as readonly string[]).includes(id);

/** The shipped layout with the Sessions drawer built from `unverifiedCatalogue(ids)`. */
export function unverifiedSessionsLayout(ids: readonly SessionsActionId[] = SESSIONS_SHORTCUT_IDS): Layout {
  const catalogue = unverifiedCatalogue(ids);
  return {
    ...LAYOUT,
    drawers: {
      ...LAYOUT.drawers,
      sessions: LAYOUT.drawers.sessions.map((k) =>
        isSessionsId(k.id) ? sessionsKey(k.id, k.art === undefined ? {} : { art: k.art }, catalogue) : k,
      ),
    },
  };
}
