import type { Logger } from "../logger";
import type { SessionOrigin, SessionOriginClassifier } from "../work/session-origin";

export const ORIGIN_LOOKUP_TIMEOUT_MS = 500;

export interface OriginGateOptions {
  classifier: Pick<SessionOriginClassifier, "classify">;
  onSubmit: (sessionId: string, cwd?: string) => void | Promise<void>;
  onStop: (sessionId: string, cwd?: string) => void | Promise<void>;
  logger: Logger;
  timeoutMs?: number;
}

/**
 * Drops hook events from Kiro CLI sessions (Kiro hooks also fire for CLI v3) and from sessions the surface excludes. Handlers return at once,
 * so the hook response never waits on the lease read. Events run through one queue, so a STOP is never
 * processed before the classification of its SUBMIT. `ide` and `unknown` pass through unchanged.
 */
export function createOriginGate(opts: OriginGateOptions): Pick<OriginGateOptions, "onSubmit" | "onStop"> {
  const { classifier, logger } = opts;
  const timeoutMs = opts.timeoutMs ?? ORIGIN_LOOKUP_TIMEOUT_MS;
  let queue: Promise<void> = Promise.resolve();

  async function origin(id: string): Promise<SessionOrigin> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<SessionOrigin>((resolve) => {
      timer = setTimeout(() => resolve("unknown"), timeoutMs);
      timer.unref?.();
    });
    try {
      return await Promise.race([classifier.classify(id).catch((): SessionOrigin => "unknown"), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  function enqueue(handler: OriginGateOptions["onSubmit"]): OriginGateOptions["onSubmit"] {
    return (id, cwd) => {
      queue = queue.then(async () => {
        try {
          const o = await origin(id);
          if (o === "cli" || o === "excluded") {
            logger.debug(o === "cli" ? "ignored hook from CLI session" : "ignored hook from excluded session");
            return;
          }
          await (cwd === undefined ? handler(id) : handler(id, cwd));
        } catch (err) {
          logger.warn("hook handler failed", err instanceof Error ? err.message : String(err));
        }
      });
    };
  }

  return { onSubmit: enqueue(opts.onSubmit), onStop: enqueue(opts.onStop) };
}
