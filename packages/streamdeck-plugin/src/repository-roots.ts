import type { RepositoryRootPort } from "@phantomdeck/core";

export interface HookCwdTracker {
  current(): string | undefined;
  update(cwd?: string): void;
  clear(): void;
}

/** Tracks only the current hook signal. It never invents a workspace path. */
export function createHookCwdTracker(): HookCwdTracker {
  let cwd: string | undefined;
  return {
    current: () => cwd,
    update: (next) => {
      cwd = next;
    },
    clear: () => {
      cwd = undefined;
    },
  };
}

/** Supplies the latest validated hook directory without guessing when no signal exists. */
export function createRepositoryRootProvider(
  getHookCwd: () => string | undefined,
  getProcessCwd?: () => string | undefined,
): RepositoryRootPort {
  return {
    currentRepositoryPath: async () => getHookCwd() ?? getProcessCwd?.(),
  };
}
