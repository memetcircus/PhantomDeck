import type { Logger } from "../logger";

/** How long the guard stays armed after a prompt-submitting flow (R7.7). */
export const PROMPT_GUARD_WINDOW_MS = 4000;

export interface PromptGuardOptions {
  now: () => number;
  logger: Logger;
  windowMs?: number;
}

/**
 * Drops repeated prompt-submitting flows until Kiro confirms a submit (R7.7, R7.8).
 * Expiry is evaluated lazily against the injected clock. It touches no screen state.
 */
export class PromptGuard {
  private armedAt: number | null = null;
  private readonly windowMs: number;

  constructor(private readonly opts: PromptGuardOptions) {
    this.windowMs = opts.windowMs ?? PROMPT_GUARD_WINDOW_MS;
  }

  /** Call after a `submitsPrompt` flow has finished sending. */
  arm(): void {
    this.expire();
    this.armedAt = this.opts.now();
  }

  /** True when a `submitsPrompt` flow must be dropped. Other flows are never dropped. */
  shouldDrop(flowSubmitsPrompt: boolean): boolean {
    this.expire();
    return flowSubmitsPrompt && this.armedAt !== null;
  }

  /** A SUBMIT hook event arrived. */
  onSubmit(): void {
    this.expire();
    this.armedAt = null;
  }

  /** Evaluates expiry now. Call from any periodic tick to get the warning promptly. */
  poll(): void {
    this.expire();
  }

  private expire(): void {
    if (this.armedAt === null) return;
    if (this.opts.now() - this.armedAt >= this.windowMs) {
      this.armedAt = null;
      this.opts.logger.warn(
        "No SUBMIT hook event arrived after sending a prompt. The Kiro hooks may not be installed.",
      );
    }
  }
}
