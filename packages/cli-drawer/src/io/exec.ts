/**
 * The only way the CLI drawer starts a child process (R26.4, R27.2).
 *
 * Every call goes through Node `execFile` with an absolute program path and an
 * argument array. `shell` is always false, stdin is closed at once (the child
 * reads nothing from the deck), and each call carries an output cap and an
 * optional timeout. Untrusted values travel only as separate argv items.
 */
import { execFile as nodeExecFile } from "node:child_process";

export interface ExecOptions {
  /** Kill the child after this many ms. Omit or 0 for no timeout (the folder chooser). */
  readonly timeoutMs?: number;
  /** Cap for stdout and for stderr, in bytes. Required: there is no unbounded read. */
  readonly maxBuffer: number;
  /** Working directory of the child. */
  readonly cwd?: string;
  /** Abort the child early, for example when the drawer closes. */
  readonly signal?: AbortSignal;
}

export interface ExecResult {
  readonly stdout: string;
  readonly stderr: string;
}

/** Why a call failed. `exit` carries the exit code; `start` covers a missing program. */
export type ExecFailureKind = "timeout" | "output-cap" | "aborted" | "exit" | "start" | "invalid";

export class ExecError extends Error {
  constructor(
    readonly kind: ExecFailureKind,
    readonly code: number | string | null,
    readonly stderr: string,
  ) {
    super(`exec failed: ${kind}`);
    this.name = "ExecError";
  }
}

/** Injected into every caller; tests pass a fake. */
export type ExecPort = (file: string, args: readonly string[], options: ExecOptions) => Promise<ExecResult>;

/** The subset of Node `execFile` the wrapper uses. Injectable so tests never start a real tool. */
export interface ExecFileChild {
  readonly stdin: { end(): void; on(event: "error", listener: (err: unknown) => void): unknown } | null;
}
export type ExecFileFn = (
  file: string,
  args: string[],
  options: {
    encoding: "utf8";
    shell: false;
    timeout: number;
    maxBuffer: number;
    cwd?: string;
    signal?: AbortSignal;
    windowsHide: true;
  },
  callback: (error: (Error & { code?: unknown; killed?: boolean; signal?: unknown }) | null, stdout: string, stderr: string) => void,
) => ExecFileChild;

function validate(file: string, args: readonly string[], options: ExecOptions): string | null {
  if (typeof file !== "string" || !file.startsWith("/") || file.includes("\0")) return "program must be an absolute path";
  if (!Array.isArray(args) || args.some((a) => typeof a !== "string" || a.includes("\0"))) return "arguments must be strings without NUL";
  if (!Number.isInteger(options.maxBuffer) || options.maxBuffer <= 0) return "maxBuffer must be a positive integer";
  const t = options.timeoutMs ?? 0;
  if (!Number.isInteger(t) || t < 0) return "timeoutMs must be a non-negative integer";
  return null;
}

function classify(
  error: Error & { code?: unknown; killed?: boolean; signal?: unknown },
  timeoutMs: number,
): { kind: ExecFailureKind; code: number | string | null } {
  const code = typeof error.code === "number" || typeof error.code === "string" ? error.code : null;
  if (error.name === "AbortError" || code === "ABORT_ERR") return { kind: "aborted", code };
  if (code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return { kind: "output-cap", code };
  if (timeoutMs > 0 && error.killed === true && error.signal != null) return { kind: "timeout", code };
  if (typeof code === "number") return { kind: "exit", code };
  return { kind: "start", code };
}

/** Build the default `ExecPort` over Node `execFile` (or an injected stand-in). */
export function createExec(execFile: ExecFileFn = nodeExecFile as unknown as ExecFileFn): ExecPort {
  return (file, args, options) =>
    new Promise<ExecResult>((resolve, reject) => {
      const problem = validate(file, args, options);
      if (problem) {
        reject(new ExecError("invalid", null, problem));
        return;
      }
      if (options.signal?.aborted) {
        reject(new ExecError("aborted", null, ""));
        return;
      }
      const timeout = options.timeoutMs ?? 0;
      const child = execFile(
        file,
        [...args],
        {
          encoding: "utf8",
          shell: false,
          timeout,
          maxBuffer: options.maxBuffer,
          ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
          ...(options.signal !== undefined ? { signal: options.signal } : {}),
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          if (error) {
            const { kind, code } = classify(error, timeout);
            reject(new ExecError(kind, code, String(stderr ?? "")));
          } else {
            resolve({ stdout: String(stdout), stderr: String(stderr) });
          }
        },
      );
      // stdin ignored: close it at once so the child never waits for input.
      child.stdin?.on("error", () => {});
      child.stdin?.end();
    });
}
