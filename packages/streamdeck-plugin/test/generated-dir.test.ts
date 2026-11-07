import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildOutputDirs } from "../scripts/build-assets";
import { generatedKeysDir, generatedScenesDir, PLUGIN_FOLDER_NAME } from "../src/generated-dir";

const pkgDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const sdPlugin = join(pkgDir, PLUGIN_FOLDER_NAME);

describe("generated image path", () => {
  it("is the same for the build output and the plugin runtime", () => {
    // At runtime `pluginDir` is the parent of bin/plugin.js, which is the .sdPlugin folder.
    const build = buildOutputDirs();
    expect(build.keys).toBe(generatedKeysDir(sdPlugin));
    expect(build.scenes).toBe(generatedScenesDir(sdPlugin));
  });

  it("lies inside the folder the manifest and bin/plugin.js live in", () => {
    expect(PLUGIN_FOLDER_NAME).toBe(JSON.parse(readFileSync(join(sdPlugin, "manifest.json"), "utf8")).UUID + ".sdPlugin");
    expect(buildOutputDirs().keys.startsWith(sdPlugin + "/")).toBe(true);
  });

  it("plugin.ts has no hard-coded generated path", () => {
    const source = readFileSync(join(pkgDir, "src", "plugin.ts"), "utf8");
    expect(source).not.toMatch(/["']generated["']/);
    expect(source).toContain("generatedKeysDir(pluginDir)");
    expect(source).toContain("generatedScenesDir(pluginDir)");
  });
});
