import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { vi } from "vitest";
import { ACTION_IDS, ContributionHost, DrawerRegistry, LAYOUT, createSilentLogger } from "@phantomdeck/core";
import type { CliDrawerDeps } from "../../src/index";

/** The repo's source icons, so art names validate as in the plugin. */
export const ICONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../assets/icons");

/** Plugin-like options for a fresh registry over the real core LAYOUT. */
export const REGISTRY_OPTIONS = { iconsDir: ICONS_DIR, flowIds: ACTION_IDS };

/** Fake `CliDrawerDeps` with a fresh registry, a silent logger and spy timers. */
export function cliDeps(): CliDrawerDeps {
  const registry = new DrawerRegistry(LAYOUT, REGISTRY_OPTIONS);
  const store = { getSnapshot: () => ({ epoch: 0 }), closeDrawer: vi.fn() };
  return {
    registry,
    host: new ContributionHost({ registry, store }),
    notify: vi.fn(async () => {}),
    resolveTool: (name) => ({ status: "missing", name }),
    logger: createSilentLogger(),
    timer: {
      setTimeout: vi.fn(),
      clearTimeout: vi.fn(),
      setInterval: vi.fn(),
      clearInterval: vi.fn(),
    },
    now: () => 0,
  };
}
