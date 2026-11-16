import type { CliDrawerDeps, CliDrawerHandle } from "./index";
import { createCliDrawer } from "./drawer/cli-drawer";

/**
 * Contribute the Kiro_CLI_Drawer synchronously (R1.1), before the plugin
 * creates the DeckStore. The returned handle starts and stops the watcher;
 * until task 2.14 both do nothing.
 */
export function installCliDrawer(deps: CliDrawerDeps): CliDrawerHandle {
  deps.registry.contributeDrawer(createCliDrawer());
  return {
    start(): void {},
    stop(): void {},
  };
}
