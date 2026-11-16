import type { ContributionHost, DrawerRegistry, Logger, PollTimer } from "@phantomdeck/core";

/**
 * Result of a named tool lookup. Structural copy of the plugin resolver's
 * `ToolResolution`, because this package imports only `@phantomdeck/core`.
 */
export type CliToolResolution =
  | { readonly status: "found"; readonly path: string; readonly source: "process-path" | "extra-dir" | "homebrew-default" }
  | { readonly status: "missing"; readonly name: string }
  | { readonly status: "invalid"; readonly name: string };

/** The plugin's `resolveTool(name, { extraDirs })`. */
export type CliResolveTool = (
  name: string,
  options?: { readonly extraDirs?: readonly string[] },
) => CliToolResolution;

/** What the plugin hands the CLI drawer at start-up (design: `installCliDrawer`). */
export interface CliDrawerDeps {
  registry: DrawerRegistry;
  host: ContributionHost;
  /** Core `AutomationPort.notify`. */
  notify: (title: string, message: string) => Promise<void>;
  resolveTool: CliResolveTool;
  logger: Logger;
  /** Core injected timer. */
  timer: PollTimer;
  now: () => number;
  /** Default: `os.homedir()`. */
  home?: string;
}

export interface CliDrawerHandle {
  start(): void;
  stop(): void;
}

export { installCliDrawer } from "./install";
export { CLI_DRAWER, CLI_DRAWER_PAGE, CLI_KEY, SESSION_SLOT_COUNT, SLOT_KEY_IDS, slotKeyId } from "./drawer/layout";
export { createCliDrawer } from "./drawer/cli-drawer";
