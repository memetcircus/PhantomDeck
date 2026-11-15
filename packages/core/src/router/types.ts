import type { ActionId, DrawerId, Pos } from "../layout/types";

export type Mode = "idle" | "working";

/**
 * The whole screen state. The parent of an open drawer is implicit (home when
 * idle, the working screen when working), so depth is at most one (R5.2).
 */
export interface RouterState {
  mode: Mode;
  /** null = home (idle) or the working screen (working). */
  drawer: DrawerId | null;
}

export type RouterEvent =
  | { type: "PRESS"; pos: Pos }
  | { type: "WORK_START" }
  | { type: "WORK_END" }
  /** A key of the open drawer disappeared (R4.6). */
  | { type: "KEYS_LOST" }
  /** An auto-close condition fired for a drawer (R4.9). */
  | { type: "AUTO_CLOSE"; drawer: DrawerId }
  /** A contributed key handler closed its drawer (design X4, R31.4). */
  | { type: "CLOSE_DRAWER"; drawer: DrawerId };

/** Id of a drawer sub-page. Sub-pages do not exist yet, so `sub` is always null for now. */
export type SubPageId = string;
export type Effect =
  | { type: "RUN"; action: ActionId }
  /** Press on an available `custom` key of a contributed drawer. */
  | { type: "KEY"; drawer: DrawerId; sub: SubPageId | null; keyId: string }
  | null;

export const INITIAL_ROUTER_STATE: RouterState = { mode: "idle", drawer: null };
