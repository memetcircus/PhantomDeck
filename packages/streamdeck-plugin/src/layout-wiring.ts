/**
 * Layout wiring (phantomdeck-cli X9, R1.1).
 * Every layout consumer in the plugin reads the frozen registry layout, the same
 * object the store routes on, so a contributed drawer page is drawn as well as
 * routed. Without a contribution the frozen layout equals the shipped `LAYOUT`.
 */
import { Renderer } from "@phantomdeck/core";
import type { DrawerRegistry, RendererOptions } from "@phantomdeck/core";

/**
 * Builds the Renderer from `drawers.freeze()`. Call it after every contribution.
 * Contributed `custom` keys are drawn through the registry's contributions (X2, X7).
 */
export function createLayoutRenderer(
  drawers: DrawerRegistry,
  options: Omit<RendererOptions, "layout" | "contribution">,
): Renderer {
  return new Renderer({ ...options, layout: drawers.freeze(), contribution: (id) => drawers.contribution(id) });
}
