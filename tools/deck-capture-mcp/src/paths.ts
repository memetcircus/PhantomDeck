import { join } from "node:path";

/** The only directory captures are written to. The caller cannot change it. */
export const SHOT_DIR = "/tmp/phantomdeck-shots";

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

/**
 * Build a capture file path. The server picks the name; no caller input is used.
 * `suffix` is a short random hex string so two captures in one second differ.
 */
export function buildOutputPath(
  now: Date,
  suffix: string,
  dir: string = SHOT_DIR,
): string {
  if (!/^[0-9a-f]{4,16}$/.test(suffix)) {
    throw new Error("suffix must be 4 to 16 lowercase hex characters");
  }
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return join(dir, `deck-${stamp}-${suffix}.png`);
}
