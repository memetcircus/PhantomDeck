/*
 * Attribution: adapted from kirocan-streamdeck (Apache-2.0, Copyright 2026 Mehmet Akif Acar).
 * Source: packages/core/src/clipboard-basket.ts. Modified for PhantomDeck. See NOTICE.
 */
import { BusyError, withClipboard } from "../automation/clipboard-session";
import type { ChatFocusStrategy } from "../automation/chat-focus";
import type { AutomationPort, Pasteboard } from "../automation/port";
import type { Shortcut } from "../automation/shortcut";
import { createSilentLogger, type Logger } from "../logger";

export type BasketDecision =
  | { action: "add"; item: string }
  | { action: "empty" }
  | { action: "not-foreground" }
  | { action: "flush"; text: string; count: number };

export type BasketFeedback = "ok" | "alert";

export type BasketOutcome =
  | { kind: "added"; count: number; feedback: "ok" }
  | { kind: "flushed"; count: number; feedback: "ok" }
  | { kind: "empty"; feedback: "alert" }
  | { kind: "not-foreground"; feedback: "alert" }
  | { kind: "busy"; feedback: "alert" };

export type BasketAutomation = Pick<AutomationPort, "pressShortcut" | "isKiroFrontmost" | "delay"> & {
  readonly pasteboard: Pasteboard;
  readonly notify?: AutomationPort["notify"];
};

export type BasketFocus = Pick<ChatFocusStrategy, "ensure">;

export interface BasketFlowOptions {
  readonly automation: BasketAutomation;
  readonly focus: BasketFocus;
  readonly logger?: Logger;
}

const COPY: Shortcut = { key: "c", modifiers: ["cmd"] };
const PASTE: Shortcut = { key: "v", modifiers: ["cmd"] };
const COPY_DELAY_MS = 150;
const PASTE_DELAY_MS = 250;
const NOTIFICATION_TITLE = "Ask Kiro";

function notificationFor(outcome: BasketOutcome): string | undefined {
  switch (outcome.kind) {
    case "added":
      return `Added to basket (${outcome.count})`;
    case "empty":
      return "Nothing selected";
    case "not-foreground":
      return "Switch to Kiro first";
    case "flushed":
      return `Flushed ${outcome.count} item(s)`;
    case "busy":
      return undefined;
  }
}

/**
 * Decide what an Ask Kiro press should do from the copied selection and basket.
 *
 * This function has no side effects. The basket flow owns queue mutation,
 * clipboard handling, focus, and feedback around the returned decision.
 */
export function decide(
  copied: string,
  items: readonly string[],
  kiroFront: boolean,
): BasketDecision {
  const item = copied.trim();

  if (item !== "") return { action: "add", item };
  if (items.length === 0) return { action: "empty" };
  if (!kiroFront) return { action: "not-foreground" };

  return {
    action: "flush",
    text: items.join("\n\n"),
    count: items.length,
  };
}

/**
 * Stateful shell for the Ask Kiro clipboard basket.
 *
 * The queue is deliberately process-local. Clipboard transactions are guarded
 * by `withClipboard`, while this flow's own flag gives a concurrent press a
 * deterministic `busy` outcome without touching the pasteboard.
 */
export class BasketFlow {
  readonly submitsPrompt = false;
  private readonly queue: string[] = [];
  private readonly logger: Logger;
  private busy = false;

  constructor(
    private readonly automation: BasketAutomation,
    private readonly focus: BasketFocus,
    logger: Logger = createSilentLogger(),
  ) {
    this.logger = logger;
  }

  /** A defensive snapshot for feedback and tests; callers cannot mutate the queue. */
  get items(): readonly string[] {
    return [...this.queue];
  }

  /** Run one Ask Kiro press. */
  async press(): Promise<BasketOutcome> {
    if (this.busy) return { kind: "busy", feedback: "alert" };
    this.busy = true;

    try {
      try {
        const outcome = await withClipboard(this.automation, async () => this.pressWithClipboard());
        return await this.withFeedback(outcome);
      } catch (error) {
        // Another clipboard flow may own the process-wide mutex. Treat that
        // contention like this flow's own busy state, without touching the pasteboard.
        if (error instanceof BusyError) return { kind: "busy", feedback: "alert" };
        throw error;
      }
    } finally {
      this.busy = false;
    }
  }

  /** ActionFlow-compatible alias for callers that dispatch flows by `run`. */
  run(): Promise<BasketOutcome> {
    return this.press();
  }

  private async pressWithClipboard(): Promise<BasketOutcome> {
    await this.automation.pasteboard.writeText("");
    await this.automation.pressShortcut(COPY);
    await this.automation.delay(COPY_DELAY_MS);
    const copied = await this.automation.pasteboard.readText();

    const needsFrontmostCheck = copied.trim() === "" && this.queue.length > 0;
    const kiroFront = needsFrontmostCheck
      ? await this.automation.isKiroFrontmost()
      : false;
    const decision = decide(copied, this.queue, kiroFront);

    switch (decision.action) {
      case "add":
        this.queue.push(decision.item);
        this.logger.info("Basket item added", {
          count: this.queue.length,
          length: decision.item.length,
        });
        return { kind: "added", count: this.queue.length, feedback: "ok" };
      case "empty":
        this.logger.info("Basket selection empty");
        return { kind: "empty", feedback: "alert" };
      case "not-foreground":
        this.logger.info("Basket kept while Kiro is not frontmost", { count: this.queue.length });
        return { kind: "not-foreground", feedback: "alert" };
      case "flush":
        return await this.flush(decision.text, decision.count);
    }
  }

  private async withFeedback(outcome: BasketOutcome): Promise<BasketOutcome> {
    const message = notificationFor(outcome);
    if (message !== undefined && this.automation.notify !== undefined) {
      try {
        await this.automation.notify(NOTIFICATION_TITLE, message);
      } catch (error) {
        this.logger.warn("Basket notification failed", error instanceof Error ? error.name : "UnknownError");
      }
    }
    return outcome;
  }

  private async flush(text: string, count: number): Promise<BasketOutcome> {
    // Remove the snapshot before pasting so a failure can restore it exactly
    // once at the front, without ever duplicating queued items.
    const originalItems = this.queue.splice(0, this.queue.length);

    try {
      await this.focus.ensure();
      await this.automation.pasteboard.writeText(text);
      await this.automation.pressShortcut(PASTE);
      await this.automation.delay(PASTE_DELAY_MS);
    } catch (error) {
      this.queue.unshift(...originalItems);
      this.logger.error("Basket paste failed", {
        count: originalItems.length,
        length: text.length,
        error: error instanceof Error ? error.name : "UnknownError",
      });
      throw error;
    }

    this.logger.info("Basket flushed", { count, length: text.length });
    return { kind: "flushed", count, feedback: "ok" };
  }
}

export function createBasketFlow(options: BasketFlowOptions): BasketFlow;
export function createBasketFlow(
  automation: BasketAutomation,
  focus: BasketFocus,
  logger?: Logger,
): BasketFlow;
export function createBasketFlow(
  optionsOrAutomation: BasketFlowOptions | BasketAutomation,
  positionalFocus?: BasketFocus,
  positionalLogger?: Logger,
): BasketFlow {
  if ("automation" in optionsOrAutomation) {
    return new BasketFlow(optionsOrAutomation.automation, optionsOrAutomation.focus, optionsOrAutomation.logger);
  }
  if (positionalFocus === undefined) {
    throw new TypeError("Basket flow requires a chat focus strategy");
  }
  return new BasketFlow(optionsOrAutomation, positionalFocus, positionalLogger);
}
