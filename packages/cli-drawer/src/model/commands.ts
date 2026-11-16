import { shellQuote } from "./quoting";

/**
 * Command lines the CLI package writes into a new terminal window
 * (design "New Session and resume", R15.2, R15.4, R27.5).
 * Pure functions, no I/O. Checking that the folder exists is the caller's job.
 */

/** Longest folder path accepted (design: at most 1024 characters). */
export const MAX_FOLDER_LENGTH = 1024;

/** C0 controls, DEL and C1 controls. A newline would split the command in an interactive shell. */
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f]/;

function isAbsoluteClean(path: unknown, maxLength: number): path is string {
  return (
    typeof path === "string" &&
    path.length <= maxLength &&
    path.startsWith("/") &&
    !CONTROL_CHARACTER.test(path)
  );
}

/** Folder rule of the design: absolute, at most 1024 characters, no control characters. */
export function isAcceptableFolder(folder: unknown): folder is string {
  return isAbsoluteClean(folder, MAX_FOLDER_LENGTH);
}

/**
 * `cd -- <q(folder)> && <q(kiroCliPath)>` (design). Returns null when the
 * folder breaks the folder rule or the executable path is not absolute or
 * holds a control character (R27.9: the resolver returns an absolute path).
 * Both values enter the command only through `shellQuote` (R15.4, R27.5).
 */
export function buildNewSessionCommand(folder: string, kiroCliPath: string): string | null {
  if (!isAcceptableFolder(folder)) return null;
  if (!isAbsoluteClean(kiroCliPath, Number.MAX_SAFE_INTEGER)) return null;
  return `cd -- ${shellQuote(folder)} && ${shellQuote(kiroCliPath)}`;
}
