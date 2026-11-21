import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SLOT_ACTION_UUID } from "../src/slot-action";

const pluginDir = join(dirname(fileURLToPath(import.meta.url)), "..", "com.phantomdeck.deck.sdPlugin");
const manifest = JSON.parse(readFileSync(join(pluginDir, "manifest.json"), "utf8"));

describe("manifest.json (R2.1, R2.5, R28.1)", () => {
  it("targets SDK 2, Node 24 and macOS 13 or newer, with no Windows entry", () => {
    expect(manifest.SDKVersion).toBe(2);
    expect(manifest.Nodejs.Version).toBe("24");
    expect(manifest.OS).toEqual([{ Platform: "mac", MinimumVersion: "13" }]);
    expect(manifest.ApplicationsToMonitor).toEqual({ mac: ["dev.kiro.desktop"] });
    expect(JSON.stringify(manifest).toLowerCase()).not.toContain("windows");
  });

  it("declares exactly one action, the slot, as a Keypad action", () => {
    expect(manifest.Actions).toHaveLength(1);
    expect(manifest.Actions[0].UUID).toBe(SLOT_ACTION_UUID);
    expect(manifest.Actions[0].Controllers).toEqual(["Keypad"]);
  });

  it("registers the PhantomDeck profile for the 15-key device", () => {
    expect(manifest.Profiles).toHaveLength(1);
    expect(manifest.Profiles[0]).toMatchObject({ Name: "PhantomDeck", DeviceType: 0 });
  });

  it("uses a plugin UUID that matches the plugin folder name", () => {
    expect(`${manifest.UUID}.sdPlugin`).toBe(pluginDir.split("/").pop());
  });

  it("points every icon at a tracked file and its @2x variant", () => {
    // Action list and category icons are white-stroke SVGs (Elgato guideline); the rest are PNG pairs.
    for (const svg of [manifest.CategoryIcon, manifest.Actions[0].Icon]) {
      expect(existsSync(join(pluginDir, `${svg}.svg`)), svg).toBe(true);
    }
    for (const base of [manifest.Icon, manifest.Actions[0].States[0].Image]) {
      expect(existsSync(join(pluginDir, `${base}.png`)), base).toBe(true);
      expect(existsSync(join(pluginDir, `${base}@2x.png`)), `${base}@2x`).toBe(true);
    }
  });
});
