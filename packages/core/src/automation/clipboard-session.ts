import type { AutomationPort } from "./port";

/** Raised when a clipboard flow is already using the system pasteboard. */
export class BusyError extends Error {
  constructor() {
    super("A clipboard flow is already in progress");
    this.name = "BusyError";
  }
}

let busy = false;

/**
 * Runs one clipboard flow while preserving the complete pasteboard contents.
 * The lock is process-wide because all AutomationPort instances share the same
 * macOS pasteboard.
 */
export async function withClipboard<T>(
  ap: Pick<AutomationPort, "pasteboard">,
  fn: () => Promise<T>,
): Promise<T> {
  if (busy) throw new BusyError();
  busy = true;

  try {
    const snapshot = await ap.pasteboard.snapshot();
    try {
      return await fn();
    } finally {
      await ap.pasteboard.restore(snapshot);
    }
  } finally {
    busy = false;
  }
}
