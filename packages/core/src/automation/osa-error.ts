export type PermissionKind = "accessibility" | "automation" | "screen-recording";

export class PermissionError extends Error {
  readonly kind: PermissionKind;
  constructor(kind: PermissionKind) {
    super(`macOS ${kind} permission is missing`);
    this.name = "PermissionError";
    this.kind = kind;
  }
}

export class KiroNotRunning extends Error {
  constructor() {
    super("Kiro is not running");
    this.name = "KiroNotRunning";
  }
}

/** Why a required executable could not be launched. */
export type MissingToolReason = "not-found" | "gui-path-mismatch";

/** A required executable (for example ffmpeg) is not available to the plugin. */
export class MissingToolError extends Error {
  readonly tool: string;
  readonly reason: MissingToolReason;
  constructor(tool: string, reason: MissingToolReason = "not-found") {
    super(`Required tool is missing: ${tool}`);
    this.name = "MissingToolError";
    this.tool = tool;
    this.reason = reason;
  }
}

/**
 * Fallback for unclassified failures. The message holds only the exit code:
 * stderr and arguments can contain prompt text and must never be included.
 */
export class Unknown extends Error {
  readonly exitCode: number;
  constructor(exitCode: number) {
    super(`osascript failed with exit code ${exitCode}`);
    this.name = "Unknown";
    this.exitCode = exitCode;
  }
}

export type OsaError = PermissionError | KiroNotRunning | Unknown;

/** Classify a failed osascript / screencapture invocation. Never echoes stderr. */
export function classifyOsaError(exitCode: number, stderr: string): OsaError {
  const s = stderr.toLowerCase();
  if (
    /not allowed to send keystrokes|not allowed assistive access|\(1002\)|assistive access/.test(s)
  ) {
    return new PermissionError("accessibility");
  }
  if (/not authorized to send apple events|\(-1743\)/.test(s)) {
    return new PermissionError("automation");
  }
  if (/could not create image from display|screen recording/.test(s)) {
    return new PermissionError("screen-recording");
  }
  if (/application isn.t running|\(-600\)/.test(s)) {
    return new KiroNotRunning();
  }
  return new Unknown(exitCode);
}
