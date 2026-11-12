import type { RepositoryRootPort } from "@phantomdeck/core";

/** Supplies the latest validated hook directory, falling back to the plugin process directory. */
export function createRepositoryRootProvider(
  getHookCwd: () => string | undefined,
  getProcessCwd: () => string = process.cwd,
): RepositoryRootPort {
  return {
    currentRepositoryPath: async () => getHookCwd() ?? getProcessCwd(),
  };
}
