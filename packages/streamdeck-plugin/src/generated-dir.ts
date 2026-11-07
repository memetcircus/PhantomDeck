import { join } from "node:path";

/**
 * Where the asset build writes key icons and scene tiles, and where the plugin reads them.
 * Both sides use these helpers so the build output and the runtime path cannot drift apart.
 * The folder sits inside the `.sdPlugin` folder and is gitignored (`**\/imgs/generated/`).
 */
export const PLUGIN_FOLDER_NAME = "com.phantomdeck.deck.sdPlugin";
export const KEYS_SUBDIR = "keys";
export const SCENES_SUBDIR = "scenes";

/** `<pluginDir>/imgs/generated`, where `pluginDir` is the `.sdPlugin` folder. */
export const generatedDir = (pluginDir: string): string => join(pluginDir, "imgs", "generated");
export const generatedKeysDir = (pluginDir: string): string => join(generatedDir(pluginDir), KEYS_SUBDIR);
export const generatedScenesDir = (pluginDir: string): string => join(generatedDir(pluginDir), SCENES_SUBDIR);
