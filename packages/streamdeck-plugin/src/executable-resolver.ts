import { statSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, normalize } from "node:path";
import type {
  ExecutableResolution,
  MediaExecutableName,
  ExecutableResolver,
} from "@phantomdeck/core";

export const HOMEBREW_EXECUTABLE_DIRS = ["/opt/homebrew/bin", "/usr/local/bin"] as const;

type ExecutableCheck = (candidate: string) => boolean;

/** Tool names `resolveTool` accepts (phantomdeck-cli X8). */
export const TOOL_NAME_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export type ToolSource = "process-path" | "extra-dir" | "homebrew-default" | "known-dir";

export type ToolResolution =
  | { readonly status: "found"; readonly path: string; readonly source: ToolSource }
  | { readonly status: "missing"; readonly name: string }
  | { readonly status: "invalid"; readonly name: string };

export interface ResolveToolOptions {
  /** Absolute directories searched after PATH and before the Homebrew defaults. */
  readonly extraDirs?: readonly string[];
  /** Absolute directories searched first, in order, before PATH (`kirocrew`). */
  readonly knownDirs?: readonly string[];
  /** Refuse a candidate whose file or parent directory is group- or world-writable. Default: off. */
  readonly rejectWritable?: boolean;
  /** Called once per lookup when `rejectWritable` refused at least one candidate. */
  readonly onRejected?: () => void;
}

export function isValidToolName(name: string): boolean {
  return TOOL_NAME_PATTERN.test(name) && name !== "." && name !== "..";
}

export interface ExecutableResolverOptions {
  readonly pathValue?: string | undefined;
  readonly isExecutable?: ExecutableCheck;
  /** True when the file or its parent directory is group- or world-writable. Default: `statSync` modes. */
  readonly isWritableByOthers?: ExecutableCheck;
}

function defaultIsExecutable(candidate: string): boolean {
  try {
    const info = statSync(candidate);
    return info.isFile() && (info.mode & 0o111) !== 0;
  } catch {
    return false;
  }
}

function defaultIsWritableByOthers(candidate: string): boolean {
  try {
    return [candidate, dirname(candidate)].some((path) => (statSync(path).mode & 0o022) !== 0);
  } catch {
    return true;
  }
}
function normalizedDirectories(pathValue: string | undefined): string[] {
  return normalizedEntries((pathValue ?? "").split(delimiter));
}

function normalizedEntries(entries: readonly string[]): string[] {
  const seen = new Set<string>();
  return entries.flatMap((entry) => {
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
  private readonly isWritableByOthers: ExecutableCheck;

  constructor(options: ExecutableResolverOptions = {}) {
    this.pathDirectories = normalizedDirectories(options.pathValue ?? process.env.PATH);
    this.isExecutable = options.isExecutable ?? defaultIsExecutable;
    this.isWritableByOthers = options.isWritableByOthers ?? defaultIsWritableByOthers;
  }

  /**
   * Resolves any named tool. Search order: `knownDirs` (when given), process PATH, then
   * `extraDirs`, then the Homebrew defaults. No shell and no `which`. Names outside
   * TOOL_NAME_PATTERN (and `.`/`..`) are refused without touching the disk.
   */
  resolveTool(name: string, options: ResolveToolOptions = {}): ToolResolution {
    if (!isValidToolName(name)) return { status: "invalid", name };
    const groups: readonly [readonly string[], ToolSource][] = [
      [normalizedEntries(options.knownDirs ?? []), "known-dir"],
      [this.pathDirectories, "process-path"],
      [normalizedEntries(options.extraDirs ?? []), "extra-dir"],
      [HOMEBREW_EXECUTABLE_DIRS, "homebrew-default"],
    ];
    const seen = new Set<string>();
    let rejected = false;
    for (const [directories, source] of groups) {
      for (const directory of directories) {
        const candidate = normalize(join(directory, name));
        if (seen.has(candidate)) continue;
        seen.add(candidate);
        if (!this.isExecutable(candidate)) continue;
        if (options.rejectWritable && this.isWritableByOthers(candidate)) {
          rejected = true;
          continue;
        }
        if (rejected) options.onRejected?.();
        return { status: "found", path: candidate, source };
      }
    }
    if (rejected) options.onRejected?.();
    return { status: "missing", name };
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
