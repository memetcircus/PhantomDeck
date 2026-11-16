import type { DrawerContribution, DrawerNav, FlowResult } from "@phantomdeck/core";
import { CLI_DRAWER, CLI_DRAWER_PAGE, CLI_KEY, SLOT_KEY_IDS } from "./layout";
import type { CardPressFlow } from "./card-press";
import type { NewSessionFlow } from "./new-session";
import { EMPTY_SLOT_IMAGE, type SlotView } from "./slot-view";
const IGNORED: FlowResult = { feedback: "ignored" };
const slotIds = new Set(SLOT_KEY_IDS);
export interface CliDrawerHandlers {
  /** New Session flow (task 1.27). Without it the key is ignored. */
  newSession?: NewSessionFlow;
  /** Drawer visibility for the watcher (R26.1, R26.2): true on show, false on hide. */
  onDrawerOpen?: (open: boolean) => void;
  /** Session cards on the slots (task 2.20). Without it every slot is an empty tile. */
  slots?: SlotView;
  /** Live card press (task 2.22). Without it every slot press is ignored. */
  cardPress?: CardPressFlow;
}
/**
 * The Kiro_CLI_Drawer contribution. New Session runs its flow and keeps the
 * drawer open; Voice, Model, Compact and Tangent get their handlers in their
 * own steps. The Session_Slots show the watcher's cards; a live card press
 * focuses its terminal tab and keeps the drawer open (task 2.22).
 */
export function createCliDrawer(handlers: CliDrawerHandlers = {}): DrawerContribution {
  const { slots } = handlers;
  return {
    drawer: CLI_DRAWER,
    page: CLI_DRAWER_PAGE,
    onPress(keyId: string, nav: DrawerNav): Promise<FlowResult> | FlowResult {
      if (keyId === CLI_KEY.newSession && handlers.newSession !== undefined) return handlers.newSession.press();
      if (slotIds.has(keyId) && handlers.cardPress !== undefined) return handlers.cardPress.press(keyId, nav);
      return IGNORED;
    },
    imageFor(keyId: string): string | undefined {
      // Slots draw their card or the empty tile; every other key falls through to its art or placeholder.
      if (!slotIds.has(keyId)) return undefined;
      return slots === undefined ? EMPTY_SLOT_IMAGE : slots.imageFor(keyId);
    },
    onShow(_view, surface): void {
      slots?.show(surface);
      handlers.onDrawerOpen?.(true);
    },
    onHide(): void {
      slots?.hide();
      handlers.onDrawerOpen?.(false);
    },
  };
}
