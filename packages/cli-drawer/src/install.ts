import { homedir } from "node:os";
import type { CliDrawerDeps, CliDrawerHandle, CliWatchPorts } from "./index";
import { createCliDrawer } from "./drawer/cli-drawer";
import { createCardPressFlow } from "./drawer/card-press";
import { createCardRenderer } from "./drawer/card-renderer";
import { type CliLog, createCliLog } from "./drawer/logging";
import { createNewSessionFlow } from "./drawer/new-session";
import { createSlotView } from "./drawer/slot-view";
import { type CliWatcher, createCliWatcher } from "./drawer/watcher";
import { createLeaseReader } from "./io/lease-reader";
import { createLogTracker } from "./io/log-tracker";
import { createProcessResolver } from "./io/process-resolver";
import { createSessionJsonReader } from "./io/session-json";
import { createSessionLocator } from "./io/session-locator";

/** Build the `CliWatcher` over the watch ports. */
export function createWatcherFromPorts(
  watch: CliWatchPorts,
  deps: Pick<CliDrawerDeps, "timer" | "now">,
  home: string,
  log: CliLog,
): CliWatcher {
  const { fs } = watch;
  return createCliWatcher({
    timer: deps.timer,
    now: deps.now,
    leases: createLeaseReader({ fs, home, log, ...(watch.isAlive === undefined ? {} : { isAlive: watch.isAlive }) }),
    locator: createSessionLocator({ fs, home }),
    sessionJson: createSessionJsonReader({ fs, log }),
    processes: createProcessResolver({ now: deps.now, exec: watch.exec, log }),
    logs: createLogTracker({ fs: watch.logFs, log }),
    fs,
    ...(watch.listTabs === undefined ? {} : { listTabs: watch.listTabs }),
    log,
  });
}

/**
 * Contribute the Kiro_CLI_Drawer synchronously (R1.1), before the plugin
 * creates the DeckStore. The returned handle starts and stops the
 * `CliWatcher`. Without `ports.watch` (asset build, check-layout, tests)
 * there is no watcher and both do nothing.
 */
export function installCliDrawer(deps: CliDrawerDeps): CliDrawerHandle {
  const ports = deps.ports;
  const log = createCliLog(deps.logger);
  const home = deps.home ?? homedir();
  const newSession =
    ports === undefined
      ? undefined
      : createNewSessionFlow({
          folder: ports.folder,
          terminal: ports.terminal,
          settings: ports.settings,
          resolveTool: deps.resolveTool,
          notify: deps.notify,
          log,
          home,
          ...(ports.isDirectory === undefined ? {} : { isDirectory: ports.isDirectory }),
        });
  const watcher = ports?.watch === undefined ? undefined : createWatcherFromPorts(ports.watch, deps, home, log);
  const frameUri = deps.frameUri ?? (() => undefined);
  const slots = watcher === undefined ? undefined : createSlotView({ watcher, renderer: createCardRenderer({ frameUri }) });
  const cardPress =
    ports === undefined || watcher === undefined
      ? undefined
      : createCardPressFlow({ snapshot: () => watcher.snapshot(), terminal: ports.terminal, notify: deps.notify, log });
  deps.registry.contributeDrawer(
    createCliDrawer({
      ...(newSession === undefined ? {} : { newSession }),
      ...(watcher === undefined ? {} : { onDrawerOpen: (open: boolean) => watcher.setDrawerOpen(open) }),
      ...(slots === undefined ? {} : { slots }),
      ...(cardPress === undefined ? {} : { cardPress }),
    }),
  );
  return {
    start(): void {
      watcher?.start();
    },
    stop(): void {
      watcher?.stop();
    },
    ...(watcher === undefined ? {} : { watcher }),
  };
}
