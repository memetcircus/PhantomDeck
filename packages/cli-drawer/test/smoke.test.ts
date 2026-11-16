import { describe, expect, it, vi } from "vitest";
import { ContributionHost, DrawerRegistry, LAYOUT, createSilentLogger } from "@phantomdeck/core";
import { installCliDrawer, type CliDrawerDeps } from "../src/index";

function deps(): CliDrawerDeps {
  const registry = new DrawerRegistry(LAYOUT, { iconsDir: "/nonexistent", flowIds: [] });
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

describe("installCliDrawer (stub)", () => {
  it("returns a handle whose start and stop do nothing", () => {
    const d = deps();
    const handle = installCliDrawer(d);
    expect(() => handle.start()).not.toThrow();
    expect(() => handle.stop()).not.toThrow();
    expect(d.registry.contribution("kiro-cli")).toBeUndefined();
    expect(d.notify).not.toHaveBeenCalled();
    expect(d.timer.setInterval).not.toHaveBeenCalled();
    expect(d.timer.setTimeout).not.toHaveBeenCalled();
  });
});
