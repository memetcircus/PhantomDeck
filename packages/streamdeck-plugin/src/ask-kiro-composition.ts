import {
  ActionRunner,
  createBasketFlow,
  createChatFocusStrategy,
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
}

export interface AskKiroComposition {
  readonly basket: BasketFlow;
  readonly catalogue: ReadonlyMap<string, BasketFlow>;
  readonly runner: ActionRunner;
}

/** Creates the one live Ask Kiro Basket and its ActionRunner catalogue. */
export function createAskKiroComposition(options: AskKiroCompositionOptions): AskKiroComposition {
  const focus = createChatFocusStrategy(options.automation, options.config);
  const basket = createBasketFlow({
    automation: options.automation,
    focus,
    logger: options.logger,
  });
  const catalogue = new Map([["ask-kiro", basket]]);
  const notificationPort: ActionNotificationPort = options.automation;
  const runner = new ActionRunner({
    flows: catalogue,
    automation: notificationPort,
    logger: options.logger,
  });
  return { basket, catalogue, runner };
}
