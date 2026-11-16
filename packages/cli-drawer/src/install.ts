import { homedir } from "node:os";
import type { CliDrawerDeps, CliDrawerHandle } from "./index";
import { createCliDrawer } from "./drawer/cli-drawer";
import { createCliLog } from "./drawer/logging";
import { createNewSessionFlow } from "./drawer/new-session";

/**
 * Contribute the Kiro_CLI_Drawer synchronously (R1.1), before the plugin
 * creates the DeckStore. The returned handle starts and stops the watcher;
 * until task 2.14 both do nothing.
 */
export function installCliDrawer(deps: CliDrawerDeps): CliDrawerHandle {
  const ports = deps.ports;
  const newSession =
    ports === undefined
      ? undefined
      : createNewSessionFlow({
          folder: ports.folder,
          terminal: ports.terminal,
          settings: ports.settings,
          resolveTool: deps.resolveTool,
          notify: deps.notify,
          log: createCliLog(deps.logger),
          home: deps.home ?? homedir(),
          ...(ports.isDirectory === undefined ? {} : { isDirectory: ports.isDirectory }),
        });
  deps.registry.contributeDrawer(createCliDrawer(newSession === undefined ? {} : { newSession }));
  return {
    start(): void {},
    stop(): void {},
  };
}
