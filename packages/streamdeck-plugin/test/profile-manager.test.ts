import { describe, expect, it } from "vitest";
import { ProfileManager } from "../src/profile-manager";
import type { ProfileDevice } from "../src/profile-manager";
import type { Logger } from "@phantomdeck/core";

function setup(devices: ProfileDevice[], failIds: string[] = []) {
  const switched: string[] = [];
  const warnings: string[] = [];
  const logger: Logger = {
    debug: () => {},
    info: () => {},
    error: () => {},
    warn: (m) => void warnings.push(m),
  };
  const manager = new ProfileManager({
    getDevices: () => devices,
    switchToProfile: async (id, profile) => {
      if (failIds.includes(id)) throw new Error("rejected");
      switched.push(`${id}:${profile}`);
    },
    logger,
  });
  return { manager, switched, warnings };
}

describe("ProfileManager", () => {
  /** **Validates: Requirements 28.2** */
  it("switches each connected classic device and skips others", async () => {
    const { manager, switched } = setup([
      { id: "a", type: 0, isConnected: true },
      { id: "b", type: 2, isConnected: true },
      { id: "c", type: 0, isConnected: false },
      { id: "d", type: 0, isConnected: true },
    ]);
    await manager.onApplicationLaunch();
    expect(switched).toEqual(["a:PhantomDeck", "d:PhantomDeck"]);
  });

  /** **Validates: Requirements 28.3** */
  it("logs a warning for a rejected switch, does not throw and continues", async () => {
    const { manager, switched, warnings } = setup(
      [
        { id: "a", type: 0, isConnected: true },
        { id: "d", type: 0, isConnected: true },
      ],
      ["a"],
    );
    await expect(manager.onApplicationLaunch()).resolves.toBeUndefined();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("a");
    expect(switched).toEqual(["d:PhantomDeck"]);
  });
});
