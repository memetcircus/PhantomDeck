/**
 * Kiro CLI drawer wiring (phantomdeck-cli R1.1, R1.3, X9).
 * The plugin and the asset scripts build the drawer layout the same way:
 * a `DrawerRegistry` over the core `LAYOUT`, `installCliDrawer`, then `freeze()`.
 * The contribution must happen before the `DeckStore` exists, so the frozen
 * layout the store routes on and the Renderer draws already holds the drawer.
 */
import { ACTION_IDS, ContributionHost, DrawerRegistry, LAYOUT, createSilentLogger } from "@phantomdeck/core";
import type { ContributionHostStore, DrawerId, Layout, Logger, SubPageId } from "@phantomdeck/core";
import {
  CLI_DRAWER,
  createCliLog,
  createExec,
  createListTabs,
  createFolderPort,
  createKeystrokePort,
  createNodeCliFs,
  createSettingsStore,
  createTerminalPort,
  installCliDrawer,
  processIsAlive,
} from "@phantomdeck/cli-drawer";
import type { CliDrawerDeps, CliDrawerHandle, CliDrawerPorts } from "@phantomdeck/cli-drawer";
import { CREW_DRAWER, installCrewDrawer } from "./crew-wiring";

/** A fresh registry over the shipped layout. `iconsDir` holds the `<art>.png` files the validation checks. */
export function createPluginDrawers(iconsDir: string): DrawerRegistry {
  return new DrawerRegistry(LAYOUT, { iconsDir, flowIds: ACTION_IDS });
}

/**
 * A `ContributionHostStore` that forwards to a store created later. The host
 * exists before the store (the contribution needs it), but presses only reach
 * it once the store routes them.
 */
export function lateStore(get: () => ContributionHostStore | undefined): ContributionHostStore {
  const store = (): ContributionHostStore => {
    const s = get();
    if (s === undefined) throw new Error("DeckStore is not created yet");
    return s;
  };
  return {
    getSnapshot: () => store().getSnapshot(),
    closeDrawer: (drawer: DrawerId) => store().closeDrawer(drawer),
    openSub: (drawer: DrawerId, sub: SubPageId) => store().openSub?.(drawer, sub),
    closeSub: (drawer: DrawerId) => store().closeSub?.(drawer),
    setAlert: (drawer: DrawerId, on: boolean) => store().setAlert?.(drawer, on),
  };
}

const NOOP_HANDLE: CliDrawerHandle = { start: () => {}, stop: () => {} };

/**
 * Contribute the Kiro_CLI_Drawer. A refused contribution is logged and leaves
 * the core stub drawer in place, so a broken asset build cannot stop the plugin.
 */
export function installPluginCliDrawer(deps: CliDrawerDeps): CliDrawerHandle {
  try {
    return installCliDrawer(deps);
  } catch (err) {
    deps.logger.error("Kiro CLI drawer was not installed; the stub drawer stays");
    deps.logger.debug("Kiro CLI drawer install failure detail", err);
    return NOOP_HANDLE;
  }
}

/**
 * The real macOS ports of the CLI drawer: one `exec` wrapper (argv arrays, no
 * shell), the terminal, keystroke and folder ports over it, the `cli.json` store, and
 * the read-only watch ports (file system with ranged `messages.jsonl` reads,
 * pid liveness, `ps` through `exec`).
 */
export function createCliPorts(logger: Logger): CliDrawerPorts {
  const exec = createExec();
  const terminal = createTerminalPort({ exec });
  const fs = createNodeCliFs();
  return {
    terminal,
    folder: createFolderPort({ exec }),
    keystroke: createKeystrokePort({ exec }),
    settings: createSettingsStore({ log: createCliLog(logger) }),
    watch: { fs, logFs: fs, isAlive: processIsAlive, exec, listTabs: createListTabs(terminal) },
  };
}

/** Ports that do nothing. Used where only the layout is needed (asset build, check-layout). */
function inertDeps(registry: DrawerRegistry, logger: Logger): CliDrawerDeps {
  const store: ContributionHostStore = { getSnapshot: () => ({ epoch: 0 }), closeDrawer: () => {} };
  return {
    registry,
    host: new ContributionHost({ registry, store, logger }),
    notify: async () => {},
    resolveTool: (name) => ({ status: "missing", name }),
    logger,
    timer: {
      setTimeout: () => undefined,
      clearTimeout: () => {},
      setInterval: () => undefined,
      clearInterval: () => {},
    },
    now: () => 0,
  };
}

/** What `pluginLayout` returns: the frozen layout and the drawers that were contributed. */
export interface PluginLayout {
  readonly layout: Layout;
  readonly contributedDrawers: readonly DrawerId[];
}

/**
 * The frozen layout the plugin runs with, built with inert ports. Throws when
 * the contribution is refused, so the build fails instead of shipping the stub.
 */
export function pluginLayout(iconsDir: string): PluginLayout {
  const registry = createPluginDrawers(iconsDir);
  const inert = inertDeps(registry, createSilentLogger());
  installCliDrawer(inert);
  // No exec port: the Crew_Drawer is Offline and makes no Gateway call.
  installCrewDrawer({ registry, host: inert.host, logger: inert.logger, timer: inert.timer, now: inert.now, resolveTool: inert.resolveTool });
  return { layout: registry.freeze(), contributedDrawers: [CLI_DRAWER, CREW_DRAWER] };
}
