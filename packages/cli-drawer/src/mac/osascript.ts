/**
 * The one runner for the static JXA constants of `mac/scripts.ts` (design:
 * "Terminal adapters", R26.4, R27.2).
 *
 * Every call is `/usr/bin/osascript -l JavaScript -e <constant> <args...>`
 * through the injected `ExecPort`: an argument array, no shell, stdin closed,
 * a 64 KiB output cap and a 5000 ms timeout unless the caller asks for none
 * (the folder chooser). Values travel only as argv items after the script.
 */
import type { CliPermissionApp } from "../drawer/notifications";
import type { ExecPort } from "../io/exec";
import { mapOsaFailure, type OsaFailure } from "./errors";

export const OSASCRIPT = "/usr/bin/osascript";
export const OSA_TIMEOUT_MS = 5000;
export const OSA_MAX_BUFFER = 64 * 1024;

/** A failed osascript call. Carries only the fixed failure case, never stderr or argv. */
export class OsaPortError extends Error {
  constructor(readonly failure: OsaFailure) {
    super(`osascript failed: ${failure.kind}`);
    this.name = "OsaPortError";
  }
}

export interface RunOsaOptions {
  /** The app the script talks to, for error mapping. */
  readonly addressed: CliPermissionApp;
  /** `false` runs without a timeout (the folder chooser). Default: 5000 ms. */
  readonly timeout?: boolean;
}

/**
 * Run one static script with data arguments and parse its JSON output.
 * Throws `OsaPortError` on an exec failure (mapped through `mapOsaFailure`)
 * or on output that is not one JSON object.
 */
export async function runOsa(
  exec: ExecPort,
  script: string,
  args: readonly string[],
  options: RunOsaOptions,
): Promise<Record<string, unknown>> {
  let stdout: string;
  try {
    const result = await exec(OSASCRIPT, ["-l", "JavaScript", "-e", script, ...args], {
      ...(options.timeout === false ? {} : { timeoutMs: OSA_TIMEOUT_MS }),
      maxBuffer: OSA_MAX_BUFFER,
    });
    stdout = result.stdout;
  } catch (error) {
    throw new OsaPortError(mapOsaFailure(error, options.addressed));
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch {
    throw new OsaPortError({ kind: "failed" });
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new OsaPortError({ kind: "failed" });
  }
  return parsed as Record<string, unknown>;
}
