import {
  ActionRunner,
  createBasketFlow,
  createChatFocusStrategy,
  createPromptSendFlows,
  createScreenshotFlow,
  createScreenRecordFlow,
  createSnippetPasteFlows,
  type ActionFlow,
  type ActionNotificationPort,
  type AutomationPort,
  type BasketFlow,
  type ChatFocusConfig,
  type Logger,
} from "@phantomdeck/core";

export interface AskKiroCompositionOptions {
  readonly automation: AutomationPort;
  readonly config: ChatFocusConfig;
  readonly logger: Logger;
  readonly additionalFlows?: ReadonlyMap<string, ActionFlow>;
}

export interface AskKiroComposition {
  readonly basket: BasketFlow;
  readonly catalogue: ReadonlyMap<string, ActionFlow>;
  readonly runner: ActionRunner;
}

/** Creates the live prompt, snippet and Ask Kiro ActionRunner catalogue. */
export function createAskKiroComposition(options: AskKiroCompositionOptions): AskKiroComposition {
  const focus = createChatFocusStrategy(options.automation, options.config);
  const basket = createBasketFlow({
    automation: options.automation,
    focus,
    logger: options.logger,
  });
  const promptFlows = createPromptSendFlows(options.automation, focus);
  const snippetFlows = createSnippetPasteFlows(options.automation, focus);
  const catalogue = new Map<string, ActionFlow>([
    ["ask-kiro", basket],
    ["screenshot", createScreenshotFlow(options.automation, focus)],
    ["rec.screen", createScreenRecordFlow(options.automation, focus)],
    ...promptFlows,
    ...snippetFlows,
    ...(options.additionalFlows === undefined ? [] : [...options.additionalFlows.entries()]),
  ]);
  const notificationPort: ActionNotificationPort = options.automation;
  const runner = new ActionRunner({
    flows: catalogue,
    automation: notificationPort,
    logger: options.logger,
  });
  return { basket, catalogue, runner };
}
