import { chmod, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TempDir } from "./port";

export const TEMP_DIR_PREFIX = "phantomdeck-";
export const SWEEP_MAX_AGE_MS = 60 * 60 * 1000;

export interface TempDirOptions {
  /** Base directory. Defaults to `os.tmpdir()`. */
  tmpdir?: () => string;
  /** Clock in epoch milliseconds. Defaults to `Date.now`. */
  now?: () => number;
}

/** Create a private (0700) directory `<tmpdir>/phantomdeck-<random>`. */
export async function createTempDir(options: TempDirOptions = {}): Promise<TempDir> {
  const base = (options.tmpdir ?? tmpdir)();
  const path = await mkdtemp(join(base, TEMP_DIR_PREFIX));
  // mkdtemp already uses 0700; chmod guards against an unusual umask or platform.
  await chmod(path, 0o700);
  let disposed: Promise<void> | undefined;
  return {
    path,
    dispose() {
      disposed ??= rm(path, { recursive: true, force: true });
      return disposed;
    },
  };
}

/** Run `fn` with a temporary directory and always remove it, including when `fn` throws. */
export async function withTempDir<T>(
  fn: (dir: TempDir) => Promise<T>,
  options: TempDirOptions = {},
): Promise<T> {
  const dir = await createTempDir(options);
  try {
    return await fn(dir);
  } finally {
    await dir.dispose();
  }
}

/**
 * Remove `phantomdeck-*` directories older than `maxAgeMs` (default one hour).
 * Other entries and recent directories are left alone. Returns the removed paths.
 */
export async function sweepTempDirs(
  options: TempDirOptions & { maxAgeMs?: number } = {},
): Promise<string[]> {
  const base = (options.tmpdir ?? tmpdir)();
  const now = (options.now ?? Date.now)();
  const maxAgeMs = options.maxAgeMs ?? SWEEP_MAX_AGE_MS;
  const removed: string[] = [];
  let entries;
  try {
    entries = await readdir(base, { withFileTypes: true });
  } catch {
    return removed;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(TEMP_DIR_PREFIX)) continue;
    const path = join(base, entry.name);
    try {
      const info = await stat(path);
      if (now - info.mtimeMs <= maxAgeMs) continue;
      await rm(path, { recursive: true, force: true });
      removed.push(path);
    } catch {
      // Raced with another removal or not accessible: skip it.
    }
  }
  return removed;
}
