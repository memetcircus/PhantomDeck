/**
 * Models hidden in the Kiro CLI picker (`/model edit`). `kiro-cli chat
 * --list-models` still lists them, so the Model_Drawer drops them itself.
 *
 * The list is the array `chat.modelPicker.hiddenModels` in
 * `~/.kiro/settings/cli.json`. The file stores it as a flat dotted key
 * (checked on kiro-cli 3.4.0). Read only, never written, 64 KiB cap, no
 * symlinks (`CliFs.readCapped`). A missing, oversize, unreadable or malformed
 * file gives an empty set, with a debug log line that names no content.
 */
import { join } from "node:path";
import type { CliLog } from "../drawer/logging";
import { isModelId } from "../model/ids";
import { type CliFs, createNodeCliFs } from "./cli-fs";
export const HIDDEN_MODELS_KEY = "chat.modelPicker.hiddenModels";
export const HIDDEN_MODELS_MAX_BYTES = 64 * 1024;
/** The ids of the hidden list that pass `isModelId`; anything else gives an empty set. */
export function parseHiddenModels(text: string): ReadonlySet<string> {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return new Set();
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) return new Set();
  const list = (doc as Record<string, unknown>)[HIDDEN_MODELS_KEY];
  return Array.isArray(list) ? new Set(list.filter(isModelId)) : new Set();
}
export interface HiddenModelsReaderDeps {
  fs?: Pick<CliFs, "readCapped">;
  home: string;
  log: CliLog | undefined;
}
/** A reader that re-reads the file on every call. It never throws. */
export function createHiddenModelsReader(deps: HiddenModelsReaderDeps): () => Promise<ReadonlySet<string>> {
  const fs = deps.fs ?? createNodeCliFs();
  const path = join(deps.home, ".kiro", "settings", "cli.json");
  return async () => {
    try {
      const text = await fs.readCapped(path, HIDDEN_MODELS_MAX_BYTES);
      if (text === null) {
        deps.log?.debug("cli models: hidden list file too large, showing all models");
        return new Set();
      }
      return parseHiddenModels(text);
    } catch {
      deps.log?.debug("cli models: hidden list file unreadable, showing all models");
      return new Set();
    }
  };
}
