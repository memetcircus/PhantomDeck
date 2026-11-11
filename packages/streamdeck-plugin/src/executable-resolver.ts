import { statSync } from "node:fs";
import { delimiter, isAbsolute, join, normalize } from "node:path";
import type {
  ExecutableResolution,
  MediaExecutableName,
  ExecutableResolver,
} from "@phantomdeck/core";

export const HOMEBREW_EXECUTABLE_DIRS = ["/opt/homebrew/bin", "/usr/local/bin"] as const;

type ExecutableCheck = (candidate: string) => boolean;

export interface ExecutableResolverOptions {
  readonly pathValue?: string | undefined;
  readonly isExecutable?: ExecutableCheck;
}

function defaultIsExecutable(candidate: string): boolean {
  try {
    const info = statSync(candidate);
    return info.isFile() && (info.mode & 0o111) !== 0;
  } catch {
    return false;
  }
}

function normalizedDirectories(pathValue: string | undefined): string[] {
  const seen = new Set<string>();
  return (pathValue ?? "").split(delimiter).flatMap((entry) => {
    if (!isAbsolute(entry)) return [];
    const directory = normalize(entry);
    if (seen.has(directory)) return [];
    seen.add(directory);
    return [directory];
  });
}

/** Resolves media tools without invoking which, a shell or a login shell. */
export class DefaultExecutableResolver implements ExecutableResolver {
  private readonly pathDirectories: readonly string[];
  private readonly isExecutable: ExecutableCheck;

  constructor(options: ExecutableResolverOptions = {}) {
    this.pathDirectories = normalizedDirectories(options.pathValue ?? process.env.PATH);
    this.isExecutable = options.isExecutable ?? defaultIsExecutable;
  }

  resolve(name: MediaExecutableName): ExecutableResolution {
    const seen = new Set<string>();
    for (const directory of this.pathDirectories) {
      const candidate = normalize(join(directory, name));
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      if (this.isExecutable(candidate)) return { status: "found", path: candidate, source: "process-path" };
    }

    for (const directory of HOMEBREW_EXECUTABLE_DIRS) {
      const candidate = normalize(join(directory, name));
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      if (this.isExecutable(candidate)) return { status: "found", path: candidate, source: "homebrew-default" };
    }

    return { status: "missing", name };
  }
}

export function createExecutableResolver(options: ExecutableResolverOptions = {}): ExecutableResolver {
  return new DefaultExecutableResolver(options);
}
