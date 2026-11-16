/**
 * Maps a failed `/usr/bin/osascript` run to a fixed failure case (design:
 * "Error handling", R17.5).
 *
 * Permission errors go through core `classifyOsaError`. The result carries only
 * fixed values: stderr is matched against known patterns and app names, and is
 * never copied into the result (R28.2, R28.3).
 */
import { classifyOsaError, KiroNotRunning, PermissionError } from "@phantomdeck/core";
import type { CliPermission, CliPermissionApp } from "../drawer/notifications";
import { ExecError } from "../io/exec";

export type OsaFailure =
  /** Accessibility is always for System Events; Automation names the addressed app. */
  | { readonly kind: "permission"; readonly permission: CliPermission; readonly app: CliPermissionApp }
  /** User cancelled a dialog (error -128). */
  | { readonly kind: "cancelled" }
  /** The addressed app is not running (error -600). */
  | { readonly kind: "not-running"; readonly app: CliPermissionApp }
  /** The addressed app is not installed. */
  | { readonly kind: "app-missing"; readonly app: CliPermissionApp }
  | { readonly kind: "timeout" }
  /** Anything else, including a missing osascript or an output cap. */
  | { readonly kind: "failed" };

const CANCELLED = /\(-128\)|user cancel+ed/i;
const APP_MISSING = /application can.t be found|\(-10814\)/i;

/** App names a stderr line may carry, mapped to the fixed app names. */
const STDERR_APPS: ReadonlyArray<{ re: RegExp; app: CliPermissionApp }> = [
  { re: /system events/i, app: "System Events" },
  { re: /\biterm/i, app: "iTerm2" },
  { re: /\bterminal\b/i, app: "Terminal.app" },
];

function namedApp(stderr: string, addressed: CliPermissionApp): CliPermissionApp {
  for (const { re, app } of STDERR_APPS) if (re.test(stderr)) return app;
  return addressed;
}

/**
 * Map an error thrown by the `exec` wrapper for an osascript call.
 * `addressed` is the app the script talks to (System Events for the folder
 * chooser), used when stderr names no known app.
 */
export function mapOsaFailure(error: unknown, addressed: CliPermissionApp): OsaFailure {
  if (!(error instanceof ExecError)) return { kind: "failed" };
  if (error.kind === "timeout") return { kind: "timeout" };
  if (error.kind !== "exit") return { kind: "failed" };
  const stderr = error.stderr;
  if (CANCELLED.test(stderr)) return { kind: "cancelled" };
  if (APP_MISSING.test(stderr)) return { kind: "app-missing", app: addressed };
  const exitCode = typeof error.code === "number" ? error.code : 1;
  const classified = classifyOsaError(exitCode, stderr);
  if (classified instanceof PermissionError) {
    if (classified.kind === "accessibility") return { kind: "permission", permission: "accessibility", app: "System Events" };
    if (classified.kind === "automation") {
      return { kind: "permission", permission: "automation", app: namedApp(stderr, addressed) };
    }
    return { kind: "failed" };
  }
  if (classified instanceof KiroNotRunning) return { kind: "not-running", app: addressed };
  return { kind: "failed" };
}
