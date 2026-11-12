import {
  ActionRunner,
  createBasketFlow,
  createChatFocusStrategy,
  createMediaChatFocusStrategy,
  createPromptSendFlow,
  createPromptSendFlows,
  createScreenshotFlow,
  createScreenRecordFlow,
  createPhoneRecFlow,
  createStructFlow,
  createSnippetPasteFlows,
  createVoiceFlow,
  createPhoneReceiver,
  PROMPTS,
  type ActionFlow,
  type ActionNotificationPort,
  type AutomationPort,
  type BasketFlow,
  type ChatFocusConfig,
  type Logger,
  type PhoneReceiver,
  type PhoneRecFlowOptions,
  type VoiceFlowOptions,
} from "@phantomdeck/core";

export interface AskKiroCompositionOptions {
  readonly automation: AutomationPort;
  readonly config: ChatFocusConfig & Pick<VoiceFlowOptions, "dictationShortcut">;
  readonly logger: Logger;
  readonly phoneReceiver?: PhoneReceiver;
  readonly phoneRecEnvironment?: PhoneRecFlowOptions;
  readonly phoneSetupFlow?: ActionFlow;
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
  const mediaFocus = createMediaChatFocusStrategy(options.automation);
  const basket = createBasketFlow({
    automation: options.automation,
    focus,
    logger: options.logger,
  });
  const promptFlows = createPromptSendFlows(options.automation, focus);
  const gitPromptFlows = new Map<string, ActionFlow>([
    ["git.commit", createPromptSendFlow(PROMPTS["git.commit"], options.automation, mediaFocus)],
    ["git.review-changes", createPromptSendFlow(PROMPTS["git.review-changes"], options.automation, mediaFocus)],
    ["git.pr-description", createPromptSendFlow(PROMPTS["git.pr-description"], options.automation, mediaFocus)],
    ["git.resolve-conflicts", createPromptSendFlow(PROMPTS["git.resolve-conflicts"], options.automation, mediaFocus)],
  ]);
  const snippetFlows = createSnippetPasteFlows(options.automation, mediaFocus);
  const phoneReceiver = options.phoneReceiver ?? createPhoneReceiver();
  const catalogue = new Map<string, ActionFlow>([
    ["ask-kiro", basket],
    ["screenshot", createScreenshotFlow(options.automation, mediaFocus)],
    ["rec.screen", createScreenRecordFlow(options.automation, mediaFocus)],
    ["rec.phone", createPhoneRecFlow(options.automation, mediaFocus, phoneReceiver, options.phoneRecEnvironment)],
    ["voice", createVoiceFlow({
      automation: options.automation,
      focus: mediaFocus,
      dictationShortcut: options.config.dictationShortcut,
    })],
    ...(options.phoneSetupFlow === undefined ? [] : [["rec.phone-setup", options.phoneSetupFlow] as const]),
    ...promptFlows,
    ...gitPromptFlows,
    ["go", createPromptSendFlow(PROMPTS.go, options.automation, mediaFocus)],
    ["struct", createStructFlow(options.automation, mediaFocus)],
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
