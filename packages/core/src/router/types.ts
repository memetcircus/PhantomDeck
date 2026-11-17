import type { ActionId, DrawerId, Pos } from "../layout/types";

export type Mode = "idle" | "working";

/** Id of a drawer sub-page, matching `^[a-z][a-z0-9-]{0,31}$` (phantomdeck-cli X6). */
export type SubPageId = string;

/**
 * The whole screen state. The parent of an open drawer is implicit (home when
 * idle, the working screen when working), so depth is at most one (R5.2).
 * Inside a contributed drawer a sub-page adds a second level (phantomdeck-cli X6).
 */
export interface RouterState {
  mode: Mode;
  /** null = home (idle) or the working screen (working). */
  drawer: DrawerId | null;
  /**
   * Open sub-page of `drawer` (X6). Set only while `drawer` is set. The router
   * omits the field when no sub-page is open; null and absent both mean none.
   */
  sub?: SubPageId | null;
  /**
   * Drawers asking for their home opener on the working screen (X5), sorted and
   * unique. The router omits the field while no drawer alerts; absent and empty both mean none.
   */
  alerts?: readonly DrawerId[];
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
  | { type: "CLOSE_DRAWER"; drawer: DrawerId }
  /** A contributed key handler opened a sub-page of its drawer (X6). */
  | { type: "SUB_OPEN"; drawer: DrawerId; sub: SubPageId }
  /** A contributed key handler closed the sub-page of its drawer (X6). */
  | { type: "SUB_CLOSE"; drawer: DrawerId }
  /** A contribution starts or ends a working-screen alert for its drawer (X5). */
  | { type: "ALERT"; drawer: DrawerId; on: boolean };
export type Effect =
  | { type: "RUN"; action: ActionId }
  /** Press on an available `custom` key of a contributed drawer. */
  | { type: "KEY"; drawer: DrawerId; sub: SubPageId | null; keyId: string }
  | null;

export const INITIAL_ROUTER_STATE: RouterState = { mode: "idle", drawer: null };
