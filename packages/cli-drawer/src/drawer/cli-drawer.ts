import { tileSvg, type DrawerContribution, type FlowResult } from "@phantomdeck/core";
import { CLI_DRAWER, CLI_DRAWER_PAGE, CLI_KEY, SLOT_KEY_IDS } from "./layout";
import type { NewSessionFlow } from "./new-session";

const IGNORED: FlowResult = { feedback: "ignored" };

const svgUri = (svg: string): string => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

/** Plain dark tile of an unused Session_Slot (R8.3). Built once. */
const EMPTY_TILE = svgUri(tileSvg("empty", ""));

const slotIds = new Set(SLOT_KEY_IDS);

export interface CliDrawerHandlers {
  /** New Session flow (task 1.27). Without it the key is ignored. */
  newSession?: NewSessionFlow;
  /** Drawer visibility for the watcher (R26.1, R26.2): true on show, false on hide. */
  onDrawerOpen?: (open: boolean) => void;
}

/**
 * The Kiro_CLI_Drawer contribution. New Session runs its flow and keeps the
 * drawer open; Voice, Model, Compact and Tangent get their handlers in their
 * own steps. Every Session_Slot is an empty tile until the watcher fills it
 * (step 2).
 */
export function createCliDrawer(handlers: CliDrawerHandlers = {}): DrawerContribution {
  return {
    drawer: CLI_DRAWER,
    page: CLI_DRAWER_PAGE,
    onPress(keyId: string): Promise<FlowResult> | FlowResult {
      if (keyId === CLI_KEY.newSession && handlers.newSession !== undefined) return handlers.newSession.press();
      return IGNORED;
    },
    imageFor(keyId: string): string | undefined {
      // Slots draw the empty tile; every other key falls through to its art or placeholder.
      return slotIds.has(keyId) ? EMPTY_TILE : undefined;
    },
    onShow(): void {
      handlers.onDrawerOpen?.(true);
    },
    onHide(): void {
      handlers.onDrawerOpen?.(false);
    },
  };
}
