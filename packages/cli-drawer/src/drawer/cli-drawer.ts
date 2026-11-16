import { tileSvg, type DrawerContribution, type FlowResult } from "@phantomdeck/core";
import { CLI_DRAWER, CLI_DRAWER_PAGE, SLOT_KEY_IDS } from "./layout";

const IGNORED: FlowResult = { feedback: "ignored" };

const svgUri = (svg: string): string => `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

/** Plain dark tile of an unused Session_Slot (R8.3). Built once. */
const EMPTY_TILE = svgUri(tileSvg("empty", ""));

const slotIds = new Set(SLOT_KEY_IDS);

/**
 * The Kiro_CLI_Drawer contribution. In CLI step 1 no key does anything yet:
 * New Session gets its handler in task 1.27; Voice, Model, Compact and Tangent
 * in their own steps. Every Session_Slot is an empty tile until the watcher
 * fills it (step 2).
 */
export function createCliDrawer(): DrawerContribution {
  return {
    drawer: CLI_DRAWER,
    page: CLI_DRAWER_PAGE,
    onPress(): FlowResult {
      return IGNORED;
    },
    imageFor(keyId: string): string | undefined {
      // Slots draw the empty tile; every other key falls through to its art or placeholder.
      return slotIds.has(keyId) ? EMPTY_TILE : undefined;
    },
  };
}
